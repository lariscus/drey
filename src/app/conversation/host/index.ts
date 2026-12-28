/**
 * The conversation host in the base (req-938): the panel, its composer and the one chat list, copied from
 * the Assistant plugin and run only while the Assistant is off (owner, 2026-12-13, „Ja, Kopie (i)“).
 */
export { CONVERSATION_PANEL, activateConversationHost } from './conversation-host';
export { readNote, stepIcon, stepKind, stepMeta, stepPath, stepSubject, stepSummary, stepTarget, stepVerb, summaryKind, type Translate } from './tool-steps';
export { LOOK_CARD, registerLookCard, type LookCardData } from './look-card';
export type { DraftDisk } from './draft-disk';
