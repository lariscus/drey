import type { WebTabPage } from '../../plugin-api/web-tabs';
import type { ChatPageMeta } from './types';

const STATES: ReadonlySet<unknown> = new Set<WebTabPage['state']>(['opened', 'waiting', 'read', 'thin', 'skipped', 'stopped', 'closed', 'denied', 'failed', 'listed', 'no-list', 'left']);
const PLAIN: ReadonlySet<unknown> = new Set<WebTabPage['plain']>(['no-text', 'refused', 'no-answer']);

const isText = (value: unknown): value is string => typeof value === 'string';

function parseDid(raw: unknown): ChatPageMeta['did'] {
  const { filled, pressed, opened } = (raw ?? {}) as Record<string, unknown>;
  if (!Array.isArray(filled)) {
    return undefined;
  }
  const fields = filled.filter((one: { label?: unknown; value?: unknown } | null): one is { label: string; value: string } => isText(one?.label) && isText(one.value));
  return { filled: fields.map(({ label, value }) => ({ label, value })), ...(isText(pressed) ? { pressed } : {}), ...(isText(opened) ? { opened } : {}) };
}

const isTime = (value: unknown): value is string => isText(value) && !Number.isNaN(Date.parse(value));

function parseReleased(raw: unknown): ChatPageMeta['released'] {
  const { at, app } = (raw ?? {}) as Record<string, unknown>;
  return isTime(at) ? { at, ...(app === true ? { app } : {}) } : undefined;
}

function parsePage(raw: unknown): ChatPageMeta | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const { call, site, address, title, state, plain, at, lines, own, count, line, via, did: rawDid, released: rawReleased } = raw as Record<string, unknown>;
  if (!Number.isInteger(call) || typeof site !== 'string' || typeof address !== 'string' || typeof title !== 'string' || !STATES.has(state)) {
    return null;
  }
  const did = parseDid(rawDid);
  const released = parseReleased(rawReleased);
  return {
    call: call as number,
    site,
    address,
    title,
    state: state as WebTabPage['state'],
    ...(PLAIN.has(plain) ? { plain: plain as NonNullable<WebTabPage['plain']> } : {}),
    ...(isTime(at) ? { at } : {}),
    ...(typeof lines === 'number' && lines >= 0 ? { lines } : {}),
    ...(via === 'open' || via === 'use' ? { via } : {}),
    ...(did === undefined ? {} : { did }),
    ...(released === undefined ? {} : { released }),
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
