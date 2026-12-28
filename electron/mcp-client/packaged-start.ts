import { mkdirSync, realpathSync } from 'node:fs';
import * as path from 'node:path';
import { withFolders } from '../../shared/agent-plugins';
import type { McpStdioTransport } from '../../shared/config/schema';
import { isPathInside } from '../path-guard';
import { stdioStart } from './stdio-start';

/** A program of a connected folder (ADR-0204): as its entry has it, with the two folders the entry may name. */
export interface PackagedTransport extends McpStdioTransport {
  readonly root: string;
  readonly data: string;
  readonly cwd: string;
}

export const isPackaged = (transport: McpStdioTransport): transport is PackagedTransport => 'root' in transport;

/** The file or folder it really is, which has to lie in the package's folder or, for the working folder, in its data. */
function inside(at: string, homes: readonly string[]): string {
  const real = realpathSync(at);
  if (!homes.some((home) => isPathInside(home, real))) {
    throw new Error(`${at} leads out of the package.`);
  }
  return real;
}

/** How such a program is started. Its lasting folder is there before it runs. */
export function packagedStart(transport: PackagedTransport, base: Record<string, string>, windows = process.platform === 'win32'): { command: string; args: string[]; env: Record<string, string>; cwd: string } {
  mkdirSync(transport.data, { recursive: true });
  const [root, data] = [realpathSync(transport.root), realpathSync(transport.data)];
  const fill = (text: string): string => withFolders(text, { root, data });
  const env = { ...Object.fromEntries(Object.entries(transport.env).map(([name, value]) => [name, fill(value)])), PLUGIN_ROOT: root, PLUGIN_DATA: data };
  const command = transport.command.startsWith('./') ? inside(path.join(root, transport.command), [root]) : transport.command;
  return { ...stdioStart({ kind: 'stdio', command, args: [], env }, base, windows), args: transport.args.map(fill), cwd: inside(path.resolve(root, fill(transport.cwd)), [root, data]) };
}
