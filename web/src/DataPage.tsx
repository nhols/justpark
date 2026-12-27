import { useMemo, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { DataTable, Empty, Pills, SearchBox, Segmented, toggle, type Column, type Sort } from "./components";
import { dayTime, duration, money, noticeText, shortDate } from "./format";
import { DriverLink, PlateLink, usePanels, type Target } from "./panels";
import { firstBookingIds, noticeHours, stayHours, type Car } from "./records";
import { inStay, startDay, stays, weekdays } from "./stays";
import type { Booking, Dashboard, Driver } from "./types";

type Table = "bookings" | "drivers" | "vehicles";
type FilterGroup<T> = { label: string; options: { label: string; test: (row: T) => boolean }[]; menu?: boolean };

export function DataPage({ data }: { data: Dashboard }) {
  const [table, setTable] = useState<Table>("bookings");
  const tabs = <Segmented options={["bookings", "drivers", "vehicles"] as Table[]} value={table} onChange={setTable} format={(value) => value[0].toUpperCase() + value.slice(1)} />;
  if (table === "drivers") return <DriversTable data={data} tabs={tabs} />;
  if (table === "vehicles") return <VehiclesTable tabs={tabs} />;
  return <BookingsTable data={data} tabs={tabs} />;
}

function BookingsTable({ data, tabs }: { data: Dashboard; tabs: ReactNode }) {
  const groups = useMemo<FilterGroup<Booking>[]>(() => {
    const first = firstBookingIds(data.bookings);
    const now = Date.now();
    const kept = (row: Booking) => row.status !== "cancelled";
    return [
      { label: "Status", options: [
        { label: "Upcoming", test: (row) => kept(row) && Date.parse(row.start) > now },
        { label: "Started", test: (row) => kept(row) && Date.parse(row.start) <= now },
        { label: "Cancelled", test: (row) => !kept(row) },
      ] },
      { label: "Driver", options: [
        { label: "First booking", test: (row) => first.has(row.id) },
        { label: "Returning", test: (row) => kept(row) && !first.has(row.id) },
      ] },
      { label: "Start day", options: weekdays.map((label, day) => ({ label, test: (row) => startDay(row) === day })) },
      { label: "Duration", options: stays.map((stay) => ({ label: stay.label, test: (row) => inStay(stayHours(row), stay) })) },
    ];
  }, [data.bookings]);
  return <Records
    tabs={tabs} noun="bookings" rows={data.bookings} columns={bookingColumns} groups={groups} initialSort={bookingSort}
    date={bookingDate} text={bookingText} target={bookingTarget} earned={bookingEarned}
  />;
}

const bookingSort: Sort = { key: "start", descending: true };
const bookingDate = { label: "Start date", of: (row: Booking) => row.start };
const bookingText = (row: Booking) => `${row.driverName} ${row.driverEmail} ${row.driverPhone ?? ""} ${row.registration} ${row.vehicle} ${row.vehicleColour ?? ""}`;
const bookingTarget = (row: Booking): Target => ({ kind: "booking", id: row.id });
const bookingEarned = (row: Booking) => row.status === "cancelled" ? 0 : row.earnings;

const bookingColumns: Column<Booking>[] = [
  { key: "start", label: "Starts", sort: (r) => Date.parse(r.start), render: (r) => <>{dayTime(r.start)}{r.status === "cancelled" && <span className="status cancelled inline">Cancelled</span>}</> },
  { key: "stay", label: "Stay", sort: stayHours, render: (r) => duration(stayHours(r)) },
  { key: "driverName", label: "Driver", sort: (r) => r.driverName, render: (r) => <DriverLink id={r.driverId}>{r.driverName}</DriverLink> },
  { key: "vehicle", label: "Vehicle", sort: (r) => r.vehicle, render: (r) => <div className="car-cell"><PlateLink registration={r.registration} /><small>{r.vehicle}</small></div> },
  { key: "createdAt", label: "Booked on", sort: (r) => r.createdAt ? Date.parse(r.createdAt) : null, render: (r) => r.createdAt ? dayTime(r.createdAt) : "—" },
  { key: "notice", label: "Notice", sort: noticeHours, render: (r) => { const hours = noticeHours(r); return hours === null ? "—" : noticeText(Math.max(0, hours)); } },
  { key: "earnings", label: "Earnings", sort: (r) => r.earnings, render: (r) => <strong>{money(r.earnings)}</strong> },
];

type Visitor = { bookings: number; cancelled: number };
const visits: FilterGroup<Visitor> = { label: "Bookings", options: [
  { label: "One", test: (row) => row.bookings === 1 },
  { label: "2–4", test: (row) => row.bookings >= 2 && row.bookings <= 4 },
  { label: "5+", test: (row) => row.bookings >= 5 },
] };
const cancellations: FilterGroup<Visitor> = { label: "Cancellations", options: [
  { label: "Has cancelled", test: (row) => row.cancelled > 0 },
  { label: "Never", test: (row) => row.cancelled === 0 },
] };

const byEarnings: Sort = { key: "earnings", descending: true };
const lastBooking = { label: "Last booking", of: (row: { lastBooking: string | null }) => row.lastBooking };
const earned = (row: { earnings: number }) => row.earnings;

function DriversTable({ data, tabs }: { data: Dashboard; tabs: ReactNode }) {
  return <Records
    tabs={tabs} noun="drivers" rows={data.drivers} columns={driverColumns} groups={driverGroups} initialSort={byEarnings}
    date={lastBooking} text={driverText} target={driverTarget} earned={earned}
  />;
}

const driverGroups: FilterGroup<Driver>[] = [visits, cancellations, { label: "Vehicles", options: [
  { label: "One", test: (row) => row.vehicles.length === 1 },
  { label: "More than one", test: (row) => row.vehicles.length > 1 },
] }];
const driverText = (row: Driver) => `${row.name} ${row.email} ${row.phone ?? ""} ${row.vehicles.join(" ")}`;
const driverTarget = (row: Driver): Target => ({ kind: "driver", id: row.id });

const driverColumns: Column<Driver>[] = [
  { key: "name", label: "Driver", sort: (r) => r.name, render: (r) => <div className="person"><span>{r.name.slice(0, 1)}</span><div><strong>{r.name}</strong><small>{r.email}</small></div></div> },
  { key: "phone", label: "Phone", render: (r) => r.phone || "—" },
  { key: "vehicles", label: "Vehicles", sort: (r) => r.vehicles.join(" "), render: (r) => r.vehicles.map((plate) => <PlateLink registration={plate} key={plate} />) },
  { key: "bookings", label: "Bookings", sort: (r) => r.bookings },
  { key: "cancelled", label: "Cancelled", sort: (r) => r.cancelled },
  { key: "averageHours", label: "Average stay", sort: (r) => r.averageHours, render: (r) => duration(r.averageHours) },
  { key: "lastBooking", label: "Last booking", sort: (r) => r.lastBooking ? Date.parse(r.lastBooking) : null, render: (r) => r.lastBooking ? shortDate(r.lastBooking) : "—" },
  { key: "earnings", label: "Earnings", sort: (r) => r.earnings, render: (r) => <strong>{money(r.earnings)}</strong> },
];

function VehiclesTable({ tabs }: { tabs: ReactNode }) {
  const { cars } = usePanels();
  const rows = useMemo(() => [...cars.values()], [cars]);
  const groups = useMemo<FilterGroup<Car>[]>(() => [
    visits,
    { label: "Drivers", options: [
      { label: "One", test: (row) => row.drivers.length === 1 },
      { label: "Shared", test: (row) => row.drivers.length > 1 },
    ] },
    menu("Make", rows, (row) => row.make),
    menu("Colour", rows, (row) => row.colour ?? "Unknown"),
  ], [rows]);
  return <Records
    tabs={tabs} noun="vehicles" rows={rows} columns={carColumns} groups={groups} initialSort={byEarnings}
    date={lastBooking} text={carText} target={carTarget} earned={earned}
  />;
}

function menu<T>(label: string, rows: T[], of: (row: T) => string): FilterGroup<T> {
  const counts = new Map<string, number>();
  rows.forEach((row) => counts.set(of(row), (counts.get(of(row)) ?? 0) + 1));
  return { label, menu: true, options: [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b)).map(([value, count]) => ({ label: `${value} (${count})`, test: (row) => of(row) === value })) };
}

const carText = (row: Car) => `${row.registration} ${row.name} ${row.colour ?? ""} ${row.drivers.map((driver) => driver.name).join(" ")}`;
const carTarget = (row: Car): Target => ({ kind: "vehicle", registration: row.registration });

const carColumns: Column<Car>[] = [
  { key: "registration", label: "Registration", sort: (r) => r.registration, render: (r) => <span className="registration">{r.registration}</span> },
  { key: "name", label: "Vehicle", sort: (r) => r.name },
  { key: "colour", label: "Colour", sort: (r) => r.colour, render: (r) => r.colour ?? "—" },
  { key: "drivers", label: "Drivers", sort: (r) => r.drivers[0]?.name, render: (r) => <span className="plates">{r.drivers.map((driver) => <DriverLink id={driver.id} key={driver.id}>{driver.name}</DriverLink>)}</span> },
  { key: "bookings", label: "Bookings", sort: (r) => r.bookings },
  { key: "averageHours", label: "Average stay", sort: (r) => r.averageHours, render: (r) => duration(r.averageHours) },
  { key: "lastBooking", label: "Last booking", sort: (r) => r.lastBooking ? Date.parse(r.lastBooking) : null, render: (r) => r.lastBooking ? shortDate(r.lastBooking) : "—" },
  { key: "earnings", label: "Earnings", sort: (r) => r.earnings, render: (r) => <strong>{money(r.earnings)}</strong> },
];

// A searchable, filterable, sortable table whose rows open their side panel.
function Records<T extends object>({ tabs, noun, rows, columns, groups, initialSort, date, text, target, earned }: {
  tabs: ReactNode;
  noun: string;
  rows: T[];
  columns: Column<T>[];
  groups: FilterGroup<T>[];
  initialSort: Sort;
  date: { label: string; of: (row: T) => string | null };
  text: (row: T) => string;
  target: (row: T) => Target;
  earned: (row: T) => number;
}) {
  const { open } = usePanels();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Record<string, number[]>>({});
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [showFilters, setShowFilters] = useState(() => innerWidth > 900);
  const shown = useMemo(() => rows.filter((row) => {
    const day = date.of(row)?.slice(0, 10);
    return text(row).toLowerCase().includes(query.trim().toLowerCase()) &&
      groups.every((group) => !picked[group.label]?.length || picked[group.label].some((index) => group.options[index]?.test(row))) &&
      (!from || (day !== undefined && day >= from)) && (!to || (day !== undefined && day <= to));
  }), [rows, query, picked, from, to, groups, date, text]);
  const select = useMemo(() => (row: T) => open(target(row)), [open, target]);
  const active = Object.values(picked).filter((list) => list.length).length + (from || to ? 1 : 0);
  const pick = (label: string, list: number[]) => setPicked((current) => ({ ...current, [label]: list }));

  return <div className="panel records">
    <div className="panel-title">{tabs}<div className="records-tools">
      <SearchBox value={query} onChange={setQuery} placeholder={`Search ${noun}`} />
      <button type="button" className={showFilters ? "filter-toggle active" : "filter-toggle"} aria-expanded={showFilters} onClick={() => setShowFilters((value) => !value)}><SlidersHorizontal size={15} /> Filters{active > 0 && ` (${active})`}</button>
    </div></div>
    {showFilters && <div className="notice-filters">
      {groups.map((group) => group.menu
        ? <label className="notice-filter" key={group.label}><span>{group.label}</span><select value={picked[group.label]?.[0] ?? ""} onChange={(event) => pick(group.label, event.target.value === "" ? [] : [Number(event.target.value)])}><option value="">Any</option>{group.options.map((option, index) => <option value={index} key={option.label}>{option.label}</option>)}</select></label>
        : <Pills key={group.label} label={group.label} options={group.options.map((option) => option.label)} selected={picked[group.label] ?? []} onToggle={(index) => pick(group.label, toggle(picked[group.label] ?? [], index))} />)}
      <div className="notice-filter" role="group" aria-label={date.label}><span>{date.label}</span><div className="notice-dates">
        <input type="date" aria-label="From" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        <span>to</span>
        <input type="date" aria-label="To" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
      </div></div>
    </div>}
    <div className="notice-summary"><span aria-live="polite">{shown.length === rows.length ? `${rows.length} ${noun}` : `${shown.length} of ${rows.length} ${noun}`} · {money(shown.reduce((sum, row) => sum + earned(row), 0))} earned</span>
      {(active > 0 || query) && <button type="button" onClick={() => { setPicked({}); setFrom(""); setTo(""); setQuery(""); }}>Clear filters</button>}</div>
    {shown.length ? <DataTable rows={shown} columns={columns} onSelect={select} initialSort={initialSort} /> : <Empty>No {noun} match these filters.</Empty>}
  </div>;
}
