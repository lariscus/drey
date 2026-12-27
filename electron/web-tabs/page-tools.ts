/** The two tools that work with a page in a tab (ADR-0189): their words for the model, and what it hears back. Prompt text. */
import type { ToolSpec } from '../../shared/llm';
import type { PageControl, PageDid, PageFault, WebTabUse } from '../../shared/plugin-api/web-tabs';
import { WEB_PAGE_OPEN_TOOL_NAME, WEB_PAGE_USE_TOOL_NAME } from '../../shared/web-tab-tools';
import { oneLine } from './shown-page';

/** What can be filled in and pressed, by the names the last answer gave. */
export const USE_PARAMETERS = {
  fill: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        field: { type: 'string', description: 'The name of the field, such as c3.' },
        value: { type: 'string', description: 'A date as 2027-07-03, a time as 12:30, a choice by its words, a tick as yes or no.' },
      },
      required: ['field', 'value'],
    },
  },
  press: { type: 'string', description: 'The name of the button to press after that.' },
};

export const PAGE_TOOLS_SPECS: readonly ToolSpec[] = [
  {
    name: WEB_PAGE_OPEN_TOOL_NAME,
    description:
      'Open one web page in a tab and return its text with its fields and buttons. Use it instead of web_fetch where the page has to be worked with: a search with a date, a choice, ' +
      'more results. A link of the page is opened by its address, not pressed.',
    parameters: { type: 'object', properties: { url: { type: 'string', description: 'Absolute http(s) URL.' } }, required: ['url'] },
  },
  {
    name: WEB_PAGE_USE_TOOL_NAME,
    description:
      'Fill in fields and press one button of the page that stands in the tab, and return the page as it is afterwards. Name them as the last answer listed them, such as c3. ' +
      'Give all fields of a form and its button in one call: the owner is asked once before anything is typed. Use only values he gave or that he asked for, and never invent personal details. ' +
      'Passwords, codes, payment details, cookie choices and checks whether a person is there are his: use web_needs_you.',
    parameters: {
      type: 'object',
      properties: USE_PARAMETERS,
    },
  },
];

const VALUE_MOST = 2000;

/** What the model asked for; a string is the error it reads. */
export function useOf(args: Record<string, unknown>): Pick<WebTabUse, 'fill' | 'press'> | string {
  const asked = args['fill'] ?? [];
  if (!Array.isArray(asked) || (args['press'] !== undefined && args['press'] !== null && typeof args['press'] !== 'string')) {
    return 'Error: `fill` is a list of fields with values, and `press` the name of one button.';
  }
  const fill = asked.map((one: unknown) => {
    const { field, value } = (one ?? {}) as Record<string, unknown>;
    const said = typeof value === 'boolean' ? (value ? 'yes' : 'no') : typeof value === 'number' ? String(value) : value;
    return typeof field === 'string' && typeof said === 'string' && said.length <= VALUE_MOST ? { control: field, value: said } : null;
  });
  if (fill.includes(null)) {
    return `Error: each entry of \`fill\` needs \`field\` and \`value\`, a text of at most ${VALUE_MOST} characters. Nothing was done.`;
  }
  return { fill: fill.filter((one) => one !== null), press: typeof args['press'] === 'string' && args['press'] !== '' ? args['press'] : null };
}

const FAULTS: Readonly<Record<PageFault, string>> = {
  nothing: 'the call named no field and no button.',
  'no-control': 'the page has no field or button of this name. Take a name from the list below.',
  'no-field': 'this is a button. Name it in `press`.',
  'no-button': 'this is a field. Name it in `fill`.',
  secret: 'a password, a code or a payment detail is never typed by you. Ask the owner with web_needs_you.',
  off: 'the page does not let it be used now.',
  gone: 'it is not on the page any more.',
  covered: 'something lies over it.',
  missed: 'the press did not reach it, because the page moved.',
  'no-option': 'it has no such choice.',
  'bad-value': 'it does not take this value.',
  'not-taken': 'the page changed what was typed.',
  changed: 'the page changed meanwhile, so what was decided is not there any more. Call again with what the page shows now.',
  twice: 'the call names it twice, or two choices of which only one can be on. Name each once.',
  unseen: 'the value holds characters nobody can see, or a line break where one line fits. Write it without them.',
  'too-long': 'the form is too long to be shown to the owner in full, so it is not used. Say so in the answer.',
  elsewhere: 'the address lies on another site than the tab, or is none. Open it with web_page_open.',
  'one-thing': 'a page is opened by itself. Fill in and press in a call of their own.',
  'not-opened': 'the page did not open.',
  held: 'the press would have sent a form, so it was stopped, and the page was loaded anew. If you try it again, the owner is asked first.',
  taken: 'the owner used the page himself then.',
};

/** What was done, before the text of the page. */
export function didWords({ filled, pressed, opened, fault }: PageDid): string {
  const said = (text: string): string => `"${oneLine(text)}"`;
  const done = [
    ...(filled.length === 0 ? [] : [`Filled in: ${filled.map(({ label, value }) => `${said(label)} ${said(value)}`).join(', ')}.`]),
    ...(pressed === undefined ? [] : [`Pressed: ${said(pressed)}.`]),
    ...(opened === undefined ? [] : [`Opened: ${said(opened)}.`]),
  ];
  if (fault === undefined) {
    return done.join(' ');
  }
  const at = fault.at === undefined || fault.at === '' ? '' : `${said(fault.at)}: `;
  return `${done.length === 0 ? 'Error: nothing was done.' : `${done.join(' ')} Error: then it ended.`} ${at}${FAULTS[fault.why]}`;
}

const LIST_MOST = 6000;
const OPTIONS_MOST = 30;

function lineOf({ id, kind, label, now, filled, options = [], off }: PageControl): string {
  const more = options.length > OPTIONS_MOST ? `, and ${options.length - OPTIONS_MOST} more` : '';
  const choices = options.length === 0 ? '' : ` of: ${options.slice(0, OPTIONS_MOST).map(oneLine).join(' | ')}${more}`;
  return `- ${id} ${kind} "${oneLine(label)}"${now === undefined ? (filled === true ? ', filled in' : '') : `, now "${oneLine(now)}"`}${choices}${off === true ? ' (not usable now)' : ''}`;
}

/** The fields and buttons; '' for a page without. */
export function controlsWords(controls: readonly PageControl[], tool = WEB_PAGE_USE_TOOL_NAME): string {
  const lines: string[] = [];
  let room = LIST_MOST;
  for (const control of controls) {
    const line = lineOf(control);
    room -= line.length + 1;
    if (room < 0) {
      lines.push('- (the page has more)');
      break;
    }
    lines.push(line);
  }
  return lines.length === 0 ? '' : `Its fields and buttons, for ${tool}:\n${lines.join('\n')}`;
}
