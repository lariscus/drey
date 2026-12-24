/** Planned changes of an architecture as text (`specs/architecture-change.md`): read, write, check, weave into the pages, compare. Pure. */
export { changesOn, placeOnPage, touched, type ChangedPage, type Fate, type PageBlock, type Run } from './changed-page';
export { checkChange } from './check-change';
export type { Affected, Checked, CheckedChange, Standing } from './checked-change';
export type { CodeFacts, CodeReading, ExportedName, KnownDecision } from './code-facts';
export { comparePage } from './compare-pages';
export { isRefused, sentenceOf, type Finding, type FindingKind, type FindingNames, type FindingWeight } from './findings';
export { parseChange } from './parse-change';
export { movedIn } from './planned-change';
export type { ChangeStatus, PagePlace, PageStep, PlannedChange, PlannedComponent, PlannedDecision, PlannedEdge, PlannedItem } from './planned-change';
export { weaveChange, type PageReading, type PageText, type ReadPage, type Woven } from './weave';
export { writeChange } from './write-change';
