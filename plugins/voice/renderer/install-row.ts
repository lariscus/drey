// i18n: catalog
/** The row of something Drey installs: what it says, how far it is, and its buttons, each kept in its place. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { loads, type InstallLine, type LanguageAct } from './language-line.js';

export type Card = ReturnType<DreyPluginApi['ui']['settings']['card']>;

export interface InstallRow {
  readonly element: HTMLElement;
  show(line: InstallLine): void;
}

export function installRow(api: DreyPluginApi, card: Card, spec: { readonly label: string; readonly key: string }, act: (act: LanguageAct) => void): InstallRow {
  const row = card.row({ ...spec, description: ' ' });
  row.element.classList.add('voice-language');
  const text = row.element.querySelector<HTMLElement>('.sc-desc')!;
  const bar = document.createElement('div');
  const fill = document.createElement('span');
  bar.className = 'voice-bar';
  bar.append(fill);
  text.after(bar);
  const buttons = ['', ''].map((label) => row.button({ label, onClick: () => undefined }));
  let acts: readonly LanguageAct[] = [];
  // From the right: the last act keeps its button, and with it the focus.
  const actOf = (index: number): LanguageAct | undefined => acts[acts.length - buttons.length + index];
  buttons.forEach((one, index) => one.addEventListener('click', () => act(actOf(index)!)));
  const show = (line: InstallLine): void => {
    acts = line.acts;
    text.textContent = line.text;
    text.classList.toggle('status-error', line.error);
    bar.dataset['bar'] = line.bar === null ? 'none' : line.bar.stands ? 'stands' : 'moves';
    fill.style.width = `${line.bar?.percent ?? 0}%`;
    buttons.forEach((one, index) => {
      const mine = actOf(index);
      const off = mine !== undefined && loads(mine) && line.blocked !== null;
      one.hidden = mine === undefined;
      one.textContent = mine === undefined ? '' : api.i18n.t(`voice.languages.${mine}`);
      one.disabled = off;
      one.title = off ? line.blocked! : '';
    });
  };
  return { element: row.element, show };
}

/** A line of the catalog in which `[name](key)` is a link that opens in the browser. */
export function creditLine(api: DreyPluginApi, words: string, addresses: Readonly<Record<string, string>>): HTMLElement {
  const line = document.createElement('span');
  line.className = 'voice-credits';
  for (const part of words.split(/(\[[^\]]+\]\([\w-]+\))/)) {
    const [, name, key] = /^\[(.+)\]\((.+)\)$/.exec(part) ?? [];
    const address = key === undefined ? undefined : addresses[key];
    if (name === undefined || address === undefined) {
      line.append(part);
      continue;
    }
    const link = document.createElement('a');
    link.href = address;
    link.textContent = name;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      void api.links.openExternal(address);
    });
    line.append(link);
  }
  return line;
}
