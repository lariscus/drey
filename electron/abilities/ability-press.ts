/**
 * The owner's click on a card (ADR-0204), maybe days after the call. What the card says is asked of the plugin again
 * first: only where all of it still holds does the tool run, once, with the input the card shows.
 */
import { deepEqual } from '../../shared/deep-equal';
import { checkToolArgs } from '../../shared/llm';
import type { AbilityAsk, AbilityPress, AbilityPressed, AbilityRefused } from '../../shared/plugin-api';
import { natureOf, pressedAway } from './ability-rule';
import { AbilityGone, cardOf, runAbility, specOf, type CallFacts, type OwnedTool } from './ability-run';
import type { TextJudge } from './judged-text';

export interface PressPorts extends TextJudge {
  readonly find: (ability: string, tool: string) => OwnedTool | null;
  /** Runs `work` in that workspace, with the vaults it holds; null: it is not there. */
  readonly inWorkspace: <T>(id: string | null, work: (vaultIds: readonly string[]) => Promise<T>) => Promise<T> | null;
}

const refused = (why: AbilityRefused['why'], text?: string): AbilityRefused => ({ kind: 'refused', why, ...(text === undefined ? {} : { text }) });

/** Whether both cards say the same, the input as it was checked now included; `foreign` and the workspace are the first one's in both. */
const sameCard = (a: AbilityAsk, b: AbilityAsk): boolean =>
  a.title === b.title && a.text === b.text && a.button === b.button && a.does === b.does && a.outside === b.outside && a.source === b.source && deepEqual(a.args, b.args);

/** Rejects where `starting` does, and at a Stop before the tool runs: then nothing ran. */
export function pressCard(ports: PressPorts, press: AbilityPress): Promise<AbilityPressed> {
  const one = ports.find(press.ask.ability, press.ask.tool);
  if (one === null) {
    return Promise.resolve(refused('gone'));
  }
  return ports.inWorkspace(press.ask.workspaceId, (vaultIds) => pressed(ports, one, press, vaultIds)) ?? Promise.resolve(refused('workspace'));
}

async function pressed(ports: PressPorts, one: OwnedTool, { ask, mayReadPrivate, private: bound, away, signal: stop, starting }: AbilityPress, vaultIds: readonly string[]): Promise<AbilityPressed> {
  const checked = checkToolArgs(specOf(one.tool), JSON.stringify(ask.args));
  if (!checked.ok) {
    return refused('input');
  }
  const args = checked.args;
  if (away === true && !pressedAway(one.tool, args)) {
    return refused('desk');
  }
  const nature = natureOf(one.tool, args);
  if (nature.outside !== null && bound) {
    return refused('private');
  }
  const facts: CallFacts = { id: ask.id, from: 'click', foreign: ask.foreign, workspaceId: ask.workspaceId, vaultIds, mayReadPrivate, ...(bound ? { private: true as const } : {}), ...(away === true ? { away } : {}) };
  let ran = false;
  try {
    const now = await cardOf(ports, one, args, { facts, stop, nature });
    if (!('ask' in now)) {
      return refused('said', now.said);
    }
    if (!sameCard(ask, now.ask)) {
      return { kind: 'changed', ask: now.ask, private: now.marks.private, foreign: now.marks.foreign };
    }
    await starting();
    stop.throwIfAborted();
    ran = !one.owner.gone.aborted;
    const { judged, failed, done } = await runAbility(ports, one, args, { facts, stop, nature });
    return { kind: 'done', text: judged.text, failed, private: judged.private, foreign: judged.foreign, done };
  } catch (error) {
    if (ran) {
      return { kind: 'unsure' };
    }
    if (error instanceof AbilityGone) {
      return refused('gone');
    }
    throw error;
  }
}
