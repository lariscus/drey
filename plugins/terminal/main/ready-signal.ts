import type { ResolvedProfile } from './profiles/resolved-profile';

/** How to start a profile so that its output says when the shell waits at its first prompt. */
export interface ReadyLaunch {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  /** Stands in the output once the shell reads a command line, and not before. */
  readonly signal: string;
}

/** The line editors of bash, zsh and fish switch bracketed paste on when they begin to read a command line. */
const LINE_EDITOR_ON = '\x1b[?2004h';
const LINE_EDITOR_SHELLS = new Set(['bash', 'zsh', 'fish']);
const LOGIN_SWITCHES = new Set(['-l', '-i', '--login', '-il', '-li']);
/** PowerShell's switches without a value that change neither the folder nor what runs. */
const POWERSHELL_SWITCHES = new Set(['-nologo', '-noexit', '-noprofile', '-nop', '-interactive', '-login', '-l', '-sta', '-mta']);

/**
 * The launch of `profile` with a signal of readiness, or null for a program that has none: then nobody can tell its
 * prompt from a question of its own, and nothing may be typed into it. `nonce` makes the mark this session's own.
 */
export function readyLaunch(profile: Pick<ResolvedProfile, 'file' | 'args' | 'profile'>, env: Readonly<Record<string, string>>, nonce: string): ReadyLaunch | null {
  const program = (profile.file.split(/[\\/]/).pop() ?? '').toLowerCase().replace(/\.exe$/, '');
  const mark = `]7337;${nonce}`;
  if (program === 'cmd') {
    const key = Object.keys(env).find((name) => name.toUpperCase() === 'PROMPT') ?? 'PROMPT';
    return { args: profile.args, env: { ...env, [key]: `${env[key] ?? '$P$G'}$E${mark}$E\\` }, signal: `\x1b${mark}` };
  }
  if (program === 'powershell' || program === 'pwsh') {
    const args = powerShellArgs(profile.args, firstPromptMarked(mark));
    return args === null ? null : { args, env, signal: `\x1b${mark}` };
  }
  const plainShell = LINE_EDITOR_SHELLS.has(program) && profile.args.every((arg) => LOGIN_SWITCHES.has(arg));
  return plainShell || profile.profile.source === 'wsl' ? { args: profile.args, env, signal: LINE_EDITOR_ON } : null;
}

/** Runs after the owner's PowerShell profile: the first prompt carries the mark and puts his own prompt function back. */
function firstPromptMarked(mark: string): string {
  return [
    '$global:DreyPrompt = $function:prompt',
    'function global:prompt { $function:global:prompt = $global:DreyPrompt',
    'Remove-Variable DreyPrompt -Scope Global',
    '$text = [string]@(& $function:global:prompt)[0]',
    "if ($text -eq '') { $text = 'PS>' }",
    `$text + [char]27 + '${mark}' + [char]7 }`,
  ].join('; ');
}

/** The arguments with `script` run last; null when they start something this cannot follow (a file, an encoded command). */
function powerShellArgs(args: readonly string[], script: string): readonly string[] | null {
  const at = args.findIndex((arg) => ['-command', '-c'].includes(arg.toLowerCase()));
  const switches = at === -1 ? args : args.slice(0, at);
  const stays = switches.some((arg) => arg.toLowerCase() === '-noexit');
  if (!switches.every((arg) => POWERSHELL_SWITCHES.has(arg.toLowerCase())) || (at !== -1 && !stays)) {
    return null;
  }
  const before = at === -1 ? [] : [args.slice(at + 1).join(' ')];
  return [...switches, ...(stays ? [] : ['-NoExit']), '-Command', [...before, script].join('\n')];
}
