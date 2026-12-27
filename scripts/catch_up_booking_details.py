# /// script
# requires-python = ">=3.12"
# dependencies = [
#     "playwright",
#     "boto3",
#     "botocore[crt]",
# ]
# ///
"""Save JustPark's full details for existing bookings, such as when they were made, from your own computer.

    PYTHONPATH=. uv run scripts/catch_up_booking_details.py s3://<bucket>/bookings.json --limit 5 --spread

Opens Chrome so you can log in to JustPark, then carries on by itself. The login is
kept in session_state_local.json, separate from the one CI uses, because sharing a
login would sign CI out. Results go to downloads/booking_details.json, which holds
personal details and is ignored by Git. Run it again to continue: bookings already looked up are skipped.
"""

import argparse
import asyncio
import json
import random
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import boto3
from playwright.async_api import async_playwright

from src.bookings.details import INCLUDE, LookupStopped, choose, look_up, pending

BASE = "https://www.justpark.com"
DASHBOARD = f"{BASE}/dashboard/bookings/received"
API = f"{BASE}/api/v5/bookings"
ROOT = Path(__file__).resolve().parent.parent
SESSION = ROOT / "session_state_local.json"
LEDGER = ROOT / "downloads" / "booking_details.json"
LOGIN_TIMEOUT = 10 * 60


def read_bookings(uri):
    if uri.startswith("s3://"):
        parsed = urlparse(uri)
        body = boto3.client("s3").get_object(Bucket=parsed.netloc, Key=parsed.path.lstrip("/"))["Body"].read()
    else:
        body = Path(uri).read_bytes()
    return json.loads(body)["items"]


def write_private(path, value):
    path.parent.mkdir(exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.touch(mode=0o600)
    tmp.write_text(json.dumps(value, indent=2, sort_keys=True))
    tmp.replace(path)


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("bookings", help="raw bookings JSON, local or s3://")
    parser.add_argument("--limit", type=int, help="how many to look up (default: all)")
    parser.add_argument("--spread", action="store_true", help="sample old and new bookings")
    parser.add_argument("--delay", type=float, default=5, help="seconds between requests")
    args = parser.parse_args()

    ledger = json.loads(LEDGER.read_text()) if LEDGER.exists() else {}
    waiting = pending([item["id"] for item in read_bookings(args.bookings)], ledger)
    ids = choose(waiting, args.limit, args.spread)
    print(f"{len(waiting)} bookings need details; looking up {len(ids)}.", flush=True)
    if not ids:
        return

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=False, channel="chrome")
        ctx = await browser.new_context(
            no_viewport=True, storage_state=str(SESSION) if SESSION.exists() else None
        )
        page = await ctx.new_page()
        print("If Chrome asks, log in to JustPark. Lookups start once your bookings load.", flush=True)

        # Any API request the page makes carries the headers the API expects.
        sent = {}

        def remember(request):
            if request.url.startswith(f"{BASE}/api/") and "jp-api-key" in request.headers:
                sent.update(request.headers)

        page.on("request", remember)
        await page.goto(DASHBOARD, wait_until="domcontentloaded")
        deadline = time.monotonic() + LOGIN_TIMEOUT
        while True:
            signed_in = any(c["name"] == "jp_access" for c in await ctx.cookies(BASE))
            on_login = urlparse(page.url).path.startswith("/auth")
            if signed_in and not on_login and sent:
                break
            if time.monotonic() > deadline:
                await browser.close()
                sys.exit("Timed out waiting for the login.")
            await page.wait_for_timeout(500)
        write_private(SESSION, await ctx.storage_state())
        headers = {name: sent[name] for name in ("accept", "jp-api-key", "x-jp-device", "x-jp-partner") if name in sent}
        print("Logged in, starting lookups.", flush=True)

        async def fetch(booking_id):
            resp = await ctx.request.get(
                f"{API}/{booking_id}", headers=headers, params={"include": INCLUDE}, max_redirects=0
            )
            return resp.status, await resp.json() if resp.status == 200 else None

        async def wait():
            await asyncio.sleep(args.delay + random.uniform(0, args.delay / 2))

        before = len(ledger)
        try:
            await wait()
            found = await look_up(ids, ledger, fetch, lambda value: write_private(LEDGER, value), wait)
        except LookupStopped as reason:
            sys.exit(f"Stopped early: {reason}. Saved {len(ledger) - before}.")
        finally:
            write_private(SESSION, await ctx.storage_state())
            await browser.close()
    print(f"Found {found}, unavailable {len(ids) - found}. {len(waiting) - len(ids)} left.")


if __name__ == "__main__":
    asyncio.run(main())
