import copy
import unittest

from src.bookings.details import LookupStopped, choose, look_up, pending, stale


def body(id_, **extra):
    return {"data": {"id": id_, "created_at": "2026-11-29 15:35:53", **extra}}


class BookingDetailsTests(unittest.IsolatedAsyncioTestCase):
    async def run_lookup(self, ids, replies):
        ledger, calls, saves, waits, error = {}, [], [], [], None

        async def fetch(id_):
            calls.append(id_)
            return replies[id_]

        async def wait():
            waits.append(1)

        try:
            await look_up(ids, ledger, fetch, lambda x: saves.append(copy.deepcopy(x)), wait)
        except LookupStopped as reason:
            error = reason
        return ledger, calls, saves, waits, error

    async def test_keeps_the_whole_response(self):
        reply = body(1, is_extension=False, security_code="1234", payment_source={})
        ledger, *_ = await self.run_lookup([1], {1: (200, reply)})
        self.assertEqual(ledger["1"]["booking"], reply["data"])
        self.assertIn("checked_at", ledger["1"])

    async def test_missing_booking_is_recorded_and_the_run_continues(self):
        ledger, calls, saves, waits, error = await self.run_lookup(
            [2, 1], {2: (404, None), 1: (200, body(1))}
        )
        self.assertIsNone(error)
        self.assertEqual((calls, len(saves), len(waits)), ([2, 1], 2, 1))
        self.assertTrue(ledger["2"]["unavailable"])

    async def test_refusals_stop_the_run_without_retrying(self):
        for status in (302, 401, 403, 429, 500):
            with self.subTest(status=status):
                ledger, calls, saves, _, error = await self.run_lookup(
                    [3, 2, 1], {3: (200, body(3)), 2: (status, None)}
                )
                self.assertIsNotNone(error)
                self.assertEqual((calls, list(ledger), len(saves)), ([3, 2], ["3"], 1))

    async def test_unexpected_response_stops_the_run(self):
        for reply in (body(99), {"data": {"id": 1}}, []):
            _, _, saves, _, error = await self.run_lookup([1], {1: (200, reply)})
            self.assertIsNotNone(error)
            self.assertEqual(saves, [])

    def test_stale_finds_new_and_newly_cancelled_bookings(self):
        statuses = {1: "past", 2: "cancelled", 3: "cancelled", 4: "upcoming"}
        self.assertEqual(stale(statuses, {1: None, 2: "cancelled", 3: "past"}), [4, 3])

    def test_choosing_bookings(self):
        self.assertEqual(pending([1, 3, 2, 3], {"2": {}}), [3, 1])
        ids = list(range(100, 0, -1))
        self.assertEqual(choose(ids, 3), [100, 99, 98])
        self.assertEqual(choose(ids), ids)
        sample = choose(ids, 5, spread=True)
        self.assertEqual((len(set(sample)), sample[0], sample[-1]), (5, 100, 1))


if __name__ == "__main__":
    unittest.main()
