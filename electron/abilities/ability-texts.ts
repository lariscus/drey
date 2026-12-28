/** What an ability says by itself for one message (ADR-0204): how things stand with it, and what the model should know of one thing. */
import type { AbilityRequest, AbilityState, AbilityText } from '../../shared/plugin-api';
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
  return said === null ? { ability: name, text: '', private: false, foreign: [] } : stateFrom(name, said);
}

const stateFrom = (ability: string, said: JudgedText | 'failed'): AbilityState => (said === 'failed' ? { ability, text: null, private: false, foreign: [] } : { ability, text: said.text, private: said.private, foreign: said.foreign });

async function textOf(ports: AbilityTextPorts, owner: RegisteredAbility, request: AbilityRequest, { what, ask }: { readonly what: string; readonly ask: (now: AbilityRequest) => Promise<string | AbilityText | null> }): Promise<Said> {
  const over = new AbortController();
  const timer = setTimeout(() => over.abort(), ports.limitMs);
  const signal = AbortSignal.any([request.signal, owner.gone, over.signal]);
  try {
    const said = await raceSignal(new Promise<string | AbilityText | null>((resolve) => resolve(ask({ ...request, signal }))), signal);
    if (said === null || (typeof said === 'string' ? said : said.text).trim() === '') {
      return null;
    }
    return await judgedText(ports, typeof said === 'string' ? { text: said, files: [] } : said, request.mayReadPrivate);
  } catch (error) {
    if (request.signal.aborted) {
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
