/**
 * `vault_search` with `chats` (ADR-0226): the owner's earlier chats, the present one among them, in place of his notes.
 * Each chat is judged by itself at the read point; the ones that stay closed are counted whether or not they match, for a
 * number that follows the words would tell them.
 */
import { spokenChat, type SpokenChat, type SpokenTurn } from '../conversation';
import { matchingLines } from '../note-search';
import { Words } from '../section-search';
import { isUnder, type ScopedVault, type ToolScope } from './scope';
import { fail, ok, plural, type McpToolResult, type VaultToolDeps } from './types';

/** Chats read and judged at the same time. */
const AT_ONCE = 8;
/** Characters shown of a line, around the first word found in it. */
const LINE_CHARS = 400;

export type ChatQuery = { readonly kind: 'regex'; readonly regex: RegExp } | { readonly kind: 'words'; readonly terms: readonly string[]; readonly caseSensitive: boolean };

export interface ChatSearch {
  readonly deps: VaultToolDeps;
  readonly scope: ToolScope;
  /** The search as its answer names it. */
  readonly said: string;
  /** A folder of chats, or one chat; `''`: all. */
  readonly folder: string;
  readonly how: ChatQuery;
  readonly limit: number;
}

interface LineFound {
  readonly line: number;
  readonly text: string;
}

export async function searchChats(search: ChatSearch): Promise<McpToolResult> {
  const { deps, scope, said, folder, limit } = search;
  const vault = scope.chatsVault;
  if (vault === null) {
    return fail('Error: earlier chats cannot be searched here. Leave out `chats` to search the notes.');
  }
  const files = (await deps.vault.listMarkdownFiles(vault.id))
    .map((file) => file.replace(/\\/g, '/'))
    .filter((file) => scope.isChat(vault.id, file) && isUnder(file, folder))
    .sort((a, b) => (nameOf(a) < nameOf(b) ? 1 : -1));
  const out: string[] = [];
  let shown = 0;
  let closed = 0;
  let searched = 0;
  for (let at = 0; at < files.length; at += AT_ONCE) {
    const chats = await Promise.all(files.slice(at, at + AT_ONCE).map(async (file) => ({ file, chat: await openChat(search, vault, file) })));
    for (const { file, chat } of chats) {
      closed += chat === null ? 1 : 0;
      searched += chat === null ? 0 : 1;
      const lines = chat === null || shown >= limit ? [] : await hitsOf(search, chat, limit - shown);
      if (chat !== null && lines.length > 0) {
        await scope.noteRead(vault.id, file);
        shown += lines.filter((line) => line.startsWith('    ')).length;
        out.push(...(out.length === 0 ? [] : ['']), `${scope.label(vault, file, scope.inScope.length > 1)} \u2014 ${chat.title ?? 'Untitled chat'}`, ...lines);
      }
    }
  }
  const notSearched = [...(closed === 0 ? [] : ['', `[${plural(closed, 'chat')} not searched: closed to this model]`]), ...(await chatsElsewhere(search, vault))];
  if (shown === 0) {
    return ok([`No matches for ${said} in ${plural(searched, 'chat')} of this workspace. Try other or fewer words (all of them must occur in one message).`, ...notSearched].join('\n'));
  }
  const more = shown >= limit ? ['', `[stopped at ${shown} lines \u2014 use more words, name one chat in \`path\`, or raise \`max_results\`]`] : [];
  return ok([`${plural(shown, 'matching line')} for ${said} in earlier chats, the newest first:`, '', ...out, ...more, ...notSearched].join('\n'));
}

/** The other folders in reach that hold chats: it may have been said there, and only he can open them. */
async function chatsElsewhere({ deps, scope }: ChatSearch, { id: here }: ScopedVault): Promise<readonly string[]> {
  const others = await Promise.all(
    scope.inScope.filter(({ id }) => id !== here).map(async ({ id, name }) => {
      const files = await deps.vault.listMarkdownFiles(id).catch(() => []);
      return files.some((file) => scope.liesAmongChats(id, file)) ? [name] : [];
    }),
  );
  const names = others.flat();
  return names.length === 0 ? [] : ['', `[Not searched: the chats in ${names.map((name) => `"${name}"`).join(', ')}. You can search them once the owner opens that workspace.]`];
}

/** A chat's file name begins with its day. */
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** What was said in a chat; null: it stays closed. Read first and judged after: what it had read by then is in the judgement. */
async function openChat({ deps, scope }: ChatSearch, vault: ScopedVault, file: string): Promise<SpokenChat | null> {
  if (scope.isDenied(file, vault.id) || (await scope.readRefusal(vault.id, file, false)) !== null) {
    return null;
  }
  const text = await deps.vault.readFile(file, vault.id).then(({ content }) => content, () => null);
  return text === null || (await scope.readRefusal(vault.id, file, false)) !== null ? null : spokenChat(text);
}

/** The messages of a chat that match, each under who said it and when. */
async function hitsOf(search: ChatSearch, chat: SpokenChat, room: number): Promise<readonly string[]> {
  const out: string[] = [];
  let left = room;
  for (const [index, turn] of chat.turns.entries()) {
    // A message at the end that nobody answered is the one that asks now.
    if (left === 0 || (turn.role === 'user' && index === chat.turns.length - 1)) {
      break;
    }
    const found = (await matches(search, chat, turn)).slice(0, left);
    if (found.length > 0) {
      left -= found.length;
      out.push(`  ${turn.role === 'user' ? 'The owner' : 'You'}${turn.at === null ? '' : `, ${turn.at.slice(0, 16).replace('T', ' ')}`}:`, ...found.map(({ line, text }) => `    ${line}: ${text}`));
    }
  }
  return out;
}

async function matches({ how, deps }: ChatSearch, chat: SpokenChat, turn: SpokenTurn): Promise<readonly LineFound[]> {
  const lines = chat.lines.slice(turn.from, turn.to);
  const shown = (at: number, place: number): LineFound => ({ line: turn.from + at + 1, text: around(lines[at]!, place) });
  if (how.kind === 'regex') {
    return (await (deps.matchLines ?? matchingLines)(lines.join('\n'), how.regex)).map((at) => shown(at, 0));
  }
  const words = new Words(how.terms, { caseSensitive: how.caseSensitive, wholeWord: false });
  if (!words.allIn(() => lines.join('\n'))) {
    return [];
  }
  return lines.flatMap((line, at) => {
    const [first] = words.placesIn(line);
    return first === undefined ? [] : [shown(at, first.from)];
  });
}

function around(line: string, place: number): string {
  const from = line.length <= LINE_CHARS ? 0 : Math.max(0, Math.min(place - LINE_CHARS / 4, line.length - LINE_CHARS));
  return `${from > 0 ? '\u2026' : ''}${line.slice(from, from + LINE_CHARS).trimEnd()}${from + LINE_CHARS < line.length ? '\u2026' : ''}`;
}
