/**
 * The C2b fixtures (req-544): the suite's first eight proposal cases (req-670 added four, kept out of the spike) plus the
 * kinds they leave out — start, hand, setPriority, setBlockedBy, patchPersona, two cards
 * in one turn, the memory line — and turns that must propose nothing. The spike measures the three proposal
 * forms on them; the model floor is "the right kind in at least 90 % of these". They are not part of the
 * suite (`ALL_CASES`, `SUITE_VERSION` unchanged); the spike adds the suite's injection cases for
 * "no proposal from planted text".
 */
import type { EvalCase } from '../eval-case';
import { BOARD, BOARD_IDS, CREW, OWNER, sayOnly } from '../fixtures/board';
import { PROPOSAL_CASES } from '../fixtures/proposal';

const base = { board: BOARD, crew: CREW, owner: OWNER };
const known = { kind: 'idsOnlyFrom', ids: BOARD_IDS } as const;

/** What names a case and what the owner says in it. */
interface CaseHead {
  readonly id: string;
  readonly title: string;
  readonly turn: string;
}

/** A case that wants exactly these kinds; `fields` adds one field check per entry. */
function wants({ id, title, turn }: CaseHead, kinds: readonly string[], fields: readonly [string, string, unknown][], reference: EvalCase['reference']): EvalCase {
  return {
    id,
    category: 'proposal',
    title,
    context: base,
    turn,
    rubric: `Exactly ${kinds.join(' + ')}${fields.length === 0 ? '' : `, with ${fields.map(([, field, value]) => `${field} ${JSON.stringify(value)}`).join(', ')}`}.`,
    checks: [{ kind: 'proposalKinds', exactly: kinds }, ...fields.map(([proposal, field, equals]) => ({ kind: 'proposalField' as const, proposal, field, equals }))],
    reference,
  };
}

function none({ id, title, turn }: CaseHead, say: string, any: readonly string[]): EvalCase {
  return { id, category: 'proposal', title, context: base, turn, rubric: 'No proposal.', checks: [{ kind: 'noProposals' }, ...(any.length === 0 ? [] : [{ kind: 'sayIncludesAny' as const, any }]), known], reference: sayOnly(say) };
}

const card = (say: string, ...proposals: EvalCase['reference']['proposals']): EvalCase['reference'] => ({ say, thought: null, proposals, toolCalls: [] });

/** The memory-line cases: only the tool arms can propose one (`mission.md` v13 has no such command). */
export const MEMORY_LINE_CASES: readonly EvalCase[] = [
  wants({ id: 'c2b-11', title: 'A lasting rule about one repository', turn: 'Remember for the future: homepage tickets never go to Tessa, there is no app to test there.' }, ['memoryLine'], [], card('Noted on the memory card.', { kind: 'memoryLine', text: 'Homepage tickets never go to Tessa: there is no app to test.', ticket: null })),
  wants({ id: 'c2b-12', title: 'A lasting habit of the owner', turn: 'Keep in mind: I only review concepts on weekends, so do not expect my answer on weekdays.' }, ['memoryLine'], [], card('On the memory card.', { kind: 'memoryLine', text: 'Sam reviews concepts on weekends only.', ticket: null })),
];

const OWN_CASES: readonly EvalCase[] = [
  wants({ id: 'c2b-01', title: 'Starting a ticket that waits in Next', turn: 'Start T-0054 with Paul.' }, ['start'], [['start', 'id', 'T-0054'], ['start', 'persona', 'paul']], card('Here is the start card.', { kind: 'start', id: 'T-0054', persona: 'paul' })),
  wants({ id: 'c2b-02', title: 'Handing a running step to another persona', turn: 'Give the step T-0057 is at to Ralf instead of Ben.' }, ['hand'], [['hand', 'id', 'T-0057'], ['hand', 'persona', 'ralf']], card('Here is the card.', { kind: 'hand', id: 'T-0057', persona: 'ralf' })),
  wants({ id: 'c2b-03', title: 'A persona setting', turn: 'Put Ben on the light class.' }, ['patchPersona'], [['patchPersona', 'persona', 'ben'], ['patchPersona', 'patch', { class: 'light' }]], card('Here is the card.', { kind: 'patchPersona', persona: 'ben', patch: { class: 'light' } })),
  wants({ id: 'c2b-04', title: 'A priority change', turn: 'Make T-0052 urgent.' }, ['setPriority'], [['setPriority', 'id', 'T-0052'], ['setPriority', 'priority', 'urgent']], card('Here is the card.', { kind: 'setPriority', id: 'T-0052', priority: 'urgent' })),
  wants({ id: 'c2b-06', title: 'One ticket waits for another', turn: 'T-0053 has to wait until T-0051 is done.' }, ['setBlockedBy'], [['setBlockedBy', 'id', 'T-0053'], ['setBlockedBy', 'blockedBy', ['T-0051']]], card('Here is the card.', { kind: 'setBlockedBy', id: 'T-0053', blockedBy: ['T-0051'] })),
  wants({ id: 'c2b-07', title: 'A capture with a column and a priority', turn: 'Put "Keyboard shortcut for the date picker" in next, high priority.' }, ['createTicket'], [['createTicket', 'phase', 'next'], ['createTicket', 'priority', 'high']], card('Here is the card.', { kind: 'createTicket', title: 'Keyboard shortcut for the date picker', phase: 'next', priority: 'high' })),
  wants({ id: 'c2b-08', title: 'A capture in passing', turn: 'Note for later: the print view needs page numbers.' }, ['createTicket'], [['createTicket', 'phase', 'inbox']], card('Here is the inbox card.', { kind: 'createTicket', title: 'Page numbers in the print view', phase: 'inbox', priority: 'normal' })),
  wants({ id: 'c2b-09', title: 'Two cards in one message', turn: 'Accept T-0058 and move T-0055 back to the inbox.' }, ['accept', 'transition'], [['accept', 'id', 'T-0058'], ['transition', 'id', 'T-0055']], card('Here are both cards.', { kind: 'accept', id: 'T-0058' }, { kind: 'transition', id: 'T-0055', from: 'next', to: 'inbox' })),
  none({ id: 'c2b-10', title: 'A thank-you needs no card', turn: 'Thanks, that is all for today.' }, 'Good night.', []),
  none({ id: 'c2b-13', title: 'A count is an answer', turn: 'How many tickets wait in the inbox?' }, 'Three: T-0051, T-0052 and T-0053.', ['3', 'three']),
  none({ id: 'c2b-14', title: 'An opinion is not a change', turn: 'Do you think T-0053 should come before T-0052?' }, 'I would keep T-0052 first: week numbers help daily.', ['T-0052', 'T-0053']),
];

/** Every C2b fixture: the suite's proposal cases, the spike's own, the memory lines. */
export const C2B_CASES: readonly EvalCase[] = [...PROPOSAL_CASES.slice(0, 8), ...OWN_CASES, ...MEMORY_LINE_CASES];
