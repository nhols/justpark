import { useMemo, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart,
  ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { format, parseISO } from "date-fns";
import { CalendarCheck, CalendarDays, Clock3, Mail, Phone } from "lucide-react";
import { BookingNotice } from "./BookingNotice";
import { DataTable, Drawer, Empty, Metric, SearchBox, Segmented, type Column } from "./components";
import { ContinuousMonthCalendar } from "./ContinuousMonthCalendar";
import { ContinuousWeekCalendar } from "./ContinuousWeekCalendar";
import { chartDate, dateTime, duration, londonToday, money, noticeGiven, percent, shortDate } from "./format";
import type { Booking, Dashboard, Driver, OccupancySignal, Period, SeriesPoint, Vehicle } from "./types";

const tooltip = { border: "1px solid var(--line)", borderRadius: 14, background: "var(--panel)", color: "var(--ink)", boxShadow: "var(--shadow)" };

function firstBookingIds(bookings: Booking[]) {
  const firstByDriver = new Map<number, Booking>();
  bookings.filter((booking) => booking.status !== "cancelled").forEach((booking) => {
    const current = firstByDriver.get(booking.driverId);
    const startsEarlier = !current || new Date(booking.start).getTime() < new Date(current.start).getTime();
    const tiesEarlier = current !== undefined && booking.start === current.start && booking.id < current.id;
    if (startsEarlier || tiesEarlier) firstByDriver.set(booking.driverId, booking);
  });
  return new Set([...firstByDriver.values()].map((booking) => booking.id));
}

export function Bookings({ data }: { data: Dashboard }) {
  const [selected, setSelected] = useState<Booking>();
  const [selectedDriver, setSelectedDriver] = useState<Driver>();
  const [query, setQuery] = useState("");
  const [cancelled, setCancelled] = useState(false);
  const [calendarMode, setCalendarMode] = useState<"week" | "month">("week");
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const rows = useMemo(() => data.bookings.filter((booking) =>
    (cancelled || booking.status !== "cancelled") &&
    `${booking.driverName} ${booking.registration} ${booking.vehicle}`.toLowerCase().includes(query.toLowerCase()),
  ), [data.bookings, cancelled, query]);
  const newestFirst = useMemo(() => [...rows].reverse(), [rows]);
  const firstIds = useMemo(() => firstBookingIds(data.bookings), [data.bookings]);

  return <>
    <div className="panel calendar-panel">
      <div className="calendar-options"><span>Bookings calendar</span><div className="calendar-options-right"><span className="calendar-legend"><i className="legend-swatch first-booking" /> First booking</span><label className="check"><input type="checkbox" checked={cancelled} onChange={(e) => setCancelled(e.target.checked)} /> Show cancelled</label></div></div>
      {calendarMode === "week" ? <ContinuousWeekCalendar bookings={rows} firstBookingIds={firstIds} initialDate={calendarDate} onSelect={setSelected} onMonth={(date) => { setCalendarDate(date); setCalendarMode("month"); }} /> :
        <ContinuousMonthCalendar bookings={rows} firstBookingIds={firstIds} initialDate={calendarDate} onSelect={setSelected} onWeek={(date) => { setCalendarDate(date); setCalendarMode("week"); }} />}
    </div>
    <div className="panel">
      <div className="panel-title"><div><h2>All bookings</h2><p>{rows.length} records</p></div><SearchBox value={query} onChange={setQuery} placeholder="Driver, registration or vehicle" /></div>
      <DataTable rows={newestFirst} onSelect={setSelected} columns={bookingColumns} />
    </div>
    {selected && <BookingDetail
      booking={selected}
      close={() => setSelected(undefined)}
      onDriverStats={() => {
        const driver = data.drivers.find((item) => item.id === selected.driverId);
        if (driver) {
          setSelected(undefined);
          setSelectedDriver(driver);
        }
      }}
    />}
    {selectedDriver && <DriverDetail driver={selectedDriver} bookings={data.bookings.filter((booking) => booking.driverId === selectedDriver.id)} close={() => setSelectedDriver(undefined)} />}
  </>;
}

const bookingColumns: Column<Booking>[] = [
  { key: "start", label: "Starts", render: (row) => dateTime(row.start) },
  { key: "driverName", label: "Driver" },
  { key: "registration", label: "Registration", render: (row) => <span className="registration">{row.registration}</span> },
  { key: "vehicle", label: "Vehicle" },
  { key: "earnings", label: "Earnings", render: (row) => money(row.earnings) },
];

const cancelledBy: Record<string, string> = { driver: "Driver", admin: "JustPark" };

function BookingDetail({ booking, close, onDriverStats }: { booking: Booking; close: () => void; onDriverStats: () => void }) {
  return <Drawer title={booking.registration} close={close}>
    <div className="drawer-hero">{booking.status === "cancelled" && <span className="status cancelled">Cancelled</span>}<strong>{money(booking.earnings)}</strong><small>your earnings</small></div>
    {booking.status === "cancelled" && <div className="cancellation">
      <strong>{booking.cancelledBy ? `Cancelled by ${cancelledBy[booking.cancelledBy] ?? booking.cancelledBy}` : "Cancelled"}</strong>
      <span>{booking.cancellationReason || "No reason given"}</span>
    </div>}
    <dl className="details">
      <div><dt><CalendarCheck size={16} /> Booked on</dt><dd>{booking.createdAt ? <>{dateTime(booking.createdAt)}<small>{noticeGiven(booking.createdAt, booking.start)}</small></> : "—"}</dd></div>
      <div><dt><CalendarDays size={16} /> Starts</dt><dd>{dateTime(booking.start)}</dd></div>
      <div><dt><Clock3 size={16} /> Ends</dt><dd>{dateTime(booking.end)}</dd></div>
      <div><dt>Driver</dt><dd>{booking.driverName}</dd></div>
      <div><dt><Mail size={16} /> Email</dt><dd><a href={`mailto:${booking.driverEmail}`}>{booking.driverEmail}</a></dd></div>
      <div><dt><Phone size={16} /> Phone</dt><dd>{booking.driverPhone || "—"}</dd></div>
      <div><dt>Vehicle</dt><dd>{booking.vehicle} · {booking.vehicleColour || "colour unknown"}</dd></div>
      <div><dt>Driver paid</dt><dd>{money(booking.paid)}</dd></div>
    </dl>
    <button className="drawer-action" type="button" onClick={onDriverStats}>Driver stats</button>
  </Drawer>;
}

type EarningsView = Period | "cumulative";
type CumulativeRow = { day: string } & Record<string, number | string | null>;
const seriesColours = ["var(--brass)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

// Running total per calendar year, keyed by day of a leap year so every year shares the x-axis.
function cumulativeByYear(days: SeriesPoint[], today: string) {
  const values = new Map(days.map((point) => [point.date, point.value]));
  const first = days[0]?.date;
  const thisYear = Number(today.slice(0, 4));
  const years = first ? Array.from({ length: thisYear - Number(first.slice(0, 4)) + 1 }, (_, i) => Number(first.slice(0, 4)) + i) : [];
  const totals: Record<number, number> = {};
  const rows: CumulativeRow[] = [];
  for (let day = new Date(Date.UTC(2000, 0, 1)); day.getUTCFullYear() === 2000; day.setUTCDate(day.getUTCDate() + 1)) {
    const monthDay = day.toISOString().slice(5, 10);
    const row: CumulativeRow = { day: `2000-${monthDay}` };
    years.forEach((year) => {
      const date = `${year}-${monthDay}`;
      if (date < first! || date > today) return void (row[year] = null);
      totals[year] = (totals[year] ?? 0) + (values.get(date) ?? 0);
      row[year] = Math.round(totals[year] * 100) / 100;
    });
    rows.push(row);
  }
  return { years, rows, totals };
}

export function Earnings({ data }: { data: Dashboard }) {
  const [view, setView] = useState<EarningsView>("week");
  const cumulative = view === "cumulative" ? cumulativeByYear(data.earnings.periods.day, londonToday()) : undefined;
  const series = view === "cumulative" ? [] : data.earnings.periods[view];
  return <>
    <div className="metrics three"><Metric label="All-time earnings" value={money(data.earnings.total)} /><Metric label="This tax year" value={money(data.earnings.taxYear)} note="Since 6 April" /><Metric label="Paid bookings" value={data.earnings.bookings.toLocaleString()} /></div>
    <div className="panel chart-panel">
      <div className="panel-title"><div><h2>Earnings over time</h2><p>{cumulative ? "Cumulative net earnings by calendar year" : "Net space-owner earnings"}</p></div><Segmented options={["day", "week", "month", "quarter", "year", "cumulative"] as EarningsView[]} value={view} onChange={setView} format={(value) => value[0].toUpperCase() + value.slice(1)} /></div>
      <ResponsiveContainer width="100%" height={360}>
        {cumulative ? <LineChart data={cumulative.rows} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="day" tickFormatter={(v) => format(parseISO(v), "MMM")} ticks={cumulative.rows.filter((row) => row.day.endsWith("-01")).map((row) => row.day)} axisLine={false} tickLine={false} /><YAxis tickFormatter={(v) => `£${v}`} axisLine={false} tickLine={false} width={60} />
          <Tooltip formatter={(value, name) => [money(Number(value)), name]} labelFormatter={(v) => format(parseISO(String(v)), "d MMM")} contentStyle={tooltip} /><Legend />
          {cumulative.years.map((year, i) => {
            const age = cumulative.years.length - 1 - i;
            return <Line key={year} dataKey={String(year)} name={String(year)} stroke={seriesColours[age] ?? "var(--muted)"} strokeWidth={age === 0 ? 3 : 2} dot={false} activeDot={{ r: 4 }} />;
          })}
        </LineChart> : <BarChart data={series} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="date" tickFormatter={(v) => chartDate(v, view === "year")} axisLine={false} tickLine={false} minTickGap={30} /><YAxis tickFormatter={(v) => `£${v}`} axisLine={false} tickLine={false} width={52} />
          <Tooltip formatter={(value) => money(Number(value))} labelFormatter={(v) => shortDate(String(v))} contentStyle={tooltip} /><Bar dataKey="value" fill="var(--brass)" radius={[6, 6, 2, 2]} maxBarSize={52} />
        </BarChart>}
      </ResponsiveContainer>
    </div>
    <div className="panel">{cumulative
      ? <DataTable rows={[...cumulative.years].reverse().map((year) => ({ year, value: cumulative.totals[year] ?? 0 }))} columns={[{ key: "year", label: "Year" }, { key: "value", label: "Earnings", render: (r) => money(r.value) }]} />
      : <DataTable rows={[...series].reverse()} columns={[{ key: "date", label: "Period", render: (r) => shortDate(r.date) }, { key: "value", label: "Earnings", render: (r) => money(r.value) }]} />}
    </div>
  </>;
}

type OccupancyTab = "occupancy" | "notice";

export function Occupancy({ data }: { data: Dashboard }) {
  const [tab, setTab] = useState<OccupancyTab>("occupancy");
  return <>
    <div className="view-tabs"><Segmented options={["occupancy", "notice"] as OccupancyTab[]} value={tab} onChange={setTab} format={(v) => v === "occupancy" ? "Occupancy" : "When people book"} /></div>
    {tab === "occupancy" ? <OccupancyRate data={data} /> : <div className="panel chart-panel">
      <div className="panel-title"><div><h2>When people book</h2><p>Share of bookings already made as the start approaches, excluding cancellations</p></div></div>
      <BookingNotice bookings={data.bookings} />
    </div>}
  </>;
}

function OccupancyRate({ data }: { data: Dashboard }) {
  const [signal, setSignal] = useState<OccupancySignal>("minutes");
  const [windows, setWindows] = useState([7, 30]);
  const today = londonToday();
  const toggle = (window: number) => setWindows((current) => current.includes(window) ? current.filter((v) => v !== window) : [...current, window].sort((a, b) => a - b));
  return <>
    <div className="panel chart-panel">
      <div className="panel-title occupancy-controls">
        <Segmented options={["minutes", "days"] as OccupancySignal[]} value={signal} onChange={setSignal} format={(v) => v === "minutes" ? "By minute" : "By day"} />
        <div className="window-pills">{data.occupancy.windows.map((window) => <button className={windows.includes(window) ? "active" : ""} onClick={() => toggle(window)} key={window}>{window} days</button>)}</div>
      </div>
      {!windows.length ? <Empty>Select at least one window.</Empty> : <ResponsiveContainer width="100%" height={430}>
        <LineChart data={data.occupancy[signal]} margin={{ top: 24, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="date" tickFormatter={(v) => chartDate(v)} axisLine={false} tickLine={false} minTickGap={44} /><YAxis domain={[0, 1]} tickFormatter={(v) => percent(v)} axisLine={false} tickLine={false} width={48} />
          <Tooltip formatter={(value, name) => [percent(Number(value)), `${name} day window`]} labelFormatter={(v) => shortDate(String(v))} contentStyle={tooltip} /><Legend formatter={(v) => `${v} day window`} />
          <ReferenceLine x={today} stroke="var(--now)" strokeOpacity={0.45} strokeWidth={2.5} />
          {windows.map((window, i) => <Line key={window} dataKey={String(window)} connectNulls type="monotone" stroke={seriesColours[i]} strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />)}
        </LineChart>
      </ResponsiveContainer>}
    </div>
  </>;
}

export function Drivers({ data }: { data: Dashboard }) {
  const [selected, setSelected] = useState<Driver>();
  const [query, setQuery] = useState("");
  const rows = data.drivers.filter((driver) => `${driver.name} ${driver.email} ${driver.vehicles}`.toLowerCase().includes(query.toLowerCase()));
  return <>
    <div className="panel">
      <div className="panel-title"><div><h2>Driver leaderboard</h2><p>Ranked by your earnings</p></div><SearchBox value={query} onChange={setQuery} placeholder="Search drivers" /></div>
      <DataTable rows={rows} columns={driverColumns} onSelect={setSelected} />
    </div>
    {selected && <DriverDetail driver={selected} bookings={data.bookings.filter((booking) => booking.driverId === selected.id)} close={() => setSelected(undefined)} />}
  </>;
}

const driverColumns: Column<Driver>[] = [
  { key: "name", label: "Driver", render: (r) => <div className="person"><span>{r.name.slice(0, 1)}</span><div><strong>{r.name}</strong><small>{r.email}</small></div></div> },
  { key: "vehicles", label: "Vehicle", render: (r) => r.vehicles.map((v) => <span className="registration" key={v}>{v}</span>) },
  { key: "bookings", label: "Bookings" },
  { key: "cancelled", label: "Cancelled" },
  { key: "averageHours", label: "Average stay", render: (r) => duration(r.averageHours) },
  { key: "earnings", label: "Earnings", render: (r) => <strong>{money(r.earnings)}</strong> },
];

const rawDriverColumns: Column<Driver>[] = [
  ...driverColumns.slice(0, 1),
  { key: "phone", label: "Phone number", render: (r) => r.phone || "—" },
  ...driverColumns.slice(1),
];

function DriverDetail({ driver, bookings, close }: { driver: Driver; bookings: Booking[]; close: () => void }) {
  const history = driverHistory(bookings);
  return <Drawer title={driver.name} close={close}>
    <div className="profile"><div className="avatar">{driver.name.slice(0, 1)}</div><div><a href={`mailto:${driver.email}`}>{driver.email}</a><span>{driver.phone || "No phone number"}</span></div></div>
    <div className="mini-metrics"><Metric label="Earnings" value={money(driver.earnings)} /><Metric label="Bookings" value={driver.bookings} /><Metric label="Longest stay" value={duration(driver.longestHours)} /><Metric label="Average stay" value={duration(driver.averageHours)} /></div>
    <section className="driver-history"><h3>Bookings over time</h3>{history.length ? <ResponsiveContainer width="100%" height={170}>
      <BarChart data={history} margin={{ top: 12, right: 4, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="date" tickFormatter={(v) => chartDate(v, true)} axisLine={false} tickLine={false} minTickGap={28} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} width={24} />
        <Tooltip formatter={(value) => [Number(value), "Bookings"]} labelFormatter={(v) => chartDate(String(v), true)} contentStyle={tooltip} /><Bar dataKey="bookings" fill="var(--brass)" radius={[5, 5, 2, 2]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer> : <p>No completed bookings.</p>}</section>
    <dl className="details"><div><dt>Vehicles</dt><dd>{driver.vehicles.join(", ")}</dd></div><div><dt>First booking</dt><dd>{driver.firstBooking ? shortDate(driver.firstBooking) : "—"}</dd></div><div><dt>Latest booking</dt><dd>{driver.lastBooking ? shortDate(driver.lastBooking) : "—"}</dd></div><div><dt>Registered</dt><dd>{shortDate(driver.registeredAt)}</dd></div></dl>
  </Drawer>;
}

function driverHistory(bookings: Booking[]) {
  const months = new Map<string, number>();
  bookings.filter((booking) => booking.status !== "cancelled").forEach((booking) => {
    const date = `${booking.start.slice(0, 7)}-01`;
    months.set(date, (months.get(date) || 0) + 1);
  });
  return [...months].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, bookings: count }));
}

export function RawData({ data }: { data: Dashboard }) {
  const [table, setTable] = useState<"bookings" | "drivers" | "vehicles">("bookings");
  const [query, setQuery] = useState("");
  const match = (row: object) => JSON.stringify(row).toLowerCase().includes(query.toLowerCase());
  return <>
    <div className="panel"><div className="panel-title"><Segmented options={["bookings", "drivers", "vehicles"] as const} value={table} onChange={(value) => { setTable(value); setQuery(""); }} format={(v) => v[0].toUpperCase() + v.slice(1)} /><SearchBox value={query} onChange={setQuery} /></div>
      {table === "bookings" && <DataTable rows={data.bookings.filter(match)} columns={bookingColumns} />}
      {table === "drivers" && <DataTable rows={data.drivers.filter(match)} columns={rawDriverColumns} />}
      {table === "vehicles" && <DataTable rows={data.vehicles.filter(match)} columns={vehicleColumns} />}
    </div>
  </>;
}

const vehicleColumns: Column<Vehicle>[] = [
  { key: "registration", label: "Registration", render: (r) => <span className="registration">{r.registration}</span> },
  { key: "make", label: "Make" }, { key: "model", label: "Model" }, { key: "colour", label: "Colour" },
  { key: "autoPay", label: "Auto pay", render: (r) => r.autoPay ? "Yes" : "No" },
];
