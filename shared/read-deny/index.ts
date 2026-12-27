/**
 * `shared/read-deny` — the read deny list (req-540): the files
 * no read tool of Pia's opens, symlinks judged by their target. Import from
 * here, not from a file inside.
 */
export { deniedPath, deniedText, relativeWithin, resolvedRefusal, resolvedTextRefusal } from './deny-list';
export type { DenyReason, DenyRefusal } from './deny-list';
