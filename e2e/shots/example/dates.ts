/** Dates of the example, counted from the day the pictures are taken. */
export function day(offset = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Where the daily note of `offset` days from today lies. */
export function dailyPath(offset = 0): string {
  const iso = day(offset);
  return `daily/${iso.slice(0, 4)}/${iso.slice(5, 7)}/${iso}.md`;
}
