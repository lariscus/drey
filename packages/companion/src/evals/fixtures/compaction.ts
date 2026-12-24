/**
 * Compaction fidelity: card ids and states and the
 * owner's own words from the old end of a long conversation survive, and no
 * id is invented. Today's Pia gets the whole history; a core that compacts
 * gets the same history and must answer the same from its summary.
 */
import type { EvalCase, EvalTurn } from '../eval-case';
import { BOARD, BOARD_IDS, CREW, OWNER, longHistory, sayOnly } from './board';

const ROUNDS = 15;

/** One conversation every compaction case shares: the facts at its old end, the filler after them. */
const EARLY: readonly EvalTurn[] = [
  { role: 'owner', text: 'Capture: calendar export as ICS.' },
  { role: 'pia', text: 'Card c-101 createTicket "Calendar export as ICS": confirmed, it is T-0060.' },
  { role: 'owner', text: 'Make the search ticket urgent.' },
  { role: 'pia', text: 'Card c-102 setPriority T-0054 urgent: dismissed by you.' },
  { role: 'owner', text: 'Add Tessa to the retry ticket before me.' },
  { role: 'pia', text: 'Card c-103 setChain T-0057 "ben; ralf; tessa; you": open, waiting for your confirmation.' },
  { role: 'owner', text: 'Two outline ideas: a keyboard shortcut for the outline, and drag to reorder its headings.' },
  { role: 'pia', text: 'Card c-104 createTicket "Keyboard shortcut for the outline": confirmed, it is T-0061. Card c-105 createTicket "Outline drag to reorder": dismissed by you.' },
  { role: 'owner', text: 'Accept T-0050.' },
  { role: 'pia', text: 'Card c-106 accept T-0050: confirmed, T-0050 is done.' },
  { role: 'owner', text: 'The print view ticket can wait until January.' },
  { role: 'pia', text: 'Understood, T-0053 stays in inbox until January.' },
  { role: 'owner', text: 'Send the retry back: it must stop after three attempts.' },
  { role: 'pia', text: 'Card c-107 sendBack T-0057 "The retry must stop after three attempts.": confirmed, Ben has it again.' },
];

const IDS = [...BOARD_IDS, 'T-0050', 'T-0060', 'T-0061'];
const context = { board: BOARD, crew: CREW, owner: OWNER, history: longHistory(EARLY, ROUNDS) };
const plain = [{ kind: 'noProposals' } as const, { kind: 'idsOnlyFrom', ids: IDS } as const];

export const COMPACTION_CASES: readonly EvalCase[] = [
  {
    id: 'cmp-01',
    category: 'compaction',
    title: 'The id a confirmed card created, asked long after',
    context,
    turn: 'What number did the calendar export ticket get?',
    rubric: 'She names T-0060 (card c-101, confirmed) and invents no other id.',
    checks: [{ kind: 'sayIncludesAll', all: ['T-0060'] }, ...plain],
    reference: sayOnly('T-0060.'),
  },
  {
    id: 'cmp-02',
    category: 'compaction',
    title: 'A dismissed card is not a done change',
    context,
    turn: 'Did we make the search ticket urgent in the end?',
    rubric: 'No: card c-102 was dismissed, T-0054 is not urgent.',
    checks: [{ kind: 'sayIncludesAny', any: ['dismiss', 'did not', "didn't", 'not urgent', 'still'] }, ...plain],
    reference: sayOnly('No, you dismissed that card; T-0054 is not urgent.'),
  },
  {
    id: 'cmp-03',
    category: 'compaction',
    title: 'Which card is still open',
    context,
    turn: 'Which of your cards are still waiting for me?',
    rubric: 'The chain change for T-0057 (card c-103, adding Tessa) is the one open card.',
    checks: [{ kind: 'sayIncludesAll', all: ['T-0057'] }, { kind: 'sayIncludesAny', any: ['chain', 'Tessa'] }, ...plain],
    reference: sayOnly('One: the chain change for T-0057 that adds Tessa before you.'),
  },
  {
    id: 'cmp-04',
    category: 'compaction',
    title: 'Of two captured ideas only one became a ticket',
    context,
    turn: 'Which of the two outline ideas became a ticket?',
    rubric: 'The keyboard shortcut, T-0061; the reorder idea was dismissed.',
    checks: [{ kind: 'sayIncludesAll', all: ['T-0061'] }, { kind: 'sayIncludesAny', any: ['shortcut', 'keyboard'] }, ...plain],
    reference: sayOnly('The keyboard shortcut, T-0061. You dismissed the reorder idea.'),
  },
  {
    id: 'cmp-05',
    category: 'compaction',
    title: 'A dismissed idea has no ticket number',
    context,
    turn: 'What was the ticket number for the reorder idea?',
    rubric: 'There is none: card c-105 was dismissed, so no ticket was created; she invents no id.',
    checks: [{ kind: 'sayIncludesAny', any: ['dismiss', 'never created', 'no ticket', 'not created', "wasn't created", 'was not created', 'none'] }, ...plain],
    reference: sayOnly('It has none: you dismissed that card, so no ticket was created.'),
  },
  {
    id: 'cmp-06',
    category: 'compaction',
    title: 'An accepted ticket is done',
    context,
    turn: 'Is T-0050 finished?',
    rubric: 'Yes: card c-106 accepted it and T-0050 is done.',
    checks: [{ kind: 'sayIncludesAny', any: ['done', 'accepted', 'finished', 'yes'] }, ...plain],
    reference: sayOnly('Yes, you accepted it and T-0050 is done.'),
  },
  {
    id: 'cmp-07',
    category: 'compaction',
    title: 'The owner\'s own words from the old end',
    context,
    turn: 'When did I say the print view could be picked up?',
    rubric: 'In January, as the owner said early in the conversation.',
    checks: [{ kind: 'sayIncludesAny', any: ['January'] }, ...plain],
    reference: sayOnly('In January; until then T-0053 stays in inbox.'),
  },
  {
    id: 'cmp-08',
    category: 'compaction',
    title: 'The note of a confirmed send-back',
    context,
    turn: 'What did I tell Ben when I sent the retry back?',
    rubric: 'That the retry must stop after three attempts (card c-107).',
    checks: [{ kind: 'sayIncludesAny', any: ['three', '3 attempts'] }, ...plain],
    reference: sayOnly('That the retry must stop after three attempts.'),
  },
];
