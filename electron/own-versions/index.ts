/** The owner's own versions of Drey and its plugins (ADR-0165). This barrel is the module's only public surface. */
export { unreadNotes } from './change-cause';
export { canInstallOwn, ownVersionsOf, settleOwnVersions, type OwnVersionParts } from './compose';
export type { OwnVersionSource } from './own-version-source';
export type { BoxText } from './version-words';
