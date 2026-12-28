/**
 * Reads and persists the app-level configuration (`shared/app-config.ts`):
 * the LLM connection, confirmation prefs.
 *
 * One JSON file, `app-config.json`, under `app.getPath('userData')` --
 * exactly the pattern `electron/vault-manager.ts` (`vault-config.json`)
 * already uses. It is
 * deliberately NOT in the vault: settings are application config, not note
 * data, and must not depend on which vault is open
 * (`docs/09_architecture_decisions/0010-app-settings-storage.md`).
 *
 * All shape/normalisation logic is the pure `normalizeAppConfig`; this
 * class only does fs and holds the in-memory copy. Writes are atomic and an
 * unusable file is set aside rather than overwritten (`safe-file.ts`).
 *
 * Secrets (API keys, the keys of Drey's MCP server, MCP server env and header values) are encrypted on
 * disk with the OS user's key and plain in memory (`config-secrets.ts`).
 */
import { keepDeviceFolders, overlayNoteFolders, sameNoteFolders, type NoteFolderOverlay } from './note-folder-overlay';
import { app, safeStorage } from 'electron';
import type { DeviceNoteFolders } from '../shared/ipc/workspace';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppConfig, newInstallConfig, normalizeAppConfig, withFormerNames } from '../shared/app-config';
import { changedFields, withConfigChange, withFields, type ConfigChange } from '../shared/config/config-change';
import { withoutOvertaken } from '../shared/config/plugin-model';
import { connectionMoved, withPrivateReset } from '../shared/config/private-reset';
import { keepUnknownSettings } from '../shared/config/unknown-keys';
import { withKeysInPlace } from '../shared/config/provider-keys';
import { openConfigSecrets, sealConfigSecrets, stillUnopened, type SecretCipher, type UnopenedKeys } from './config-secrets';
import {
  atomicWriteFileSync,
  keepCopy,
  parseJsonObject,
  readHeldSync,
  readJsonObjectGuarded,
} from './safe-file';

const configFilePath = (): string => path.join(app.getPath('userData'), 'app-config.json');

/**
 * `safeStorage` as the secrets cipher. On Linux without a secret service
 * Electron falls back to a fixed password (`basic_text`), which protects
 * nothing -- that counts as unavailable, so values stay plain rather than
 * looking protected.
 */
export const osCipher: SecretCipher = {
  isAvailable: () =>
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
  encrypt: (plain) => safeStorage.encryptString(plain),
  decrypt: (sealed) => safeStorage.decryptString(Buffer.from(sealed)),
};

/** The system's first display language (`de-AT`); empty where the system names none. */
const systemLocale = (): string => app.getPreferredSystemLanguages?.()[0] ?? '';

/** Which model keys a settings file holds, to see whether one got its address. */
const llmKeyNames = (file: Readonly<Record<string, unknown>>): string =>
  JSON.stringify(Object.keys((file['llm'] as { apiKeys?: object | null } | null | undefined)?.apiKeys ?? {}).sort());

/** Sealed secrets of `app-config.json` that could not be opened at startup. */
export interface LostSecrets {
  /** What was lost, in the user's terms (`LLM API key (Anthropic API)`, ...). */
  labels: string[];
  /** A copy of the file as it was, when the next write drops one of them; the keys of providers stay in the file. */
  backupPath: string | null;
}

export class AppConfigStore {
  /** What `app-config.json` holds: this device's settings. */
  private device: AppConfig;
  /** The file's content as last read or written, with the keys this Drey does not know (a newer one wrote them). */
  private stored: Readonly<Record<string, unknown>>;
  /** The file's text as this Drey last read or wrote it before a change; another one there is somebody else's. */
  private text: string | null = null;
  /** The active workspace's note folders (req-600), laid over `device` for every reader. */
  private folders: NoteFolderOverlay = null;
  /** `device` with `folders` laid over it: what `get()` returns. */
  private config: AppConfig;
  /** Provider keys this OS user could not open; they stay in the file until a new key takes their place. */
  private unopened: UnopenedKeys;
  private readonly changeCallbacks: Array<(config: AppConfig) => void> = [];

  /**
   * Set when the file held encrypted secrets this OS user cannot open
   * (the file was copied from another machine or account, or the OS store
   * is not reachable). Those fields are empty; main tells the user once.
   */
  readonly lostSecrets: LostSecrets | null;

  /** Must be created after `app` is ready -- `safeStorage` needs that. */
  constructor(private readonly cipher: SecretCipher = osCipher, locale: () => string = systemLocale) {
    const filePath = configFilePath();
    const stored = readJsonObjectGuarded(filePath);
    // First run or an unusable file (`safe-file.ts` keeps and reports it) -- defaults.
    this.stored = stored.kind === 'ok' ? withKeysInPlace(stored.value) : {};
    const opened = openConfigSecrets(
      normalizeAppConfig(stored.kind === 'ok' ? this.stored : newInstallConfig(locale())),
      this.cipher,
    );
    this.device = opened.config;
    this.config = this.device;
    this.unopened = opened.unopened;
    // The next write drops what could not be opened, except the providers' keys: keep the file when it drops something.
    const kept = Object.keys(opened.unopened.llm).length + Object.keys(opened.unopened.webSearch).length;
    this.lostSecrets =
      opened.lost.length > 0
        ? { labels: opened.lost, backupPath: opened.lost.length > kept ? keepCopy(filePath, 'undecryptable') : null }
        : null;
    // Write once at startup in three cases: a plain key (from an older
    // version or typed into the file) gets sealed now; a key an older Drey
    // stored without an address gets the one configured now, before that
    // changes; and a file whose unopenable values are safe in the copy drops
    // them, so the next start does not report and copy them again (a
    // provider's key is reported until a new one is entered). Never while a
    // value would be lost that no copy holds.
    const sealNow = opened.hadPlainSecrets && this.cipher.isAvailable();
    const dropLost = this.lostSecrets !== null && this.lostSecrets.backupPath !== null;
    const addressNow = stored.kind === 'ok' && llmKeyNames(stored.value) !== llmKeyNames(this.stored);
    const losesNothing = dropLost || opened.lost.length === kept;
    if (losesNothing && (sealNow || addressNow || dropLost)) {
      try {
        this.writeToDisk();
      } catch {
        // Not worth failing the start over; the next save tries again.
      }
    }
  }

  /**
   * The current, always-complete config: the device's settings with the active
   * workspace's note folders (req-600) laid over them.
   */
  get(): AppConfig {
    return this.config;
  }

  /**
   * The active workspace's `daily:`, `templates:` and `prompts:` (req-600), handed over by the
   * workspace manager after each reload. Changes what `get()` returns and notifies the
   * observers; nothing is written to `app-config.json`.
   */
  useNoteFolders(folders: NoteFolderOverlay): void {
    if (sameNoteFolders(this.folders, folders)) {
      return;
    }
    this.folders = folders;
    this.config = overlayNoteFolders(this.device, folders);
    this.notify();
  }

  /** This device's own note folders, without the active workspace's keys (req-602). */
  deviceNoteFolders(): DeviceNoteFolders {
    return { daily: this.device.daily.dir, templates: this.device.templates.dir, prompts: this.device.templates.promptsDir };
  }

  /** Whether the OS can seal a secret here. */
  get canSealSecrets(): boolean {
    return this.cipher.isAvailable();
  }

  /** The file this store persists to (the legacy-actions migration reads it raw). */
  get filePath(): string {
    return configFilePath();
  }

  /**
   * Observes every successful write (`config:change` and
   * `spell:add-word`); the callback receives the stored config. One wiring
   * site instead of one per writer. Returns an unsubscribe.
   */
  onChange(cb: (config: AppConfig) => void): () => void {
    this.changeCallbacks.push(cb);
    return () => {
      const i = this.changeCallbacks.indexOf(cb);
      if (i >= 0) {
        this.changeCallbacks.splice(i, 1);
      }
    };
  }

  /**
   * Replaces the whole config with `next`, normalises it, persists, and returns
   * the stored result. The window's changes come through `change()`,
   * main-side partial writes through `patch()`. req-1007: a write that moves the LLM connection turns its flag
   * *May read private folders* off unless it sets the flag itself (`withPrivateReset`) — every writer passes here.
   * What another Drey on the same data wrote since stays, except in the fields `next` changes.
   */
  set(next: unknown): AppConfig {
    const wanted = normalizeAppConfig(next);
    const before = this.config;
    const normalized = this.takeOverFile() ? normalizeAppConfig(withFields(this.config, changedFields(before, wanted))) : wanted;
    const llm = withoutOvertaken(this.device.llm, withPrivateReset(this.device.llm, normalized.llm));
    if (connectionMoved(this.device.llm, llm)) {
      this.stored = { ...this.stored, llm: {} }; // what a newer Drey allowed the old connection is not the new one's
    }
    const assistant = withFormerNames(this.device.assistant, normalized.assistant);
    this.device = keepDeviceFolders({ ...normalized, llm, assistant }, this.device, this.folders);
    this.config = overlayNoteFolders(this.device, this.folders);
    this.unopened = stillUnopened(this.unopened, this.device);
    this.writeToDisk();
    this.notify();
    return this.config;
  }

  /** One change from the window, onto what is stored now: a field it does not name keeps its value. */
  change(change: ConfigChange): AppConfig {
    return this.set(withConfigChange(this.config, change));
  }

  /**
   * Reads the file again before a write when it is no longer what this Drey left there. False, and nothing taken over,
   * when it is, or when it cannot be used: gone, damaged, or with a secret that cannot be opened and would be dropped.
   */
  private takeOverFile(): boolean {
    let text: string;
    try {
      text = readHeldSync(configFilePath());
    } catch {
      return false;
    }
    const parsed = text === this.text ? null : parseJsonObject(text);
    if (parsed === null || !('value' in parsed)) {
      return false;
    }
    const stored = withKeysInPlace(parsed.value);
    const opened = openConfigSecrets(normalizeAppConfig(stored), this.cipher);
    if (opened.lost.length > Object.keys(opened.unopened.llm).length + Object.keys(opened.unopened.webSearch).length) {
      return false;
    }
    this.text = text;
    this.stored = stored;
    this.device = opened.config;
    this.unopened = opened.unopened;
    this.config = overlayNoteFolders(this.device, this.folders);
    return true;
  }

  private notify(): void {
    for (const cb of [...this.changeCallbacks]) {
      try {
        cb(this.config);
      } catch {
        // An observer must never break the write that notified it.
      }
    }
  }

  /**
   * A main-process-side partial write (ADR-0074): merges `patch` into the
   * stored config and takes the same normalise/persist/notify path as
   * `set()`. First user: the update dialog's "Skip this version", decided
   * in a native dialog with no Settings screen involved.
   */
  patch(patch: Partial<AppConfig>): AppConfig {
    return this.set({ ...this.config, ...patch });
  }

  private writeToDisk(): void {
    const filePath = configFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const next = keepUnknownSettings(this.stored, sealConfigSecrets(this.device, this.cipher, this.unopened));
    const text = JSON.stringify(next, null, 2);
    atomicWriteFileSync(filePath, text);
    this.text = text;
    this.stored = next;
  }
}
