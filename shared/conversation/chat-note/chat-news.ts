/** ADR-0214: a thing of a plugin of which the assistant spoke by herself. Pure: both sides of a plugin import it. */
import { asMarkdown, fromMarkdown } from '../../markdown/plain-text.js';

export interface ChatNewsMeta {
  readonly ability: string;
  readonly id: string;
  readonly why: 'waits' | 'broken' | 'done';
  /** Its sentence was held back from the model of the chat: no model gets the id either. */
  readonly closed?: true;
  /** Whose words its sentence holds, if it holds words of others. */
  readonly foreign?: readonly string[];
}

/** The sentences as the text of the turn: a paragraph each, and no Markdown in them. */
export const newsText = (sentences: readonly string[]): string => sentences.map(asMarkdown).join('\n\n');

/** The sentence of each of the `count` entries. A note changed by hand may not tell them apart: then all of it as one. */
export function newsSaid(text: string, count: number): readonly string[] {
  const said = text.split(/\n\s*\n/);
  return (said.length === count ? said : [text]).map(fromMarkdown);
}

/** What a turn's comment names; a mangled entry is left out, and undefined when none is left. */
export function parseNews(raw: unknown): ChatNewsMeta[] | undefined {
  const news = (Array.isArray(raw) ? (raw as unknown[]) : []).flatMap((item): ChatNewsMeta[] => {
    const { ability, id, why, closed, foreign } = (item ?? {}) as Record<string, unknown>;
    const others = Array.isArray(foreign) ? (foreign as unknown[]).filter((one) => typeof one === 'string') : [];
    return typeof ability === 'string' && ability !== '' && typeof id === 'string' && id !== '' && (why === 'waits' || why === 'broken' || why === 'done') ? [{ ability, id, why, ...(closed === true ? { closed } : {}), ...(others.length > 0 ? { foreign: others } : {}) }] : [];
  });
  return news.length === 0 ? undefined : news;
}

/**
 * Whether the turn came without a message of his: nothing before it counts as answered or followed by it. An answer she
 * gives by herself (ADR-0227) that asks him something is what he answers next.
 */
export const isUnasked = ({ meta }: { readonly meta: { readonly news?: readonly ChatNewsMeta[]; readonly back?: string; readonly questions?: unknown } }): boolean => meta.news !== undefined || (meta.back !== undefined && meta.questions === undefined);
