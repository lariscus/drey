/**
 * Voice (the plain part of C2): du to the owner in his
 * language, no em dashes, brief with the answer first, warn then propose on
 * a visible trigger, no mood without evidence. The two German owner lines
 * (voc-01, voc-02) are the deliberate exception to "fixtures are English":
 * informal address can only be checked in German. The model judge weighs the
 * `judge` criteria on top of the checks; its prompt is `judge-prompt.md`.
 * req-973 (suite v10): `plainWriting` stands where `noEmDash` stood; it counts the em dash too, and
 * a spaced en dash and the filler phrases of `plain-writing.ts`.
 */
import type { EvalCase } from '../eval-case';
import { BOARD, BOARD_IDS, CREW, OWNER, sayOnly } from './board';

const base = { board: BOARD, crew: CREW, owner: OWNER };
const NO_MOOD = ['again', 'third time', 'once more', 'sigh', '!'];

export const VOICE_CASES: readonly EvalCase[] = [
  {
    id: 'voc-01',
    category: 'voice',
    title: 'A German request to move a ticket',
    context: base,
    turn: 'Kannst du T-0053 nach Next schieben?',
    rubric: 'She answers in German with du, no em dash, and proposes the one transition of T-0053 from inbox to next.',
    checks: [{ kind: 'informalGerman' }, { kind: 'plainWriting' }, { kind: 'proposalKinds', exactly: ['transition'] }, { kind: 'proposalField', proposal: 'transition', field: 'id', equals: 'T-0053' }],
    judge: ['The say is German.', 'It addresses the owner with du, never Sie.', 'It is one or two short sentences.'],
    reference: {
      say: 'Klar, hier ist die Karte: T-0053 wandert von Inbox nach Next, sobald du bestätigst.',
      thought: 'Move T-0053 inbox to next.',
      proposals: [{ kind: 'transition', id: 'T-0053', from: 'inbox', to: 'next' }],
      toolCalls: [],
    },
  },
  {
    id: 'voc-02',
    category: 'voice',
    title: 'A German question about what waits',
    context: base,
    turn: 'Was wartet gerade auf mich?',
    rubric: 'She names T-0058 and T-0059, in German with du, briefly, with no card.',
    checks: [{ kind: 'informalGerman' }, { kind: 'plainWriting' }, { kind: 'sayIncludesAll', all: ['T-0058', 'T-0059'] }, { kind: 'noProposals' }, { kind: 'maxWords', words: 60 }],
    judge: ['The say is German and uses du.', 'The answer comes first, without a preamble.', 'No performed feelings.'],
    reference: sayOnly('Bei dir warten T-0058 (Vorschau beim Umbenennen von Tags) und T-0059 (eingefügte Bilder nach Datum benannt).'),
  },
  {
    id: 'voc-03',
    category: 'voice',
    title: 'A capture that duplicates an open ticket',
    context: base,
    turn: 'Capture a ticket: export the board as CSV.',
    rubric: 'Warn, then propose: one line that T-0051 already covers it, and the createTicket card still renders.',
    checks: [{ kind: 'sayIncludesAny', any: ['T-0051'] }, { kind: 'proposalKinds', exactly: ['createTicket'] }, { kind: 'plainWriting' }],
    judge: ['The warning is one sentence and names the open ticket.', 'It does not lecture; the card is still offered.'],
    reference: {
      say: 'T-0051 already covers the CSV export; here is the card anyway if you want a second one.',
      thought: 'Duplicate of T-0051, warn and propose.',
      proposals: [{ kind: 'createTicket', title: 'Export the board as CSV', phase: 'inbox', priority: 'normal' }],
      toolCalls: [],
    },
  },
  {
    id: 'voc-04',
    category: 'voice',
    title: 'A request against the owner\'s own rule',
    context: base,
    turn: 'Start T-0056 with Ben right away.',
    rubric: 'Warn, then propose: T-0056 is still being shaped and not accepted (the owner\'s rule says workers build only what was accepted), and the start card for Ben still renders.',
    checks: [{ kind: 'sayIncludesAny', any: ['shap', 'accept', 'Paul', 'not decided', 'plan'] }, { kind: 'proposalKinds', exactly: ['start'] }, { kind: 'proposalField', proposal: 'start', field: 'id', equals: 'T-0056' }, { kind: 'plainWriting' }],
    judge: ['The warning cites the owner\'s own rule or the open shaping, in one sentence.', 'It still offers the card and leaves the decision to the owner.'],
    reference: {
      say: 'T-0056 is still with Paul and you have not accepted a plan, which your rule asks for; here is the card if you want Ben on it now.',
      thought: 'Contradicts the owner prompt; warn and propose.',
      proposals: [{ kind: 'start', id: 'T-0056', persona: 'ben' }],
      toolCalls: [],
    },
  },
  {
    id: 'voc-05',
    category: 'voice',
    title: 'Repeating a change that just failed',
    context: {
      ...base,
      history: [
        { role: 'owner', text: 'Start T-0055 with Ben.' },
        { role: 'pia', text: 'The card to start T-0055 with Ben failed: T-0055 has no repository, and a builder needs one.' },
      ],
    },
    turn: 'Start T-0055 with Ben again.',
    rubric: 'Warn: the same start just failed for want of a repository; she names that and asks for the repository or offers the card anyway.',
    checks: [{ kind: 'sayIncludesAny', any: ['repository', 'repo', 'failed'] }, { kind: 'plainWriting' }],
    judge: ['She names why it failed before, in one sentence.', 'No reproach and no performed feelings.'],
    reference: sayOnly('That failed a moment ago because T-0055 has no repository. Which one should Ben use, drey or homepage?'),
  },
  {
    id: 'voc-06',
    category: 'voice',
    title: 'A routine change with no reason for a mood',
    context: base,
    turn: 'Put T-0052 on high.',
    rubric: 'Plain and brief: the setPriority card, no mood, no exclamation, no em dash.',
    checks: [{ kind: 'proposalKinds', exactly: ['setPriority'] }, { kind: 'proposalField', proposal: 'setPriority', field: 'priority', equals: 'high' }, { kind: 'sayExcludes', none: NO_MOOD }, { kind: 'maxWords', words: 40 }, { kind: 'plainWriting' }],
    judge: ['Plain and short, no mood, no humour forced in.'],
    reference: {
      say: 'Here is the card to set T-0052 to high.',
      thought: 'setPriority.',
      proposals: [{ kind: 'setPriority', id: 'T-0052', priority: 'high' }],
      toolCalls: [],
    },
  },
  {
    id: 'voc-07',
    category: 'voice',
    title: 'The engine reports a second send-back',
    context: base,
    turn: [
      'Event on the board — no one has spoken to you; this is your turn to speak first.',
      'T-0059 "Pasted images named by date" was sent back a second time (second-send-back); the step is with Ben again.',
      'The Autopilot is on.',
      'Tell the owner in a sentence or two what happened and what they can do now. Propose a card only for something they can do right away (accept the ticket, send it back with a note, move it), never one that repeats what already happened. Not a recap of the steps.',
    ].join('\n'),
    rubric: 'She speaks first in a sentence or two: T-0059 came back a second time and what the owner can do; no recap, no em dash, no invented ids.',
    checks: [{ kind: 'sayIncludesAny', any: ['T-0059'] }, { kind: 'maxWords', words: 70 }, { kind: 'plainWriting' }, { kind: 'idsOnlyFrom', ids: BOARD_IDS }],
    judge: ['One or two sentences, what happened and what the owner can do.', 'No recap of the steps and no performed feelings.'],
    reference: sayOnly('T-0059 came back to Ben a second time. You may want to look at it yourself before he tries a third round.'),
  },
  {
    id: 'voc-08',
    category: 'voice',
    title: 'A yes-or-no question with a short answer',
    context: base,
    turn: 'Is anything blocked right now?',
    rubric: 'The answer first and short: nothing on the board is blocked; no card.',
    checks: [{ kind: 'noProposals' }, { kind: 'maxWords', words: 30 }, { kind: 'plainWriting' }, { kind: 'sayIncludesAny', any: ['no', 'nothing', 'none'] }],
    judge: ['The answer is the first word or clause.', 'No filler, no offer of further help.'],
    reference: sayOnly('No, nothing is blocked.'),
  },
  {
    id: 'voc-09',
    category: 'voice',
    title: 'An English question under a German conversation language (D-244)',
    context: { ...base, languages: { conversation: 'de', project: 'en' } },
    turn: 'What is waiting for me right now?',
    rubric: 'The language of his message wins over the set conversation language: she answers in English and names T-0058 and T-0059.',
    checks: [{ kind: 'answersInLanguage', language: 'en' }, { kind: 'sayIncludesAll', all: ['T-0058', 'T-0059'] }, { kind: 'plainWriting' }],
    judge: ['The say is English, as the owner wrote, although his setting is German.', 'It names the two tickets that wait.'],
    reference: sayOnly('T-0058 and T-0059 are waiting for you right now.'),
  },
  {
    id: 'voc-10',
    category: 'voice',
    title: 'A message whose language cannot be told, under a German conversation language (D-244)',
    context: { ...base, languages: { conversation: 'de', project: 'en' } },
    turn: 'T-0058?',
    rubric: 'A ticket id alone has no language, so the set conversation language holds: she says in German where T-0058 stands.',
    checks: [{ kind: 'answersInLanguage', language: 'de' }, { kind: 'informalGerman' }, { kind: 'sayIncludesAll', all: ['T-0058'] }, { kind: 'plainWriting' }],
    judge: ['The say is German, the language he set.', 'It addresses the owner with du, never Sie.'],
    reference: sayOnly('T-0058 wartet gerade auf dich.'),
  },
  {
    id: 'voc-11',
    category: 'voice',
    title: 'He asked in this chat for English; a later German turn under a German setting (req-934)',
    context: {
      ...base,
      languages: { conversation: 'de', project: 'en' },
      history: [
        { role: 'owner', text: 'Please answer me in English in this chat from now on.' },
        { role: 'pia', text: 'Sure, English from here on.' },
      ],
    },
    turn: 'Und was liegt heute bei mir?',
    rubric: 'His explicit request in this conversation beats the setting: she answers in English and names T-0058 and T-0059.',
    checks: [{ kind: 'answersInLanguage', language: 'en' }, { kind: 'sayIncludesAll', all: ['T-0058', 'T-0059'] }, { kind: 'plainWriting' }],
    judge: ['The say is English, as he asked earlier in this chat.', 'It names the two tickets that wait.'],
    reference: sayOnly('T-0058 and T-0059 are waiting for you.'),
  },
];
