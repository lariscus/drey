const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The time a message was sent, for the model: without it "in an hour", "recently" or "overdue" cannot be judged. It
 * changes every minute, so it stands in the owner's message, never in the system prompt (the prompt cache).
 * `at`: the local time as the chat note keeps it, which holds no zone. Null: it is no time.
 */
export function timeLine(at: string | null, zone?: string): string | null {
  const [, day, time] = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(at ?? '') ?? [];
  const weekday = day === undefined ? undefined : WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
  return weekday === undefined ? null : `It is ${weekday} ${day}, ${time}${zone === undefined ? '' : ` (${zone})`}.`;
}

export const zoneHere = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
