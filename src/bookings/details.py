"""Look up details JustPark only returns for a single booking, such as when it was made.

The whole response is kept, including driver, access and payment details, so the
results must stay private.
"""

from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import Any

# What JustPark's own booking page asks for.
INCLUDE = (
    "barrier_tokens,listing.address,listing.payment_provider,listing.photos,listing.owner,"
    "listing.season_ticket_link,evses,vehicle,listing,review,driver,driver_price,awin,"
    "point_of_contact,booking_flags,payment_source,event,seasonpass_events"
)

# Returns the HTTP status and, when it is 200, the parsed body.
Fetch = Callable[[int], Awaitable[tuple[int, Any]]]


class LookupStopped(Exception):
    """JustPark refused or failed a request, so no more should be sent."""


def pending(booking_ids: list[int], ledger: dict[str, Any]) -> list[int]:
    """Bookings not looked up yet, newest first."""
    return sorted(
        (id_ for id_ in set(booking_ids) if str(id_) not in ledger), reverse=True
    )


def stale(statuses: dict[int, str], stored: dict[int, str | None]) -> list[int]:
    """Bookings with no stored details, or cancelled since they were stored, newest first."""
    return sorted(
        (
            id_
            for id_, status in statuses.items()
            if id_ not in stored
            or (status == "cancelled" and stored[id_] != "cancelled")
        ),
        reverse=True,
    )


def choose(ids: list[int], limit: int | None = None, spread: bool = False) -> list[int]:
    """Take up to limit ids: the first ones, or a sample from the whole range."""
    limit = len(ids) if limit is None else max(0, limit)
    if not spread or len(ids) <= limit or limit < 2:
        return ids[:limit]
    return [ids[round(i * (len(ids) - 1) / (limit - 1))] for i in range(limit)]


def check(body: Any, booking_id: int) -> dict[str, Any]:
    data = body.get("data", body) if isinstance(body, dict) else None
    if not isinstance(data, dict) or data.get("id") != booking_id:
        raise LookupStopped("response was not the requested booking")
    if not data.get("created_at"):
        raise LookupStopped("response had no created_at")
    return data


async def look_up(
    ids: list[int],
    ledger: dict[str, Any],
    fetch: Fetch,
    save: Callable[[dict[str, Any]], None],
    wait: Callable[[], Awaitable[None]],
) -> int:
    """Look up each id once, saving after every answer. Returns how many were found.

    Anything other than an answer or a missing booking stops the run; nothing is retried.
    """
    found = 0
    for index, id_ in enumerate(ids):
        if index:
            await wait()
        status, body = await fetch(id_)
        checked = {"checked_at": datetime.now(timezone.utc).isoformat()}
        if status == 200:
            ledger[str(id_)] = checked | {"booking": check(body, id_)}
            found += 1
        elif status in (404, 410):
            ledger[str(id_)] = {"unavailable": True} | checked
        else:
            raise LookupStopped(f"HTTP {status}")
        save(ledger)
    return found
