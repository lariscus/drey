import type { ChatPageMeta } from '../../../../shared/conversation';
import type { MessageKey } from '../../../../shared/i18n';
import type { TranscriptTool } from '../../../../shared/plugin-api/renderer';
import type { WebTabPage } from '../../../../shared/plugin-api/web-tabs';
import { WEB_TAB_READ_TOOL_NAME, WEB_TABS_LIST_TOOL_NAME } from '../../../../shared/web-tab-tools';
import { stepIcon, stepVerb, type Translate } from '../host';

/** What plain reading came to. */
const PLAIN: Readonly<Record<NonNullable<WebTabPage['plain']>, MessageKey>> = {
  'no-text': 'conversation.step.page.no_text',
  refused: 'conversation.step.page.plain_refused',
  'no-answer': 'conversation.step.page.no_answer',
};
/** Why the page waits. */
const NEED: Readonly<Record<NonNullable<WebTabPage['need']>['kind'], MessageKey>> = {
  check: 'conversation.step.page.check',
  'sign-in': 'conversation.step.page.sign_in',
  refused: 'conversation.step.page.refused',
  taken: 'conversation.step.page.taken',
  asked: 'conversation.step.page.asked',
  'signed-in': 'conversation.step.page.signed_in',
};
/** How it ended without a text. */
const ENDED: Partial<Readonly<Record<WebTabPage['state'], MessageKey>>> = {
  skipped: 'conversation.step.page.skipped',
  stopped: 'conversation.step.page.stopped',
  closed: 'conversation.step.page.closed',
  failed: 'conversation.step.page.failed',
};

type Page = Omit<WebTabPage, 'need'> & Pick<WebTabPage, 'need'>;

/** The site the call named: the page itself may stand elsewhere by now. */
function askedSite(args: unknown, page: Page): string {
  try {
    const named = (typeof args === 'string' ? JSON.parse(args) : args) as { url?: unknown };
    return new URL(String(named.url)).host;
  } catch {
    return page.site;
  }
}

function openedMeta(t: Translate, page: Page): string | null {
  const key = page.state === 'waiting' && page.need !== undefined ? NEED[page.need.kind] : ENDED[page.state];
  return key === undefined ? null : t(key);
}

/** The row of a call about the owner's own tabs; a list that cannot be used is opened by a press on it. */
function ownRow(t: Translate, page: Page, call: { readonly state: TranscriptTool['state']; readonly detail?: string }): TranscriptTool {
  const icon = stepIcon(WEB_TAB_READ_TOOL_NAME);
  const detail = call.detail === undefined ? {} : { detail: call.detail };
  if (page.state === 'no-list') {
    const target = page.line === undefined ? t('conversation.step.page.no_list') : t('conversation.step.page.no_list_line', { line: page.line });
    return { name: t('conversation.step.verb.read_no_tab'), icon, state: 'done', target, result: t('conversation.step.page.press_to_open'), opens: 'blocked-sites' };
  }
  if (page.state === 'listed') {
    return { name: stepVerb(t, WEB_TABS_LIST_TOOL_NAME), icon, state: 'done', target: t('conversation.step.page.tabs', { count: page.count ?? 0 }), ...detail };
  }
  if (page.state !== 'read') {
    return { name: t('conversation.step.verb.read_no_tab'), icon, state: 'done', result: t('conversation.step.page.tab_gone'), ...detail };
  }
  const lines = t('conversation.step.page.lines', { count: page.lines ?? 0 });
  return { name: stepVerb(t, WEB_TAB_READ_TOOL_NAME), icon, state: call.state, ...(page.title === '' ? { target: page.site, result: lines } : { target: page.title, result: `${page.site}, ${lines}` }), ...detail };
}

/** The rows of a call that read a page in a tab: how plain reading ended, the tab, what came of it. */
export function pageRows(t: Translate, page: Page | ChatPageMeta, call: { readonly args: unknown; readonly state: TranscriptTool['state']; readonly detail?: string }): TranscriptTool[] {
  if (page.own === true) {
    return [ownRow(t, page, call)];
  }
  const icon = stepIcon('web_fetch');
  const title = page.title === '' ? page.site : page.title;
  const meta = openedMeta(t, page);
  const read = page.state === 'read' || page.state === 'thin';
  const detail = call.detail === undefined ? {} : { detail: call.detail };
  const rows: TranscriptTool[] = [];
  if (page.plain !== undefined) {
    rows.push({ name: stepVerb(t, 'web_fetch'), icon, state: 'done', target: askedSite(call.args, page), result: t(PLAIN[page.plain]) });
  }
  rows.push({
    name: page.plain === undefined ? stepVerb(t, 'web_needs_you') : t('conversation.step.verb.opened_in_tab'),
    icon,
    state: read ? 'done' : call.state,
    ...(title === '' ? {} : { target: title }),
    ...(meta === null ? {} : { result: meta }),
    ...(read ? {} : detail),
  });
  if (read) {
    const lines = page.state === 'thin' ? t('conversation.step.page.thin') : t('conversation.step.page.lines', { count: page.lines ?? 0 });
    rows.push({ name: t('conversation.step.verb.read_in_tab'), icon, state: call.state, target: title, result: lines, ...detail });
  }
  return rows;
}
