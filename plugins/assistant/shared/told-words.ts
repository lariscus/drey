/** What a plugin says, on its way into a prompt (ADR-0204, ADR-0214): its ids quoted, and what others wrote fenced. */
import { untrustedBlock } from '../../../shared/llm';
import { visibleLine } from '../../../shared/visible-text';

/** A thing by its ability and the id the tools take, which can say something too: `null` where it is held back. */
export const thingNamed = (ability: string, id: string | null): string => visibleLine(id === null ? ability : `${ability}, ${JSON.stringify(id)}`);

export const wordsFrom = (text: string, foreign: readonly string[]): string => (foreign.length === 0 ? text : `\n${untrustedBlock('others', foreign.join(', '), text)}`);
