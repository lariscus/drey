/**
 * The rule of one call of an ability's tool (ADR-0204): what the plugin says the call leaves behind and lets out, and
 * from that whether it runs, waits for the owner's click, or does not run. Pure; the plugin can only make it stricter.
 */
import type { AbilityArgs, AbilityEffect, AbilityOutside, AbilityTool } from '../../shared/plugin-api';

const EFFECTS: ReadonlySet<unknown> = new Set<AbilityEffect>(['reads', 'prepares', 'changes', 'deletes']);
const OUTSIDE: ReadonlySet<unknown> = new Set<AbilityOutside>(['model', 'world']);

/** What the plugin says of one call. */
export interface CallNature {
  readonly does: AbilityEffect;
  readonly outside: AbilityOutside | null;
  readonly asks: boolean;
}

/** A word that is none, and a function that throws, count as the strictest. */
export function natureOf(tool: AbilityTool, args: AbilityArgs): CallNature {
  const does = said(() => (typeof tool.does === 'function' ? tool.does(args) : tool.does));
  const outside = said(() => (typeof tool.outside === 'function' ? tool.outside(args) : (tool.outside ?? null)));
  return {
    does: EFFECTS.has(does) ? (does as AbilityEffect) : 'deletes',
    outside: outside === null ? null : OUTSIDE.has(outside) ? (outside as AbilityOutside) : 'world',
    asks: tool.asks !== undefined,
  };
}

/** Whether a call of the tool can reach the internet or a service outside. */
export const mayReachWorld = (tool: AbilityTool): boolean => typeof tool.outside === 'function' || natureOf(tool, {}).outside === 'world';

/** Whether the owner may press the card of such a call on a page outside Drey (ADR-0215). */
export const pressedAway = ({ away }: Pick<AbilityTool, 'away'>, args: AbilityArgs): boolean => said(() => (typeof away === 'function' ? away(args) : away)) === true;

function said(word: () => unknown): unknown {
  try {
    return word();
  } catch {
    return undefined;
  }
}

/** How the chat stands when the call comes. */
export interface ChatStands {
  /** It read something of a *Private* folder. */
  readonly private: boolean;
  /** The owner pointed at an element of a web page in it. */
  readonly pointed: boolean;
  /** The Web button is on. */
  readonly web: boolean;
}

/** `private` and `no-web`: it does not run, for that reason. */
export type ChatRule = 'runs' | 'card' | 'private' | 'no-web';

export function ruleInChat({ does, outside, asks }: CallNature, chat: ChatStands): ChatRule {
  if (outside !== null && chat.private) {
    return 'private';
  }
  if (outside === 'world' && !chat.web) {
    return 'no-web';
  }
  const prepares = does === 'prepares' && (chat.private || chat.pointed);
  return asks || prepares || does === 'changes' || does === 'deletes' ? 'card' : 'runs';
}

/** Whether a program connected over MCP needs the owner's yes. Its own question comes before Drey hears of the call. */
export const askedOfProgram = ({ does, asks }: CallNature): boolean => asks || does === 'deletes';
