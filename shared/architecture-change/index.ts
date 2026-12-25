/** Planned changes of an architecture as text (`specs/architecture-change.md`): read, check, weave into the pages, compare. Pure. */
export { chapterOf, type ChapterText } from './chapter-text';
export { changesOn, placeOnPage, touched, type ChangedPage, type Fate, type PageBlock, type Run } from './changed-page';
export { checkChange } from './check-change';
export type { Affected, Checked, CheckedChange, Standing } from './checked-change';
export type { CodeFacts, CodeReading, ExportedName, KnownDecision } from './code-facts';
export type { BuiltChange, BuiltItem, BuiltKind, BuiltStanding } from './built-change';
export { compareBuilt, type WeighedBy } from './compare-built';
export { comparePage } from './compare-pages';
export { namedComponents } from './component-names';
export { isRefused, sentenceOf, type Finding, type FindingKind, type FindingNames, type FindingWeight } from './findings';
export { withNamedSigns } from './hidden-signs';
export { parseChange } from './parse-change';
export { isId, memberOf, movedIn, ownerOf } from './planned-change';
export type { PagePlace, PageStep, PlannedAsk, PlannedChange, PlannedComponent, PlannedDecision, PlannedEdge, PlannedItem } from './planned-change';
export { weaveChange, type PageReading, type PageText, type ReadPage, type Woven } from './weave';
