import type { ContextBlock, ContextDraft, ContextProvider, DreyPluginApi } from '../../../shared/plugin-api/renderer';

/** req-883: the chats on the document the message is about, by name (req-813, the bridge). */
export const DOCUMENT_CHATS = 'assistant.document-chats';

/** What the document chats' provider reads (`options['assistant.document-chats']`). */
export type DocumentChatsOptions = readonly { readonly path: string; readonly title: string }[];

const CHATS_MAX = 20;

/**
 * The document chats' provider: their paths and titles, which the responder may read by path. The block names the first
 * of them as its subject: they lie in one folder, so main's word on it holds for all.
 */
export function documentChatsProvider(api: Pick<DreyPluginApi, 'i18n'>): ContextProvider {
  return {
    id: DOCUMENT_CHATS,
    label: api.i18n.t('assistant.context.document_chats'),
    gather: (draft: ContextDraft): Promise<readonly ContextBlock[]> => {
      const chats = (draft.options?.[DOCUMENT_CHATS] as DocumentChatsOptions | undefined) ?? [];
      return Promise.resolve(
        chats.length === 0
          ? []
          : [{ source: DOCUMENT_CHATS, text: `CHATS ON THIS DOCUMENT (names only; read one by its path if it matters):\n${chats.slice(0, CHATS_MAX).map((chat) => `- ${chat.path} — ${chat.title}`).join('\n')}`, subject: { path: chats[0]?.path ?? null } }],
      );
    },
  };
}
