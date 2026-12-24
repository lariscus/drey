/** What kept git from switching the branch: the first file in the way, how many there are, and whether git knows them. */
export interface SwitchRefusal {
  readonly path: string;
  readonly count: number;
  readonly untracked: boolean;
}

/** Reads git's refusal of a switch that would overwrite files, which changed nothing; null for any other failure. */
export function overwrittenBySwitch(error: unknown): SwitchRefusal | null {
  const text = error instanceof Error ? error.message : '';
  if (!/would be overwritten by (checkout|switch)|would lose untracked files in them/.test(text)) {
    return null;
  }
  const files = text.split('\n').filter((line) => line.startsWith('\t')).map((line) => line.trim());
  return files.length === 0 ? null : { path: files[0]!, count: files.length, untracked: /untracked (working tree )?files/.test(text) };
}
