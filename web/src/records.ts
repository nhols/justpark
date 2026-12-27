import type { Booking, Dashboard } from "./types";

const HOUR = 3_600_000;

// One car. JustPark gives the same car a separate vehicle id per driver, so the plate is what identifies it.
export interface Car {
  registration: string;
  name: string;
  make: string;
  colour: string | null;
  autoPay: boolean;
  drivers: { id: number; name: string }[];
  bookings: number;
  cancelled: number;
  earnings: number;
  averageHours: number;
  longestHours: number;
  firstBooking: string | null;
  lastBooking: string | null;
}

export const stayHours = (booking: Booking) => (Date.parse(booking.end) - Date.parse(booking.start)) / HOUR;
export const noticeHours = (booking: Booking) => booking.createdAt ? (Date.parse(booking.start) - Date.parse(booking.createdAt)) / HOUR : null;

const sentenceCase = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();

export function firstBookingIds(bookings: Booking[]) {
  const firstByDriver = new Map<number, Booking>();
  bookings.filter((booking) => booking.status !== "cancelled").forEach((booking) => {
    const current = firstByDriver.get(booking.driverId);
    const startsEarlier = !current || new Date(booking.start).getTime() < new Date(current.start).getTime();
    const tiesEarlier = current !== undefined && booking.start === current.start && booking.id < current.id;
    if (startsEarlier || tiesEarlier) firstByDriver.set(booking.driverId, booking);
  });
  return new Set([...firstByDriver.values()].map((booking) => booking.id));
}

export function buildCars(data: Dashboard): Car[] {
  const vehicles = new Map(data.vehicles.map((vehicle) => [vehicle.id, vehicle]));
  const grouped = new Map<string, Booking[]>();
  data.bookings.forEach((booking) => {
    const group = grouped.get(booking.registration);
    if (group) group.push(booking);
    else grouped.set(booking.registration, [booking]);
  });
  return [...grouped].map(([registration, all]) => {
    const kept = all.filter((booking) => booking.status !== "cancelled").sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const stays = kept.map(stayHours);
    const latest = all.at(-1)!;
    const vehicle = vehicles.get(latest.vehicleId);
    const colour = vehicle?.colour ?? latest.vehicleColour;
    return {
      registration,
      name: latest.vehicle || "Unknown vehicle",
      make: vehicle?.make ? sentenceCase(vehicle.make) : "Unknown",
      colour: colour ? sentenceCase(colour) : null,
      autoPay: all.some((booking) => vehicles.get(booking.vehicleId)?.autoPay),
      drivers: [...new Map(all.map((booking) => [booking.driverId, booking.driverName]))].map(([id, name]) => ({ id, name })),
      bookings: kept.length,
      cancelled: all.length - kept.length,
      earnings: kept.reduce((sum, booking) => sum + booking.earnings, 0),
      averageHours: stays.length ? stays.reduce((sum, hours) => sum + hours, 0) / stays.length : 0,
      longestHours: Math.max(0, ...stays),
      firstBooking: kept[0]?.start ?? null,
      lastBooking: kept.at(-1)?.start ?? null,
    };
  });
}
