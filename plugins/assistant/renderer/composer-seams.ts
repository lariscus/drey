/**
 * The Assistant's chip and `@` source on the base's composer seams (req-944, SDK 1.169): its Web chip
 * (`assistant.web`, milestone 79, ADR-0063: offered only while Settings has web search, web fetch or an MCP server on)
 * and the vault's notes as the `@` completion (`assistant.files`), registered once for every composer of the plugin.
 * Both stand in the composers the Assistant draws (the base's rule: a plugin's own composer, review of req-944): the
 * `@` source in every chat there, a target's too, as its composer attached files there before; the Web chip only in
 * the Assistant's own chat — its `state` offers it nowhere else.
 */
import type { DreyPluginApi, MentionItem } from '../../../shared/plugin-api/renderer';
import { ASSISTANT_RESPONDER_ID } from '../shared/ask.js';
import type { AssistantShared } from './assistant-shared.js';
import type { ProfilePicks } from './profile-picks.js';
import { baseName, dirName } from './dom.js';
import type { VaultFileCache } from './vault-files.js';
import { findTyped } from '../../../shared/section-search/spelling.js';

/** The rows the `@` source lists at most. */
const MENTION_ROWS = 50;

/** The vault's notes for the word after `@`: names that start with it first, then paths that hold it. */
export function fileMentions(files: readonly string[], query: string): readonly MentionItem[] {
  const byName: string[] = [];
  const byPath: string[] = [];
  const bySpelling: string[] = [];
  for (const path of files) {
    const name = findTyped(baseName(path), query);
    if (name?.from === 0 && !name.spelled) {
      byName.push(path);
      continue;
    }
    const found = findTyped(path, query);
    if (found !== null) {
      (found.spelled ? bySpelling : byPath).push(path);
    }
  }
  return [...byName, ...byPath, ...bySpelling].slice(0, MENTION_ROWS).map((path) => ({ label: baseName(path), detail: dirName(path), attachment: { kind: 'file', path } }));
}

/** Registers the chip and the source; the returned function takes both back. */
export function registerComposerSeams(api: Pick<DreyPluginApi, 'conversations' | 'i18n'>, shared: AssistantShared, files: VaultFileCache, profiles: Pick<ProfilePicks, 'shown' | 'onWeb'>): () => void {
  const offChip = api.conversations.registerComposerChip({
    id: 'assistant.web',
    icon: 'globe',
    state: (context) => {
      if (context.responderId !== ASSISTANT_RESPONDER_ID || !shared.webAvailable() || profiles.shown(context.conversation)?.web === false) {
        return null;
      }
      const on = shared.web();
      return { on, title: api.i18n.t(on ? 'assistant.composer.web_on' : 'assistant.composer.web_off') };
    },
    toggle: () => shared.toggleWeb(),
    // Only a change of the chip's own state draws the composers' chips again.
    onChange: (listener) => {
      let last = `${shared.webAvailable()}:${shared.web()}`;
      const offWeb = profiles.onWeb(listener);
      const offShared = shared.subscribe(() => {
        const now = `${shared.webAvailable()}:${shared.web()}`;
        if (now !== last) {
          last = now;
          listener();
        }
      });
      return () => {
        offWeb();
        offShared();
      };
    },
  });
  const offSource = api.conversations.registerMentionSource({
    id: 'assistant.files',
    items: async (query) => fileMentions(await files.ensureLoaded(), query),
  });
  return () => {
    offChip();
    offSource();
  };
}
