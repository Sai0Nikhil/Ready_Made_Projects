from __future__ import annotations

from contextlib import contextmanager

from database import db_wrapper


@contextmanager
def mongo_transaction():
    """Yield a MongoDB session inside a transaction when MongoDB is active.

    The mock JSON store has no transaction support, so it yields None and
    repositories fall back to their lock-serialized behavior.
    """
    client = getattr(db_wrapper, "client", None)
    use_mock = getattr(db_wrapper, "use_mock", True)
    if client is not None and not use_mock:
        with client.start_session() as session:
            with session.start_transaction():
                yield session
    else:
        yield None
