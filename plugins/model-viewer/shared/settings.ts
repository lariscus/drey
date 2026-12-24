/**
 * The plugin's own settings (`api.settings`, one config file per plugin;
 * Settings → 3D models, req-637). Every value is read through `normalize`,
 * so a hand-edited or older config never breaks the viewer.
 */
import { DEFAULT_INFO_EXTENSIONS, normalizeExtension, normalizeExtensions } from './formats';
import { isLengthUnit, type LengthUnit } from './units';

export interface ProgramEntry {
  /** `.blend` */
  readonly extension: string;
  /** Absolute path of the program, e.g. `C:\Program Files\…\blender.exe`. */
  readonly program: string;
}

export interface ModelViewerSettings {
  readonly unit: LengthUnit;
  readonly grid: boolean;
  readonly boundingBox: boolean;
  readonly infoExtensions: readonly string[];
}

export const DEFAULT_SETTINGS: ModelViewerSettings = {
  unit: 'm',
  grid: true,
  boundingBox: false,
  infoExtensions: DEFAULT_INFO_EXTENSIONS,
};

/** The config keys, one per field. */
export const SETTING_KEYS = {
  unit: 'unit',
  grid: 'grid',
  boundingBox: 'boundingBox',
  infoExtensions: 'infoExtensions',
} as const satisfies Record<keyof ModelViewerSettings, string>;

/** A stored list of programs, one per extension; anything else in it is dropped. */
export function normalizePrograms(raw: unknown): ProgramEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: ProgramEntry[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const ext = typeof record['extension'] === 'string' ? normalizeExtension(record['extension']) : null;
    const program = typeof record['program'] === 'string' ? record['program'].trim() : '';
    if (ext !== null && program !== '' && !out.some((entry) => entry.extension === ext)) {
      out.push({ extension: ext, program });
    }
  }
  return out;
}

/** Raw values as stored (each may be missing or wrong) → settings to work with. */
export function normalizeSettings(raw: Partial<Record<keyof ModelViewerSettings, unknown>>): ModelViewerSettings {
  return {
    unit: isLengthUnit(raw.unit) ? raw.unit : DEFAULT_SETTINGS.unit,
    grid: typeof raw.grid === 'boolean' ? raw.grid : DEFAULT_SETTINGS.grid,
    boundingBox: typeof raw.boundingBox === 'boolean' ? raw.boundingBox : DEFAULT_SETTINGS.boundingBox,
    infoExtensions: Array.isArray(raw.infoExtensions)
      ? normalizeExtensions((raw.infoExtensions as unknown[]).filter((v): v is string => typeof v === 'string'))
      : DEFAULT_SETTINGS.infoExtensions,
  };
}

/** The list with `program` remembered for `extension` (replacing an earlier one). */
export function withProgram(programs: readonly ProgramEntry[], extension: string, program: string): ProgramEntry[] {
  const ext = normalizeExtension(extension);
  if (ext === null) {
    return [...programs];
  }
  const rest = programs.filter((entry) => entry.extension !== ext);
  return [...rest, { extension: ext, program }];
}

/** The display name of a program path: `blender.exe` → `Blender`. */
export function programLabel(program: string): string {
  const file = program.replace(/\\/g, '/').split('/').pop() ?? program;
  const stem = file.replace(/\.exe$/i, '');
  return stem.length === 0 ? program : stem.charAt(0).toUpperCase() + stem.slice(1);
}
