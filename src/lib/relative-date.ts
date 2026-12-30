// A recent date in words — «сьогодні», «3 дні тому», «2 тижні тому» — for the home page's «Оновлення ігор». Up to a
// month back; an older date stays a date. The words are worked out in the visitor's browser (showRelativeDates): the
// site is built once, and «вчора» written at the build would be wrong the next day; without JavaScript the date shows.

/** How far back words are used: up to a month (four weeks and a little), then the date. */
export const relativeDaysLimit = 30;

const days = (count: number) => {
  const last = count % 10;
  const teen = count % 100 >= 11 && count % 100 <= 14;
  return `${count} ${!teen && last >= 2 && last <= 4 ? 'дні' : 'днів'} тому`;
};

/**
 * `date` (YYYY-MM-DD) in words, as seen on `now`'s calendar day, or null when it is older than a month or ahead. A date
 * of the next day counts as today: the sources give dates in UTC, which may be tomorrow in the visitor's time zone.
 */
export function relativeDay(date: string, now: Date = new Date()): string | null {
  const day = Date.parse(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(day)) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const ago = Math.round((today - day) / 86_400_000);
  if (ago < -1 || ago > relativeDaysLimit) return null;
  if (ago <= 0) return 'сьогодні';
  if (ago === 1) return 'вчора';
  if (ago < 7) return days(ago);
  const weeks = Math.floor(ago / 7);
  return weeks === 1 ? 'тиждень тому' : `${weeks} тижні тому`;
}

/** Every `<time data-relative-date datetime="…">` under `root` gets its words; the date it shows stays on hover. */
export function showRelativeDates(root: ParentNode = document) {
  for (const time of root.querySelectorAll<HTMLTimeElement>('time[data-relative-date]')) {
    const words = relativeDay(time.dateTime);
    if (!words) continue;
    time.title = time.textContent?.trim() || time.dateTime;
    time.textContent = words;
  }
}
