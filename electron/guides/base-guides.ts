/** Drey's own guides (ADR-0175), over the running app: its folders, its plugins and the manual it ships. */
import * as fs from 'node:fs/promises';
import type { AppConfig } from '../../shared/app-config';
import type { PluginListing, VaultStatus } from '../../shared/ipc-api';
import { DEFAULT_CHATS_DIR } from '../../shared/structural-folders';
import { manualFiles } from '../app-paths';
import { dreyGuide, type DreyFacts } from './drey-guide';
import type { GuideRegistry } from './guide-registry';
import { manualGuide } from './manual-guide';

export interface DreyNow {
  readonly vaults: () => readonly VaultStatus[];
  readonly config: () => Pick<AppConfig, 'daily' | 'templates'>;
  readonly plugins: () => readonly { readonly name: string; readonly description?: string | undefined; readonly status: PluginListing['status'] }[];
}

export function registerDreyGuides(guides: Pick<GuideRegistry, 'registerBase'>, now: DreyNow, manual: readonly string[] = manualFiles): void {
  guides.registerBase(dreyGuide(() => factsOf(now)));
  guides.registerBase(manualGuide(() => firstOf(manual)));
}

function factsOf({ vaults, config, plugins }: DreyNow): DreyFacts {
  const { daily, templates } = config();
  const listed = vaults();
  const notes = listed.find((vault) => vault.notes === true);
  return {
    folders: { daily: daily.dir, templates: templates.dir, prompts: templates.promptsDir, chats: listed.find(({ active }) => active)?.chatsDir ?? DEFAULT_CHATS_DIR },
    notes: notes === undefined ? null : { vaultId: notes.id, name: notes.name, daily: notes.dailyDir ?? daily.dir, templates: notes.templatesDir ?? templates.dir },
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
