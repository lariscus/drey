import { isSkillFile } from '../skills';
import type { PackageContent } from './form';

/** In `<userData>/agent-plugins`. */
export const AGREED_FILE = 'agreed.json';

/** The copy of a package as the owner agreed to it: the only form of it that is ever used. Drey writes it; Drey Service reads it by itself (ADR-0235). */
export interface AgreedPackage extends PackageContent {
  /** The folder on the disk; of a package with an `origin` the place it was read at, which is none. */
  readonly folder: string;
  readonly agreedAt: number;
  readonly enabled: boolean;
  /** The name of its lasting folder (`PLUGIN_DATA`). A package of the same name that comes later gets another one. */
  readonly data: string;
  /** The servers whose calls run without a question. */
  readonly allowed: readonly string[];
  /** The folder with text from others the package lay in when he agreed. */
  readonly foreign?: string;
  /** The skills, by their paths, that Pia does not take by herself. */
  readonly off?: readonly string[];
}

/** The packages a file holds; null: it does not read, and then nothing of it is in use. */
export function parseAgreed(text: string): readonly AgreedPackage[] | null {
  try {
    const raw: unknown = JSON.parse(text);
    return Array.isArray(raw) && raw.every(isAgreed) ? raw : null;
  } catch {
    return null;
  }
}

function isAgreed(value: unknown): value is AgreedPackage {
  const one = value as Partial<AgreedPackage> | null;
  const texts = [one?.name, one?.title, one?.folder, one?.data];
  return texts.every((text) => typeof text === 'string' && text !== '') && [one?.skills, one?.servers, one?.allowed].every(Array.isArray) && one!.skills!.every(isSkill) && typeof one?.enabled === 'boolean' && typeof one.agreedAt === 'number';
}

/** A skill is a file with files beside it, which a reader takes apart without looking again. */
function isSkill(value: unknown): boolean {
  const files = (value as { readonly files?: unknown } | null)?.files;
  return isSkillFile(value) && (files === undefined || (Array.isArray(files) && files.every(isSkillFile)));
}
