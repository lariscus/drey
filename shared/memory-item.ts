/** One thing Pia remembers, as the SDK, the settings and the stores in `packages/workspace` name it (ADR-0208). */

/** `owner`: lines about him, for all workspaces. `project`: entries of one workspace. */
export type MemoryAbout = 'owner' | 'project';

export interface MemoryItem {
  readonly id: string;
  readonly about: MemoryAbout;
  /** One line. */
  readonly title: string;
  /** The whole text; for a line about the owner the same as its title. */
  readonly text: string;
  /** `YYYY-MM-DD`; '' = a line written by hand names none. */
  readonly date: string;
  /** `owner`: his own words. `pia`: hers, which he confirmed. `agents`: a run or a persona of the crew. */
  readonly by: 'owner' | 'pia' | 'agents';
  /** Marked *Always*: it never leaves to make room. */
  readonly always?: true;
  /** The day it left, for one that did. */
  readonly left?: string;
}

/** Whose words are stored: said in a conversation, written on the Memory page, or Pia's, which he confirmed. */
export type MemoryWords = 'said' | 'written' | 'confirmed';

/** `gone`: not there any more. `unreadable`: the file would lose something. `full`: every line is marked *Always*. `empty`, `long`: the text. */
export type MemoryRefusal = 'gone' | 'unreadable' | 'full' | 'empty' | 'long';
