import catalog3 from '../plugins/architecture/strings.en.json';
import catalog0 from '../plugins/assistant/strings.en.json';
import catalog1 from '../plugins/backlinks/strings.en.json';
import catalog2 from '../plugins/blender-bridge/strings.en.json';
import catalog4 from '../plugins/browser/strings.en.json';
import catalog5 from '../plugins/drawio/strings.en.json';
import catalog6 from '../plugins/git/strings.en.json';
import catalog7 from '../plugins/model-viewer/strings.en.json';
import catalog8 from '../plugins/ocr/strings.en.json';
import catalog9 from '../plugins/outline/strings.en.json';
import catalog10 from '../plugins/sample/strings.en.json';
import catalog11 from '../plugins/tags/strings.en.json';
import catalog12 from '../plugins/tasks/strings.en.json';
import catalog13 from '../plugins/templates/strings.en.json';
import catalog14 from '../plugins/terminal/strings.en.json';
import catalog15 from '../plugins/voice/strings.en.json';
import { i18n, type MessageKey, type MessageParams } from '../shared/i18n';

const own = {
  'architecture': catalog3,
  'assistant': catalog0,
  'backlinks': catalog1,
  'blender-bridge': catalog2,
  'browser': catalog4,
  'drawio': catalog5,
  'git': catalog6,
  'model-viewer': catalog7,
  'ocr': catalog8,
  'outline': catalog9,
  'sample': catalog10,
  'tags': catalog11,
  'tasks': catalog12,
  'templates': catalog13,
  'terminal': catalog14,
  'voice': catalog15,
};

export const bundledPluginCatalogs: typeof own & Record<string, Record<string, string>> = own;

export const bundledPluginMessages: Record<string, string> = {};

/** `api.i18n.t` for a plugin's spec, over the shipped strings (a plugin may not import the runtime itself). */
export const translate = (key: MessageKey, params?: MessageParams): string => i18n.t(key, params);

/** Registers one plugin's texts as the build ships them; a side that keeps its own plugin calls it from its own setup file. */
export function addPluginCatalog(id: string, messages: Record<string, string>): void {
  bundledPluginCatalogs[id] = messages;
  Object.assign(bundledPluginMessages, messages);
  i18n.registerCatalog(id, messages);
}

for (const [id, messages] of Object.entries(bundledPluginCatalogs)) {
  addPluginCatalog(id, messages);
}
