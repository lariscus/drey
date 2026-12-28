/** How a plugin's model is named (ADR-0211). Apart from the settings, for the types of the SDK lead here. */

/** The user's choice in the composer, with what Drey needs of the model while its plugin is not there. */
export interface PluginModelPick {
  /** `ModelSource.id`. */
  readonly source: string;
  /** `SourceModel.id`. */
  readonly model: string;
  /** As he reads it: `Sonnet 5.5 · Claude Code`. */
  readonly name: string;
  readonly contextTokens?: number;
  /** Its use does not leave this computer. */
  readonly local?: true;
}

const PREFIX = 'plugin:';

export const providerOfSource = (source: string): string => `${PREFIX}${source}`;

export const isPluginProvider = (provider: string | null | undefined): boolean => provider?.startsWith(PREFIX) === true;

/** The one name of a plugin's model in the window's lists: `plugin:<source>/<model>`. */
export const pluginModelId = ({ source, model }: Pick<PluginModelPick, 'source' | 'model'>): string => `${PREFIX}${source}/${model}`;

/** What such a name says; null for the id of a provider's model. */
export function pluginModelOf(id: string): Pick<PluginModelPick, 'source' | 'model'> | null {
  const cut = id.indexOf('/');
  return id.startsWith(PREFIX) && cut > PREFIX.length && cut < id.length - 1 ? { source: id.slice(PREFIX.length, cut), model: id.slice(cut + 1) } : null;
}
