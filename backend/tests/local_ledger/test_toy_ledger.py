"""AO034: local stock bookkeeping behavior, with synthetic data only."""

import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from tests.local_ledger.toy_ledger import ConflictingNote, Interrupted, InventoryNote, Ledger


class ToyLedgerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.source_path = Path(self.folder.name) / "source.sqlite"
        self.destination_path = Path(self.folder.name) / "destination.sqlite"
        self.source = Ledger(self.source_path)
        self.destination = Ledger(self.destination_path)
        self.note = InventoryNote("toy-1", 3)

    def test_commit_persists_stock_and_note_together(self) -> None:
        self.source.add(self.note)
        self.assertEqual(self.source.quantity(), 3)
        self.assertEqual(self.source.pending(), [self.note])

    def test_interruption_rolls_back_stock_and_note_after_reopen(self) -> None:
        with self.assertRaises(Interrupted):
            self.source.add(self.note, interrupt=True)
        reopened = Ledger(self.source_path)
        self.assertEqual(reopened.quantity(), 0)
        self.assertEqual(reopened.pending(), [])

    def test_independent_local_reader_sees_only_committed_note(self) -> None:
        with closing(self.source.connection()) as writer:
            writer.execute("UPDATE stock SET quantity = 3")
            writer.execute("INSERT INTO notes VALUES (?, ?, 0)", ("toy-1", 3))
            self.assertEqual(self.source.quantity(), 0)
            self.assertEqual(self.source.pending(), [])
            writer.commit()
        self.assertEqual(self.source.quantity(), 3)
        self.assertEqual(self.source.pending(), [self.note])

    def test_interruption_before_recording_allows_same_note_again(self) -> None:
        self.source.add(self.note)
        first_read = self.source.pending()
        self.destination.apply(first_read[0])
        reopened = Ledger(self.source_path)
        second_read = reopened.pending()
        self.assertEqual(first_read, second_read)
        self.assertEqual(second_read, [self.note])
        self.destination.apply(second_read[0])
        self.assertEqual(self.destination.quantity(), 3)
        reopened.record(self.note)
        self.assertEqual(reopened.pending(), [])

    def test_repeated_note_changes_stock_once(self) -> None:
        self.destination.apply(self.note)
        self.destination.apply(self.note)
        self.assertEqual(self.destination.quantity(), 3)

    def test_interruption_before_receipt_commit_rolls_back_and_allows_new_attempt(self) -> None:
        with self.assertRaises(Interrupted):
            self.destination.apply(self.note, interrupt=True)
        reopened = Ledger(self.destination_path)
        self.assertEqual(reopened.quantity(), 0)
        reopened.apply(self.note)
        self.assertEqual(reopened.quantity(), 3)

    def test_committed_receipt_survives_reopen(self) -> None:
        self.destination.apply(self.note)
        reopened = Ledger(self.destination_path)
        reopened.apply(self.note)
        self.assertEqual(reopened.quantity(), 3)

    def test_reused_identifier_with_different_quantity_is_rejected(self) -> None:
        self.destination.apply(self.note)
        with self.assertRaises(ConflictingNote):
            self.destination.apply(InventoryNote(self.note.note_id, 5))
        self.assertEqual(self.destination.quantity(), 3)
