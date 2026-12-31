/** What an ability says by itself for one message (ADR-0204): how things stand with it, and what the model should know of one thing. */
import type { AbilityOutcome, AbilityRequest, AbilityState, AbilityText, AbilityThing } from '../../shared/plugin-api';
import { capResult } from '../../shared/llm';
import { raceSignal } from '../../shared/vault-tools';
import type { RegisteredAbility } from './ability-registry';
import { judgedText, type JudgedText, type TextJudge } from './judged-text';

/** Such a text comes from memory; without a limit a plugin that hangs would hold back every message. */
export const STATE_LIMIT_MS = 5_000;

export interface AbilityTextPorts extends TextJudge {
  readonly log: (message: string) => void;
  readonly limitMs: number;
}

/** `failed`: it threw or took too long, and the log says so. Null: it says nothing, or it went. */
type Said = JudgedText | 'failed' | null;

export async function stateOf(ports: AbilityTextPorts, owner: RegisteredAbility, request: AbilityRequest): Promise<AbilityState | null> {
  const { ability } = owner;
  if (ability.state === undefined) {
    return null;
  }
  const said = await textOf(ports, owner, request, { what: 'the state', ask: (now) => ability.state!(now) });
  return said === null || (said !== 'failed' && said.closed) ? null : stateFrom(ability.name, said);
}

/** A thing the message carries is named also where nothing is said of it, or where that is held back. */
export async function toldOf(ports: AbilityTextPorts, owner: RegisteredAbility, id: string, request: AbilityRequest): Promise<AbilityState> {
  const { name, things } = owner.ability;
  const said = things?.tell === undefined ? null : await textOf(ports, owner, request, { what: `what it says of "${id}"`, ask: (now) => things.tell!(id, now) });
  if (said === null) {
    return { ability: name, text: '', private: false, foreign: [] };
  }
  const told = stateFrom(name, said);
  // Nobody knows whether a thing that could not be read is private.
  return said === 'failed' && !request.mayReadPrivate ? { ...told, closed: true } : told;
}

/** What came of a thing. One that could not be read now is asked for again later. */
export async function outcomeOf(ports: AbilityTextPorts, owner: RegisteredAbility, id: string, request: AbilityRequest): Promise<AbilityOutcome | null> {
  const { things } = owner.ability;
  if (things?.outcome === undefined) {
    return { text: null, private: false, foreign: [], files: [] };
  }
  const said = await textOf(ports, owner, request, { what: `what came of "${id}"`, ask: (now) => things.outcome!(id, now) });
  return said === null || said === 'failed' ? null : { text: said.closed ? null : said.text, private: said.private, foreign: said.foreign, files: said.files };
}

const stateFrom = (ability: string, said: JudgedText | 'failed'): AbilityState => (said === 'failed' ? { ability, text: null, private: false, foreign: [] } : { ability, text: said.text, private: said.private, foreign: said.foreign, ...(said.closed ? { closed: true as const } : {}) });

/** A thing as its row and its mark show it. Null: it is gone, or was not to be read in time. */
export async function thingOf(ports: AbilityTextPorts, owner: RegisteredAbility, id: string): Promise<AbilityThing | null> {
  const { things } = owner.ability;
  const read = things === undefined ? null : await inTime(ports, owner, { what: `the thing "${id}"`, ask: () => things.read(id) });
  return read === 'failed' ? null : read;
}

function textOf(ports: AbilityTextPorts, owner: RegisteredAbility, request: AbilityRequest, { what, ask }: { readonly what: string; readonly ask: (now: AbilityRequest) => Promise<string | AbilityText | null> }): Promise<Said> {
  return inTime(ports, owner, {
    what,
    stop: request.signal,
    ask: async (signal) => {
      const said = await ask({ ...request, signal });
      if (said === null || (typeof said === 'string' ? said : said.text).trim() === '') {
        return null;
      }
      const whole = typeof said === 'string' ? { text: said, files: [] } : said;
      return judgedText(ports, { ...whole, text: capResult(whole.text) }, request.mayReadPrivate);
    },
  });
}

/** What the plugin answers within the limit, as long as it is there; `failed` is logged. Only `stop` rejects. */
export async function inTime<T>(ports: AbilityTextPorts, owner: RegisteredAbility, { what, ask, stop }: { readonly what: string; readonly ask: (signal: AbortSignal) => Promise<T | null>; readonly stop?: AbortSignal }): Promise<T | 'failed' | null> {
  const over = new AbortController();
  const timer = setTimeout(() => over.abort(), ports.limitMs);
  const signal = AbortSignal.any([owner.gone, over.signal, ...(stop === undefined ? [] : [stop])]);
  try {
    return (await raceSignal(new Promise<T | null>((resolve) => resolve(ask(signal))), signal)) ?? null;
  } catch (error) {
    if (stop?.aborted === true) {
      throw error;
    }
    if (owner.gone.aborted) {
      return null;
    }
    ports.log(`${what} of the ability "${owner.ability.id}" was left out: ${over.signal.aborted ? `nothing within ${ports.limitMs} ms` : error instanceof Error ? error.message : String(error)}`);
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}
