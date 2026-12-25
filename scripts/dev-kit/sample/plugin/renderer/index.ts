import type { DreyPluginApi, PluginRendererModule } from '@drey/plugin-sdk/renderer';
import { webLinks, type WebLink } from '../shared/links';
import '../shared/keys';

/** Drey's own button: the class `btn` gives it the look, `btn primary` marks the one main action, `btn quiet` a lesser one. */
function textButton(label: string, run: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  button.textContent = label;
  button.addEventListener('click', run);
  return button;
}

/** A button that shows only an icon: `icon-btn` gives it the look, and `label` is its tooltip and its name for a screen reader. */
function iconButton(icon: SVGElement, label: string, run: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-btn';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(icon);
  button.addEventListener('click', run);
  return button;
}

/** Copies the addresses and says so in Drey's own message at the bottom left. */
async function copy(api: DreyPluginApi, links: readonly WebLink[]): Promise<void> {
  await navigator.clipboard.writeText(links.map((link) => link.url).join('\n'));
  api.ui.toast({ text: api.i18n.t('weblinks.copied', { n: links.length }) });
}

/** One address: a click on it opens the system's browser, the icon beside it copies it. The heading it stands under is below. */
function row(api: DreyPluginApi, link: WebLink): HTMLElement {
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'weblinks-open';
  open.title = link.url;
  open.addEventListener('click', () => void api.links.openExternal(link.url));
  const address = document.createElement('span');
  address.className = 'weblinks-link';
  address.textContent = link.url.replace(/^https?:\/\//, '');
  open.append(address);
  if (link.under !== null) {
    const under = document.createElement('span');
    under.className = 'weblinks-under';
    under.textContent = link.under;
    open.append(under);
  }
  const element = document.createElement('div');
  element.className = 'weblinks-row';
  element.append(open, iconButton(api.ui.icon('copy'), api.i18n.t('weblinks.copy'), () => void copy(api, [link])));
  return element;
}

function mount(api: DreyPluginApi, host: HTMLElement): () => void {
  const list = document.createElement('div');
  host.append(list);
  const draw = (): void => {
    const note = api.documents.active();
    const links = note === null ? [] : webLinks(note.buffer);
    if (links.length === 0) {
      list.replaceChildren(api.ui.state({ kind: 'empty', text: api.i18n.t(note === null ? 'weblinks.no_note' : 'weblinks.none') }));
      return;
    }
    const foot = document.createElement('div');
    foot.className = 'weblinks-foot';
    foot.append(textButton(api.i18n.t('weblinks.copy_all'), () => void copy(api, links)));
    list.replaceChildren(...links.map((link) => row(api, link)), foot);
  };
  draw();
  return api.documents.onChange(draw);
}

const plugin: PluginRendererModule = {
  activate(api) {
    api.ui.registerWidget({ id: 'weblinks', title: api.i18n.t('weblinks.title'), icon: 'link', defaultDock: 'right', defaultOpen: true, defaultFlex: 150, order: 5, mount: (host) => mount(api, host) });
  },
};
export default plugin;
