/**
 * Pia's change to a note as one change with its places (req-654, ADR-0124;
 * req-830: one `vault_edit` call is one change): the ADR-0113 suggestions,
 * cut into **places** — each run of changed lines, and inside it each run of
 * changed words; a sentence changed in more than one run is one place over
 * the whole sentence (D-280, `sentence-units.ts`) —
 * that together are one change the owner accepts, rejects or answers with
 * one click, whole or not at all. Pure: the note's text and the proposed text in,
 * sidecar edits out — the store is `change-store.ts`.
 */
import { hunksOf, sectionAt, type ProposedChange } from './suggestions';
import { lineAt, lineStarts } from './text-positions';
import { wholeSentences, type Cut } from './sentence-units';

/** Above this many token pairs a hunk is not split by words (the LCS table would be too large). */
const WORD_DIFF_LIMIT = 250_000;

const TOKEN = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;
const WORDLIKE = /[\p{L}\p{N}_]/u;

interface Token {
  readonly text: string;
  readonly at: number;
}

function tokensOf(text: string, offset: number): Token[] {
  return [...text.matchAll(TOKEN)].map((m) => ({ text: m[0], at: offset + (m.index ?? 0) }));
}

type Op = { readonly kind: 'same'; readonly a: Token } | { readonly kind: 'del'; readonly a: Token } | { readonly kind: 'add'; readonly b: Token };

function tokenOps(a: readonly Token[], b: readonly Token[]): Op[] {
  const n = a.length;
  const m = b.length;
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i].text === b[j].text ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i].text === b[j].text) {
      ops.push({ kind: 'same', a: a[i++] });
      j++;
    } else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) {
      ops.push({ kind: 'add', b: b[j++] });
    } else {
      ops.push({ kind: 'del', a: a[i++] });
    }
  }
  return ops;
}

/**
 * The word-level cuts of one hunk. Two changed runs separated only by
 * spaces and punctuation stay one change ("a b" → "x y" is one card, not
 * two); a word that stays the same separates them.
 */
function cutsOf(base: string, after: string, hunk: { from: number; to: number; afterFrom: number; afterTo: number }): Cut[] {
  const a = tokensOf(base.slice(hunk.from, hunk.to), hunk.from);
  const b = tokensOf(after.slice(hunk.afterFrom, hunk.afterTo), hunk.afterFrom);
  if (a.length * b.length > WORD_DIFF_LIMIT) {
    return [{ from: hunk.from, to: hunk.to, proposed: after.slice(hunk.afterFrom, hunk.afterTo) }];
  }
  const cuts: Cut[] = [];
  let open: Cut | null = null;
  let pending: Token[] = [];
  let cursor = hunk.from;
  for (const op of tokenOps(a, b)) {
    if (op.kind === 'same') {
      if (open !== null) {
        pending.push(op.a);
        if (WORDLIKE.test(op.a.text)) {
          cuts.push(open);
          open = null;
          pending = [];
        }
      }
      cursor = op.a.at + op.a.text.length;
      continue;
    }
    if (open !== null && pending.length > 0) {
      // Only spaces or punctuation stood between: they join the change on both sides.
      const joined = pending.map((t) => t.text).join('');
      open.to = pending[pending.length - 1].at + pending[pending.length - 1].text.length;
      open.proposed += joined;
      pending = [];
    }
    if (open === null) {
      open = { from: cursor, to: cursor, proposed: '' };
    }
    if (op.kind === 'del') {
      open.to = op.a.at + op.a.text.length;
      cursor = open.to;
    } else {
      open.proposed += op.b.text;
    }
  }
  if (open !== null) {
    cuts.push(open);
  }
  return cuts;
}

/** An insertion needs a passage to stand after: the word before it on its line, else the line before. */
function placed(base: string, cut: Cut): Omit<ProposedChange, 'section'> {
  if (cut.from !== cut.to) {
    return { from: cut.from, to: cut.to, proposed: cut.proposed, insertAfter: false };
  }
  const at = cut.from;
  if (at === 0) {
    let end = 0;
    while (end < base.length && !/\s/.test(base[end])) {
      end++;
    }
    return { from: 0, to: end, proposed: cut.proposed + base.slice(0, end), insertAfter: false };
  }
  const lineStart = base.lastIndexOf('\n', at - 1) + 1;
  if (lineStart < at) {
    let from = at;
    while (from > lineStart && !WORDLIKE.test(base[from - 1])) {
      from--;
    }
    while (from > lineStart && WORDLIKE.test(base[from - 1])) {
      from--;
    }
    return { from, to: at, proposed: cut.proposed, insertAfter: true };
  }
  const prevStart = base.lastIndexOf('\n', Math.max(0, lineStart - 2)) + 1;
  return { from: prevStart === lineStart ? 0 : prevStart, to: at, proposed: cut.proposed, insertAfter: true };
}

/**
 * The change from `base` to `after`, cut into its **places** (word-level
 * inside a sentence, the whole sentence where it changes in more than one
 * run), in document order — together the places of one change
 * ({@link writeChange}).
 */
export function proposeTrackedChanges(base: string, after: string): ProposedChange[] {
  if (base === after) {
    return [];
  }
  const cuts = hunksOf(base, after).flatMap((hunk) => cutsOf(base, after, hunk));
  const out: ProposedChange[] = [];
  // A sentence changed in more than one place is one place over the whole sentence.
  for (const cut of wholeSentences(base, cuts)) {
    if (cut.from === cut.to && cut.proposed === '') {
      continue;
    }
    const change = placed(base, cut);
    out.push({ section: sectionAt(base, lineAt(lineStarts(base), change.from)).heading, ...change });
  }
  return out.sort((x, y) => x.from - y.from);
}
