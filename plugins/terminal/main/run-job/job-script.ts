import { JOB_SOURCE } from './job-source';

/** The PowerShell scripts around the holder of a command's programs (`job-source.ts`), and what it answers. */

const encoded = (script: string): string[] => ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];

/** A job name goes into a script: letters, digits, `-` and `\` only. */
function checked(name: string): string {
  if (!/^[A-Za-z0-9\\-]+$/.test(name)) {
    throw new Error(`terminal: "${name}" is no job name`);
  }
  return name;
}

/** The source without its comments and indents: a command line has room for 32,767 characters. */
const COMPACT = JOB_SOURCE.split('\n')
  .map((line) => line.trim())
  .filter((line) => !line.startsWith('//'))
  .join('\n');

export const jobNameOf = (sessionId: string): string => `Local\\drey-run-${sessionId}`;

/**
 * PowerShell's arguments for the holder of a job. It answers one line for each line it reads and ends with its input,
 * so it never outlives Drey: `assign <pid> <parent pid> <when it was named, ms>`, `names`, `end`.
 */
export const holdJobArgs = (name: string): string[] =>
  encoded(["$ErrorActionPreference = 'Stop'", `Add-Type -TypeDefinition @'\n${COMPACT}\n'@`, `[DreyJob]::Hold('${checked(name)}')`].join('\n'));

/**
 * PowerShell's arguments that have the holders of these names end everything and wait for it, `seconds` in all. It
 * writes `asked <number>` for each holder it reached and `ended <number>` for each that managed. Only Drey's quit needs it, which cannot wait for an answer line.
 */
export function endJobsArgs(names: readonly string[], seconds: number): string[] {
  const list = names.map((name) => `'${checked(name)}'`).join(', ');
  return encoded(
    [
      `$ErrorActionPreference = 'Stop'`,
      `$until = [DateTime]::UtcNow.AddSeconds(${seconds}); $waits = @{}`,
      `$names = @(${list})`,
      `for ($i = 0; $i -lt $names.Count; $i++) { try { $ended = [Threading.EventWaitHandle]::OpenExisting("$($names[$i])-ended"); [void][Threading.EventWaitHandle]::OpenExisting("$($names[$i])-end").Set(); $waits[$i] = $ended; [Console]::Out.WriteLine("asked $i") } catch { } }`,
      `foreach ($i in $waits.Keys) { if ($waits[$i].WaitOne([Math]::Max(0, [int]($until - [DateTime]::UtcNow).TotalMilliseconds))) { [Console]::Out.WriteLine("ended $i") } }`,
    ].join('\n'),
  );
}

/** What a console window runs in: it belongs to a program and is none somebody started. */
const CONSOLE_HOSTS = new Set(['conhost', 'openconsole']);

/** The programs of a `names` answer, each once, without console hosts. */
export function programsOf(answer: string): string[] {
  const names = answer.split(' ').filter((name) => name !== '').map(decodeURIComponent);
  return [...new Set(names)].filter((name) => !CONSOLE_HOSTS.has(name.toLowerCase())).sort((a, b) => a.localeCompare(b));
}

/** Drey's own environment without PowerShell 7's module path, with which Windows PowerShell finds no `Add-Type`. */
export function helperEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key.toLowerCase() !== 'psmodulepath'));
}
