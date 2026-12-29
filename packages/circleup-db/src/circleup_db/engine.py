"""Async engine and session factory for a domain service."""
from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from .config import DatabaseSettings


def create_engine(settings: DatabaseSettings) -> AsyncEngine:
    """Create the service's engine.

    The pool stops at 7 connections: the app role may open 8, which leaves one
    for diagnostics. Statements are capped so a stuck query cannot outlive the
    RPC that started it by long.
    """
    return create_async_engine(
        settings.url,
        pool_size=5,
        max_overflow=2,
        pool_timeout=3,
        pool_pre_ping=True,
        connect_args={"options": "-c statement_timeout=10000 -c idle_in_transaction_session_timeout=30000"},
    )


def session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """Sessions for ``async with sessions.begin() as session:`` transactions."""
    return async_sessionmaker(engine, expire_on_commit=False)
