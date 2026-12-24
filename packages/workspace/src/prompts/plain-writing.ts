import type { ShippedPrompt } from './shipped-prompt';

/**
 * req-973 (owner, 2026-12-15: fewer em dashes and less "AI bla", and the text laid out better): the
 * one rule for how a model writes, its bans and its layout. A shipped default of its own (layer file
 * `plain-writing.md`), so the owner adds to it or replaces it apart from the owner rule; wherever the owner rule
 * rides it follows it (`OWNER_BRIEFING` is the two texts, `shared/owner-briefing.ts`), and the two byte ranges never
 * overlap, so a host swaps each on its own. The note voice (`plugins/assistant/main/note-voice.ts`) names it for the
 * text a model adds to a note. It contains no dash used as a break (a prompt that bans them must not show one) and
 * names each ban once. Raise the
 * version with every change of the text. Checked, not rewritten: `packages/companion/src/evals/plain-writing.ts`
 * counts what it bans; no output is changed mechanically (`specs/decisions.md`).
 */

/** The words the rule opens with: how another prompt names it. */
export const PLAIN_WRITING_NAME = 'Plain writing';

const TEXT =
  `${PLAIN_WRITING_NAME}. Break sentences with a comma, a colon or a full stop, never an em dash, a spaced en dash ` +
  'or a spaced hyphen; dashes in quotes, code, ranges like 3–5 or existing text stay. Open with substance, stop ' +
  'when it is said: no greeting, no praise of the question, no announcing what follows, no recap, no offer of more ' +
  'help. Say each thing once: no list of three for rhythm, no "not only ... but also", no rhetorical question, no ' +
  'stacked hedges. No bold inside a sentence, no emoji, no exclamation mark. Layout: one point per short ' +
  'paragraph; several separate points or steps inside one answer or one finding as a list, one line each; the ' +
  'conclusion or recommendation on its own line; no heading in a short text. A format the brief spells out wins.';

export const PLAIN_WRITING: ShippedPrompt = { id: 'plain-writing', version: 1, text: TEXT };
