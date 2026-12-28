/**
 * Which program a call on Drey's MCP server comes from, for the questions it leads to. The vault tools and the tools of
 * plugins ask the owner deep inside a call and know nothing of keys, so the caller goes with the call itself
 * (`AsyncLocalStorage`). Its name comes from the key it sent, never from what it says about itself.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { McpToolCaller } from '../../shared/plugin-api';
import type { PlaceSaid } from './place-said';

export interface McpCaller {
  /** The name the owner gave the program's key; null when it sent none. */
  readonly program: string | null;
  /** Where the program says it works. A claim: nothing is allowed or refused by it. */
  readonly place: PlaceSaid;
  /** False once its key was removed or replaced, or a key is asked for and it sent none. */
  admitted(): boolean;
}

const callers = new AsyncLocalStorage<McpCaller>();

export const runAsCaller = <T>(caller: McpCaller, work: () => T): T => callers.run(caller, work);

/** The program whose call runs now; undefined for everything that did not come in over the MCP server. */
export const mcpCaller = (): McpCaller | undefined => callers.getStore();

/** The same for a plugin's tool. */
export function toolCaller(): McpToolCaller | undefined {
  const caller = mcpCaller();
  return caller === undefined ? undefined : { program: caller.program, ...caller.place };
}

/**
 * Asks the owner, naming the program if one asks. A yes does not count for a program that lost its access while the
 * question was open, and the program reads why.
 */
export async function askForCaller(ask: (named: { program?: string | null }) => Promise<boolean>): Promise<boolean> {
  const caller = mcpCaller();
  const yes = await ask(caller === undefined ? {} : { program: caller.program });
  if (yes && caller?.admitted() === false) {
    throw new Error('this program lost its access to Drey while the user was asked, so nothing was done');
  }
  return yes;
}
