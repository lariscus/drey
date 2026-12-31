import { TERMINAL_SETTINGS } from '../../shared/settings-keys';
import { builtinProfiles } from './builtin-source';
import type { DetectionHost } from './detection-host';
import { readOwnProfiles, ownProfiles, type OwnProfileConfig } from './own-profiles';
import { powershellProfiles } from './powershell-source';
import type { FoundProfile, ResolvedProfile } from './resolved-profile';
import { sshProfiles } from './ssh-source';
import { visualStudioProfiles } from './visual-studio-source';
import { fragmentProfiles, gitBashProfile, windowsTerminalProfiles } from './windows-terminal-source';
import { wslProfiles } from './wsl-source';

/** The owner's choices in Settings → Terminal (the plugin's device config). */
export interface ProfileSettings {
  readonly hidden: readonly string[];
  readonly defaultId: string | null;
  readonly includeWindowsTerminal: boolean;
  readonly own: readonly OwnProfileConfig[];
}


export async function readProfileSettings(get: (key: string) => Promise<unknown>): Promise<ProfileSettings> {
  const hidden = await get(TERMINAL_SETTINGS.hiddenProfiles);
  const defaultId = await get(TERMINAL_SETTINGS.defaultProfile);
  const include = await get(TERMINAL_SETTINGS.includeWindowsTerminal);
  return {
    hidden: Array.isArray(hidden) ? hidden.filter((id): id is string => typeof id === 'string') : [],
    defaultId: typeof defaultId === 'string' && defaultId !== '' ? defaultId : null,
    includeWindowsTerminal: include !== false,
    own: readOwnProfiles(await get(TERMINAL_SETTINGS.ownProfiles)),
  };
}

export interface ProfileCatalogDeps {
  readonly host: DetectionHost;
  readonly platform: NodeJS.Platform;
  readonly homedir: string;
  readonly settings: () => Promise<ProfileSettings>;
}

/**
 * The same shell twice (a Windows Terminal entry for Command Prompt, say): same name, or same program and arguments.
 * An ssh host is another machine, whatever its name.
 */
function dedupe(found: readonly FoundProfile[]): FoundProfile[] {
  const names = new Set<string>();
  const commands = new Set<string>();
  const out: FoundProfile[] = [];
  for (const profile of found) {
    const name = profile.name.toLowerCase();
    const command = [profile.file, ...profile.args].join('\u0000').toLowerCase();
    if ((profile.source !== 'ssh' && names.has(name)) || commands.has(command)) {
      continue;
    }
    names.add(name);
    commands.add(command);
    out.push(profile);
  }
  return out;
}

/** The default: the owner's choice when it is there and shown, else PowerShell 7, else Windows PowerShell, else the first shown. */
export function chooseDefault(profiles: readonly FoundProfile[], hidden: ReadonlySet<string>, chosen: string | null): string | null {
  const shown = profiles.filter((profile) => !hidden.has(profile.id));
  for (const id of [chosen, 'pwsh', 'windows-powershell']) {
    if (id !== null && shown.some((profile) => profile.id === id)) {
      return id;
    }
  }
  return shown[0]?.id ?? null;
}

/**
 * Every profile Drey can start (req-601c), detected the way
 * Windows Terminal detects them, on first use and on *Refresh profiles*,
 * never at app start; the result stays in memory only. Own profiles and the
 * owner's hidden / default choices are applied on every read.
 */
export class ProfileCatalog {
  private detected: Promise<readonly FoundProfile[]> | null = null;

  constructor(private readonly deps: ProfileCatalogDeps) {}

  /** Forgets what was found; the next `list` detects again. */
  async refresh(): Promise<readonly ResolvedProfile[]> {
    this.detected = null;
    return this.list();
  }

  async list(): Promise<readonly ResolvedProfile[]> {
    this.detected ??= this.detect();
    const [found, settings] = await Promise.all([this.detected, this.deps.settings()]);
    const usable = found.filter((profile) => settings.includeWindowsTerminal || profile.source !== 'windowsterminal');
    // Own profiles are the owner's deliberate choice: never dropped as a duplicate of a found one.
    const all = [...dedupe(usable), ...ownProfiles(settings.own, this.deps.host, this.deps.homedir)];
    const hidden = new Set(settings.hidden);
    const defaultId = chooseDefault(all, hidden, settings.defaultId);
    const ordered = [...all.filter((profile) => profile.id === defaultId), ...all.filter((profile) => profile.id !== defaultId)];
    return ordered.map((found) => ({
      profile: {
        id: found.id,
        name: found.name,
        kind: found.kind,
        detected: found.source !== 'builtin' && found.source !== 'own',
        source: found.source,
        hidden: hidden.has(found.id),
        isDefault: found.id === defaultId,
        program: found.file,
        args: found.args,
      },
      file: found.file,
      args: found.args,
      ...(found.env !== undefined ? { env: found.env } : {}),
      ...(found.cwd !== undefined ? { cwd: found.cwd } : {}),
    }));
  }

  private async detect(): Promise<readonly FoundProfile[]> {
    const host = this.deps.host;
    const builtins = builtinProfiles(host.env, this.deps.platform);
    const ssh = sshProfiles(host, this.deps.homedir, this.deps.platform);
    if (this.deps.platform !== 'win32') {
      return [...builtins, ...ssh];
    }
    const [vs, wsl] = await Promise.all([visualStudioProfiles(host), wslProfiles(host)]);
    const fragments = fragmentProfiles(host);
    const gitFallback = fragments.some((profile) => profile.kind === 'gitbash') ? [] : gitBashProfile(host);
    return [...powershellProfiles(host), ...builtins, ...vs, ...wsl, ...fragments, ...gitFallback, ...windowsTerminalProfiles(host), ...ssh];
  }
}
