// Match Operator Flight History: en-GB short month, 24-hour clock with seconds.
// ISO timestamps retain their offsets; timezone-free values follow browser local time,
// just as in Operator. Legacy flight strings are Vietnam local time.
function parseDisplayDate(value?: string | null): Date | null {
  if (!value?.trim()) return null;
  const input = value.trim();
  const legacy = /^(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(input);
  const normalized = legacy ? `${legacy[3]}-${legacy[2]}-${legacy[1]}T${legacy[4]}:${legacy[5]}:${legacy[6] || '00'}+07:00` : input;
  const date = new Date(normalized);
  return Number.isFinite(date.getTime()) ? date : null;
}
const dayFormat = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const clockFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
export function formatAdminDateTime(value?: string | null): string {
  const date = parseDisplayDate(value);
  return date ? `${dayFormat.format(date)}, ${clockFormat.format(date)}` : '—';
}
export function formatAdminDate(value?: string | null): string {
  // A calendar date is not an instant; preserve the date in daily reports.
  const day = /^(\d{4}-\d{2}-\d{2})$/.exec(value?.trim() || '');
  const date = parseDisplayDate(day ? `${day[1]}T00:00:00` : value);
  return date ? dayFormat.format(date) : '—';
}
