# /// script
# requires-python = ">=3.10"
# dependencies = [
#     "playwright",
#     "boto3",
#     "pynacl",
# ]
# ///

import asyncio
import json
import os
import random
import re
import sys
from datetime import datetime
from pathlib import Path

import boto3
from playwright.async_api import Error as PlaywrightError
from playwright.async_api import async_playwright

import jp_session
from botocore.exceptions import BotoCoreError, ClientError

from src.bookings.details import INCLUDE as DETAIL_INCLUDE
from src.bookings.details import LookupStopped, look_up, stale

BASE = "https://www.justpark.com"
API = f"{BASE}/api/v5/bookings/received"

# Required: saved storage_state (local path or sealed s3:// object) and jp-api-key
STATE_URI = os.getenv("JP_SESSION_STATE", "session_state.json")
JP_API_KEY = os.getenv("JP_API_KEY")

PER_PAGE = int(os.getenv("JP_PER_PAGE", "150"))
MAX_PAGES = int(os.getenv("JP_MAX_PAGES", "100"))
INCLUDE = os.getenv("JP_INCLUDE", "driver_price,vehicle,driver,space_owner_earnings")


DETAILS_PREFIX = "booking_details/"
MAX_DETAILS = 20


async def store_details(ctx, headers, items):
    """Save the full details of new and newly cancelled bookings, one S3 object each.

    A problem here is reported but never stops the main fetch; the next run tries again.
    """
    s3 = boto3.client("s3")
    bucket = os.getenv("JP_S3_BUCKET")

    async def fetch(booking_id):
        resp = await ctx.request.get(
            f"{BASE}/api/v5/bookings/{booking_id}",
            headers=headers,
            params={"include": DETAIL_INCLUDE},
            max_redirects=0,
        )
        return resp.status, await resp.json() if resp.status == 200 else None

    def save(ledger):
        booking_id = next(reversed(ledger))
        s3.put_object(
            Bucket=bucket,
            Key=f"{DETAILS_PREFIX}{booking_id}.json",
            Body=json.dumps(ledger[booking_id], indent=2),
            ContentType="application/json",
        )

    async def wait():
        await asyncio.sleep(random.uniform(3, 5))

    try:
        statuses = {item["id"]: item["status"] for item in items}
        stored = {}
        for page in s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=DETAILS_PREFIX):
            for entry in page.get("Contents", []):
                stored[int(Path(entry["Key"]).stem)] = None
        for booking_id in stored:
            if statuses.get(booking_id) == "cancelled":
                body = s3.get_object(Bucket=bucket, Key=f"{DETAILS_PREFIX}{booking_id}.json")["Body"].read()
                stored[booking_id] = json.loads(body).get("booking", {}).get("status")
        due = stale(statuses, stored)
        found = await look_up(due[:MAX_DETAILS], {}, fetch, save, wait)
        print(f"Saved details for {found} of {len(due)} new or cancelled bookings.")
    except (LookupStopped, PlaywrightError, ClientError, BotoCoreError, ValueError) as error:
        print(f"::warning::Booking details not updated: {type(error).__name__}")


def write_s3_data(data):
    s3 = boto3.client("s3")
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    s3.put_object(Bucket=os.getenv("JP_S3_BUCKET"), Key=os.getenv("JP_S3_KEY", "bookings.json"), Body=data)
    s3.put_object(Bucket=os.getenv("JP_S3_BUCKET"), Key=f"bookings_{timestamp}.json", Body=data)


async def main():
    if not STATE_URI.startswith("s3://") and not Path(STATE_URI).exists():
        print(f"ERROR: session state not found at {STATE_URI}", file=sys.stderr)
        sys.exit(2)
    if not JP_API_KEY:
        print("ERROR: set JP_API_KEY (value from request header)", file=sys.stderr)
        sys.exit(2)

    state = jp_session.load(STATE_URI)

    async with async_playwright() as p:
        # Create a context that loads the saved cookies/localStorage
        browser = await p.chromium.launch(headless=True, channel=os.getenv("JP_BROWSER_CHANNEL"))
        ctx = await browser.new_context(storage_state=state)
        await jp_session.renew_if_needed(ctx, STATE_URI, state)

        all_items = []
        page_no = 1
        headers = {
            "accept": "application/json, text/plain, */*",
            "jp-api-key": JP_API_KEY,
            "x-jp-device": "",
            "x-jp-partner": "",
        }

        while page_no <= MAX_PAGES:
            params = {
                "include": INCLUDE,
                "page": str(page_no),
                "per_page": str(PER_PAGE),
            }
            resp = await ctx.request.get(API, headers=headers, params=params)
            if not resp.ok:
                body = await resp.text()
                raise RuntimeError(f"HTTP {resp.status} on page {page_no}: {body[:300]}")

            data = await resp.json()
            # common shapes
            if isinstance(data, list):
                items = data
            elif isinstance(data, dict):
                for k in ("data", "results", "bookings", "items"):
                    if isinstance(data.get(k), list):
                        items = data[k]
                        break
                else:
                    items = []
            else:
                items = []

            all_items.extend(items)

            link = resp.headers.get("link", "")
            has_next = bool(re.search(r'rel="?next"?', link, re.I)) or (len(items) == PER_PAGE)
            if not has_next:
                break

            page_no += 1
            await asyncio.sleep(0.25)

        payload = {
            "fetchedAt": datetime.utcnow().isoformat() + "Z",
            "total": len(all_items),
            "items": all_items,
        }
        data = json.dumps(payload, indent=2)
        write_s3_data(data)
        await store_details(ctx, headers, all_items)

        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
