/** Search over heading-delimited sections: what matches, where it is marked, and what Replace changes. Pure. */
export { chatsDirsOf, filterChatHits } from './chats.js';
// How Search compares text: every other field that narrows a list compares the same way.
export { foldText, foldWithPositions } from './fold.js';
export { compileSectionMatcher, foldedHayOf, patternError, runTagSearch, tagSetMatches, type SectionMatcher } from './match.js';
export { Words, type FoundAs } from './occurrences.js';
export { patchContent, replaceInNote, type ContentPatch, type NoteReplacement } from './replace.js';
export { formatSearchResultsDoc } from './results-doc.js';
export { sectionRecordsFor } from './section-records.js';
export { findTyped, foldedRange, readsSpelled, spelledWithPositions, typedWord, type Folded } from './spelling.js';
export { unquotedWords } from './word-forms.js';
export type { HitMark, SearchableSection, TagSearchHit, TagSearchQuery } from './types.js';
