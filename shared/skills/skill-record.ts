/**
 * What Drey keeps about the files of a prompts folder (ADR-0181), one file per vault, outside every vault. Drey writes
 * it on the owner's press; Drey Service reads it by itself (ADR-0235). Pure.
 */

/** A text file that lies beside `SKILL.md`, by its path from the skill's folder. */
export interface SkillFile {
  readonly path: string;
  readonly text: string;
}

/** A file beside `SKILL.md` that does not go into use with it, and why: it is no text, too large, a second name of a file that lies elsewhere too, has a name with signs no view shows, closed to every model, or not to be read now. */
export interface SkillFileLeft {
  readonly path: string;
  readonly why: 'binary' | 'large' | 'linked' | 'hidden-signs' | 'closed' | 'unreadable';
}

/** What lies beside a `SKILL.md`. */
export interface SkillFolder {
  readonly files: readonly SkillFile[];
  readonly left: readonly SkillFileLeft[];
}

/** The copy the owner put into use: the only text of a skill a model is given by itself. */
export interface SkillVersion {
  readonly text: string;
  /** The text files of the skill's folder as they were at the press; absent: there was none. */
  readonly files?: readonly SkillFile[];
  readonly pressedAt: number;
  /** The sources of text from others that went into it, those of the versions it was made from among them; absent: none. */
  readonly foreign?: readonly string[];
  /** Seen deleted since: it counts again only when the file is back with this very text. */
  readonly missing?: true;
}

/** What Drey keeps about one file of a prompts folder. */
export interface SkillRecord {
  /** Vault-relative. */
  readonly path: string;
  readonly version?: SkillVersion;
  /** The model may take it by itself. */
  readonly byItself: boolean;
  /** The sources of text from others the chats had read that wrote the draft, since the last press. */
  readonly foreign: readonly string[];
}

/** The name of the file that holds the records of a vault. */
export const skillRecordsFile = (vaultId: string): string => `${encodeURIComponent(vaultId)}.json`;

/** The records a file holds; null: it does not read, and then nothing of it is in use. */
export function parseSkillRecords(text: string): readonly SkillRecord[] | null {
  try {
    const raw: unknown = JSON.parse(text);
    return Array.isArray(raw) && raw.every(isRecord) ? raw : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is SkillRecord {
  const record = value as Partial<SkillRecord> | null;
  if (record === null || typeof record !== 'object' || typeof record.path !== 'string' || typeof record.byItself !== 'boolean' || !Array.isArray(record.foreign)) {
    return false;
  }
  return record.version === undefined || isVersion(record.version);
}

function isVersion(value: unknown): value is SkillVersion {
  const version = value as Partial<SkillVersion> | null;
  return typeof version === 'object' && version !== null && typeof version.text === 'string' && typeof version.pressedAt === 'number' && (version.foreign === undefined || Array.isArray(version.foreign)) && (version.files === undefined || (Array.isArray(version.files) && version.files.every(isSkillFile)));
}

/** One file beside a skill, as a store on the disk has it. */
export const isSkillFile = (value: unknown): value is SkillFile => typeof (value as SkillFile | null)?.path === 'string' && typeof (value as SkillFile).text === 'string';
