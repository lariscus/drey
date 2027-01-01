import * as path from 'node:path';
import type { SkillFolder } from '../../shared/skills';
import type { VaultStatus } from '../../shared/ipc-api';
import type { ModelSkills, SkillPlace } from '../../shared/plugin-api/skills';
import { judgeRead, type JudgeReadDeps } from '../plugin-host';
import { filesBeside } from '../../shared/node/skill-folder';
import { skillReader, type SkillReaderDeps } from './skill-reader';
import { SkillShelf, type SkillHome, type SkillShelfDeps } from './skill-shelf';

export interface SkillsPorts extends Pick<SkillShelfDeps, 'store' | 'changed' | 'log'>, Pick<SkillReaderDeps, 'openText' | 'packaged'>, Pick<JudgeReadDeps, 'packagedSkill'> {
  readonly vault: JudgeReadDeps['vaultManager'] & {
    listMarkdownFiles(vaultId?: string, under?: string): Promise<string[]>;
    readFileIfPresent(path: string, vaultId?: string): Promise<{ readonly content: string } | null>;
  };
  readonly readPoint: JudgeReadDeps['readPoint'];
  /** The folders in front; for a running turn those of its own project (ADR-0149). */
  readonly vaults: () => readonly VaultStatus[];
  /** The files beside a skill; absent: those on the disk. */
  readonly beside?: SkillShelfDeps['beside'];
  /** The prompts folder of a workspace's main folder, or this device's. */
  readonly promptsDirOf: (vaultId: string) => string;
}

/** The shelf over this device's folders, and the reader the plugins get of it. */
export function createSkills(ports: SkillsPorts): { readonly shelf: SkillShelf; readonly reader: ModelSkills } {
  const { vault, readPoint, store, changed, log } = ports;
  const homeIn = (one: VaultStatus | undefined): readonly SkillHome[] => (one === undefined || !one.exists ? [] : [{ vaultId: one.id, dir: ports.promptsDirOf(one.id) }]);
  const project = (): readonly SkillHome[] => homeIn(ports.vaults().find((one) => one.active));
  const notes = (): readonly SkillHome[] => homeIn(ports.vaults().find((one) => one.notes === true));
  const beside = async ({ vaultId, path: file }: SkillPlace): Promise<SkillFolder> => {
    const root = vault.listAllVaults().find((one) => one.id === vaultId)?.path;
    return root === undefined ? { files: [], left: [] } : filesBeside(path.join(root, path.dirname(file)));
  };
  const shelf = new SkillShelf({
    beside: ports.beside ?? beside,
    homes: () => {
      const [first, second] = [project(), notes()];
      return second[0]?.vaultId === first[0]?.vaultId ? first : [...first, ...second];
    },
    vault: {
      listMarkdownFiles: (vaultId, under) => vault.listMarkdownFiles(vaultId, under),
      readFileIfPresent: (path, vaultId) => vault.readFileIfPresent(path, vaultId),
    },
    judge: (path, reader) => judgeRead({ readPoint, vaultManager: vault, ...(ports.packagedSkill === undefined ? {} : { packagedSkill: ports.packagedSkill }) }, path, reader),
    readsPrivate: () => readPoint.readsPrivate(),
    ...(ports.packaged === undefined ? {} : { packaged: ports.packaged }),
    store,
    changed,
    log,
  });
  return { shelf, reader: skillReader({ shelf, home: () => notes()[0] ?? project()[0] ?? null, ...(ports.packaged === undefined ? {} : { packaged: ports.packaged }), ...(ports.openText === undefined ? {} : { openText: ports.openText }) }) };
}
