/**
 * The session backups (ADR-0043) that hold no text of a tab, each under one fixed name: a damaged tab list never opens
 * one as a tab.
 */

/** The changes of comments not written yet. */
export const COMMENTS_BACKUP_ID = '5d0c0e3a-6f0b-4c0e-9a51-c0337e57a7e5';
/** What the plugins gave Drey to keep (`PluginDraftsService`). */
export const PLUGIN_DRAFTS_BACKUP_ID = '8b1f6c52-1d0e-4f3b-9c77-2a64d1f0be38';

export const FIXED_BACKUP_IDS: readonly string[] = [COMMENTS_BACKUP_ID, PLUGIN_DRAFTS_BACKUP_ID];
