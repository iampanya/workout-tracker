// Pure date presenters: calendar-day strings (YYYY-MM-DD) → localized labels. Callers pass the
// locale; nothing here reads the runtime time zone (dates are built and formatted in UTC).

// Formats calendar parts as a UTC date so no timezone can shift the day. `locale` "th" gives
// Buddhist Era years.
function formatUtcDate(dateStr: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return dateStr;
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(
    new Date(Date.UTC(parts.year, parts.month - 1, parts.day))
  );
}

// "2026-08-11" -> "Aug 11, 2026" (en) / "11 ส.ค. 2569" (th).
export function formatSessionDate(dateStr: string, locale: string): string {
  return formatUtcDate(dateStr, locale, { month: "short", day: "numeric", year: "numeric" });
}

function parseDateParts(dateStr: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

// Whole days from `from` to `to` (both YYYY-MM-DD), computed in UTC so no timezone can shift it.
function dayDiff(from: string, to: string): number | null {
  const a = parseDateParts(from);
  const b = parseDateParts(to);
  if (!a || !b) return null;
  const ms = Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day);
  return Math.round(ms / 86_400_000);
}

// "2026-09-23" -> "Wed, Sep 23" (en) / "พ. 23 ก.ย." (th).
export function formatShortDate(dateStr: string, locale: string): string {
  return formatUtcDate(dateStr, locale, { weekday: "short", month: "short", day: "numeric" });
}

// Today / Yesterday (the caller's translated labels), the short form within the same year,
// else the full date. `today` is the user's calendar date in TIME_ZONE (getTodayString).
export function formatRelativeDate(
  dateStr: string,
  today: string,
  locale: string,
  labels: { today: string; yesterday: string }
): string {
  const diff = dayDiff(dateStr, today);
  if (diff === 0) return labels.today;
  if (diff === 1) return labels.yesterday;
  const parts = parseDateParts(dateStr);
  const todayParts = parseDateParts(today);
  if (parts && todayParts && parts.year === todayParts.year) return formatShortDate(dateStr, locale);
  return formatSessionDate(dateStr, locale);
}

// "2026-09-23" -> "September 2026" / "กันยายน 2569", the month group heading in History.
export function formatMonthHeading(dateStr: string, locale: string): string {
  return formatUtcDate(dateStr, locale, { month: "long", year: "numeric" });
}

// "2026-09-23" -> "9/23" (en) / "23/9" (th) for compact chart axes.
export function formatAxisDate(dateStr: string, locale: string): string {
  return formatUtcDate(dateStr, locale, { month: "numeric", day: "numeric" });
}
