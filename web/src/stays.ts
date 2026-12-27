import type { Booking } from "./types";

export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const stays = [
  { label: "Under 6h", from: 0, to: 6 },
  { label: "6–12h", from: 6, to: 12 },
  { label: "12–24h", from: 12, to: 24 },
  { label: "1–3 days", from: 24, to: 72 },
  { label: "3+ days", from: 72, to: Infinity },
];
export const inStay = (hours: number, stay: { from: number; to: number }) => hours >= stay.from && hours < stay.to;
export const startDay = (booking: Booking) => (new Date(`${booking.start.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7;
