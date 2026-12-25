/**
 * Holds a confirmed change against the code after building. An entry of its own beside the module: it takes what the
 * reader of code says, and the types of the SDK, which know a planned change, must not lead there through the barrel.
 */
export { NOT_COMPARED } from './built-change';
export type { BuiltChange, BuiltItem, BuiltKind, BuiltStanding } from './built-change';
export { compareBuilt, type WeighedBy } from './compare-built';
