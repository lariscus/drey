/**
 * The plugin manifest (`plugin.json`) and its pure validation.
 *
 * Deliberately tolerant on *content* and strict on *shape*: `version` is
 * not semver-policed (it is display text), but the id pattern is enforced
 * everywhere because the id is a path segment, an IPC namespace and a
 * config key. Nothing here throws: the host skips and logs a plugin whose
 * manifest is invalid.
 *
 * Shape validation only: whether this Drey is new enough (`requires`) and
 * whether a text area is free (`textAreas`) are the *host's* concern, so a
 * manifest can be validated without knowing the host.
 */

/** The id is a folder name, an IPC namespace and a config key — keep it boring. */
export const PLUGIN_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;

/**
 * SDK 1.181 (review of D-312): ids the base uses itself: `conversation`, its built-in conversation host, whose turns
 * name no calling plugin, and `search`, its Search (SDK 1.226). No manifest takes one.
 */
export const RESERVED_PLUGIN_IDS: readonly string[] = ['conversation', 'search'];

/** An SDK version a manifest names: major and minor, such as `1.208`. */
const SDK_VERSION_PATTERN = /^([1-9]\d*)\.(\d+)$/;

/** A Drey version a manifest names, such as `0.9` or `0.9.1`. */
const DREY_VERSION_PATTERN = /^\d+\.\d+(\.\d+)?$/;

/** A shortened or whole commit, with `+` for a checkout that held more. */
const COMMIT_PATTERN = /^[0-9a-f]{7,40}\+?$/;

/** A text area: the leading segments of a text key, such as `concept` or `board.send_back`. */
const TEXT_AREA_PATTERN = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*)*$/;

/** The oldest SDK and the oldest Drey a plugin runs with. */
export interface PluginRequirements {
  /** `<major>.<minor>`: the plugin runs with this major from this minor on. */
  readonly sdk: string;
  /** `<major>.<minor>` or `<major>.<minor>.<patch>`: only when the SDK version does not say enough. */
  readonly drey?: string;
}

/** Which sources a package was built from. */
export interface PluginBuild {
  /** The commit, shortened; a `+` at its end says that the checkout held more than that commit. */
  readonly commit: string;
  /** When that commit was made, as an ISO date. */
  readonly date: string;
}

export interface PluginManifest {
  /** Stable identifier, `PLUGIN_ID_PATTERN`. Must equal the plugin folder name. */
  readonly id: string;
  /** Display name (English, per the app's language convention). */
  readonly name: string;
  /** Plugin's own version — display text, not policed. */
  readonly version: string;
  /** The SDK major the plugin is made for. A manifest that names `requires.sdk` leaves it out: it is that major. */
  readonly apiVersion: number;
  /** SDK 1.208: what the plugin needs. Drey loads a plugin only when it has it. Absent: any minor of `apiVersion`. */
  readonly requires?: PluginRequirements;
  /**
   * SDK 1.208: the areas of text keys the plugin owns beside its id, for the keys of `strings.en.json` that do not
   * begin with the id. `board.send_back` holds that key and every key under it. An area belongs to one owner:
   * Drey refuses a plugin that claims one of the core or of another plugin.
   */
  readonly textAreas?: readonly string[];
  readonly description?: string;
  readonly author?: string;
  /** Main-process entry, relative to the plugin root (CommonJS), e.g. `main/index.js`. */
  readonly main?: string;
  /** Renderer entry, relative to the plugin root (ES module), e.g. `renderer/index.js`. */
  readonly renderer?: string;
  /** Stylesheets injected at activation, relative to the plugin root. */
  readonly css?: readonly string[];
  /** SDK 1.295: the plugin's user manual, a Markdown file relative to the plugin root, with its pictures beside it. Drey's Help menu opens it. */
  readonly manual?: string;
  /** SDK 1.295: the plugin's licence files, relative to the plugin root: its own and those of the code it bundles. Settings, *About* shows them. */
  readonly licenses?: readonly string[];
  /** SDK 1.214: written by the build of a package, never by hand. Settings shows it, to tell two builds of one version apart. */
  readonly build?: PluginBuild;
  /**
   * SDK 1.102 (req-601c): `false` keeps a plugin off until the owner switches
   * it on in Settings → All plugins (its id then sits in
   * `plugins.enabled`). Absent or `true`: on unless `plugins.disabled` names it.
   */
  readonly defaultEnabled?: boolean;
}

/** Whether a plugin runs under this `plugins` config: its manifest's default, then the owner's choice. */
export function pluginEnabled(
  manifest: Pick<PluginManifest, 'id' | 'defaultEnabled'>,
  config: { readonly disabled: readonly string[]; readonly enabled: readonly string[] },
): boolean {
  if (config.disabled.includes(manifest.id)) {
    return false;
  }
  return manifest.defaultEnabled !== false || config.enabled.includes(manifest.id);
}

/** Every file of the package that the manifest names, relative to the plugin root. */
export function filesNamedIn({ main, renderer, css = [], manual, licenses = [] }: PluginManifest): string[] {
  return [main, renderer, ...css, manual, ...licenses].filter((file) => file !== undefined);
}

export type ManifestValidation = { manifest: PluginManifest } | { errors: string[] };

/** The `requires` of a raw manifest, or undefined when it is absent or wrong (then `errors` says so). */
function readRequirements(raw: unknown, errors: string[]): PluginRequirements | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const { sdk, drey } = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const sdkFits = typeof sdk === 'string' && SDK_VERSION_PATTERN.test(sdk);
  const dreyFits = drey === undefined || (typeof drey === 'string' && DREY_VERSION_PATTERN.test(drey));
  if (!sdkFits) {
    errors.push(`"requires.sdk" must be a text such as "1.208" (got ${JSON.stringify(sdk)})`);
  }
  if (!dreyFits) {
    errors.push(`"requires.drey" must be a text such as "0.9" when present (got ${JSON.stringify(drey)})`);
  }
  return sdkFits && dreyFits ? { sdk, ...(typeof drey === 'string' ? { drey } : {}) } : undefined;
}

/** The `build` of a raw manifest, or undefined when it is absent or wrong (then `errors` says so). */
function readBuild(raw: unknown, errors: string[]): PluginBuild | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const { commit, date } = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof commit !== 'string' || !COMMIT_PATTERN.test(commit) || typeof date !== 'string' || Number.isNaN(Date.parse(date))) {
    errors.push('"build" must name a "commit" and its "date" when present, such as { "commit": "bdc71a31e", "date": "2026-12-23T08:52:38.000Z" }');
    return undefined;
  }
  return { commit, date };
}

/**
 * Total shape check: returns every problem found, or the typed manifest.
 * Unknown extra keys are ignored (forward compatibility).
 */
export function validateManifest(raw: unknown): ManifestValidation {
  const errors: string[] = [];
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { errors: ['manifest must be a JSON object'] };
  }
  const raw_ = raw as Record<string, unknown>;

  const id = raw_['id'];
  if (typeof id !== 'string' || !PLUGIN_ID_PATTERN.test(id)) {
    errors.push(`"id" must be 2 to 64 small letters, digits and hyphens and begin with a letter, such as "note-tools" (got ${JSON.stringify(id)})`);
  } else if (RESERVED_PLUGIN_IDS.includes(id)) {
    errors.push(`"id" ${JSON.stringify(id)} is the base's own and taken by no plugin: choose another, such as "my-${id}"`);
  }

  const name = raw_['name'];
  if (typeof name !== 'string' || name.trim() === '') {
    errors.push('"name" must be a non-empty string, such as "Note tools"');
  }

  const version = raw_['version'];
  if (typeof version !== 'string' || version.trim() === '') {
    errors.push('"version" must be a non-empty string, such as "1.0.0"');
  }

  const requires = readRequirements(raw_['requires'], errors);
  const apiVersion = raw_['apiVersion'] ?? (requires === undefined ? undefined : Number(requires.sdk.split('.')[0]));
  if (typeof apiVersion !== 'number' || !Number.isInteger(apiVersion) || apiVersion < 1) {
    if (raw_['requires'] === undefined || raw_['apiVersion'] !== undefined) {
      errors.push(`"apiVersion" must be a positive integer such as 1, or left out beside "requires": { "sdk": "1.208" } (got ${JSON.stringify(apiVersion)})`);
    }
  } else if (requires !== undefined && !requires.sdk.startsWith(`${apiVersion}.`)) {
    errors.push(`"apiVersion" ${apiVersion} and "requires.sdk" ${JSON.stringify(requires.sdk)} name different majors: leave "apiVersion" out`);
  }

  const textAreas = raw_['textAreas'];
  if (textAreas !== undefined && (!Array.isArray(textAreas) || textAreas.some((area) => typeof area !== 'string' || !TEXT_AREA_PATTERN.test(area)))) {
    errors.push('"textAreas" must be an array of text key areas such as "board.menu" when present');
  }

  const description = raw_['description'];
  if (description !== undefined && typeof description !== 'string') {
    errors.push('"description" must be a string when present, such as "Counts words."');
  }

  const author = raw_['author'];
  if (author !== undefined && typeof author !== 'string') {
    errors.push('"author" must be a string when present, such as "Ada Lovelace"');
  }

  for (const entry of ['main', 'renderer', 'manual'] as const) {
    const value = raw_[entry];
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
      errors.push(`"${entry}" must be a non-empty string when present, such as "${entry === 'manual' ? 'manual/manual.md' : `${entry}/index.js`}"`);
    }
  }

  const css = raw_['css'];
  if (css !== undefined) {
    if (!Array.isArray(css) || css.some((c) => typeof c !== 'string' || c.trim() === '')) {
      errors.push('"css" must be an array of non-empty strings when present, such as ["renderer/panel.css"]');
    }
  }

  const licenses = raw_['licenses'];
  if (licenses !== undefined && (!Array.isArray(licenses) || licenses.some((file) => typeof file !== 'string' || file.trim() === ''))) {
    errors.push('"licenses" must be an array of non-empty strings when present, such as ["LICENSE"]');
  }

  const build = readBuild(raw_['build'], errors);
  const defaultEnabled = raw_['defaultEnabled'];
  if (defaultEnabled !== undefined && typeof defaultEnabled !== 'boolean') {
    errors.push('"defaultEnabled" must be a boolean when present: true or false');
  }

  if (errors.length > 0) {
    return { errors };
  }
  return {
    manifest: {
      id: id as string,
      name: name as string,
      version: version as string,
      apiVersion: apiVersion as number,
      ...(requires !== undefined ? { requires } : {}),
      ...(Array.isArray(textAreas) ? { textAreas: textAreas as string[] } : {}),
      ...(typeof description === 'string' ? { description } : {}),
      ...(typeof author === 'string' ? { author } : {}),
      ...(typeof raw_['main'] === 'string' ? { main: raw_['main'] as string } : {}),
      ...(typeof raw_['renderer'] === 'string' ? { renderer: raw_['renderer'] as string } : {}),
      ...(Array.isArray(css) ? { css: css as string[] } : {}),
      ...(typeof raw_['manual'] === 'string' ? { manual: raw_['manual'] as string } : {}),
      ...(Array.isArray(licenses) ? { licenses: licenses as string[] } : {}),
      ...(build !== undefined ? { build } : {}),
      ...(typeof defaultEnabled === 'boolean' ? { defaultEnabled } : {}),
    },
  };
}
