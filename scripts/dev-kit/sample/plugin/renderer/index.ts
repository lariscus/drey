import type { DreyPluginApi, PluginRendererModule } from '@drey/plugin-sdk/renderer';
import { webLinks, type WebLink } from '../shared/links';
import '../shared/keys';

function line(className: string, text: string): HTMLElement {
  const element = document.createElement('p');
  element.className = className;
  element.textContent = text;
  return element;
}

/** One address: the button opens it in the system's browser; the heading it stands under is shown below. */
function row(api: DreyPluginApi, link: WebLink): HTMLElement {
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'weblinks-link';
  open.textContent = link.url.replace(/^https?:\/\//, '');
  open.title = link.url;
  open.addEventListener('click', () => void api.links.openExternal(link.url));
  const element = document.createElement('div');
  element.className = 'weblinks-row';
  element.append(open);
  if (link.under !== null) element.append(line('weblinks-under', link.under));
  return element;
}

function mount(api: DreyPluginApi, host: HTMLElement): () => void {
  const list = document.createElement('div');
  list.className = 'weblinks-list';
  host.append(list);
  const draw = (): void => {
    const note = api.documents.active();
    const links = note === null ? [] : webLinks(note.buffer);
    const nothing = api.i18n.t(note === null ? 'weblinks.no_note' : 'weblinks.none');
    list.replaceChildren(...(links.length === 0 ? [line('weblinks-empty', nothing)] : links.map((link) => row(api, link))));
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
