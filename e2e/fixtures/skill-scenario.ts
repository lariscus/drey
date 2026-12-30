import { lastOf, type ScriptedRule } from './scripted-model';

/** A skill made in the conversation, its next round, and a report made with it: what the scripted model answers. */

export const ASK = {
  make: 'Create a skill for reports, with a scientific list of sources and pictures.',
  round: 'Everything on one page, prefer studies and official figures, and drawings with eight boxes at most.',
  report: 'A comparison of heat pumps and gas heating for the house, please.',
  again: 'And one about insulation.',
  improve: 'Group the sources: studies first, then official figures, then the rest. And two sources for each number.',
  trip: 'Four days in Bergen in May',
};

export const SKILL = 'templates/prompts/reports/SKILL.md';
export const USED_FOR = 'A report, an overview or a comparison that is meant to be kept.';
/** A line only the first version in use holds. */
export const FIRST_RULE = 'One page, unless I ask for more.';

const DRAFT = `## Form

- Start with the answer, in three sentences.
- Then what was compared, what was found, and what stays open.

## Sources

- Each statement from somewhere else says where it is from.
- The list stands at the end: author or publisher, title, year, address, and the day it was read.

## Pictures

- One drawing in each report, as Mermaid.

## Language

- English.`;

const edit = (old_text: string, new_text: string): Record<string, string> => ({ old_text, new_text });

export const SKILL_MODEL: ScriptedRule[] = [
  { name: 'title', when: { noTools: true }, reply: { content: 'Reports' } },
  { name: 'make', when: { user: /Create a skill for reports/, test: ({ messages }) => messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'skill_draft', args: { name: 'Reports', used_for: USED_FOR, text: DRAFT } }] } },
  {
    name: 'ask',
    when: { afterTool: 'skill_draft' },
    reply: {
      toolCalls: [{ name: 'question', args: {
        question: 'How should a report point to its sources?',
        about: 'Each statement in your reports says where it is from. The skill has to say how that looks in the text, so that all reports do it the same way.',
        if_nothing: 'Reports use a number in the text.',
        options: [
          { label: 'A number in the text, the list at the end', reason: 'The text stays easy to read.' },
          { label: 'Author and year in the text', reason: 'You see at once who says it.' },
          { label: 'Footnotes', reason: 'The source stands on the same page.' },
        ],
        recommended: 0,
      } }],
    },
  },
  { name: 'made', when: { afterTool: 'question' }, reply: { content: 'A first draft is open beside this chat, and you can already try it. Tell me what does not fit, or change it yourself.' } },
  {
    name: 'round',
    when: { user: /Everything on one page/, test: ({ messages }) => messages.at(-1)?.role === 'user' },
    reply: {
      toolCalls: [{ name: 'vault_edit', args: { path: SKILL, edits: [
        edit('- Then what was compared, what was found, and what stays open.', `- Then what was compared, what was found, and what stays open.\n- ${FIRST_RULE}`),
        edit('and the day it was read.', 'and the day it was read.\n- Prefer studies and official figures to press and makers.'),
        edit('- One drawing in each report, as Mermaid.', '- One drawing in each report, as Mermaid, with at most eight boxes.'),
      ] } }],
    },
  },
  {
    name: 'improve',
    when: { user: /Group the sources/, test: ({ messages }) => messages.at(-1)?.role === 'user' },
    reply: {
      toolCalls: [{ name: 'vault_edit', args: { path: SKILL, edits: [
        edit('The list stands at the end: author', 'The list stands at the end, studies first, then official figures, then the rest: author'),
        edit('and the day it was read.', 'and the day it was read.\n- At least two sources for each number.'),
      ] } }],
    },
  },
  { name: 'improved', when: { afterTool: 'vault_edit', user: /Group the sources/ }, reply: { content: 'Both are in the skill.' } },
  { name: 'trip', when: { user: /Bergen in May/ }, reply: { content: 'Day one is for the harbour.' } },
  { name: 'rounded', when: { afterTool: 'vault_edit' }, reply: { content: 'All three are in. A drawing with more than eight boxes is split into two.' } },
  { name: 'read', when: { offers: 'owner_skill_read', user: /heat pumps|insulation/, test: ({ messages }) => messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'owner_skill_read', args: { name: 'Reports' } }] } },
  { name: 'report', when: { afterTool: 'owner_skill_read' }, reply: (request) => ({ content: lastOf(request, 'tool').includes(FIRST_RULE) ? 'The report keeps to one page.' : 'The report has no limit.' }) },
];

/** The skill as the first scenario leaves it, for the one that starts with it. */
export const REPORTS: Record<string, string> = {
  [SKILL]: `---\nname: reports\ndescription: ${USED_FOR}\n---\n\n# Reports\n\n${DRAFT.replace('as Mermaid.', 'as Mermaid, with at most eight boxes.')}\n`,
};

export const SEED: Record<string, string> = {
  'Research/heating.md': '# Heating\n\nWhat we know about the house.\n',
  'Trips/bergen.md': '# Bergen\n\nFour days in May.\n',
  'templates/prompts/structure-note.md': '# Structure note (lossless)\n\n> Brings order into a raw note, nothing added or dropped.\n\nSort the attached note.\n',
  'templates/prompts/autotag.md': '# Autotag\n\n> Suggests tags for the attached note.\n\nSuggest tags.\n',
  'templates/prompts/minutes/SKILL.md': '---\nname: minutes\ndescription: Minutes from my notes of a meeting.\n---\n\n# Minutes\n\n- Decisions first.\n',
  'templates/prompts/holiday-planning/SKILL.md': '---\nname: holiday-planning\ndescription: "Planning a trip: days, places to stay, what to book by when."\n---\n\n# Holiday planning\n\n- Days first, then places to stay.\n',
};
