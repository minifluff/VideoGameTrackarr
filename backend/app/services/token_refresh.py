"""Per-provider locks serializing OAuth refresh-token rotation for GOG and Epic.

The race: the import job, the GOG download drainer, and the interactive installer
routes each build their own client from the same stored refresh token and persist
the rotation independently. Two overlapping calls both refresh; the second
presents an already-spent token and fails with an auth error telling the user to
reconnect. The fix is one lock per provider around "refresh then persist" — the
save inside the lock is the one that must win (see gog_service.locked_client /
epic_service.locked_client, which hold these locks for the whole authenticated
sequence, and the compare-and-swap persist in those modules).

Why threading.Lock, not asyncio.Lock: every refresh caller is async, but they run
on different event loops — the import/drainer jobs run on their own threads with
their own asyncio.run() loops (see job_registry.trigger_run), while interactive
calls run on the API server's loop. An asyncio.Lock binds to the loop that first
awaits it and raises when another loop touches it, so it cannot serialize these
callers; a threading.Lock serializes across threads and loops alike.

Why the poll loop instead of a blocking acquire: a task holding the lock is
typically awaiting an HTTP round trip, and a blocking acquire() by another task
on the same loop would stall the thread the holder needs to make progress
(deadlock). Non-blocking attempts with a short sleep keep the loop free, and
keep the wait cancellation-safe: no executor thread can acquire the lock after
the waiter is cancelled, so the lock can never be left held by nobody.

The locks are NOT reentrant — a refresh sequence must never nest inside another
one for the same provider. Every authenticated call for a provider goes through
that provider's locked_client in its service module, so there is exactly one
acquisition per sequence.
"""

import asyncio
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

# One lock per provider, so a GOG refresh never blocks an Epic one (and vice versa).
_GOG_REFRESH_LOCK = threading.Lock()
_EPIC_REFRESH_LOCK = threading.Lock()

# How long an acquirer waits between non-blocking attempts. Holds are short — one
# authenticated call plus its persist — so a 10 ms poll is negligible.
_REFRESH_LOCK_POLL_SECONDS = 0.01


@asynccontextmanager
async def gog_refresh_lock() -> AsyncIterator[None]:
    """Hold the GOG refresh lock for one refresh-then-persist sequence."""
    await _acquire(_GOG_REFRESH_LOCK)
    try:
        yield
    finally:
        _GOG_REFRESH_LOCK.release()


@asynccontextmanager
async def epic_refresh_lock() -> AsyncIterator[None]:
    """Hold the Epic refresh lock for one refresh-then-persist sequence."""
    await _acquire(_EPIC_REFRESH_LOCK)
    try:
        yield
    finally:
        _EPIC_REFRESH_LOCK.release()


async def _acquire(lock: threading.Lock) -> None:
    while not lock.acquire(blocking=False):
        await asyncio.sleep(_REFRESH_LOCK_POLL_SECONDS)
