import { format, formatDistanceStrict, formatDistanceToNowStrict, parseISO } from "date-fns";

export const money = (value: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(value);

export const percent = (value = 0) => `${Math.round(value * 100)}%`;
export const duration = (value: number) => {
  let hours = Math.max(0, Math.round(value));
  const weeks = Math.floor(hours / 168);
  hours %= 168;
  const days = Math.floor(hours / 24);
  hours %= 24;
  return `${weeks ? `${weeks}w` : ""}${days ? `${days}d` : ""}${hours ? `${hours}h` : ""}` || "0h";
};
export const relative = (value: string) => formatDistanceToNowStrict(parseISO(value), { addSuffix: true });
export const shortDate = (value: string) => format(parseISO(value), "d MMM yyyy");
export const dateTime = (value: string) => format(parseISO(value), "EEE d MMM, HH:mm");
export const noticeGiven = (created: string, start: string) => `${formatDistanceStrict(parseISO(created), parseISO(start))} ${parseISO(created) <= parseISO(start) ? "ahead" : "after the start"}`;
export const dayTime = (value: string) => format(parseISO(value), "d MMM yyyy, HH:mm");
export function noticeText(hours: number) {
  if (hours < 1) return `${Math.round(hours * 60)} min`;
  if (hours < 48) return `${Math.round(hours)}h`;
  return `${Math.round(hours / 24)} days`;
}
export const tooltip = { border: "1px solid var(--line)", borderRadius: 14, background: "var(--panel)", color: "var(--ink)", boxShadow: "var(--shadow)" };
export const chartDate = (value: string, long = false) => format(parseISO(value), long ? "MMM yyyy" : "d MMM");
export const londonToday = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
