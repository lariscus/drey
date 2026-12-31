/**
 * The abilities' tools in one answer of a chat (ADR-0204): which the model is offered, and the way of a call: it runs,
 * it waits on a card, or it does not run, and the model hears why.
 */
import { randomUUID } from 'node:crypto';
import type { AbilityArgs, AbilityConversation } from '../../shared/plugin-api';
import { AWAY_ASKS, type ChatAttachment, type ToolSpec } from '../../shared/llm';
import type { LookSession } from '../../shared/pictures';
import { OWN_TABS_SOURCE } from '../../shared/vault-tools';
import type { AbilityPictures } from './ability-pictures';
import type { RegisteredAbility } from './ability-registry';
import { natureOf, pressedAway, ruleInChat, type CallNature, type ChatStands } from './ability-rule';
import { AbilityGone, cardOf, runAbility, specOf, type CallFacts, type OwnedTool } from './ability-run';
import type { TextJudge } from './judged-text';

/** Asks about one call that reaches the world, unless the owner chose *Always allow* for the tool. */
export interface WorldQuestion {
  readonly ability: string;
  readonly source: string;
  readonly tool: string;
  readonly title: string;
  readonly args: AbilityArgs;
  /** Nobody can be asked: the message came from a page outside Drey. */
  readonly away?: true;
  /** Asked in any case: the chat read one of his own tabs. */
  readonly once: boolean;
  readonly foreign: readonly string[];
}

export interface ChatCallPorts extends TextJudge, AbilityPictures {
  readonly abilities: () => readonly RegisteredAbility[];
  readonly askWorld: (question: WorldQuestion, signal: AbortSignal) => Promise<boolean>;
  readonly log: (message: string) => void;
}

export interface ChatCallRequest {
  /** The id of the profile that answers. */
  readonly profile?: string;
  readonly conversation: AbilityConversation;
  /** The names the answer's other tools have. */
  readonly taken: ReadonlySet<string>;
  /** The model can read guides in this answer. */
  readonly guides: boolean;
  /** The Web button is on, and the profile may use the web, now. */
  readonly web: () => boolean;
  /** Whether the chat read something private, now. */
  readonly bound: () => boolean;
  /** The sources of text from others it read, now. */
  readonly foreign: () => readonly string[];
  readonly vaultIds: readonly string[];
  readonly workspaceId: string | null;
  readonly mayReadPrivate: boolean;
  /** The message came from a page outside Drey (ADR-0215). */
  readonly away?: true;
  /** The pictures the model of the answer can be shown; absent: none. */
  readonly look?: LookSession;
}

/** What a call answers, with the marks its chat gets before the model reads it. */
export interface ChatCallResult {
  readonly text: string;
  readonly pictures?: readonly ChatAttachment[];
  readonly private?: true;
  readonly foreign?: readonly string[];
}

export interface ChatCalls {
  /** What the model is offered from the start. */
  readonly specs: readonly ToolSpec[];
  /** What comes once it read the guide `id`; each tool once. */
  afterGuide(id: string): readonly ToolSpec[];
  has(name: string): boolean;
  /** The plugin whose tool `name` is. */
  pluginOf(name: string): string | null;
  /** `signal`: nobody waits for the call any more. `stop`: his Stop, which also ends the wait for a call that runs; absent: `signal` is that too. */
  run(name: string, args: AbilityArgs, signal: AbortSignal, stop?: AbortSignal): Promise<ChatCallResult>;
}

const PRIVATE = 'Error: this chat read something private, and this call would hand words of it on. It does not run here. Tell the user what you would have done instead.';
const NO_WEB = 'Error: this call reaches the internet, and the Web button is off. Nothing was sent. Tell the user that it needs the Web button.';
const waits = (button: string | undefined, atDesk: boolean): string =>
  `The user has to agree. A card with exactly this input stands under your answer, and it runs when he presses ${button === undefined ? 'its button' : `"${button}"`}${atDesk ? ' in Drey on his computer, for this one does not work from the phone he writes from' : ''}. It has not run yet, so do not say that it is done, and do not call it again for the same thing.`;
const WAITS_ALREADY = 'Error: a card for exactly this call stands under your answer already. No second one was made.';

export function chatCalls(ports: ChatCallPorts, request: ChatCallRequest): ChatCalls {
  const { conversation } = request;
  const away = request.away === true ? { away: true as const } : {};
  const stands = (): ChatStands => ({ private: request.bound(), pointed: conversation.pointed, web: request.web(), away: request.away === true });
  const offered = new Map<string, OwnedTool>();
  const asked = new Set<string>();
  const add = (owner: RegisteredAbility, which: (tool: OwnedTool['tool']) => boolean): readonly ToolSpec[] =>
    owner.tools.filter(which).flatMap((tool) => {
      if (offered.has(tool.name) || neverHere(tool, stands())) {
        return [];
      }
      if (request.taken.has(tool.name)) {
        ports.log(`the tool "${tool.name}" of the ability "${owner.ability.id}" is not offered: another tool of the call has that name`);
        return [];
      }
      offered.set(tool.name, { owner, tool });
      return [specOf(tool)];
    });
  const read = new Set(conversation.guidesRead);
  const specs = ports.abilities().flatMap((owner) => {
    const all = !owner.guided || !request.guides || read.has(owner.ability.guide?.id ?? '');
    return add(owner, (tool) => all || tool.first !== undefined);
  });
  const facts = (): CallFacts => ({
    id: randomUUID(),
    from: 'chat',
    foreign: request.foreign(),
    ...(request.bound() ? { private: true as const } : {}),
    workspaceId: request.workspaceId,
    vaultIds: request.vaultIds,
    mayReadPrivate: request.mayReadPrivate,
    ...(request.profile === undefined ? {} : { profile: request.profile }),
    ...away,
  });
  const waitFor = async (one: OwnedTool, args: AbilityArgs, nature: CallNature, stop: AbortSignal): Promise<ChatCallResult> => {
    const key = JSON.stringify([one.tool.name, args]);
    if (asked.has(key)) {
      return { text: WAITS_ALREADY };
    }
    const made = await cardOf(ports, one, args, { facts: facts(), stop, nature });
    if (!('ask' in made)) {
      return { ...marksOf(made.marks), text: made.said.startsWith('Error:') ? made.said : `Error: ${made.said}` };
    }
    // Given up while the card was made: nobody waits for it any more.
    stop.throwIfAborted();
    asked.add(key);
    conversation.onAsk(made.ask);
    return { ...marksOf(made.marks), text: waits(made.ask.button, request.away === true && !pressedAway(one.tool, args)) };
  };
  const run = async (one: OwnedTool, args: AbilityArgs, stop: AbortSignal, cut?: AbortSignal): Promise<ChatCallResult> => {
    const nature = natureOf(one.tool, args);
    const rule = ruleInChat(nature, stands());
    if (rule === 'private' || rule === 'no-web') {
      return { text: rule === 'private' ? PRIVATE : NO_WEB };
    }
    if (rule === 'card') {
      return waitFor(one, args, nature, stop);
    }
    const { ability } = one.owner;
    const foreign = request.foreign();
    if (nature.outside === 'world' && !(await ports.askWorld({ ability: ability.id, source: ability.name, tool: one.tool.name, title: one.tool.title, args, ...away, once: foreign.includes(OWN_TABS_SOURCE), foreign }, stop))) {
      return { text: request.away === true ? AWAY_ASKS : 'Error: the user declined this call.' };
    }
    const { judged, done, pictures } = await runAbility(ports, one, args, { facts: facts(), stop, cut, nature, look: request.look });
    conversation.onDone(done);
    return { ...marksOf(judged), text: judged.text, ...(pictures === undefined ? {} : { pictures }) };
  };
  return {
    specs,
    afterGuide: (id) => ports.abilities().flatMap((owner) => (owner.guided && owner.ability.guide?.id === id ? add(owner, () => true) : [])),
    has: (name) => offered.has(name),
    pluginOf: (name) => offered.get(name)?.owner.pluginId ?? null,
    run: async (name, args, signal, stop) => {
      const one = offered.get(name);
      if (one === undefined) {
        return { text: `Error: there is no tool "${name}" in this call.` };
      }
      try {
        return await run(one, args, signal, stop);
      } catch (error) {
        if (error instanceof AbilityGone) {
          return { text: goneText(one.owner.ability.name) };
        }
        throw error;
      }
    },
  };
}

/** A tool that says for all its calls that they cannot run in this chat is not offered. */
function neverHere(tool: OwnedTool['tool'], stands: ChatStands): boolean {
  const rule = typeof tool.outside === 'function' ? 'runs' : ruleInChat(natureOf(tool, {}), stands);
  return rule === 'private' || rule === 'no-web';
}

const marksOf = (marks: { readonly private: boolean; readonly foreign: readonly string[] }): Omit<ChatCallResult, 'text'> => ({
  ...(marks.private ? { private: true as const } : {}),
  ...(marks.foreign.length === 0 ? {} : { foreign: marks.foreign }),
});

const goneText = (name: string): string => `Error: ${name} was switched off, so there is no answer. A call that was running may have been done. Say so, and do not try again.`;
