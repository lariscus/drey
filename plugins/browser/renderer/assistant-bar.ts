/** The part of the toolbar that a tab has only where the Assistant may work: what it does there, Continue and Stop. */
import type { MessageKey } from '../../../shared/i18n';
import type { PluginI18nApi } from '../../../shared/plugin-api/renderer';
import type { AssistantTabState, BrowserAssistantArgs } from '../shared/browser.js';
import { iconSvg } from './icons.js';

export const SIGN_TONE = { reading: 'working', waiting: 'needs-you', asking: 'needs-you', quiet: 'quiet', using: 'working', released: 'quiet' } as const satisfies Record<AssistantTabState, string>;
/** The tooltip of the sign, for the icon alone in a narrow pane too. */
export const SIGN_TITLE = {
  reading: 'browser.assistant.uses',
  waiting: 'browser.assistant.waiting',
  asking: 'browser.assistant.asking',
  quiet: 'browser.assistant.quiet',
  using: 'browser.assistant.uses_tab',
  released: 'browser.assistant.may_use_tab',
} as const satisfies Record<AssistantTabState, MessageKey>;
const SIGN_TEXT = {
  reading: 'browser.assistant.reading',
  waiting: 'browser.assistant.waiting',
  asking: 'browser.assistant.asking',
  quiet: 'browser.assistant.quiet',
  using: 'browser.assistant.uses_tab',
  released: 'browser.assistant.may_use_tab',
} as const satisfies Record<AssistantTabState, MessageKey>;

const CONTINUE_TITLE = {
  reading: 'browser.assistant.continue_off',
  waiting: 'browser.assistant.continue',
  asking: 'browser.assistant.continue_asking',
  quiet: 'browser.assistant.continue_off',
  using: 'browser.assistant.continue_off',
  released: 'browser.assistant.continue_off',
} as const satisfies Record<AssistantTabState, MessageKey>;

export interface AssistantBar {
  readonly nodes: readonly HTMLElement[];
  /** Null: the tab is the owner's own, without this part. */
  render(state: AssistantTabState | null): void;
}

export function createAssistantBar(button: (icon: 'play' | 'square', title: string) => HTMLButtonElement, i18n: Pick<PluginI18nApi, 't'>, act: (action: BrowserAssistantArgs['action']) => void): AssistantBar {
  const sign = document.createElement('div');
  sign.className = 'drey-browser-sign';
  sign.setAttribute('role', 'status');
  const words = document.createElement('span');
  sign.append(iconSvg('sparkles'), words);
  const goOn = button('play', i18n.t('browser.assistant.continue'));
  const stop = button('square', i18n.t('browser.assistant.stop'));
  goOn.addEventListener('click', () => act('continue'));
  stop.addEventListener('click', () => act('stop'));
  const say = (node: HTMLElement, key: MessageKey): void => {
    node.title = i18n.t(key);
    node.setAttribute('aria-label', node.title);
  };
  return {
    nodes: [sign, goOn, stop],
    render: (state) => {
      sign.hidden = goOn.hidden = stop.hidden = state === null;
      if (state === null) {
        return;
      }
      sign.dataset['tone'] = SIGN_TONE[state];
      words.textContent = i18n.t(SIGN_TEXT[state]);
      say(sign, SIGN_TITLE[state]);
      goOn.disabled = state !== 'waiting';
      goOn.dataset['tone'] = state === 'waiting' ? 'needs-you' : '';
      say(goOn, CONTINUE_TITLE[state]);
      stop.disabled = state === 'quiet';
      say(stop, state === 'quiet' ? 'browser.assistant.stop_off' : state === 'released' ? 'browser.assistant.end_release' : 'browser.assistant.stop');
    },
  };
}
