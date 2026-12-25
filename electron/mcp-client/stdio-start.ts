import type { McpClientServer } from '../../shared/app-config';
import { findOnPath, pathOnlySearch, settledProgram } from '../../shared/node/program-search';

type StdioTransport = Extract<McpClientServer['transport'], { readonly kind: 'stdio' }>;

/**
 * How a tool server is started. The SDK starts a `.cmd` such as `npx` through `cmd`, and both look for a bare name in
 * the folder Drey was started in, which is the vault when a note was opened from the file manager. So on Windows the
 * program goes in with its full path, and what the server starts itself is looked for on PATH.
 */
export function stdioStart(transport: StdioTransport, base: Record<string, string>, windows = process.platform === 'win32'): { command: string; env: Record<string, string> } {
  const env = { ...base, ...pathOnlySearch(windows), ...transport.env };
  const program = settledProgram(transport.command);
  if (!windows || program !== transport.command || /[\\/]/.test(program)) {
    return { command: program, env };
  }
  const found = findOnPath(program, env);
  if (found === null) {
    throw new Error(`${program} was not found on PATH.`);
  }
  return { command: found, env };
}
