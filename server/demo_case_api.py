"""Local-only HTTP bridge for the synthetic DUE merchant case demo.

The server derives the approved synthetic R-104 snapshot from the real local
order.json / credits.json files. Client evidence is stored as narrative only;
it never determines the snapshot digest or verified amounts.
"""

import hashlib
import json
import re
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

try:
    from .case_store import (
        ActiveCaseConflict,
        CaseNotFound,
        CaseStore,
        IdempotencyConflict,
        InvalidTransition,
        RevisionConflict,
        ValidationError,
    )
except ImportError:
    from case_store import (
        ActiveCaseConflict,
        CaseNotFound,
        CaseStore,
        IdempotencyConflict,
        InvalidTransition,
        RevisionConflict,
        ValidationError,
    )

ROOT = Path(__file__).resolve().parent.parent
HOST = "127.0.0.1:4311"
ORIGIN = "http://127.0.0.1:4311"
MAX_JSON_BYTES = 8192
_DIGEST = re.compile(r"[0-9a-fA-F]{64}")


class StaleSnapshot(Exception):
    pass


class SnapshotUnavailable(Exception):
    pass


class UnknownOrder(ValidationError):
    pass


class OrderNotOverdue(ValidationError):
    pass


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def _int(value, label, *, minimum):
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise SnapshotUnavailable(f"invalid {label} in authoritative data")
    return value


def _text(value, label):
    if not isinstance(value, str) or not value.strip():
        raise SnapshotUnavailable(f"missing {label} in authoritative data")
    return value.strip()


def _date(value, label):
    if not isinstance(value, str):
        raise SnapshotUnavailable(f"invalid {label} in authoritative data")
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise SnapshotUnavailable(f"invalid {label} in authoritative data") from None


def load_snapshot(root=ROOT):
    """Read local JSON files and derive the only accepted R-104 snapshot."""
    root = Path(root)
    try:
        order = json.loads((root / "apps" / "store" / "order.json").read_text(encoding="utf-8"))
        credits = json.loads(
            (root / "apps" / "payment" / "credits.json").read_text(encoding="utf-8")
        )
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise SnapshotUnavailable("authoritative local JSON is unavailable") from exc
    if not isinstance(order, dict) or not isinstance(credits, dict):
        raise SnapshotUnavailable("authoritative local JSON must be objects")

    order_id = order.get("order")
    refund = order.get("refund")
    if order_id != "R-104":
        raise SnapshotUnavailable("authoritative order is not the R-104 sample")
    if not isinstance(refund, str) or not re.fullmatch(r"RF-[0-9]+", refund):
        raise SnapshotUnavailable("invalid refund in authoritative data")
    order_paise = _int(order.get("paise"), "order paise", minimum=1)
    due = _text(order.get("due"), "due label")
    order_status = _text(order.get("status"), "order status")
    currency = _text(order.get("currency"), "order currency")
    destination = _text(order.get("destination"), "order destination")
    due_iso = order.get("dueISO")
    due_date = _date(due_iso, "dueISO")

    if credits.get("refund") != refund:
        raise SnapshotUnavailable("credit refund does not match the order")
    if credits.get("currency") != currency or credits.get("destination") != destination:
        raise SnapshotUnavailable("credit account does not match the order")
    if credits.get("complete") is not True:
        raise SnapshotUnavailable("credit data is not complete")
    as_of = credits.get("asOf")
    _date(as_of, "credits asOf")
    entries = credits.get("credits")
    if not isinstance(entries, list):
        raise SnapshotUnavailable("invalid credits list in authoritative data")
    credited = 0
    for entry in entries:
        if not isinstance(entry, dict):
            raise SnapshotUnavailable("invalid credit entry in authoritative data")
        _text(entry.get("id"), "credit ID")
        amount = _int(entry.get("paise"), "credit paise", minimum=0)
        state = _text(entry.get("status"), "credit status")
        if state == "settled":
            credited += amount
        elif state not in ("pending", "failed"):
            raise SnapshotUnavailable("unknown credit status in authoritative data")

    shortfall = max(order_paise - credited, 0)
    overdue = due_date < datetime.now(timezone.utc).date() and shortfall > 0
    canonical = {
        "order": order,
        "credits": credits,
        "derived": {
            "orderPaise": order_paise,
            "creditedPaise": credited,
            "shortfallPaise": shortfall,
            "currency": currency,
            "destination": destination,
            "dueISO": due_iso,
            "asOf": as_of,
            "overdue": overdue,
        },
    }
    raw = json.dumps(canonical, sort_keys=True, separators=(",", ":"),
                     ensure_ascii=False).encode("utf-8")
    digest = hashlib.sha256(raw).hexdigest()
    return {
        "order": order_id,
        "refund": refund,
        "digest": digest,
        "snapshot_digest": digest,
        "orderPaise": order_paise,
        "creditedPaise": credited,
        "shortfallPaise": shortfall,
        "currency": currency,
        "destination": destination,
        "due": due,
        "dueISO": due_iso,
        "orderStatus": order_status,
        "asOf": as_of,
        "creditsComplete": True,
        "overdue": overdue,
    }


class DemoCaseAPI:
    """Exact-origin, same-port JSON endpoint over the local CaseStore."""

    def __init__(self, root=ROOT, store_path=None):
        self.root = Path(root)
        path = Path(store_path) if store_path else self.root / "work" / "demo_cases.sqlite3"
        path.parent.mkdir(parents=True, exist_ok=True)
        self.store = CaseStore(path)

    def handle(self, handler, method):
        try:
            self._validate_caller(handler)
            parsed = urlsplit(handler.path)
            if parsed.path != "/api/demo/case":
                raise ApiError(404, "not_found", "route not found")
            query = parse_qs(parsed.query, keep_blank_values=True)
            if method == "GET":
                self._get(handler, query)
            elif method == "POST":
                self._post(handler, query)
            elif method == "PATCH":
                self._patch(handler)
            elif method == "DELETE":
                self._delete(handler, query)
            elif method == "OPTIONS":
                self._send(handler, 405, {"error": "method not allowed", "code": "method_not_allowed"},
                           {"Allow": "GET, POST, PATCH, DELETE"})
            else:
                raise ApiError(405, "method_not_allowed", "method not allowed")
        except ApiError as exc:
            self._send(handler, exc.status, {"error": exc.message, "code": exc.code})
        except StaleSnapshot as exc:
            self._send(handler, 409, {"error": str(exc), "code": "stale_snapshot"})
        except UnknownOrder as exc:
            self._send(handler, 400, {"error": str(exc), "code": "unknown_order"})
        except OrderNotOverdue as exc:
            self._send(handler, 400, {"error": str(exc), "code": "not_overdue"})
        except ActiveCaseConflict as exc:
            self._send(handler, 409, {"error": str(exc), "code": "active_case_conflict"})
        except IdempotencyConflict as exc:
            self._send(handler, 409, {"error": str(exc), "code": "idempotency_conflict"})
        except RevisionConflict as exc:
            self._send(handler, 409, {"error": str(exc), "code": "revision_conflict",
                                      "current": exc.current})
        except InvalidTransition as exc:
            self._send(handler, 409, {"error": str(exc), "code": "invalid_transition"})
        except CaseNotFound as exc:
            self._send(handler, 404, {"error": str(exc), "code": "not_found"})
        except SnapshotUnavailable as exc:
            self._send(handler, 503, {"error": str(exc), "code": "snapshot_unavailable"})
        except ValidationError as exc:
            self._send(handler, 400, {"error": str(exc), "code": "validation_error"})
        except Exception:
            self._send(handler, 500, {"error": "internal server error", "code": "internal_error"})

    def _validate_caller(self, handler):
        hosts = handler.headers.get_all("Host") or []
        origins = handler.headers.get_all("Origin") or []
        if len(hosts) != 1 or hosts[0] != HOST:
            raise ApiError(403, "forbidden_host", "invalid Host")
        if len(origins) != 1 or origins[0] != ORIGIN:
            raise ApiError(403, "forbidden_origin", "invalid Origin")

    def _send(self, handler, status, payload, extra_headers=None):
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        handler.send_response(status)
        handler.send_header("Content-Type", "application/json; charset=utf-8")
        handler.send_header("Content-Length", str(len(body)))
        handler.send_header("Cache-Control", "no-store")
        handler.send_header("X-Content-Type-Options", "nosniff")
        for name, value in (extra_headers or {}).items():
            handler.send_header(name, value)
        handler.end_headers()
        handler.wfile.write(body)

    def _read_json(self, handler, *, required=True):
        if handler.headers.get("Transfer-Encoding"):
            raise ApiError(400, "invalid_body", "chunked bodies are not accepted")
        lengths = handler.headers.get_all("Content-Length") or []
        if not lengths:
            if not required:
                return {}
            raise ApiError(400, "invalid_body", "Content-Length is required")
        if len(lengths) != 1:
            raise ApiError(400, "invalid_body", "invalid Content-Length")
        try:
            length = int(lengths[0])
        except ValueError:
            raise ApiError(400, "invalid_body", "invalid Content-Length") from None
        if length < 0:
            raise ApiError(400, "invalid_body", "invalid Content-Length")
        if length > MAX_JSON_BYTES:
            raise ApiError(413, "payload_too_large", "JSON body is too large")
        if length == 0:
            if not required:
                return {}
            raise ApiError(400, "invalid_body", "JSON body is required")
        content_types = handler.headers.get_all("Content-Type") or []
        if (len(content_types) != 1
                or content_types[0].split(";", 1)[0].strip().lower() != "application/json"):
            raise ApiError(415, "unsupported_media_type", "Content-Type must be application/json")
        raw = handler.rfile.read(length)
        if len(raw) != length:
            raise ApiError(400, "invalid_body", "incomplete JSON body")
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ApiError(400, "invalid_json", "malformed JSON") from None
        if not isinstance(data, dict):
            raise ApiError(400, "invalid_json", "JSON body must be an object")
        return data

    def _allowed_keys(self, data, allowed):
        extra = sorted(set(data) - set(allowed))
        if extra:
            raise ValidationError("unknown field: " + extra[0])

    def _order(self, data, *, default="R-104"):
        first = data.get("order")
        second = data.get("order_id")
        if first is not None and second is not None and first != second:
            raise ValidationError("order fields disagree")
        value = first if first is not None else second
        if value is None:
            return default
        if not isinstance(value, str) or not value:
            raise ValidationError("order must be text")
        return value

    def _session(self, handler, data=None, query=None):
        values = []
        if isinstance(data, dict) and "session_id" in data:
            values.append(data["session_id"])
        if query is not None and "session_id" in query:
            query_values = query["session_id"]
            if len(query_values) != 1:
                raise ValidationError("session_id must appear once")
            values.append(query_values[0])
        header = handler.headers.get_all("X-Case-Session") or []
        if header:
            if len(header) != 1:
                raise ValidationError("invalid session header")
            values.append(header[0])
        if not values:
            raise ValidationError("session_id is required")
        if len(set(values)) != 1:
            raise ValidationError("session identifiers disagree")
        if not isinstance(values[0], str) or not values[0]:
            raise ValidationError("session_id must be text")
        return values[0]

    def _query_order(self, query, *, default="R-104"):
        values = []
        for key in ("order", "order_id"):
            if key in query:
                if len(query[key]) != 1:
                    raise ValidationError(f"{key} must appear once")
                values.append(query[key][0])
        if not values:
            return default
        if len(set(values)) != 1:
            raise ValidationError("order fields disagree")
        return values[0]

    def _snapshot_payload(self, data):
        self._allowed_keys(data, {"action", "session_id", "order", "order_id", "refund"})
        snapshot = load_snapshot(self.root)
        order_id = self._order(data, default=snapshot["order"])
        if order_id != snapshot["order"]:
            raise UnknownOrder("unknown order for this local demo")
        refund = data.get("refund")
        if refund is not None and refund != snapshot["refund"]:
            raise ValidationError("unknown refund for this order")
        return snapshot

    def _get(self, handler, query):
        data = {"order": self._query_order(query)}
        session = self._session(handler, query=query)
        record = self.store.get_order_case(session, data["order"])
        self._send(handler, 200, {"case": record})

    def _post(self, handler, query):
        data = self._read_json(handler, required=True)
        action = data.get("action", "create")
        if action is None:
            action = "create"
        if not isinstance(action, str):
            raise ValidationError("action must be text")
        if action == "snapshot":
            snapshot = self._snapshot_payload(data)
            self._send(handler, 200, {"snapshot": snapshot,
                                      "snapshot_digest": snapshot["digest"]})
        elif action == "read":
            self._allowed_keys(data, {"action", "session_id", "order", "order_id"})
            session = self._session(handler, data, query)
            order_id = self._order(data)
            self._send(handler, 200, {"case": self.store.get_order_case(session, order_id)})
        elif action == "update":
            self._update(handler, data)
        elif action == "reset":
            self._allowed_keys(data, {"action", "session_id", "order", "order_id"})
            self._reset(handler, data, query, allow_query=False)
        elif action == "create":
            self._create(handler, data)
        else:
            raise ValidationError("unknown action")

    def _create(self, handler, data):
        self._allowed_keys(data, {"action", "session_id", "request_id", "order", "order_id",
                                  "refund", "message", "evidence", "snapshot_digest"})
        session = self._session(handler, data)
        request_id = data.get("request_id")
        if request_id is None:
            raise ValidationError("request_id is required")
        order_id = self._order(data)
        message = data.get("message")
        evidence = data.get("evidence")
        supplied = data.get("snapshot_digest")
        if not isinstance(supplied, str) or not _DIGEST.fullmatch(supplied):
            raise ValidationError("snapshot_digest must be 64 hex characters")
        supplied = supplied.lower()

        # Exact retries return their stored receipt even if local JSON later changes.
        if self.store.get_case_by_request(session, request_id) is not None:
            record = self.store.create_case(
                session, request_id=request_id, order_id=order_id, message=message,
                evidence=evidence, snapshot_digest=supplied)
            self._send(handler, 200, {"case": record})
            return

        snapshot = load_snapshot(self.root)
        if order_id != snapshot["order"]:
            raise UnknownOrder("unknown order for this local demo")
        refund = data.get("refund")
        if refund is not None and (not isinstance(refund, str) or refund != snapshot["refund"]):
            raise ValidationError("unknown refund for this order")
        if not snapshot["overdue"]:
            raise OrderNotOverdue("this sample order is not overdue today")
        if supplied != snapshot["digest"]:
            raise StaleSnapshot("snapshot no longer matches the local refund records")
        record, created = self.store.create_case_result(
            session, request_id=request_id, order_id=order_id, message=message,
            evidence=evidence, snapshot_digest=snapshot["digest"])
        self._send(handler, 201 if created else 200, {"case": record})

    def _patch(self, handler):
        data = self._read_json(handler, required=True)
        self._update(handler, data)

    def _update(self, handler, data):
        self._allowed_keys(data, {"action", "session_id", "order", "order_id", "case_id",
                                  "new_status", "status", "expected_revision"})
        session = self._session(handler, data)
        first = data.get("new_status")
        second = data.get("status")
        if first is not None and second is not None and first != second:
            raise ValidationError("status fields disagree")
        new_status = first if first is not None else second
        case_id = data.get("case_id")
        if case_id is None:
            order_id = self._order(data)
            current = self.store.get_order_case(session, order_id)
            if current is None:
                raise CaseNotFound("case not found in this session")
            case_id = current["case_id"]
        record = self.store.update_status(
            session, case_id, new_status=new_status,
            expected_revision=data.get("expected_revision"))
        self._send(handler, 200, {"case": record})

    def _delete(self, handler, query):
        data = {}
        lengths = handler.headers.get_all("Content-Length") or []
        if lengths and lengths != ["0"]:
            data = self._read_json(handler, required=False)
        self._reset(handler, data, query, allow_query=True)

    def _reset(self, handler, data, query, *, allow_query):
        self._allowed_keys(data, {"action", "session_id", "order", "order_id"})
        session = self._session(handler, data, query if allow_query else None)
        values = []
        first, second = data.get("order"), data.get("order_id")
        if first is not None and second is not None and first != second:
            raise ValidationError("order fields disagree")
        value = first if first is not None else second
        if value is not None:
            if not isinstance(value, str) or not value:
                raise ValidationError("order must be text")
            values.append(value)
        if allow_query:
            for key in ("order", "order_id"):
                if key in query:
                    if len(query[key]) != 1:
                        raise ValidationError(f"{key} must appear once")
                    values.append(query[key][0])
        if not values:
            order_id = "R-104"
        elif len(set(values)) != 1:
            raise ValidationError("order fields disagree")
        else:
            order_id = values[0]
        removed = self.store.reset_order_case(session, order_id)
        self._send(handler, 200, {"reset": True, "removed": removed, "case": None})
