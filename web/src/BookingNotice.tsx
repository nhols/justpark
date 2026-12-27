import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Empty, Pills, toggle } from "./components";
import { noticeText, percent } from "./format";
import { stayHours } from "./records";
import { inStay, startDay, stays, weekdays } from "./stays";
import type { Booking } from "./types";

const HOUR = 3_600_000;
const ticks = [
  { hours: 24 * 7 * 26, label: "6 months" }, { hours: 24 * 7 * 8, label: "8 weeks" }, { hours: 24 * 28, label: "4 weeks" },
  { hours: 24 * 7, label: "1 week" }, { hours: 72, label: "3 days" }, { hours: 24, label: "1 day" },
  { hours: 6, label: "6h" }, { hours: 1, label: "1h" }, { hours: 0, label: "Start" },
];
// Most bookings are made in the last day, so time is stretched out towards the start.
const position = (hours: number) => Math.log1p(hours);

type Row = { hours: number; day: number; stay: number; date: string };
type Step = { x: number; hours: number; share: number };

function toRows(bookings: Booking[]): Row[] {
  return bookings.flatMap((booking) => {
    if (booking.status === "cancelled" || !booking.createdAt) return [];
    const start = new Date(booking.start).getTime();
    const date = booking.start.slice(0, 10);
    return [{
      // A few bookings are made just after their start time; they count as no notice.
      hours: Math.max(0, (start - new Date(booking.createdAt).getTime()) / HOUR),
      day: startDay(booking),
      stay: stayHours(booking),
      date,
    }];
  });
}

function toSteps(rows: Row[], longest: number): Step[] {
  const notice = rows.map((row) => row.hours).sort((a, b) => b - a);
  return [
    { x: position(longest), hours: longest, share: 0 },
    ...notice.map((hours, index) => ({ x: position(hours), hours, share: (index + 1) / notice.length })),
    { x: 0, hours: 0, share: 1 },
  ];
}

export function BookingNotice({ bookings }: { bookings: Booking[] }) {
  const [days, setDays] = useState<number[]>([]);
  const [lengths, setLengths] = useState<number[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const all = useMemo(() => toRows(bookings), [bookings]);
  // Keep the same time axis whatever is filtered, so curves can be compared.
  const longest = useMemo(() => all.reduce((most, row) => Math.max(most, row.hours), 24), [all]);
  const rows = useMemo(() => all.filter((row) =>
    (!days.length || days.includes(row.day)) &&
    (!lengths.length || lengths.some((index) => inStay(row.stay, stays[index]))) &&
    (!from || row.date >= from) && (!to || row.date <= to),
  ), [all, days, lengths, from, to]);
  const steps = useMemo(() => toSteps(rows, longest), [rows, longest]);
  const filtered = days.length > 0 || lengths.length > 0 || from !== "" || to !== "";
  const axis = ticks.filter((tick) => tick.hours <= longest);

  if (!all.length) return <Empty>No booking times available yet.</Empty>;
  return <>
    <div className="notice-filters">
      <Pills label="Start day" options={weekdays} selected={days} onToggle={(index) => setDays((current) => toggle(current, index))} />
      <Pills label="Duration" options={stays.map((stay) => stay.label)} selected={lengths} onToggle={(index) => setLengths((current) => toggle(current, index))} />
      <div className="notice-filter" role="group" aria-label="Start date"><span>Start date</span><div className="notice-dates">
        <input type="date" aria-label="From" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        <span>to</span>
        <input type="date" aria-label="To" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
      </div></div>
    </div>
    <div className="notice-summary"><span aria-live="polite">{filtered ? `${rows.length} of ${all.length} bookings` : `${all.length} bookings`}</span>
      {filtered && <button onClick={() => { setDays([]); setLengths([]); setFrom(""); setTo(""); }}>Clear filters</button>}</div>
    {!rows.length ? <Empty>No bookings match these filters.</Empty> : <ResponsiveContainer width="100%" height={400}>
      <LineChart data={steps} margin={{ top: 12, right: 20, bottom: 18, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis type="number" dataKey="x" reversed domain={[0, position(longest)]} ticks={axis.map((tick) => position(tick.hours))} tickFormatter={(value) => axis.find((tick) => position(tick.hours) === value)?.label ?? ""} axisLine={false} tickLine={false} interval="preserveEnd" minTickGap={8} label={{ value: "Time before booking starts", position: "insideBottom", offset: -12, className: "recharts-text" }} />
        <YAxis domain={[0, 1]} ticks={[0, .25, .5, .75, 1]} tickFormatter={(value) => percent(value)} axisLine={false} tickLine={false} width={48} />
        <Tooltip cursor={{ stroke: "var(--muted)", strokeDasharray: "3 3" }} content={({ active, payload }) => {
          const step = payload?.[0]?.payload as Step | undefined;
          return active && step ? <div className="notice-tooltip"><strong>{percent(step.share)} booked</strong><span>{step.hours ? `${noticeText(step.hours)} before the start` : "by the start"}</span></div> : null;
        }} />
        <Line dataKey="share" type="stepAfter" stroke="var(--brass)" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>}
  </>;
}
