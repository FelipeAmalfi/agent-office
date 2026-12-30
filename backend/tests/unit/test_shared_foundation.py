"""AO021 characterization of shared infrastructure before moving its implementation."""

from unittest.mock import MagicMock, patch

import psycopg
import pytest
from psycopg.rows import tuple_row

from app.shared.infrastructure.postgres.read_transaction import (
    PersistenceUnavailable,
    fetch_read_only,
)


def test_read_transaction_preserves_one_query_and_resource_lifetime() -> None:
    # Given a successful driver, then the exact old read-only options and cleanup hold.
    with patch("psycopg.connect") as connect:
        connection = connect.return_value.__enter__.return_value
        transaction = connection.transaction.return_value
        cursor = MagicMock()
        cursor.fetchone.return_value = ("synthetic",)
        connection.execute.side_effect = [MagicMock(), cursor]
        assert fetch_read_only("synthetic", "SELECT %s", ("synthetic",)) == ("synthetic",)
        connect.assert_called_once_with(
            "synthetic",
            autocommit=True,
            row_factory=tuple_row,
            connect_timeout=3,
            options="-c statement_timeout=3000 -c lock_timeout=1500 -c search_path=pg_catalog",
        )
        assert connection.execute.call_args_list[0].args == (
            "SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ ONLY",
        )
        assert connection.execute.call_args_list[1].args == ("SELECT %s", ("synthetic",))
        assert connection.execute.call_count == 2
        transaction.__exit__.assert_called_once_with(None, None, None)
        connect.return_value.__exit__.assert_called_once_with(None, None, None)


def test_read_transaction_driver_error_closes_and_sanitizes() -> None:
    with patch("psycopg.connect") as connect:
        connection = connect.return_value.__enter__.return_value
        transaction = connection.transaction.return_value
        connection.execute.side_effect = [MagicMock(), psycopg.Error("synthetic private detail")]
        with pytest.raises(PersistenceUnavailable, match="^Persistence unavailable$") as caught:
            fetch_read_only("synthetic", "SELECT %s", ("synthetic",))
        assert caught.value.__cause__ is None and caught.value.__context__ is None
        assert transaction.__exit__.call_args.args[0] is psycopg.Error
        assert connect.return_value.__exit__.call_args.args[0] is psycopg.Error
