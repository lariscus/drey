/**
 * Where chat notes live (ADR-0048): the nested path of a new one, its free name, its slug, and the
 * daily root a chat never binds to.
 */
import { DEFAULT_DAILY_DIR } from '../../daily.js';
import { DEFAULT_CHATS_DIR, isChatNotePath } from '../../structural-folders.js';

export { DEFAULT_CHATS_DIR, DEFAULT_DAILY_DIR, isChatNotePath };

/**
 * `2026-09-13` + slug → `<chats>/2026/09/2026-09-13-<slug>.md` (mirrors `daily/` nesting);
 * `chatsDir` is the vault's chats folder (req-599), normalized, `chats` by default.
 */
export function chatNotePathFor(dateStr: string, slug: string, chatsDir: string = DEFAULT_CHATS_DIR): string {
  const [year, month] = dateStr.split('-');
  return `${chatsDir}/${year}/${month}/${dateStr}-${slug}.md`;
}

/** `chats/2026/11/2026-11-25-slug.md` → `2026-11-25`; null when the name carries no date. */
export function dayOfChat(id: string): string | null {
  return /^(\d{4}-\d{2}-\d{2})/u.exec(id.split('/').pop() ?? '')?.[1] ?? null;
}

/**
 * First free path for a new chat: `-2`, `-3` … against the sibling names
 * (NOT copy-style " copy" — a chat note's name should stay a clean slug).
 */
export function uniqueChatPath(path: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  if (!taken.has(path)) {
    return path;
  }
  const dot = path.lastIndexOf('.');
  const stem = dot === -1 ? path : path.slice(0, dot);
  const ext = dot === -1 ? '' : path.slice(dot);
  for (let i = 2; ; i++) {
    const candidate = `${stem}-${i}${ext}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}

/**
 * Chat title → kebab-case slug (the meeting-slug algorithm, copied —
 * cross-plugin imports are banned). Falls back to `'chat'`.
 */
const LEADING_NOISE =
  /^\s*(?:re|fw|fwd|aw|wg|updated|accepted|declined|tentative|canceled|cancelled)\s*:\s*/i;
const COMBINING_MARKS = /[̀-ͯ]/g;
const MAX_SLUG_LENGTH = 60;

export function slugifyChatTitle(title: string): string {
  let text = (title ?? '').toLowerCase();
  let stripped = text.replace(LEADING_NOISE, '');
  while (stripped !== text) {
    text = stripped;
    stripped = text.replace(LEADING_NOISE, '');
  }
  const slug = text
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (slug.length <= MAX_SLUG_LENGTH) {
    return slug === '' ? 'chat' : slug;
  }
  const head = slug.slice(0, MAX_SLUG_LENGTH);
  const lastDash = head.lastIndexOf('-');
  const capped = (lastDash > 0 ? head.slice(0, lastDash) : head).replace(/-$/, '');
  return capped === '' ? 'chat' : capped;
}
