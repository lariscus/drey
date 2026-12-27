/**
 * The layer of the system prompt that names the guides (ADR-0175). It rides only a call that offers `guide_read`: the
 * engine hands the list in then, and none otherwise. The rule about tags needs their guide; without it there is no
 * convention to follow. Prompt text.
 */
import { GUIDE_READ_TOOL, guideBlock, TAGS_GUIDE } from '../../../shared/guides';
import type { ToolSpec } from '../../../shared/llm';
import type { GuideEntry } from '../../../shared/plugin-api';

const TAGGING =
  'Tags: whenever you write a text into a note or rework one of his (rewrite, restructure, shorten, extend, tidy up), look whether #tags help him to find its subject again, and set them in the sections you work on; that is part of the work, so neither ask nor announce it. Keep the tags that are there as they are. Set none for a single correction (a typo, a word, a value, a table cell, a list item), none in a section the request does not touch, and none that says again what its note or section already bears.';

/** The guides a call can read: the list while the host offers the tool for it, else none. */
export function guidesOffered(offered: readonly ToolSpec[] | undefined, list: (() => readonly GuideEntry[]) | undefined): readonly GuideEntry[] {
  return offered?.some((tool) => tool.name === GUIDE_READ_TOOL) === true ? (list?.() ?? []) : [];
}

export function guideLayer(guides: readonly GuideEntry[]): string {
  return [guideBlock(guides), ...(guides.some(({ id }) => id === TAGS_GUIDE) ? [TAGGING] : [])].join('\n');
}
