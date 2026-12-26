import http.client
import json
import shutil
import sys
import tempfile
import threading
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import start
from server.demo_case_api import (
    HOST,
    MAX_JSON_BYTES,
    ORIGIN,
    DemoCaseAPI,
    load_snapshot,
)


class QuietHandler(start.Handler):
    def log_message(self, *args):
        pass


class DemoCaseAPITests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="due-case-"))
        (self.tmp / "apps" / "store").mkdir(parents=True)
        (self.tmp / "apps" / "payment").mkdir(parents=True)
        shutil.copy(ROOT / "apps" / "store" / "order.json",
                    self.tmp / "apps" / "store" / "order.json")
        shutil.copy(ROOT / "apps" / "payment" / "credits.json",
                    self.tmp / "apps" / "payment" / "credits.json")
        self.api = DemoCaseAPI(self.tmp)
        self.server = start.ThreadingHTTPServer(
            ("127.0.0.1", 0),
            lambda *args: QuietHandler(*args, directory=str(self.tmp / "apps" / "store")),
        )
        self.server.api = self.api
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.session = str(uuid.uuid4())
        self.other = str(uuid.uuid4())

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def call(self, method, path, payload=None, *, host=HOST, origin=ORIGIN,
             content_type="application/json", raw=None, extra_headers=None):
        if raw is None and payload is not None:
            raw = json.dumps(payload).encode("utf-8")
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        if host is not None:
            conn.putheader("Host", host)
        if origin is not None:
            conn.putheader("Origin", origin)
        if raw is not None:
            if content_type is not None:
                conn.putheader("Content-Type", content_type)
            conn.putheader("Content-Length", str(len(raw)))
        for name, value in (extra_headers or {}).items():
            conn.putheader(name, value)
        conn.endheaders(raw if raw is not None else None)
        response = conn.getresponse()
        data = response.read()
        status = response.status
        conn.close()
        try:
            return status, json.loads(data)
        except (UnicodeDecodeError, json.JSONDecodeError):
            return status, data

    def snapshot(self):
        status, data = self.call("POST", "/api/demo/case",
                                 {"action": "snapshot", "order": "R-104", "refund": "RF-82"})
        self.assertEqual(status, 200, data)
        return data["snapshot"]

    def create_payload(self, session=None, request_id=None, digest=None, **overrides):
        payload = {
            "action": "create",
            "session_id": session or self.session,
            "request_id": request_id or str(uuid.uuid4()),
            "order": "R-104",
            "refund": "RF-82",
            "message": "Refund RF-82 appears short against the settled credits.",
            "evidence": "Order record and settled credit summary show a 1500 rupee gap.",
            "snapshot_digest": digest or load_snapshot(self.tmp)["digest"],
        }
        payload.update(overrides)
        return payload

    def test_origin_host_and_json_validation(self):
        status, data = self.call("POST", "/api/demo/case",
                                 {"action": "snapshot", "order": "R-104"},
                                 origin="http://127.0.0.1:9999")
        self.assertEqual(status, 403)
        self.assertEqual(data["code"], "forbidden_origin")
        status, _ = self.call("POST", "/api/demo/case",
                              {"action": "snapshot", "order": "R-104"}, origin=None)
        self.assertEqual(status, 403)
        status, _ = self.call("POST", "/api/demo/case",
                              {"action": "snapshot", "order": "R-104"}, host="localhost:4311")
        self.assertEqual(status, 403)
        status, _ = self.call("GET", "/api/demo/case?order=R-104&session_id=" + self.session,
                              host=None)
        self.assertEqual(status, 403)

        status, data = self.call("POST", "/api/demo/case", raw=b"{")
        self.assertEqual(status, 400)
        self.assertEqual(data["code"], "invalid_json")
        status, _ = self.call("POST", "/api/demo/case", raw=b"{}", content_type="text/plain")
        self.assertEqual(status, 415)
        status, data = self.call("POST", "/api/demo/case", raw=b"x" * (MAX_JSON_BYTES + 1))
        self.assertEqual(status, 413)
        self.assertEqual(data["code"], "payload_too_large")
        status, data = self.call("POST", "/api/demo/case",
                                 {"action": "snapshot", "order": "R-104",
                                  "claimed_proof": "arbitrary bank claim"})
        self.assertEqual(status, 400)
        self.assertEqual(data["code"], "validation_error")
        status, data = self.call("OPTIONS", "/api/demo/case")
        self.assertEqual(status, 405)
        self.assertEqual(data["code"], "method_not_allowed")

    def test_snapshot_create_idempotency_concurrency_and_persistence(self):
        snap = self.snapshot()
        self.assertEqual(snap["order"], "R-104")
        self.assertEqual(snap["refund"], "RF-82")
        self.assertEqual(snap["orderPaise"], 499900)
        self.assertEqual(snap["creditedPaise"], 349900)
        self.assertEqual(snap["shortfallPaise"], 150000)
        self.assertTrue(snap["overdue"])
        self.assertRegex(snap["digest"], r"^[0-9a-f]{64}$")

        stale = self.create_payload(digest="0" * 64)
        status, data = self.call("POST", "/api/demo/case", stale)
        self.assertEqual(status, 409)
        self.assertEqual(data["code"], "stale_snapshot")
        status, data = self.call("GET", "/api/demo/case?order=R-104&session_id=" + self.session)
        self.assertEqual(status, 200)
        self.assertIsNone(data["case"])

        status, data = self.call("POST", "/api/demo/case",
                                 self.create_payload(order="R-207", digest=snap["digest"]))
        self.assertEqual(status, 400)
        self.assertEqual(data["code"], "unknown_order")
        status, data = self.call("POST", "/api/demo/case",
                                 self.create_payload(refund="RF-99", digest=snap["digest"]))
        self.assertEqual(status, 400)

        request_id = str(uuid.uuid4())
        payload = self.create_payload(request_id=request_id, digest=snap["digest"])
        status, data = self.call("POST", "/api/demo/case", payload)
        self.assertEqual(status, 201, data)
        case = data["case"]
        self.assertRegex(case["case_id"], r"^JS-[0-9A-F]{8}$")
        self.assertEqual(case["request_id"], request_id)
        self.assertEqual(case["status"], "Open")
        self.assertEqual(case["revision"], 1)
        self.assertEqual(case["snapshot_digest"], snap["digest"])

        status, data = self.call("GET", "/api/demo/case?order=R-104&session_id=" + self.session)
        self.assertEqual(status, 200)
        self.assertEqual(data["case"]["case_id"], case["case_id"])

        status, data = self.call("POST", "/api/demo/case", payload)
        self.assertEqual(status, 200)
        self.assertEqual(data["case"]["case_id"], case["case_id"])
        self.assertEqual(data["case"]["revision"], 1)

        status, data = self.call("POST", "/api/demo/case",
                                 {**payload, "message": "Changed retry message"})
        self.assertEqual(status, 409)
        self.assertEqual(data["code"], "idempotency_conflict")

        same_fields = self.create_payload(digest=snap["digest"])
        status, data = self.call("POST", "/api/demo/case", same_fields)
        self.assertEqual(status, 200, data)
        self.assertEqual(data["case"]["case_id"], case["case_id"])
        status, data = self.call("POST", "/api/demo/case",
                                 {**same_fields, "message": "Different active case"})
        self.assertEqual(status, 409)
        self.assertEqual(data["code"], "active_case_conflict")

        concurrent_session = str(uuid.uuid4())
        concurrent_payload = self.create_payload(session=concurrent_session, digest=snap["digest"])
        barrier = threading.Barrier(2)

        def submit():
            barrier.wait(timeout=5)
            return self.call("POST", "/api/demo/case", concurrent_payload)

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: submit(), range(2)))
        self.assertEqual(sorted(status for status, _ in results), [200, 201])
        ids = {data["case"]["case_id"] for _, data in results}
        self.assertEqual(len(ids), 1)
        stored = self.api.store.get_order_case(concurrent_session, "R-104")
        self.assertEqual(stored["case_id"], next(iter(ids)))

        reopened = DemoCaseAPI(self.tmp)
        self.assertEqual(reopened.store.get_order_case(self.session, "R-104")["case_id"],
                         case["case_id"])
        self.assertTrue((self.tmp / "work" / "demo_cases.sqlite3").is_file())

    def test_scoped_reads_updates_reset_and_stale_snapshot_file_change(self):
        snap = self.snapshot()
        payload = self.create_payload(digest=snap["digest"])
        status, data = self.call("POST", "/api/demo/case", payload)
        self.assertEqual(status, 201)
        case = data["case"]

        status, data = self.call("GET", "/api/demo/case?order=R-104&session_id=" + self.other)
        self.assertEqual(status, 200)
        self.assertIsNone(data["case"])
        status, data = self.call("PATCH", "/api/demo/case", {
            "session_id": self.other, "case_id": case["case_id"],
            "order": "R-104", "new_status": "Under review", "expected_revision": 1,
        })
        self.assertEqual(status, 404)
        self.assertEqual(data["code"], "not_found")
        status, data = self.call("DELETE", "/api/demo/case?order=R-104&session_id=" + self.other)
        self.assertEqual(status, 200)
        self.assertEqual(data["removed"], 0)

        update = {"session_id": self.session, "order": "R-104", "new_status": "Under review",
                  "expected_revision": 1}
        status, data = self.call("PATCH", "/api/demo/case", update)
        self.assertEqual(status, 200, data)
        self.assertEqual(data["case"]["status"], "Under review")
        self.assertEqual(data["case"]["revision"], 2)
        status, data = self.call("PATCH", "/api/demo/case", update)
        self.assertEqual(status, 200)
        self.assertEqual(data["case"]["revision"], 2)
        self.assertEqual(data["case"]["status"], "Under review")
        status, data = self.call("PATCH", "/api/demo/case",
                                 {**update, "new_status": "Closed", "expected_revision": 1})
        self.assertEqual(status, 409)
        self.assertEqual(data["code"], "revision_conflict")
        status, data = self.call("PATCH", "/api/demo/case",
                                 {**update, "new_status": "Open", "expected_revision": 2})
        self.assertEqual(status, 409)
        self.assertEqual(data["code"], "invalid_transition")

        status, data = self.call("DELETE", "/api/demo/case?order=R-104&session_id=" + self.session)
        self.assertEqual(status, 200)
        self.assertTrue(data["reset"])
        self.assertEqual(data["removed"], 1)
        status, data = self.call("GET", "/api/demo/case?order=R-104&session_id=" + self.session)
        self.assertIsNone(data["case"])

        status, data = self.call("POST", "/api/demo/case",
                                 self.create_payload(digest=snap["digest"]))
        self.assertEqual(status, 201)
        status, data = self.call("DELETE", "/api/demo/case", {
            "action": "reset", "session_id": self.session, "order": "R-104",
        })
        self.assertEqual(status, 200)
        self.assertEqual(data["removed"], 1)

        fresh_session = str(uuid.uuid4())
        credits_path = self.tmp / "apps" / "payment" / "credits.json"
        credits = json.loads(credits_path.read_text(encoding="utf-8"))
        credits["credits"][0]["paise"] = 399900
        credits_path.write_text(json.dumps(credits), encoding="utf-8")
        status, data = self.call("POST", "/api/demo/case",
                                 self.create_payload(session=fresh_session, digest=snap["digest"]))
        self.assertEqual(status, 409)
        self.assertEqual(data["code"], "stale_snapshot")
        new_snap = load_snapshot(self.tmp)
        self.assertEqual(new_snap["shortfallPaise"], 100000)
        self.assertNotEqual(new_snap["digest"], snap["digest"])
        status, data = self.call("POST", "/api/demo/case",
                                 self.create_payload(session=fresh_session, digest=new_snap["digest"]))
        self.assertEqual(status, 201, data)

        order_path = self.tmp / "apps" / "store" / "order.json"
        order = json.loads(order_path.read_text(encoding="utf-8"))
        order["dueISO"] = "2099-01-01"
        order_path.write_text(json.dumps(order), encoding="utf-8")
        future_snap = load_snapshot(self.tmp)
        self.assertFalse(future_snap["overdue"])
        status, data = self.call("POST", "/api/demo/case",
                                 self.create_payload(session=str(uuid.uuid4()),
                                                     digest=future_snap["digest"]))
        self.assertEqual(status, 400)
        self.assertEqual(data["code"], "not_overdue")

    def test_work_directory_is_not_served(self):
        self.assertTrue((self.tmp / "work" / "demo_cases.sqlite3").is_file())
        for path in ("/work/demo_cases.sqlite3", "/../work/demo_cases.sqlite3"):
            status, data = self.call("GET", path)
            self.assertNotEqual(status, 200)
            self.assertNotIn(b"SQLite format", data if isinstance(data, bytes) else b"")


if __name__ == "__main__":
    unittest.main()
