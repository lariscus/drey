// i18n: catalog
import type { DreyPluginApi, TerminalPaste } from '../../../shared/plugin-api/renderer';
import { visibleText } from '../../../shared/visible-text';
import { TERMINAL_SETTINGS } from '../shared/settings-keys';
import { judgePaste } from '../shared/typed-command';

/** The question shows so many lines; how many follow is said below them. */
const SHOWN_LINES = 1000;

/** Whether a text from the clipboard may go to the program: asked when its lines would run, refused when it hides something. */
export async function mayPaste(api: DreyPluginApi, paste: TerminalPaste): Promise<boolean> {
  const verdict = judgePaste(paste.text, paste.bracketed);
  if (verdict.kind === 'plain') {
    return true;
  }
  if (verdict.kind === 'hidden') {
    api.ui.toast({ text: api.i18n.t('terminal.paste.hidden'), kind: 'error' });
    return false;
  }
  if ((await api.settings.get<boolean>(TERMINAL_SETTINGS.confirmPaste)) === false) {
    return true;
  }
  return askToPaste(api, verdict.lines);
}

/** The lines as they would run. The focus is on *Cancel*: an Enter typed right after Ctrl+V must not run them. */
function askToPaste(api: DreyPluginApi, lines: readonly string[]): Promise<boolean> {
  const t = api.i18n.t.bind(api.i18n);
  return new Promise((resolve) => {
    let answer = false;
    const finish = (allowed: boolean): void => {
      answer = allowed;
      close();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    };
    const onClose = (): void => {
      document.removeEventListener('keydown', onKey, true);
      resolve(answer);
    };
    document.addEventListener('keydown', onKey, true);
    const close = api.ui.showModal((box) => {
      box.classList.add('term-paste');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      const title = document.createElement('h2');
      title.className = 'term-paste-title';
      title.textContent = t('terminal.paste.title', { n: lines.length });
      box.setAttribute('aria-label', title.textContent);
      const why = document.createElement('p');
      why.textContent = t('terminal.paste.why', { n: lines.length });
      box.append(title, why);
      if (lines.some((line) => line.includes('\t'))) {
        const tabs = document.createElement('p');
        tabs.textContent = t('terminal.paste.tabs');
        box.append(tabs);
      }
      box.append(linesOf(lines, t('terminal.paste.more', { n: lines.length - SHOWN_LINES })));
      const actions = document.createElement('div');
      actions.className = 'term-ask-actions';
      const cancel = button(t('terminal.paste.cancel'), 'quiet', () => finish(false));
      actions.append(cancel, button(t('terminal.action.paste'), 'primary', () => finish(true)));
      box.append(actions);
      queueMicrotask(() => cancel.focus());
    }, { onClose });
  });
}

function linesOf(lines: readonly string[], more: string): HTMLElement {
  const list = document.createElement('ol');
  list.className = 'term-shown term-paste-lines';
  list.tabIndex = 0;
  for (const line of lines.slice(0, SHOWN_LINES)) {
    const row = document.createElement('li');
    row.textContent = visibleText(line).replace(/\t/g, '⇥   ');
    list.append(row);
  }
  if (lines.length > SHOWN_LINES) {
    const rest = document.createElement('li');
    rest.className = 'term-paste-more';
    rest.textContent = more;
    list.append(rest);
  }
  return list;
}

function button(label: string, look: 'quiet' | 'primary', run: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = `btn ${look}`;
  element.textContent = label;
  element.addEventListener('click', run);
  return element;
}
