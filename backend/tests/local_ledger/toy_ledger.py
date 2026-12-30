"""A disposable example of local transactional bookkeeping."""

import sqlite3
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class InventoryNote:
    note_id: str
    quantity: int


class Interrupted(Exception):
    """A deliberate local test interruption."""


class ConflictingNote(Exception):
    """A note identifier was reused for a different quantity."""


class Ledger:
    def __init__(self, path: Path) -> None:
        self.path = path
        with closing(self.connection()) as db, db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS stock (quantity INTEGER NOT NULL);
                INSERT INTO stock SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM stock);
                CREATE TABLE IF NOT EXISTS notes (
                    note_id TEXT PRIMARY KEY, quantity INTEGER NOT NULL, recorded INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS receipts (
                    note_id TEXT PRIMARY KEY, quantity INTEGER NOT NULL
                );
                """)

    def connection(self) -> sqlite3.Connection:
        return sqlite3.connect(self.path)

    def quantity(self) -> int:
        with closing(self.connection()) as db:
            row = db.execute("SELECT quantity FROM stock").fetchone()
            return int(row[0])

    def add(self, note: InventoryNote, *, interrupt: bool = False) -> None:
        with closing(self.connection()) as db, db:
            db.execute("UPDATE stock SET quantity = quantity + ?", (note.quantity,))
            db.execute("INSERT INTO notes VALUES (?, ?, 0)", (note.note_id, note.quantity))
            if interrupt:
                raise Interrupted

    def pending(self) -> list[InventoryNote]:
        with closing(self.connection()) as db:
            rows = db.execute(
                "SELECT note_id, quantity FROM notes WHERE recorded = 0 ORDER BY note_id"
            )
            return [InventoryNote(row[0], row[1]) for row in rows]

    def record(self, note: InventoryNote) -> None:
        with closing(self.connection()) as db, db:
            db.execute(
                "UPDATE notes SET recorded = 1 WHERE note_id = ? AND quantity = ?",
                (note.note_id, note.quantity),
            )

    def apply(self, note: InventoryNote, *, interrupt: bool = False) -> None:
        with closing(self.connection()) as db, db:
            inserted = db.execute(
                "INSERT INTO receipts VALUES (?, ?) ON CONFLICT(note_id) DO NOTHING",
                (note.note_id, note.quantity),
            )
            if inserted.rowcount == 0:
                existing = db.execute(
                    "SELECT quantity FROM receipts WHERE note_id = ?", (note.note_id,)
                ).fetchone()
                if existing is None or existing[0] != note.quantity:
                    raise ConflictingNote
                return
            db.execute("UPDATE stock SET quantity = quantity + ?", (note.quantity,))
            if interrupt:
                raise Interrupted
