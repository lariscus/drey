/** An `api` for the specs of a plugin's window side; needs a DOM (`// @vitest-environment jsdom`). */
import { createBoard, createBoardMemories, type BoardMemories } from '../../libs/board-surface/src/index';
import { createChangedPage, createChangeReport } from '../../libs/cards/src/change-report';
import { createDecisionCard } from '../../libs/cards/src/decision-card';
import { i18n } from '../../shared/i18n';
import type { DreyPluginApi } from '../../shared/plugin-api/renderer';
import { createSettingsUi } from '../../src/app/settings/settings-builder';
import { createStateElement } from '../../src/app/states/state-dom';
import { fakeManifest } from './main-context';
import { memorySettings, strictHost, type HostParts, type Registration } from './strict-host';

export { createBoardMemories };

export interface FakePluginHost {
  /** What `activate` gets. */
  readonly api: DreyPluginApi;
  /** Reaches the listeners of `api.backend.on`, as `ctx.ipc.emit` does. */
  emit(event: string, data?: unknown): void;
  /** The registrations and subscriptions that stand (`ui.registerWidget`, `commands.register`, `documents.onChange`, ...). */
  readonly registered: readonly Registration[];
  /** The plugin's `config.json`. */
  readonly settings: Map<string, unknown>;
  /** Another program holds `config.json` (`true`) or lets it go: a `get` then answers `undefined` and a `set` rejects. */
  holdSettings(held: boolean): void;
}

/** What a window keeps for its boards; two fakes that share it are one window whose panel was drawn again. */
export interface FakeWindow {
  /** Where a board keeps folds and sorts, the window's `localStorage`; default none. */
  readonly storage?: Storage | null;
  readonly boards?: BoardMemories;
}

/**
 * The fake draws settings cards, states, boards and the card of a waiting question with the host's real builders, has the texts of Drey, keeps the plugin's
 * settings and takes every registration. Everything else comes from `given`. A plugin's own texts go into
 * `api.i18n` with {@link addTexts}.
 */
export function fakePluginApi(given: HostParts<DreyPluginApi> = {}, { storage = null, boards = createBoardMemories() }: FakeWindow = {}): FakePluginHost {
  const listeners = new Map<string, Set<(data: unknown) => void>>();
  const registered: Registration[] = [];
  const settings = new Map<string, unknown>();
  const file = memorySettings(settings);
  const manifest = given.manifest === undefined ? fakeManifest() : fakeManifest(given.manifest);
  const own: HostParts<DreyPluginApi> = {
    pluginId: manifest.id,
    app: { appVersion: '0.0.0' },
    i18n,
    settings: file.settings,
    backend: {
      on: (event, listener) => {
        const of = listeners.get(event) ?? new Set();
        listeners.set(event, of.add(listener));
        return () => void of.delete(listener);
      },
    },
    ui: {
      icon: fakeIcon,
      settings: createSettingsUi(),
      state: (spec) => createStateElement(spec, fakeIcon),
      createChangeReport: (view, callbacks) => createChangeReport(view, { t: (key, params) => i18n.t(key, params), icon: fakeIcon }, callbacks),
      createChangedPage: (view) => createChangedPage(view, { t: (key, params) => i18n.t(key, params), icon: fakeIcon }),
      createDecisionCard: (view, callbacks, begun) => createDecisionCard(view, { t: (key, params) => i18n.t(key, params), icon: fakeIcon }, callbacks, begun),
      createBoard: (options) => createBoard({ t: (key, params) => i18n.t(key, params), icon: fakeIcon, storage, memory: boards.of(options.id) }, options),
    },
  };
  return {
    api: strictHost<DreyPluginApi>(own, { ...given, manifest }, registered),
    emit: (event, data) => listeners.get(event)?.forEach((listener) => listener(data)),
    registered,
    settings,
    holdSettings: file.hold,
  };
}

function fakeIcon(name: string): SVGSVGElement {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.dataset['icon'] = name;
  return icon;
}

/** Adds the texts of `strings.en.json` to what the fakes' `i18n` knows, as the host does when it loads the plugin. */
export function addTexts(pluginId: string, texts: Readonly<Record<string, string>>): void {
  i18n.registerCatalog(pluginId, texts);
}
