/** ADR-0214: a thing of a plugin of which the assistant spoke by herself. Pure: both sides of a plugin import it. */
export interface ChatNewsMeta {
  readonly ability: string;
  readonly id: string;
  readonly why: 'waits' | 'broken';
  /** Its sentence was held back from the model of the chat: no model gets the id either. */
  readonly closed?: true;
}

/** What a turn's comment names; a mangled entry is left out, and undefined when none is left. */
export function parseNews(raw: unknown): ChatNewsMeta[] | undefined {
  const news = (Array.isArray(raw) ? (raw as unknown[]) : []).flatMap((item): ChatNewsMeta[] => {
    const { ability, id, why, closed } = (item ?? {}) as Record<string, unknown>;
    return typeof ability === 'string' && ability !== '' && typeof id === 'string' && id !== '' && (why === 'waits' || why === 'broken') ? [{ ability, id, why, ...(closed === true ? { closed } : {}) }] : [];
  });
  return news.length === 0 ? undefined : news;
}

/** Whether nobody asked for the turn: it answers nothing, and nothing before it counts as answered or followed by it. */
export const isUnasked = ({ meta }: { readonly meta: { readonly news?: readonly ChatNewsMeta[] } }): boolean => meta.news !== undefined;
