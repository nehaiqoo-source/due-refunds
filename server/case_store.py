"""Durable local SQLite persistence for DUE cases -- persistence layer ONLY.

Not an authorizer, approver or verifier: HTTP, session auth, fresh checks and
approval integration live elsewhere. Callers supply the expected verified
snapshot digest; this store only shape-checks and binds it, trusts no provider
data as verified, seeds nothing, fetches nothing and accepts no URL fields.
Rows hold synthetic request/evidence fields only, scoped by UUID session tokens.
Statuses flow Open -> Under review -> Closed. Exact create retries and retries
of the just-applied transition return the same stored receipt; changed fields
on a reused request ID raise IdempotencyConflict; only one active (non-Closed)
case is kept per session and order (ActiveCaseConflict); other stale revisions
raise RevisionConflict. Errors: ValidationError, CaseNotFound,
InvalidTransition.
"""

import os
import re
import secrets
import sqlite3
import uuid
from contextlib import closing, contextmanager
from datetime import datetime, timezone

class CaseStoreError(Exception):
    """Base error for case store operations."""

class ValidationError(CaseStoreError, ValueError):
    pass

class CaseNotFound(CaseStoreError, LookupError):
    pass

class IdempotencyConflict(CaseStoreError):
    pass

class ActiveCaseConflict(IdempotencyConflict):
    pass

class RevisionConflict(CaseStoreError):
    def __init__(self, expected, current):
        super().__init__(f"revision conflict: expected {expected}, stored {current}")
        self.current = current

class InvalidTransition(CaseStoreError):
    pass

_STATUSES = frozenset({"Open", "Under review", "Closed"})
_TRANSITIONS = frozenset({("Open", "Under review"), ("Under review", "Closed")})
_ORDER_ID = re.compile(r"R-[0-9]{3,12}")
_CASE_ID = re.compile(r"JS-[0-9A-F]{8}")
_DIGEST = re.compile(r"[0-9a-fA-F]{64}")
_URL = re.compile(r"(?i)\b(?:https?|ftp|file)://|\b(?:javascript|data|vbscript):")
_MESSAGE_MAX, _EVIDENCE_MAX = 900, 2000
_COLUMNS = ("case_id", "request_id", "order_id", "status", "message", "evidence",
            "snapshot_digest", "revision", "created_at", "updated_at")
_SCHEMA = """CREATE TABLE IF NOT EXISTS cases (
    session_id TEXT NOT NULL, case_id TEXT NOT NULL, request_id TEXT NOT NULL,
    order_id TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('Open','Under review','Closed')),
    message TEXT NOT NULL, evidence TEXT NOT NULL, snapshot_digest TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY (session_id, case_id), UNIQUE (session_id, request_id))"""
_ACTIVE_INDEX = """CREATE UNIQUE INDEX IF NOT EXISTS one_active_case_per_order
    ON cases (session_id, order_id) WHERE status <> 'Closed'"""

def _uuid(value, label):
    if not isinstance(value, (str, uuid.UUID)):
        raise ValidationError(f"{label} must be a UUID")
    try:
        return str(uuid.UUID(value) if isinstance(value, str) else value)
    except (ValueError, AttributeError, TypeError):
        raise ValidationError(f"{label} must be a UUID") from None

def _text(value, label, limit):
    if not isinstance(value, str):
        raise ValidationError(f"{label} must be text")
    value = value.strip()
    if not value or len(value) > limit:
        raise ValidationError(f"{label} must be 1-{limit} characters")
    if _URL.search(value) or any(ord(ch) < 32 and ch not in "\n\t" for ch in value):
        raise ValidationError(f"{label} must be plain text without URLs or control characters")
    return value

def _order(value):
    if not isinstance(value, str) or not _ORDER_ID.fullmatch(value):
        raise ValidationError("order ID must match R- followed by 3-12 digits")
    return value

def _case_id(value):
    if not isinstance(value, str) or not _CASE_ID.fullmatch(value):
        raise ValidationError("case ID must match JS-XXXXXXXX")
    return value

def _digest(value):
    if not isinstance(value, str) or not _DIGEST.fullmatch(value):
        raise ValidationError("snapshot digest must be 64 hex characters (SHA-256)")
    return value.lower()

def _now():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")

def _record(row):
    return {column: row[column] for column in _COLUMNS}

class CaseStore:
    """File-backed, session-scoped storage for synthetic DUE cases."""

    def __init__(self, path):
        try:
            path = os.fspath(path)
        except TypeError:
            raise ValidationError("database path must be a local file path") from None
        path = os.fsdecode(path) if isinstance(path, bytes) else path
        if not isinstance(path, str) or not path or path == ":memory:":
            raise ValidationError("database path must be a local file, not empty or :memory:")
        self._path = path
        with closing(self._connect()) as conn:
            conn.execute("PRAGMA journal_mode = WAL")
            conn.execute(_SCHEMA)
            conn.execute(_ACTIVE_INDEX)

    def _connect(self):
        conn = sqlite3.connect(self._path, timeout=5.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout = 5000")
        conn.execute("PRAGMA synchronous = FULL")
        return conn

    @contextmanager
    def _write(self):
        with closing(self._connect()) as conn:
            try:
                conn.execute("BEGIN IMMEDIATE")
                yield conn
                conn.execute("COMMIT")
            except BaseException:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise

    def get_case(self, session_token, case_id):
        """Return this session's case record, or None if unknown or another session's."""
        session, case_id = _uuid(session_token, "session token"), _case_id(case_id)
        with closing(self._connect()) as conn:
            row = conn.execute("SELECT * FROM cases WHERE session_id = ? AND case_id = ?",
                               (session, case_id)).fetchone()
            return _record(row) if row else None

    def get_order_case(self, session_token, order_id):
        """Return this session's current case for an order (active first, then latest)."""
        session, order_id = _uuid(session_token, "session token"), _order(order_id)
        with closing(self._connect()) as conn:
            row = conn.execute(
                "SELECT * FROM cases WHERE session_id = ? AND order_id = ? "
                "ORDER BY CASE WHEN status = 'Closed' THEN 1 ELSE 0 END, "
                "created_at DESC, rowid DESC LIMIT 1",
                (session, order_id)).fetchone()
            return _record(row) if row else None

    def get_case_by_request(self, session_token, request_id):
        """Return this session's case for a request UUID, or None."""
        session, request_id = _uuid(session_token, "session token"), _uuid(request_id, "request ID")
        with closing(self._connect()) as conn:
            row = conn.execute("SELECT * FROM cases WHERE session_id = ? AND request_id = ?",
                               (session, request_id)).fetchone()
            return _record(row) if row else None

    def create_case(self, session_token, *, request_id, order_id, message, evidence,
                    snapshot_digest):
        """Create once per exact confirmed request ID; retries return the same receipt."""
        return self.create_case_result(
            session_token, request_id=request_id, order_id=order_id, message=message,
            evidence=evidence, snapshot_digest=snapshot_digest)[0]

    def create_case_result(self, session_token, *, request_id, order_id, message, evidence,
                           snapshot_digest):
        """Like create_case, returning (record, created) for HTTP status codes."""
        session = _uuid(session_token, "session token")
        request_id = _uuid(request_id, "request ID")
        order_id = _order(order_id)
        confirmed = (order_id, _text(message, "message", _MESSAGE_MAX),
                     _text(evidence, "evidence", _EVIDENCE_MAX), _digest(snapshot_digest))
        with self._write() as conn:
            row = conn.execute("SELECT * FROM cases WHERE session_id = ? AND request_id = ?",
                               (session, request_id)).fetchone()
            if row is not None:
                stored = (row["order_id"], row["message"], row["evidence"], row["snapshot_digest"])
                if stored != confirmed:
                    raise IdempotencyConflict("request ID already used with different fields")
                return _record(row), False
            order_id, message, evidence, snapshot_digest = confirmed
            active = conn.execute(
                "SELECT * FROM cases WHERE session_id = ? AND order_id = ? AND status <> 'Closed' "
                "ORDER BY created_at DESC, rowid DESC LIMIT 1",
                (session, order_id)).fetchone()
            if active is not None:
                stored = (active["order_id"], active["message"], active["evidence"],
                          active["snapshot_digest"])
                if stored == confirmed:
                    return _record(active), False
                raise ActiveCaseConflict("an active case already exists for this session and order")
            now = _now()
            for _ in range(8):
                case_id = "JS-" + secrets.token_hex(4).upper()
                try:
                    conn.execute(
                        "INSERT INTO cases (session_id, case_id, request_id, order_id, status, "
                        "message, evidence, snapshot_digest, revision, created_at, updated_at) "
                        "VALUES (?, ?, ?, ?, 'Open', ?, ?, ?, 1, ?, ?)",
                        (session, case_id, request_id, order_id, message, evidence,
                         snapshot_digest, now, now))
                except sqlite3.IntegrityError:
                    row = conn.execute("SELECT * FROM cases WHERE session_id = ? AND request_id = ?",
                                       (session, request_id)).fetchone()
                    if row is not None:
                        stored = (row["order_id"], row["message"], row["evidence"],
                                  row["snapshot_digest"])
                        if stored != confirmed:
                            raise IdempotencyConflict(
                                "request ID already used with different fields") from None
                        return _record(row), False
                    active = conn.execute(
                        "SELECT * FROM cases WHERE session_id = ? AND order_id = ? "
                        "AND status <> 'Closed' ORDER BY created_at DESC, rowid DESC LIMIT 1",
                        (session, order_id)).fetchone()
                    if active is not None:
                        stored = (active["order_id"], active["message"], active["evidence"],
                                  active["snapshot_digest"])
                        if stored == confirmed:
                            return _record(active), False
                        raise ActiveCaseConflict(
                            "an active case already exists for this session and order") from None
                    continue
                row = conn.execute("SELECT * FROM cases WHERE session_id = ? AND case_id = ?",
                                   (session, case_id)).fetchone()
                return _record(row), True
            raise CaseStoreError("could not allocate a unique case ID")

    def reset_order_case(self, session_token, order_id):
        """Remove this session's stored sample case(s) for an order."""
        session, order_id = _uuid(session_token, "session token"), _order(order_id)
        with self._write() as conn:
            cursor = conn.execute("DELETE FROM cases WHERE session_id = ? AND order_id = ?",
                                  (session, order_id))
            return cursor.rowcount

    def update_status(self, session_token, case_id, *, new_status, expected_revision):
        """Apply an allowed transition with a revision check; exact retries are idempotent."""
        session, case_id = _uuid(session_token, "session token"), _case_id(case_id)
        if not isinstance(new_status, str) or new_status not in _STATUSES:
            raise ValidationError("status must be Open, Under review or Closed")
        if (isinstance(expected_revision, bool) or not isinstance(expected_revision, int)
                or expected_revision < 1):
            raise ValidationError("expected revision must be a positive integer")
        with self._write() as conn:
            row = conn.execute("SELECT * FROM cases WHERE session_id = ? AND case_id = ?",
                               (session, case_id)).fetchone()
            if row is None:
                raise CaseNotFound("case not found in this session")
            current_status, current_revision = row["status"], row["revision"]
            if current_revision == expected_revision:
                if (current_status, new_status) not in _TRANSITIONS:
                    raise InvalidTransition(f"cannot change {current_status!r} to {new_status!r}")
                conn.execute(
                    "UPDATE cases SET status = ?, revision = revision + 1, updated_at = ? "
                    "WHERE session_id = ? AND case_id = ? AND revision = ?",
                    (new_status, _now(), session, case_id, expected_revision))
                row = conn.execute("SELECT * FROM cases WHERE session_id = ? AND case_id = ?",
                                   (session, case_id)).fetchone()
                return _record(row)
            if current_revision == expected_revision + 1 and current_status == new_status:
                return _record(row)
            raise RevisionConflict(expected_revision, current_revision)
