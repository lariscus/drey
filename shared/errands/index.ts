/** Errands in a note: found by a rule, started by the owner, written at one place (ADR-0176). A window part imports `find` and `place` alone. */
export { errandNames, type FoundErrand } from './find';
export { errandAt, findErrands } from './in-text';
export { parseErrandPlace, placeOf, type ErrandPlace } from './place';
export { pageKey, withResult, type ErrandRun } from './result';
