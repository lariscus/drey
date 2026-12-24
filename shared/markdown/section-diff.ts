/**
 * The section delta of a concept note (req-311, concept-apply-draft.md §2):
 * a note against its applied snapshot, per section — changed, new, removed,
 * unchanged. Pure; no model, no IO. The sections come from
 * {@link splitNoteSections}; a section is matched across the two versions by
 * its heading text plus occurrence, so a renamed heading reads as removed +
 * new. A note with no snapshot yet (never applied) is diffed against an
 * empty note: everything it has is new.
 */
import { splitNoteSections, type NoteSection } from './note-sections';

export type SectionChange = 'unchanged' | 'changed' | 'new' | 'removed';

/** One section of the delta. */
export interface SectionDelta {
  readonly key: string;
  readonly title: string;
  readonly level: 2 | 3;
  /** Which section of this title (0 = the first), as in `NoteSection`. */
  readonly occurrence: number;
  readonly change: SectionChange;
  /** 1-based heading line in the note now; null for a removed section. */
  readonly line: number | null;
  /** 1-based heading line in the applied snapshot; null for a new section. */
  readonly appliedLine: number | null;
  /** The section's text in the snapshot; null for a new section. */
  readonly before: string | null;
  /** The section's text now; null for a removed section. */
  readonly after: string | null;
}

/** The text outside every section, as one pseudo-section (see `note-sections.ts`). */
export interface PreambleDelta {
  readonly change: SectionChange;
  readonly before: string | null;
  readonly after: string | null;
}

export interface NoteSectionDiff {
  readonly preamble: PreambleDelta;
  /** The note's sections in order, then the removed ones in snapshot order. */
  readonly sections: readonly SectionDelta[];
  /** Sections (and the preamble) whose change is not `unchanged`. */
  readonly changedCount: number;
}

function preambleDelta(before: string, after: string): PreambleDelta {
  if (before === after) {
    return { change: 'unchanged', before: before === '' ? null : before, after: after === '' ? null : after };
  }
  const change: SectionChange = before === '' ? 'new' : after === '' ? 'removed' : 'changed';
  return { change, before: before === '' ? null : before, after: after === '' ? null : after };
}

function delta(now: NoteSection | undefined, applied: NoteSection | undefined): SectionDelta {
  const base = (now ?? applied) as NoteSection;
  const change: SectionChange =
    applied === undefined ? 'new' : now === undefined ? 'removed' : now.text === applied.text ? 'unchanged' : 'changed';
  return {
    key: base.key,
    title: base.title,
    level: base.level,
    occurrence: base.occurrence,
    change,
    line: now?.line ?? null,
    appliedLine: applied?.line ?? null,
    before: applied?.text ?? null,
    after: now?.text ?? null,
  };
}

/** `snapshot` null = the note was never applied. */
export function diffNoteSections(content: string, snapshot: string | null): NoteSectionDiff {
  const now = splitNoteSections(content);
  const applied = splitNoteSections(snapshot ?? '');
  const appliedByKey = new Map(applied.sections.map((section) => [section.key, section]));
  const nowKeys = new Set(now.sections.map((section) => section.key));

  const sections: SectionDelta[] = now.sections.map((section) => delta(section, appliedByKey.get(section.key)));
  for (const section of applied.sections) {
    if (!nowKeys.has(section.key)) {
      sections.push(delta(undefined, section));
    }
  }
  const preamble = preambleDelta(applied.preamble, now.preamble);
  const changedCount =
    sections.filter((section) => section.change !== 'unchanged').length + (preamble.change === 'unchanged' ? 0 : 1);
  return { preamble, sections, changedCount };
}
