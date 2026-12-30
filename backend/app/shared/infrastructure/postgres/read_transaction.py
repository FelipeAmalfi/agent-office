"""Shared read-only transaction and sanitized database failure."""

from os import environ
from typing import Any, LiteralString

import psycopg
from psycopg.rows import tuple_row

from app.shared.infrastructure.postgres.config import has_ambient_pg


class PersistenceUnavailable(Exception):
    """Sanitized database failure, without connection or row details."""

    def __init__(self) -> None:
        super().__init__("Persistence unavailable")


def fetch_read_only(
    conninfo: str, query: LiteralString, args: tuple[object, ...]
) -> tuple[Any, ...] | None:
    if has_ambient_pg(environ):
        raise PersistenceUnavailable()
    try:
        with (
            psycopg.connect(
                conninfo,
                autocommit=True,
                row_factory=tuple_row,
                connect_timeout=3,
                options=(
                    "-c statement_timeout=3000 -c lock_timeout=1500 -c search_path=pg_catalog"
                ),
            ) as connection,
            connection.transaction(),
        ):
            connection.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ ONLY")
            return connection.execute(query, args).fetchone()
    except psycopg.Error:
        pass
    raise PersistenceUnavailable() from None
