/** Drey's own guides (ADR-0175), over the running app: its folders, its plugins and the manual it ships. */
import * as fs from 'node:fs/promises';
import type { AppConfig } from '../../shared/app-config';
import type { PluginListing, VaultStatus } from '../../shared/ipc-api';
import { DEFAULT_CHATS_DIR } from '../../shared/structural-folders';
import { decideAccess, isClosed, mayReadVault, type VaultAccess } from '../../shared/vault-tools';
import { manualFiles } from '../app-paths';
import type { PluginMcpTools } from '../mcp';
import { dreyGuide, type DreyFacts } from './drey-guide';
import { guideMcpTools } from './guide-mcp';
import { GuideRegistry } from './guide-registry';
import { manualGuide } from './manual-guide';
import { mapGuide } from './map-guide';

export interface DreyNow {
  /** The name the Assistant goes by now. */
  readonly assistant: () => string;
  /** The vaults of the running turn, of the workspace in front outside one. */
  readonly vaults: () => readonly VaultStatus[];
  /** What a model without the right to *Private* may read: a guide is the same for every reader. */
  readonly access: () => VaultAccess | undefined;
  readonly config: () => Pick<AppConfig, 'daily' | 'templates'>;
  readonly plugins: () => readonly { readonly name: string; readonly description?: string | undefined; readonly status: PluginListing['status'] }[];
}

/** The guides of the running app, with Drey's own in them, and on Drey's MCP server for the programs connected to it. */
export function createGuides(log: (message: string) => void, now: DreyNow, mcp: Pick<PluginMcpTools, 'register'>, mayUse?: (pluginId: string) => boolean): GuideRegistry {
  const guides = new GuideRegistry(log, undefined, mayUse);
  registerDreyGuides(guides, now);
  mcp.register('drey#guides', guideMcpTools(guides, () => now.vaults().map(({ id }) => id)));
  return guides;
}

export function registerDreyGuides(guides: Pick<GuideRegistry, 'registerBase'>, now: DreyNow, manual: readonly string[] = manualFiles): void {
  guides.registerBase(dreyGuide(() => factsOf(now)));
  guides.registerBase(mapGuide());
  guides.registerBase(manualGuide(() => firstOf(manual)));
}

function factsOf({ assistant, vaults, access, config, plugins }: DreyNow): DreyFacts {
  const { daily, templates } = config();
  const listed = vaults();
  const main = listed.find(({ active }) => active);
  const notes = listed.find((vault) => vault.notes === true);
  const rights = access();
  const openIn = (vault: VaultStatus | undefined) => (folder: string): string | null =>
    vault !== undefined && isClosed(decideAccess(rights, vault.id, `${folder}/any.md`)) ? null : folder;
  const inMain = openIn(main);
  const inNotes = openIn(notes);
  return {
    assistant: assistant(),
    folders: { daily: inMain(daily.dir), templates: inMain(templates.dir), prompts: inMain(templates.promptsDir), chats: inMain(main?.chatsDir ?? DEFAULT_CHATS_DIR) },
    notes:
      notes === undefined
        ? null
        : { vaultId: notes.id, name: mayReadVault(rights, notes.id) ? notes.name : null, daily: inNotes(notes.dailyDir ?? daily.dir), templates: inNotes(notes.templatesDir ?? templates.dir) },
    plugins: plugins().filter(({ status }) => status === 'active').map(({ name, description }) => ({ name, ...(description === undefined ? {} : { description }) })),
  };
}

/** The first of these files that is there; the error of the last one otherwise. */
async function firstOf(files: readonly string[]): Promise<string> {
  let missing: unknown = new Error('the manual has no file');
  for (const file of files) {
    try {
      return await fs.readFile(file, 'utf8');
    } catch (error) {
      missing = error;
    }
  }
  throw missing;
}
