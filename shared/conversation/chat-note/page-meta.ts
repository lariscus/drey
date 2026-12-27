import type { WebTabPage } from '../../plugin-api/web-tabs';
import type { ChatPageMeta } from './types';

const STATES: ReadonlySet<unknown> = new Set<WebTabPage['state']>(['opened', 'waiting', 'read', 'thin', 'skipped', 'stopped', 'closed', 'failed', 'listed', 'no-list']);
const PLAIN: ReadonlySet<unknown> = new Set<WebTabPage['plain']>(['no-text', 'refused', 'no-answer']);

function parsePage(raw: unknown): ChatPageMeta | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const { call, site, address, title, state, plain, at, lines, own, count, line } = raw as Record<string, unknown>;
  if (!Number.isInteger(call) || typeof site !== 'string' || typeof address !== 'string' || typeof title !== 'string' || !STATES.has(state)) {
    return null;
  }
  return {
    call: call as number,
    site,
    address,
    title,
    state: state as WebTabPage['state'],
    ...(PLAIN.has(plain) ? { plain: plain as NonNullable<WebTabPage['plain']> } : {}),
    ...(typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? { at } : {}),
    ...(typeof lines === 'number' && lines >= 0 ? { lines } : {}),
    ...(own === true ? { own } : {}),
    ...(typeof count === 'number' && count >= 0 ? { count } : {}),
    ...(typeof line === 'number' && line > 0 ? { line } : {}),
  };
}

/** The pages of a turn's meta comment; what does not parse is left out. */
export function parsePages(raw: unknown): ChatPageMeta[] | undefined {
  const pages = Array.isArray(raw) ? raw.map(parsePage).filter((page) => page !== null) : [];
  return pages.length === 0 ? undefined : pages;
}
