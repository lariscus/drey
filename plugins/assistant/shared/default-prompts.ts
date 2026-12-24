import type { MessageKey } from '../../../shared/i18n';

/**
 * req-847: one shipped default as the Assistant's main reports it to its renderer, for Settings →
 * Assistant's *Default prompts* card, and the pure choice of the row's source line. Main composes; the
 * renderer words it through the catalog.
 */
export interface DefaultPromptLayerUse {
  readonly layer: 'personal' | 'workspace';
  readonly mode: 'add' | 'replace';
}

export interface DefaultPromptState {
  readonly id: string;
  /** The shipped default's version and text. */
  readonly version: number;
  readonly shippedText: string;
  /** The layers that took part, in the order they composed. */
  readonly layers: readonly DefaultPromptLayerUse[];
  /** The active workspace's name; null = none. */
  readonly workspace: string | null;
  /** Present when the replacing file names an older version than the shipped one. */
  readonly changed: { readonly path: string; readonly replaced: number; readonly text: string } | null;
}

/** The catalog key of the row's source line (`assistant.default_prompts.source.*`). */
export type DefaultPromptSourceKey =
  | 'default'
  | 'default_personal'
  | 'default_workspace'
  | 'default_both'
  | 'replaced_personal'
  | 'replaced_personal_workspace'
  | 'replaced_workspace';

/** Pure: the source line for the layers in order — a replacement drops what stood before it. */
export function sourceKeyOf(layers: readonly DefaultPromptLayerUse[]): DefaultPromptSourceKey {
  const last = layers.map((entry) => entry.mode).lastIndexOf('replace');
  const after = layers.slice(last + 1).map((entry) => entry.layer);
  if (last >= 0) {
    if (layers[last]!.layer === 'workspace') {
      return 'replaced_workspace';
    }
    return after.includes('workspace') ? 'replaced_personal_workspace' : 'replaced_personal';
  }
  const personal = after.includes('personal');
  const workspace = after.includes('workspace');
  return personal && workspace ? 'default_both' : personal ? 'default_personal' : workspace ? 'default_workspace' : 'default';
}

/** The catalog key of a shipped default's name (`assistant.default_prompts.name.*`); null = an id the catalog does not name. */
export function nameKeyOf(id: string): MessageKey | null {
  const keys: Readonly<Record<string, MessageKey>> = {
    'owner-writing': 'assistant.default_prompts.name.owner_writing',
    'plain-writing': 'assistant.default_prompts.name.plain_writing',
    'senior-architect': 'assistant.default_prompts.name.senior_architect',
  };
  return keys[id] ?? null;
}
