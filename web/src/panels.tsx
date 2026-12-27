import { createContext, useCallback, useContext, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarCheck, CalendarDays, CarFront, Check, ChevronRight, Clock3, Copy, Mail, Phone, UserRound } from "lucide-react";
import { Drawer, Metric } from "./components";
import { chartDate, dateTime, duration, money, noticeGiven, shortDate, tooltip } from "./format";
import { buildCars, stayHours, type Car } from "./records";
import type { Booking, Dashboard, Driver } from "./types";

export type Target = { kind: "booking"; id: number } | { kind: "driver"; id: number } | { kind: "vehicle"; registration: string };

const PanelContext = createContext<{ open: (target: Target) => void; cars: Map<string, Car> }>({ open: () => {}, cars: new Map() });
export const usePanels = () => useContext(PanelContext);

// Holds the side panels for the whole app, so any page can open one and panels can lead to each other.
export function Panels({ data, children }: { data: Dashboard; children: ReactNode }) {
  const [trail, setTrail] = useState<Target[]>([]);
  const cars = useMemo(() => new Map(buildCars(data).map((car) => [car.registration, car])), [data]);
  const open = useCallback((target: Target) => setTrail((current) => [...current, target]), []);
  const context = useMemo(() => ({ open, cars }), [open, cars]);
  const target = trail.at(-1);
  const close = () => setTrail([]);
  const back = trail.length > 1 ? () => setTrail((current) => current.slice(0, -1)) : undefined;
  return <PanelContext.Provider value={context}>
    {children}
    {target && <PanelFor target={target} data={data} close={close} back={back} position={trail.length} />}
  </PanelContext.Provider>;
}

function PanelFor({ target, data, close, back, position }: { target: Target; data: Dashboard; close: () => void; back?: () => void; position: number }) {
  const { cars } = usePanels();
  let kind = "Booking";
  let title = "Not found";
  let content: ReactNode = <p className="drawer-missing">This record is no longer in the data.</p>;
  if (target.kind === "booking") {
    const booking = data.bookings.find((item) => item.id === target.id);
    if (booking) [title, content] = [booking.registration, <BookingPanel booking={booking} />];
  } else if (target.kind === "driver") {
    kind = "Driver";
    const driver = data.drivers.find((item) => item.id === target.id);
    if (driver) [title, content] = [driver.name, <DriverPanel driver={driver} bookings={data.bookings.filter((item) => item.driverId === driver.id)} />];
  } else {
    kind = "Vehicle";
    const car = cars.get(target.registration);
    if (car) [title, content] = [car.registration, <VehiclePanel car={car} bookings={data.bookings.filter((item) => item.registration === car.registration)} />];
  }
  return <Drawer kind={kind} title={title} close={close} back={back} contentKey={position}>{content}</Drawer>;
}

// Links sit inside clickable table rows, so they must not trigger the row as well.
function useLink(target: Target) {
  const { open } = usePanels();
  return (event: MouseEvent) => { event.stopPropagation(); open(target); };
}

export function DriverLink({ id, children }: { id: number; children: ReactNode }) {
  return <button type="button" className="link" onClick={useLink({ kind: "driver", id })}>{children}</button>;
}

export function PlateLink({ registration }: { registration: string }) {
  const { cars } = usePanels();
  // Camera readings often have a space in the plate; JustPark's never do.
  const known = registration.replace(/\s/g, "").toUpperCase();
  const onClick = useLink({ kind: "vehicle", registration: known });
  return cars.has(known)
    ? <button type="button" className="registration" aria-label={`Vehicle ${registration}`} onClick={onClick}>{registration}</button>
    : <span className="registration">{registration}</span>;
}

export function BookingLink({ id, children }: { id: number; children: ReactNode }) {
  return <button type="button" className="link" onClick={useLink({ kind: "booking", id })}>{children}</button>;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => navigator.clipboard.writeText(value).then(() => setCopied(true), () => {});
  return <button type="button" className={copied ? "copy copied" : "copy"} onClick={copy} aria-label={copied ? `Copied ${label}` : `Copy ${label}`} title={copied ? "Copied" : `Copy ${label}`}>{copied ? <Check size={14} /> : <Copy size={14} />}</button>;
}

function Email({ value }: { value: string }) {
  return <span className="copyable"><a href={`mailto:${value}`}>{value}</a><CopyButton value={value} label="email" /></span>;
}

function PhoneNumber({ value, missing }: { value: string | null; missing: string }) {
  return value ? <span className="copyable">{value}<CopyButton value={value} label="phone number" /></span> : <span>{missing}</span>;
}

const cancelledBy: Record<string, string> = { driver: "Driver", admin: "JustPark" };

function BookingPanel({ booking }: { booking: Booking }) {
  const cancelled = booking.status === "cancelled";
  return <>
    <div className="drawer-hero">{cancelled && <span className="status cancelled">Cancelled</span>}<strong>{money(booking.earnings)}</strong><small>your earnings</small></div>
    {cancelled && <div className="cancellation">
      <strong>{booking.cancelledBy ? `Cancelled by ${cancelledBy[booking.cancelledBy] ?? booking.cancelledBy}` : "Cancelled"}</strong>
      <span>{booking.cancellationReason || "No reason given"}</span>
    </div>}
    <dl className="details">
      <div><dt><CalendarCheck size={16} /> Booked on</dt><dd>{booking.createdAt ? <>{dateTime(booking.createdAt)}<small>{noticeGiven(booking.createdAt, booking.start)}</small></> : "—"}</dd></div>
      <div><dt><CalendarDays size={16} /> Starts</dt><dd>{dateTime(booking.start)}</dd></div>
      <div><dt><Clock3 size={16} /> Ends</dt><dd>{dateTime(booking.end)}</dd></div>
      <div><dt><UserRound size={16} /> Driver</dt><dd><DriverLink id={booking.driverId}>{booking.driverName}</DriverLink></dd></div>
      <div><dt><CarFront size={16} /> Vehicle</dt><dd><PlateLink registration={booking.registration} /><small>{booking.vehicle} · {booking.vehicleColour || "colour unknown"}</small></dd></div>
      <div><dt><Mail size={16} /> Email</dt><dd><Email value={booking.driverEmail} /></dd></div>
      <div><dt><Phone size={16} /> Phone</dt><dd><PhoneNumber value={booking.driverPhone} missing="—" /></dd></div>
      <div><dt>Driver paid</dt><dd>{money(booking.paid)}</dd></div>
    </dl>
  </>;
}

function DriverPanel({ driver, bookings }: { driver: Driver; bookings: Booking[] }) {
  return <>
    <div className="profile"><div className="avatar">{driver.name.slice(0, 1)}</div><div><Email value={driver.email} /><PhoneNumber value={driver.phone} missing="No phone number" /></div></div>
    <Totals of={driver} />
    <History bookings={bookings} />
    <dl className="details">
      <div><dt>{driver.vehicles.length === 1 ? "Vehicle" : "Vehicles"}</dt><dd className="plates">{driver.vehicles.map((plate) => <PlateLink registration={plate} key={plate} />)}</dd></div>
      <div><dt>First booking</dt><dd>{driver.firstBooking ? shortDate(driver.firstBooking) : "—"}</dd></div>
      <div><dt>Latest booking</dt><dd>{driver.lastBooking ? shortDate(driver.lastBooking) : "—"}</dd></div>
      <div><dt>Registered</dt><dd>{shortDate(driver.registeredAt)}</dd></div>
    </dl>
    <BookingList bookings={bookings} note={driver.vehicles.length > 1 ? (booking) => booking.registration : undefined} />
  </>;
}

function VehiclePanel({ car, bookings }: { car: Car; bookings: Booking[] }) {
  return <>
    <div className="profile"><div className="avatar"><CarFront size={25} /></div><div><strong>{car.name}</strong><span>{car.colour || "Colour unknown"}</span></div></div>
    <Totals of={car} />
    <History bookings={bookings} />
    <dl className="details">
      <div><dt>{car.drivers.length === 1 ? "Driver" : "Drivers"}</dt><dd className="plates">{car.drivers.map((driver) => <DriverLink id={driver.id} key={driver.id}>{driver.name}</DriverLink>)}</dd></div>
      <div><dt>First booking</dt><dd>{car.firstBooking ? shortDate(car.firstBooking) : "—"}</dd></div>
      <div><dt>Latest booking</dt><dd>{car.lastBooking ? shortDate(car.lastBooking) : "—"}</dd></div>
      <div><dt>Auto pay</dt><dd>{car.autoPay ? "Yes" : "No"}</dd></div>
    </dl>
    <BookingList bookings={bookings} note={car.drivers.length > 1 ? (booking) => booking.driverName : undefined} />
  </>;
}

function Totals({ of: record }: { of: Pick<Driver, "earnings" | "bookings" | "longestHours" | "averageHours"> }) {
  return <div className="mini-metrics"><Metric label="Earnings" value={money(record.earnings)} /><Metric label="Bookings" value={record.bookings} /><Metric label="Longest stay" value={duration(record.longestHours)} /><Metric label="Average stay" value={duration(record.averageHours)} /></div>;
}

const SHORT_LIST = 5;

function BookingList({ bookings, note }: { bookings: Booking[]; note?: (booking: Booking) => string }) {
  const { open } = usePanels();
  const [all, setAll] = useState(false);
  const newest = [...bookings].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  return <section className="booking-list"><h3>Bookings</h3>
    {(all ? newest : newest.slice(0, SHORT_LIST)).map((booking) => <button type="button" key={booking.id} onClick={() => open({ kind: "booking", id: booking.id })}>
      <span>{shortDate(booking.start)}<small>{[duration(stayHours(booking)), note?.(booking)].filter(Boolean).join(" · ")}</small></span>
      {booking.status === "cancelled" ? <span className="status cancelled">Cancelled</span> : <strong>{money(booking.earnings)}</strong>}
      <ChevronRight size={16} />
    </button>)}
    {!all && newest.length > SHORT_LIST && <button type="button" className="show-all" onClick={() => setAll(true)}>Show all {newest.length}</button>}
  </section>;
}

function History({ bookings }: { bookings: Booking[] }) {
  const months = new Map<string, number>();
  bookings.filter((booking) => booking.status !== "cancelled").forEach((booking) => {
    const date = `${booking.start.slice(0, 7)}-01`;
    months.set(date, (months.get(date) || 0) + 1);
  });
  const history = [...months].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, bookings: count }));
  return <section className="driver-history"><h3>Bookings over time</h3>{history.length ? <ResponsiveContainer width="100%" height={170}>
    <BarChart data={history} margin={{ top: 12, right: 4, bottom: 0, left: 0 }}>
      <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="date" tickFormatter={(v) => chartDate(v, true)} axisLine={false} tickLine={false} minTickGap={28} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} width={24} />
      <Tooltip formatter={(value) => [Number(value), "Bookings"]} labelFormatter={(v) => chartDate(String(v), true)} contentStyle={tooltip} /><Bar dataKey="bookings" fill="var(--brass)" radius={[5, 5, 2, 2]} maxBarSize={28} />
    </BarChart>
  </ResponsiveContainer> : <p>No completed bookings.</p>}</section>;
}
