"""Synthetic tests for DUE's standalone SQLite case store.

Uses temporary directories and fictional values only. Nothing is seeded.
"""

import hashlib
import sqlite3
import sys
import tempfile
import threading
import unittest
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server.case_store import (
    CaseNotFound,
    CaseStore,
    IdempotencyConflict,
    InvalidTransition,
    RevisionConflict,
    ValidationError,
)

SESSION_A = "6f1c2b4a-3d5e-4f60-8a7b-9c0d1e2f3a4b"
SESSION_B = "7a2d3c5b-4e6f-4a71-9b8c-0d1e2f3a4b5c"
REQUEST_1 = "1b2c3d4e-5f60-4a71-8b92-c3d4e5f6a7b8"
REQUEST_2 = "2c3d4e5f-6071-4b82-9ca3-d4e5f6a7b8c9"
ORDER_A = "R-900"
ORDER_B = "R-901"
MESSAGE = "Synthetic support request: please trace sample refund RF-900."
EVIDENCE = "Synthetic evidence: R-900 promised 499900 paise; settled 349900 paise."
DIGEST_1 = hashlib.sha256(b"synthetic verified snapshot one").hexdigest()
DIGEST_2 = hashlib.sha256(b"synthetic verified snapshot two").hexdigest()


class CaseStoreTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db_path = str(Path(tmp.name) / "cases.sqlite3")
        self.store = CaseStore(self.db_path)

    def create(self, session=SESSION_A, **overrides):
        fields = {
            "request_id": REQUEST_1,
            "order_id": ORDER_A,
            "message": MESSAGE,
            "evidence": EVIDENCE,
            "snapshot_digest": DIGEST_1,
        }
        fields.update(overrides)
        return self.store.create_case(session, **fields)

    def row_count(self):
        conn = sqlite3.connect(self.db_path)
        try:
            return conn.execute("SELECT COUNT(*) FROM cases").fetchone()[0]
        finally:
            conn.close()

    def test_new_store_is_empty_and_requires_local_file(self):
        self.assertEqual(self.row_count(), 0)
        self.assertIsNone(self.store.get_case(SESSION_A, "JS-00000000"))
        for bad_path in ("", ":memory:", None, 42):
            with self.subTest(path=bad_path):
                with self.assertRaises(ValidationError):
                    CaseStore(bad_path)

    def test_create_persists_and_store_instances_are_isolated(self):
        case = self.create()
        self.assertRegex(case["case_id"], r"^JS-[0-9A-F]{8}$")
        self.assertEqual(case["request_id"], REQUEST_1)
        self.assertEqual(case["order_id"], ORDER_A)
        self.assertEqual(case["status"], "Open")
        self.assertEqual(case["revision"], 1)
        self.assertEqual(case["message"], MESSAGE)
        self.assertEqual(case["evidence"], EVIDENCE)
        self.assertEqual(case["snapshot_digest"], DIGEST_1)
        self.assertTrue(case["created_at"].endswith("Z"))
        self.assertEqual(case["updated_at"], case["created_at"])
        self.assertNotIn("session_id", case)
        self.assertEqual(self.store.get_case(SESSION_A, case["case_id"]), case)
        self.assertEqual(self.row_count(), 1)

        reopened = CaseStore(self.db_path)
        self.assertEqual(reopened.get_case(SESSION_A, case["case_id"]), case)
        other_db = CaseStore(str(Path(self.db_path).with_name("other.sqlite3")))
        self.assertIsNone(other_db.get_case(SESSION_A, case["case_id"]))

    def test_uuid_inputs_normalize_and_digest_is_case_insensitive(self):
        case = self.store.create_case(
            SESSION_A.upper(),
            request_id=uuid.UUID(REQUEST_1),
            order_id=ORDER_A,
            message="  " + MESSAGE + "  ",
            evidence="\t" + EVIDENCE + "\n",
            snapshot_digest=DIGEST_1.upper(),
        )
        self.assertEqual(case["request_id"], REQUEST_1)
        self.assertEqual(case["message"], MESSAGE)
        self.assertEqual(case["evidence"], EVIDENCE)
        self.assertEqual(case["snapshot_digest"], DIGEST_1)
        self.assertEqual(self.store.get_case(uuid.UUID(SESSION_A), case["case_id"]), case)
        self.assertEqual(self.store.get_case(SESSION_A, case["case_id"]), case)
        retry = self.store.create_case(
            str(uuid.UUID(SESSION_A)),
            request_id=REQUEST_1,
            order_id=ORDER_A,
            message=MESSAGE,
            evidence=EVIDENCE,
            snapshot_digest=DIGEST_1,
        )
        self.assertEqual(retry, case)
        self.assertEqual(self.row_count(), 1)

    def test_exact_retry_is_idempotent_and_changed_payload_conflicts(self):
        first = self.create()
        self.assertEqual(self.create(), first)
        self.assertEqual(self.row_count(), 1)
        changes = (
            {"snapshot_digest": DIGEST_2},
            {"message": MESSAGE + " Edited."},
            {"evidence": EVIDENCE + " Edited."},
            {"order_id": ORDER_B},
        )
        for change in changes:
            with self.subTest(change=next(iter(change))):
                with self.assertRaises(IdempotencyConflict):
                    self.create(**change)
        self.assertEqual(self.store.get_case(SESSION_A, first["case_id"]), first)
        self.assertEqual(self.row_count(), 1)

        second = self.create(request_id=REQUEST_2, order_id=ORDER_B, snapshot_digest=DIGEST_2)
        self.assertNotEqual(second["case_id"], first["case_id"])
        self.assertEqual(second["request_id"], REQUEST_2)
        self.assertEqual(self.row_count(), 2)

    def test_retry_after_status_update_returns_current_receipt(self):
        case = self.create()
        reviewed = self.store.update_status(
            SESSION_A, case["case_id"], new_status="Under review", expected_revision=1
        )
        self.assertEqual(self.create(), reviewed)
        self.assertEqual(self.row_count(), 1)
        self.assertEqual(self.store.get_case(SESSION_A, case["case_id"]), reviewed)

    def test_status_transitions_revision_checks_and_retry(self):
        case = self.create()
        cid = case["case_id"]

        with self.assertRaises(ValidationError):
            self.store.update_status(SESSION_A, cid, new_status="Paid", expected_revision=1)
        for bad_revision in (0, -1, True, 1.0, "1", None):
            with self.subTest(revision=bad_revision):
                with self.assertRaises(ValidationError):
                    self.store.update_status(
                        SESSION_A, cid, new_status="Under review", expected_revision=bad_revision
                    )
        for bad_case_id in ("not-a-case", "JS-123", "JS-1234567g", "JS-12345678 "):
            with self.subTest(case_id=bad_case_id):
                with self.assertRaises(ValidationError):
                    self.store.update_status(
                        SESSION_A, bad_case_id, new_status="Under review", expected_revision=1
                    )

        with self.assertRaises(InvalidTransition):
            self.store.update_status(SESSION_A, cid, new_status="Closed", expected_revision=1)
        with self.assertRaises(InvalidTransition):
            self.store.update_status(SESSION_A, cid, new_status="Open", expected_revision=1)
        with self.assertRaises(RevisionConflict) as stale:
            self.store.update_status(SESSION_A, cid, new_status="Under review", expected_revision=2)
        self.assertEqual(stale.exception.current, 1)

        reviewed = self.store.update_status(
            SESSION_A, cid, new_status="Under review", expected_revision=1
        )
        self.assertEqual((reviewed["status"], reviewed["revision"]), ("Under review", 2))
        self.assertEqual(reviewed["created_at"], case["created_at"])
        self.assertTrue(reviewed["updated_at"].endswith("Z"))
        self.assertEqual(
            self.store.update_status(SESSION_A, cid, new_status="Under review", expected_revision=1),
            reviewed,
        )
        with self.assertRaises(RevisionConflict):
            self.store.update_status(SESSION_A, cid, new_status="Closed", expected_revision=1)
        with self.assertRaises(InvalidTransition):
            self.store.update_status(SESSION_A, cid, new_status="Open", expected_revision=2)

        closed = self.store.update_status(SESSION_A, cid, new_status="Closed", expected_revision=2)
        self.assertEqual((closed["status"], closed["revision"]), ("Closed", 3))
        self.assertEqual(
            self.store.update_status(SESSION_A, cid, new_status="Closed", expected_revision=2),
            closed,
        )
        for target in ("Open", "Under review", "Closed"):
            with self.subTest(target=target):
                with self.assertRaises(InvalidTransition):
                    self.store.update_status(SESSION_A, cid, new_status=target, expected_revision=3)
        with self.assertRaises(CaseNotFound):
            self.store.update_status(
                SESSION_A, "JS-DEADBEEF", new_status="Under review", expected_revision=1
            )

    def test_cross_session_access_is_denied(self):
        case = self.create()
        cid = case["case_id"]
        self.assertIsNone(self.store.get_case(SESSION_B, cid))
        with self.assertRaises(CaseNotFound):
            self.store.update_status(SESSION_B, cid, new_status="Under review", expected_revision=1)
        self.assertEqual(self.store.get_case(SESSION_A, cid), case)

        other = self.create(
            SESSION_B,
            order_id=ORDER_B,
            message="Synthetic message for session B only.",
            evidence="Synthetic evidence for session B only.",
            snapshot_digest=DIGEST_2,
        )
        self.assertNotEqual(other["case_id"], cid)
        self.assertIsNone(self.store.get_case(SESSION_A, other["case_id"]))
        self.assertEqual(self.store.get_case(SESSION_B, other["case_id"]), other)
        self.assertEqual(self.store.get_case(SESSION_A, cid), case)
        reviewed = self.store.update_status(
            SESSION_B, other["case_id"], new_status="Under review", expected_revision=1
        )
        self.assertEqual(reviewed["revision"], 2)
        self.assertEqual(self.store.get_case(SESSION_A, cid), case)
        self.assertEqual(self.row_count(), 2)

    def test_input_validation_and_no_url_fields(self):
        self.assertEqual(self.row_count(), 0)
        for bad_session in (None, "", "not-a-uuid", 42, True, SESSION_A + "x"):
            with self.subTest(session=bad_session):
                with self.assertRaises(ValidationError):
                    self.create(session=bad_session)
        for bad_request in (None, "", "not-a-uuid", 7, REQUEST_1 + "0"):
            with self.subTest(request=bad_request):
                with self.assertRaises(ValidationError):
                    self.create(request_id=bad_request)
        for bad_order in (
            None,
            "",
            "R-90",
            "r-900",
            "R-900\n",
            "R-900; DROP TABLE cases",
            "R-" + "9" * 13,
        ):
            with self.subTest(order=bad_order):
                with self.assertRaises(ValidationError):
                    self.create(order_id=bad_order)
        for bad_digest in (None, "", "a" * 63, "g" * 64, DIGEST_1 + " ", 123):
            with self.subTest(digest=bad_digest):
                with self.assertRaises(ValidationError):
                    self.create(snapshot_digest=bad_digest)
        for bad_message in (
            "",
            "   ",
            "m" * 901,
            "bad\x00text",
            "see https://example.test",
            "run javascript:alert(1)",
            12,
        ):
            with self.subTest(message=bad_message):
                with self.assertRaises(ValidationError):
                    self.create(message=bad_message)
        for bad_evidence in (
            "",
            " \t\n ",
            "e" * 2001,
            "bad\x07text",
            "fetch http://example.test",
            None,
        ):
            with self.subTest(evidence=bad_evidence):
                with self.assertRaises(ValidationError):
                    self.create(evidence=bad_evidence)
        with self.assertRaises(TypeError):
            self.store.create_case(
                SESSION_A,
                request_id=REQUEST_1,
                order_id=ORDER_A,
                message=MESSAGE,
                evidence=EVIDENCE,
                snapshot_digest=DIGEST_1,
                evidence_url="https://example.test/evidence",
            )
        self.assertEqual(self.row_count(), 0)
        for bad_case_id in ("bad", "JS-123", "js-12345678", 123, None):
            with self.subTest(case_id=bad_case_id):
                with self.assertRaises(ValidationError):
                    self.store.get_case(SESSION_A, bad_case_id)

        boundary = self.create(
            order_id="R-123456789012",
            message="m" * 900,
            evidence="e" * 2000,
        )
        self.assertEqual(boundary["order_id"], "R-123456789012")
        self.assertEqual(len(boundary["message"]), 900)
        self.assertEqual(len(boundary["evidence"]), 2000)
        self.assertEqual(self.row_count(), 1)

    def test_concurrent_exact_creates_share_one_receipt(self):
        results = []
        errors = []
        barrier = threading.Barrier(4)

        def worker():
            try:
                barrier.wait(timeout=5)
                results.append(self.create())
            except BaseException as exc:
                errors.append(exc)

        threads = [threading.Thread(target=worker) for _ in range(4)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=15)
        self.assertEqual(errors, [])
        self.assertEqual(len(results), 4)
        for receipt in results:
            self.assertEqual(receipt, results[0])
        self.assertEqual(self.row_count(), 1)


if __name__ == "__main__":
    unittest.main()
