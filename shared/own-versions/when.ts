import type { I18n } from '../i18n';

/** `14:20 today`, or `Dec 24, 2026, 14:20` for any other day. */
export function whenOf(i18n: Pick<I18n, 't' | 'formatTime' | 'formatDateTime'>, iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  return at.toDateString() === now.toDateString() ? i18n.t('own_versions.today', { time: i18n.formatTime(at) }) : i18n.formatDateTime(at);
}
