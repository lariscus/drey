/** The scripted model of the pictures: what it says about the example. No real model is called. */
import { ScriptedModel, lastOf, type ModelRequest, type ScriptedRule } from '../fixtures/scripted-model';
import { workerPort } from '../fixtures/worker-port';
import { OPENING, PLAN } from './example/firm';

export const PORT = workerPort(27600);

export const QUESTION = 'What is still open before the launch?';
export const REQUEST = 'Review the opening paragraph.';
export const TIGHTER = 'This spring we start delivering bakery boxes and roasted nuts by cargo bike in the old town. Three routes are enough to begin with.';

const lastIsUser = (request: ModelRequest): boolean => request.messages.at(-1)?.role === 'user';

const OPEN = [
  'Three things before the first ride, by date:',
  '',
  '- **Order the insulated boxes.** High priority, and due first.',
  '- **Agree the pickup times** with Hazel Bakery.',
  '- **Print the flyers.** Low priority, there is time.',
  '',
  'On the routes, the river round still has to be ridden once in the rain.',
].join('\n');

const TITLES: readonly [RegExp, string][] = [
  [/line for the flyer/i, 'Words for the flyer'],
  [/note to the café/i, 'Note to Corner Café'],
  [/review the opening/i, 'A tighter opening'],
  [/before the launch/i, 'Open before the launch'],
];

const title = (request: ModelRequest): string => {
  const asked = lastOf(request, 'user');
  return TITLES.find(([pattern]) => pattern.test(asked))?.[1] ?? 'Notes';
};

const RULES: ScriptedRule[] = [
  // First: a title is asked for with the question in it, which the rules below would answer.
  { name: 'title', when: { noTools: true }, reply: (request) => ({ content: title(request) }) },
  { name: 'flyer', when: { user: /line for the flyer/i, test: lastIsUser }, reply: { content: '"Ordered by noon, at your door by five." It is the promise of your plan in nine words.' } },
  { name: 'cafe', when: { user: /note to the café/i, test: lastIsUser }, reply: { content: 'Here is a short one:\n\n> Hello, from spring we can bring your hazelnuts by bike, each Friday before noon.' } },
  { name: 'look', when: { offers: 'vault_search', user: /before the launch/i, test: lastIsUser }, reply: { toolCalls: [{ name: 'vault_search', args: { query: 'launch' } }] } },
  { name: 'open', when: { afterTool: 'vault_search' }, reply: { content: OPEN } },
  {
    name: 'review',
    when: { offers: 'vault_propose', user: /review the opening/i, test: lastIsUser },
    reply: {
      toolCalls: [
        {
          name: 'vault_propose',
          args: { path: PLAN, edits: [{ old_text: OPENING, new_text: TIGHTER }], why: 'Half as long, and it no longer hedges: the plan already says there are three routes.' },
        },
      ],
    },
  },
  { name: 'proposed', when: { afterTool: 'vault_propose' }, reply: { content: 'I proposed a shorter opening. Accept it on the card beside the text, or reply there.' } },
];

export function exampleModel(): ScriptedModel {
  return new ScriptedModel(RULES, { content: 'Done.' }, 'qwen3-14b');
}

export const LLM = { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'qwen3-14b' };
