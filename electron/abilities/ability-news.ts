/** What an ability wants said to the owner without his asking (ADR-0214): its whole list, each entry judged for the reader of the chat. */
import type { AbilityNews, AbilityNewsSaid, AbilityNewsUnknown, AbilityRequest } from '../../shared/plugin-api';
import { capResult } from '../../shared/llm';
import type { RegisteredAbility } from './ability-registry';
import { visibleLine } from '../../shared/visible-text';
import { inTime, type AbilityTextPorts } from './ability-texts';
import { judgedText } from './judged-text';

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

const isUnknown = (entry: AbilityNews | AbilityNewsUnknown): entry is AbilityNewsUnknown => {
  const { id, unknown } = (entry ?? {}) as Partial<AbilityNewsUnknown>;
  return isText(id) && unknown === true;
};

/** The words of an entry in one line, a character nobody sees written out; null: it is not one Drey can use. */
function wordsOf(entry: AbilityNews): string | null {
  const { id, key, why, text } = (entry ?? {}) as Partial<AbilityNews>;
  const words = typeof text === 'object' ? text?.text : text;
  return isText(id) && isText(key) && (why === 'waits' || why === 'broken' || why === 'done') && isText(words) ? visibleLine(capResult(words).trim().replace(/\s+/g, ' ')) : null;
}

/** Null: the plugin does not know yet, went, or failed. */
export async function newsOf(ports: AbilityTextPorts, owner: RegisteredAbility, request: AbilityRequest): Promise<readonly (AbilityNewsSaid | AbilityNewsUnknown)[] | null> {
  const read = await inTime(ports, owner, {
    what: 'what it has to say',
    stop: request.signal,
    ask: async (signal) => {
      const listed = await owner.ability.things!.news!({ ...request, signal });
      return listed === null ? null : Promise.all(listed.map((entry) => (isUnknown(entry) ? { id: entry.id, unknown: true as const } : judged(ports, owner, entry, request.mayReadPrivate))));
    },
  });
  return read === 'failed' || read === null ? null : read.filter((said) => said !== null);
}

async function judged(ports: AbilityTextPorts, owner: RegisteredAbility, entry: AbilityNews, mayReadPrivate: boolean): Promise<AbilityNewsSaid | null> {
  const text = wordsOf(entry);
  if (text === null) {
    ports.log(`an entry of what the ability "${owner.ability.id}" has to say was left out: it needs id, key, why and text`);
    return null;
  }
  const said = await judgedText(ports, { files: [], ...(typeof entry.text === 'object' ? entry.text : {}), text }, mayReadPrivate).catch((error: unknown) => {
    ports.log(`an entry of what the ability "${owner.ability.id}" has to say was left out: ${String(error)}`);
    return null;
  });
  return said === null ? null : { id: entry.id, why: entry.why, key: entry.key, text: said.closed ? null : said.text, private: said.private, foreign: said.foreign };
}
