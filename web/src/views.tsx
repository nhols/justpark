import { useCallback, useMemo, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart,
  ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { format, parseISO } from "date-fns";
import { BookingNotice } from "./BookingNotice";
import { DataTable, Empty, Metric, SearchBox, Segmented, type Column } from "./components";
import { ContinuousMonthCalendar } from "./ContinuousMonthCalendar";
import { ContinuousWeekCalendar } from "./ContinuousWeekCalendar";
import { chartDate, dateTime, londonToday, money, percent, shortDate, tooltip } from "./format";
import { DriverLink, PlateLink, usePanels } from "./panels";
import { firstBookingIds } from "./records";
import type { Booking, Dashboard, OccupancySignal, Period, SeriesPoint } from "./types";

export function Bookings({ data }: { data: Dashboard }) {
  const { open } = usePanels();
  const select = useCallback((booking: Booking) => open({ kind: "booking", id: booking.id }), [open]);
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
      {calendarMode === "week" ? <ContinuousWeekCalendar bookings={rows} firstBookingIds={firstIds} initialDate={calendarDate} onSelect={select} onMonth={(date) => { setCalendarDate(date); setCalendarMode("month"); }} /> :
        <ContinuousMonthCalendar bookings={rows} firstBookingIds={firstIds} initialDate={calendarDate} onSelect={select} onWeek={(date) => { setCalendarDate(date); setCalendarMode("week"); }} />}
    </div>
    <div className="panel">
      <div className="panel-title"><div><h2>All bookings</h2><p>{rows.length} records</p></div><SearchBox value={query} onChange={setQuery} placeholder="Driver, registration or vehicle" /></div>
      <DataTable rows={newestFirst} onSelect={select} columns={bookingColumns} />
    </div>
  </>;
}

const bookingColumns: Column<Booking>[] = [
  { key: "start", label: "Starts", sort: (row) => Date.parse(row.start), render: (row) => dateTime(row.start) },
  { key: "driverName", label: "Driver", sort: (row) => row.driverName, render: (row) => <DriverLink id={row.driverId}>{row.driverName}</DriverLink> },
  { key: "registration", label: "Registration", sort: (row) => row.registration, render: (row) => <PlateLink registration={row.registration} /> },
  { key: "vehicle", label: "Vehicle", sort: (row) => row.vehicle },
  { key: "earnings", label: "Earnings", sort: (row) => row.earnings, render: (row) => money(row.earnings) },
];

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
