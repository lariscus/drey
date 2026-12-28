/**
 * The profiles of Pia (ADR-0204): name, model, effort, instructions and rights. Memory is no part of one. The profile of
 * a turn lies over the settings while the turn runs ({@link settingsAs}); whoever asks the settings gets its rights.
 */
import { isEffortLevel, type EffortLevel } from '../llm';
import { sameAddress } from './key-address';
import { normalizePluginModel, type PluginModelPick } from './plugin-model';
import type { AppConfig, LlmConfig, VaultWriteMode } from './schema';

/** A model of the provider, with where it was chosen: at another one the same name is another model. */
export interface ProviderModelPick {
  readonly provider: string;
  readonly baseUrl: string;
  readonly model: string;
}

/** Null: the one of *AI model*. */
export type ProfileModel = ProviderModelPick | PluginModelPick | null;

export interface ProfileRights {
  notes: VaultWriteMode;
  /** The Web button: search, pages, tool servers. */
  web: boolean;
  /** Plugins ({@link pluginUse}) and plugin folders ({@link folderUse}); one without an entry follows {@link othersToo}. */
  uses: Record<string, boolean>;
  /** Everything installed counts as allowed unless `uses` says no, also what comes later. */
  othersToo: boolean;
}

export interface PiaProfile {
  name: string;
  model: ProfileModel;
  effort: EffortLevel;
  instructions: string;
  rights: ProfileRights;
}

export interface ProfilesConfig {
  /** Its id; in the settings of a running turn, the profile the turn runs with. */
  default: string;
  /** In the order they were made. */
  all: Record<string, PiaProfile>;
}

export const FIRST_PROFILE = 'pia';

export const pluginUse = (pluginId: string): string => pluginId;
export const folderUse = (name: string): string => `folder:${name}`;

/** What was in force before there were profiles, so nothing changes for whoever has only this one. */
export const firstProfiles = (notes: VaultWriteMode): ProfilesConfig => ({
  default: FIRST_PROFILE,
  all: { [FIRST_PROFILE]: { name: 'Pia', model: null, effort: 'medium', instructions: '', rights: { notes, web: true, uses: {}, othersToo: true } } },
});

export const newProfile = (name: string): PiaProfile => ({ name, model: null, effort: 'medium', instructions: '', rights: { notes: 'confirm', web: false, uses: {}, othersToo: false } });

/** The default one; in the settings of a running turn, its own. */
export function profileInForce({ profiles }: Pick<AppConfig, 'profiles'>): PiaProfile {
  return profiles.all[profiles.default]!;
}

export const mayUse = ({ uses, othersToo }: ProfileRights, key: string): boolean => (Object.hasOwn(uses, key) ? uses[key] === true : othersToo);

export const isPluginPick = (model: ProviderModelPick | PluginModelPick): model is PluginModelPick => 'source' in model;

/** Whether the connection of *AI model* still leads to the model. A plugin's is looked up where the plugins are known. */
export function atProvider({ provider, baseUrl }: ProviderModelPick, llm: Pick<LlmConfig, 'provider' | 'baseUrl'>): boolean {
  return provider === llm.provider && (provider !== 'openai-compat' || sameAddress(baseUrl, llm.baseUrl));
}

/** The settings as a turn with this profile has them; `model`: the one chosen for the chat. */
export function settingsAs(config: AppConfig, id: string, model: ProfileModel = null): AppConfig {
  const { model: own, rights } = config.profiles.all[id]!;
  const tools = { ...config.tools, vault: { write: rights.notes } };
  return {
    ...config,
    llm: withModel(config.llm, model ?? own),
    profiles: { ...config.profiles, default: id },
    tools: rights.web ? tools : { ...tools, webSearch: { ...tools.webSearch, enabled: false }, webFetch: { ...tools.webFetch, enabled: false }, servers: [] },
  };
}

function withModel(llm: LlmConfig, model: ProfileModel): LlmConfig {
  if (model === null) {
    return llm;
  }
  return isPluginPick(model) ? { ...llm, pluginModel: model } : { ...llm, pluginModel: null, model: model.model };
}

const WRITES: readonly VaultWriteMode[] = ['off', 'confirm', 'auto'];

/** Whether something allowed `before` no longer is. */
export function takesAway(before: ProfileRights, now: ProfileRights): boolean {
  const uses = new Set([...Object.keys(before.uses), ...Object.keys(now.uses)]);
  return (
    WRITES.indexOf(now.notes) < WRITES.indexOf(before.notes) ||
    (before.web && !now.web) ||
    (before.othersToo && !now.othersToo) ||
    [...uses].some((key) => mayUse(before, key) && !mayUse(now, key))
  );
}

/** `notes`: what the settings said before there were profiles. */
export function normalizeProfiles(raw: unknown, notes: VaultWriteMode): ProfilesConfig {
  const source = fieldsOf(raw);
  const all = Object.fromEntries(Object.entries(fieldsOf(source['all'])).flatMap(([id, one]) => profileOf(id, one)));
  const [first] = Object.keys(all);
  if (first === undefined) {
    return firstProfiles(notes);
  }
  const chosen = source['default'];
  return { default: typeof chosen === 'string' && Object.hasOwn(all, chosen) ? chosen : first, all };
}

/** One without a name and rights is what a late change left of a profile that was deleted: it does not come back. */
function profileOf(id: string, raw: unknown): [string, PiaProfile][] {
  const { name, model, effort, instructions, rights } = fieldsOf(raw);
  if (typeof name !== 'string' || !isFields(rights) || id === '__proto__') {
    return [];
  }
  return [
    [
      id,
      {
        name: name.trim() === '' ? 'Pia' : name,
        model: modelOf(model),
        effort: isEffortLevel(effort) ? effort : 'medium',
        instructions: typeof instructions === 'string' ? instructions : '',
        rights: rightsOf(rights),
      },
    ],
  ];
}

const rightsOf = ({ notes, web, uses, othersToo }: Fields): ProfileRights => ({
  notes: WRITES.find((mode) => mode === notes) ?? 'confirm',
  web: web === true,
  uses: Object.fromEntries(Object.entries(fieldsOf(uses)).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean')),
  othersToo: othersToo === true,
});

function modelOf(raw: unknown): ProfileModel {
  const { provider, baseUrl, model } = fieldsOf(raw);
  if (typeof provider === 'string' && typeof model === 'string' && model !== '') {
    return { provider, baseUrl: typeof baseUrl === 'string' ? baseUrl : '', model };
  }
  return normalizePluginModel(raw);
}

type Fields = Readonly<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});
