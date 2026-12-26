/**
 * What every conversation of the Assistant shares (req-854): the vault registry and the Web chip — plugin-wide, one
 * per activation. A conversation instance (`state.ts`) holds only what belongs to one chat: the chat on screen, its
 * chips, its stream.
 *
 * The Web chip stays one remembered setting (localStorage): switched in one composer, every composer shows it. The
 * Vault chip was removed (owner, 2026-12-20): a turn reaches every vault of the workspace in front. The chat list
 * and the word that a turn landed in a chat note are the base's since req-962.
 */
import { DEFAULT_CHATS_DIR } from '../../../shared/structural-folders';

/** localStorage key for the Web chip (present = on). */
const WEB_KEY = 'drey.assistant.web';

export interface VaultEntry {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
  readonly chatsDir?: string;
}

/** What Settings has switched on that leaves the machine: anything at all, and a web search. */
export interface WebSetup {
  readonly external: boolean;
  readonly webSearch: boolean;
}

/** What the shared store reads from the host. */
export interface AssistantSharedPorts {
  listVaults(): Promise<readonly VaultEntry[]>;
  externalTools(): Promise<WebSetup>;
}

export interface AssistantShared {
  /** The first conversation that subscribes loads the registry, once. */
  ensureLoaded(): void;
  /** The active vault's chats folder (req-599), `chats` until the registry was read. */
  chatsDir(): string;
  refreshVaults(): Promise<void>;
  web(): boolean;
  toggleWeb(): void;
  webAvailable(): boolean;
  /** Whether a web search is set up. */
  searchReady(): boolean;
  refreshWeb(): Promise<void>;
  subscribe(listener: () => void): () => void;
}

function loadWeb(): boolean {
  try {
    return globalThis.localStorage?.getItem(WEB_KEY) === 'on';
  } catch {
    return false;
  }
}

function storeWeb(on: boolean): void {
  try {
    if (on) {
      globalThis.localStorage?.setItem(WEB_KEY, 'on');
    } else {
      globalThis.localStorage?.removeItem(WEB_KEY);
    }
  } catch {
    // Storage unavailable (tests, privacy mode) — session state only.
  }
}

export function createAssistantShared(ports: AssistantSharedPorts): AssistantShared {
  let loaded = false;
  let vaults: VaultEntry[] = [];
  let web = loadWeb();
  let setup: WebSetup = { external: false, webSearch: false };
  const listeners = new Set<() => void>();

  const notify = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const refreshVaults = async (): Promise<void> => {
    try {
      vaults = [...(await ports.listVaults())];
    } catch {
      return; // keep whatever we had
    }
    notify();
  };

  return {
    ensureLoaded: () => {
      if (!loaded) {
        loaded = true; // only the first subscriber triggers the load
        void refreshVaults();
      }
    },
    chatsDir: () => vaults.find((vault) => vault.active)?.chatsDir ?? DEFAULT_CHATS_DIR,
    refreshVaults,
    web: () => web,
    toggleWeb: () => {
      web = !web;
      storeWeb(web);
      notify();
    },
    webAvailable: () => setup.external,
    searchReady: () => setup.webSearch,
    refreshWeb: async () => {
      let next: WebSetup;
      try {
        next = await ports.externalTools();
      } catch {
        return; // keep whatever we had
      }
      if (next.external !== setup.external || next.webSearch !== setup.webSearch) {
        setup = next;
        notify();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
