/** The profiles as the settings file has them. What cannot be read there gives nothing: such a profile may do the least. */
import { deepEqual } from '../deep-equal';
import { isEffortLevel } from '../llm';
import { normalizePluginModel } from './plugin-model';
import { FIRST_PROFILE, firstProfiles, leastRights, type PiaProfile, type ProfileModel, type ProfileRights, type ProfilesConfig } from './profiles';
import type { VaultWriteMode } from './schema';

/** The name of a profile whose own cannot be read. */
const UNREADABLE = 'Unreadable profile';

const MODES: readonly VaultWriteMode[] = ['off', 'confirm', 'auto'];

type Fields = Readonly<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});

/** `notes`: what the settings said before there were profiles. */
export function normalizeProfiles(raw: unknown, notes: VaultWriteMode): ProfilesConfig {
  if (raw === undefined) {
    return firstProfiles(notes);
  }
  const source = fieldsOf(raw);
  const all = Object.fromEntries(Object.entries(fieldsOf(source['all'])).flatMap(([id, one]) => (id === '__proto__' ? [] : [[id, profileOf(one)]])));
  const chosen = source['default'];
  const id = typeof chosen === 'string' && chosen !== '' && chosen !== '__proto__' ? chosen : Object.keys(all).length === 0 ? FIRST_PROFILE : 'unreadable';
  // Another one in its place might do more than the one he chose.
  return { default: id, all: Object.hasOwn(all, id) ? all : { ...all, [id]: profileOf(null) } };
}

function profileOf(raw: unknown): PiaProfile {
  const { name, model, effort, instructions, rights } = fieldsOf(raw);
  return {
    name: typeof name !== 'string' ? UNREADABLE : name.trim() === '' ? 'Pia' : name,
    model: modelOf(model),
    effort: isEffortLevel(effort) ? effort : 'medium',
    instructions: typeof instructions === 'string' ? instructions : '',
    rights: rightsOf(rights),
  };
}

function rightsOf(raw: unknown): ProfileRights {
  if (!isFields(raw)) {
    return leastRights();
  }
  const { notes, web, uses, othersToo } = raw;
  return {
    notes: MODES.find((mode) => mode === notes) ?? 'off',
    web: web === true,
    uses: Object.fromEntries(Object.entries(fieldsOf(uses)).map(([key, may]) => [key, may === true])),
    // Without its exceptions, *everything else too* would allow what one of them took away.
    othersToo: othersToo === true && isFields(uses),
  };
}

function modelOf(raw: unknown): ProfileModel {
  const { provider, baseUrl, model } = fieldsOf(raw);
  if (typeof provider === 'string' && typeof model === 'string' && model !== '') {
    return { provider, baseUrl: typeof baseUrl === 'string' ? baseUrl : '', model };
  }
  return normalizePluginModel(raw);
}

/** `written` is what would go to disk for `next`; a profile he did not change goes back as it stood in the file, readable or not. */
export function keepStoredProfiles(raw: unknown, next: ProfilesConfig, written: unknown): unknown {
  if (raw === undefined) {
    return written;
  }
  const read = normalizeProfiles(raw, 'off');
  if (deepEqual(read, next)) {
    return raw;
  }
  const [stored, out] = [fieldsOf(raw), fieldsOf(written)];
  const before = fieldsOf(stored['all']);
  const all = Object.entries(fieldsOf(out['all'])).flatMap(([id, one]) => {
    if (!deepEqual(read.all[id], next.all[id])) {
      return [[id, one]];
    }
    return Object.hasOwn(before, id) ? [[id, before[id]]] : [];
  });
  return { ...out, all: Object.fromEntries(all) as unknown, default: read.default === next.default ? stored['default'] : next.default };
}
