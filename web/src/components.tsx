import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, ChevronRight, Search, X } from "lucide-react";

export function Metric({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <article className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </article>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  format = String,
}: {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  format?: (value: T) => string;
}) {
  return (
    <div className="segmented">
      {options.map((option) => (
        <button className={option === value ? "active" : ""} onClick={() => onChange(option)} key={option}>
          {format(option)}
        </button>
      ))}
    </div>
  );
}

export const toggle = (list: number[], value: number) => list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

export function Pills({ label, options, selected, onToggle }: { label: string; options: string[]; selected: number[]; onToggle: (index: number) => void }) {
  return <div className="notice-filter" role="group" aria-label={label}><span>{label}</span><div className="window-pills">
    {options.map((option, index) => <button key={option} className={selected.includes(index) ? "active" : ""} aria-pressed={selected.includes(index)} onClick={() => onToggle(index)}>{option}</button>)}
  </div></div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

// Drawers can open over one another; Escape only closes the top one.
const openDrawers: symbol[] = [];

export function Drawer({ kind, title, children, close, back, contentKey }: {
  kind?: string;
  title: string;
  children: ReactNode;
  close: () => void;
  back?: () => void;
  contentKey?: number;
}) {
  const panel = useRef<HTMLElement>(null);
  const closeLatest = useRef(close);
  closeLatest.current = close;
  useEffect(() => {
    const id = Symbol();
    openDrawers.push(id);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && openDrawers.at(-1) === id) closeLatest.current(); };
    addEventListener("keydown", onKey);
    return () => {
      openDrawers.splice(openDrawers.indexOf(id), 1);
      removeEventListener("keydown", onKey);
    };
  }, []);
  // scrollTo returns a promise in newer browsers, which must not be handed back to React as a cleanup.
  useLayoutEffect(() => { panel.current?.scrollTo(0, 0); }, [contentKey]);
  const scrim = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number; time: number; horizontal?: boolean; dx: number }>(undefined);
  const setDrag = (dx: number, settle: boolean) => {
    scrim.current?.classList.toggle("settling", settle);
    scrim.current?.style.setProperty("--drawer-drag", `${dx}px`);
  };

  // Drag the panel right with a finger; release far enough, or flick, to dismiss it.
  return (
    <div
      className="scrim"
      ref={scrim}
      onMouseDown={close}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        swipe.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, time: performance.now(), dx: 0 } : undefined;
      }}
      onTouchMove={(event) => {
        const state = swipe.current;
        if (!state) return;
        const touch = event.touches[0];
        const dx = touch.clientX - state.x;
        const dy = touch.clientY - state.y;
        if (state.horizontal === undefined) {
          if (Math.hypot(dx, dy) < 10) return;
          state.horizontal = dx > 0 && Math.abs(dx) > Math.abs(dy);
        }
        if (!state.horizontal) return;
        state.dx = Math.max(0, dx);
        setDrag(state.dx, false);
      }}
      onTouchEnd={() => {
        const state = swipe.current;
        swipe.current = undefined;
        if (!state?.horizontal) return;
        const width = scrim.current?.querySelector(".drawer")?.getBoundingClientRect().width ?? 400;
        const flick = state.dx / (performance.now() - state.time) > .5 && state.dx > 30;
        if (flick || state.dx > width / 3) {
          setDrag(width + 40, true);
          setTimeout(close, 180);
        } else setDrag(0, true);
      }}
      onTouchCancel={() => {
        swipe.current = undefined;
        setDrag(0, true);
      }}
    >
      <button className="drawer-collapse" onMouseDown={(event) => event.stopPropagation()} onClick={close} aria-label="Collapse panel"><ChevronRight size={16} /></button>
      <aside className="drawer" ref={panel} onMouseDown={(event) => event.stopPropagation()}>
        <header>
          {back && <button className="icon-button" onClick={back} aria-label="Back"><ArrowLeft size={20} /></button>}
          <h2>{kind && <small>{kind}</small>}{title}</h2>
          <button className="icon-button" onClick={close} aria-label="Close"><X size={20} /></button>
        </header>
        <div key={contentKey}>{children}</div>
      </aside>
    </div>
  );
}

export type Column<T> = {
  key: string;
  label: string;
  render?: (row: T) => ReactNode;
  /** Makes the column sortable; empty values always sort last. */
  sort?: (row: T) => string | number | null | undefined;
};
export type Sort = { key: string; descending: boolean };

// Steps through render stages one painted frame at a time, so heavy content can follow a light first paint.
export function useRenderStages(last: number) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (stage >= last) return;
    let timeout: number | undefined;
    const frame = requestAnimationFrame(() => { timeout = window.setTimeout(() => setStage(stage + 1), 0); });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
    };
  }, [stage, last]);
  return stage;
}

function sorted<T>(rows: T[], columns: Column<T>[], sort?: Sort) {
  const value = columns.find((column) => column.key === sort?.key)?.sort;
  if (!sort || !value) return rows;
  const direction = sort.descending ? -1 : 1;
  return [...rows].sort((left, right) => {
    const [a, b] = [value(left), value(right)];
    if (a == null || b == null) return a == null ? (b == null ? 0 : 1) : -1;
    return direction * (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));
  });
}

function DataTableRows<T extends object>({ rows, columns, onSelect, initialSort }: {
  rows: T[];
  columns: Column<T>[];
  onSelect?: (row: T) => void;
  initialSort?: Sort;
}) {
  const [sort, setSort] = useState(initialSort);
  const ordered = useMemo(() => sorted(rows, columns, sort), [rows, columns, sort]);
  // Numbers and dates are most useful highest first, names from A.
  const sortBy = (column: Column<T>) => setSort((current) => current?.key === column.key
    ? { key: column.key, descending: !current.descending }
    : { key: column.key, descending: rows.some((row) => typeof column.sort!(row) === "number") });
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map((column) => {
          const active = sort?.key === column.key ? sort : undefined;
          const Arrow = active && !active.descending ? ArrowUp : ArrowDown;
          return <th key={column.key} aria-sort={active ? (active.descending ? "descending" : "ascending") : undefined}>{column.sort
            ? <button type="button" className={active ? "sort active" : "sort"} onClick={() => sortBy(column)}>{column.label}<Arrow size={12} /></button>
            : column.label}</th>;
        })}</tr></thead>
        <tbody>
          {ordered.map((row, index) => (
            <tr
              key={index}
              onClick={() => onSelect?.(row)}
              className={onSelect ? "selectable" : ""}
              tabIndex={onSelect ? 0 : undefined}
              onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) onSelect?.(row); }}
            >
              {columns.map((column) => <td key={column.key}>{column.render?.(row) ?? String(row[column.key as keyof T] ?? "—")}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Memoised so the long bookings table isn't re-rendered when only the calendar changes.
export const DataTable = memo(DataTableRows) as typeof DataTableRows;

export function SearchBox({ value, onChange, placeholder = "Search" }: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="search"><Search size={16} /><input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} /></label>
  );
}
