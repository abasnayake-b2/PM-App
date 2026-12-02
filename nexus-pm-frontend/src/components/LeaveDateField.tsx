import { useEffect, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function addIsoDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  const nextYear = date.getFullYear();
  const nextMonth = String(date.getMonth() + 1).padStart(2, '0');
  const nextDay = String(date.getDate()).padStart(2, '0');
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

export function collectTakenLeaveDates(
  leaves: { id: string; fromDate: string; toDate: string }[],
  excludeId?: string | null,
): Set<string> {
  const taken = new Set<string>();
  for (const leave of leaves) {
    if (excludeId && leave.id === excludeId) continue;
    if (!leave.fromDate || !leave.toDate || leave.fromDate > leave.toDate) continue;
    let cursor = leave.fromDate;
    let guard = 0;
    while (cursor <= leave.toDate && guard < 4000) {
      taken.add(cursor);
      cursor = addIsoDays(cursor, 1);
      guard += 1;
    }
  }
  return taken;
}

export function rangeIncludesTaken(from: string, to: string, taken: Set<string>): boolean {
  if (!from || !to || from > to) return false;
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 4000) {
    if (taken.has(cursor)) return true;
    cursor = addIsoDays(cursor, 1);
    guard += 1;
  }
  return false;
}

function formatInputDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString();
}

function isoFromParts(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isUnavailable(
  iso: string,
  takenDates: Set<string>,
  min?: string,
  max?: string,
  anchorStart?: string,
  anchorEnd?: string,
): boolean {
  if (min && iso < min) return true;
  if (max && iso > max) return true;
  if (takenDates.has(iso)) return true;
  if (anchorStart && iso >= anchorStart && rangeIncludesTaken(anchorStart, iso, takenDates)) return true;
  if (anchorEnd && iso <= anchorEnd && rangeIncludesTaken(iso, anchorEnd, takenDates)) return true;
  return false;
}

export function LeaveDateField({
  label,
  value,
  onChange,
  takenDates,
  min,
  max,
  anchorStart,
  anchorEnd,
  buttonClassName = 'bg-bg',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  takenDates: Set<string>;
  min?: string;
  max?: string;
  /** When this field is the end date, block any day whose span from this start hits taken leave. */
  anchorStart?: string;
  /** When this field is the start date, block any day whose span to this end hits taken leave. */
  anchorEnd?: string;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const initial = value || min || anchorStart || '';
  const initialDate = initial ? initial.split('-').map(Number) : [];
  const [year, setYear] = useState(initialDate[0] || new Date().getFullYear());
  const [month, setMonth] = useState(initialDate[1] ? initialDate[1] - 1 : new Date().getMonth());

  useEffect(() => {
    if (!value) return;
    const [nextYear, nextMonth] = value.split('-').map(Number);
    setYear(nextYear);
    setMonth(nextMonth - 1);
  }, [value]);

  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  };

  return (
    <div className="block text-sm">
      <span className="text-text2">{label}</span>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`mt-1 flex w-full items-center justify-between rounded-lg border border-border px-3 py-2 text-left text-sm ${buttonClassName}`}
      >
        <span className={value ? '' : 'text-text2'}>{value ? formatInputDate(value) : 'Select date'}</span>
        <Calendar size={16} className="text-text2" />
      </button>
      {open && (
        <div className="mt-2 rounded-lg border border-border bg-bg p-3">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="rounded p-1 text-text2 hover:bg-bg3"
              aria-label="Previous month"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="text-sm font-medium">
              {new Date(year, month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="rounded p-1 text-text2 hover:bg-bg3"
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-text2">
            {WEEKDAYS.map((day) => (
              <span key={day} className="py-1">
                {day}
              </span>
            ))}
            {cells.map((day, index) => {
              if (day == null) return <span key={`empty-${index}`} />;
              const iso = isoFromParts(year, month, day);
              const unavailable = isUnavailable(iso, takenDates, min, max, anchorStart, anchorEnd);
              const selected = iso === value;
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={unavailable}
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                  className={`rounded py-1.5 tabular-nums ${
                    selected
                      ? 'bg-accent font-medium'
                      : unavailable
                        ? 'cursor-not-allowed text-text2/40'
                        : 'hover:bg-bg3'
                  }`}
                  style={selected ? { color: 'var(--accent-fg)' } : undefined}
                  title={unavailable ? 'Leave already taken' : undefined}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
