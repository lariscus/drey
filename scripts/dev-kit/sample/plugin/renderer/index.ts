import type { DreyPluginApi, PluginRendererModule } from '@drey/plugin-sdk/renderer';
import { countNote } from '../shared/count';
import '../shared/keys';

function mount(api: DreyPluginApi, host: HTMLElement): () => void {
  const line = document.createElement('p');
  line.className = 'wordcount-line';
  host.append(line);
  const draw = (): void => {
    const note = api.documents.active();
    line.textContent = note === null ? api.i18n.t('wordcount.none') : api.i18n.t('wordcount.counted', { ...countNote(note.buffer) });
  };
  draw();
  return api.documents.onChange(draw);
}

const plugin: PluginRendererModule = {
  activate(api) {
    api.ui.registerWidget({ id: 'wordcount', title: api.i18n.t('wordcount.title'), defaultDock: 'right', defaultOpen: true, defaultFlex: 1, mount: (host) => mount(api, host) });
  },
};
export default plugin;
