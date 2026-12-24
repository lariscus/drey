import type { CaptureTag } from '../../shared/ipc-api';
import { resolveTagStyle } from '../../shared/tag-style';
import type { PluginHost } from '../plugin-host';

/**
 * The tags the slip suggests: the vocabulary the editor's completion reads, over the vaults of the open workspace, the
 * one the day's note goes to among them. Only names, counts and colours. It waits for the first index round, which
 * this starts when none ran yet. No provider or a failure means no suggestions.
 */
export function slipTags(host: Pick<PluginHost, 'activationDone' | 'getSectionSearchProvider'>): () => Promise<readonly CaptureTag[]> {
  return async () => {
    try {
      await host.activationDone();
      const provider = host.getSectionSearchProvider();
      if (provider === null) {
        return [];
      }
      await provider.whenIndexed?.({ kind: 'all' });
      const styles = provider.styles?.();
      return provider
        .vocabulary()
        .map(({ tag, count }) => ({ tag, count, color: resolveTagStyle(tag, styles?.prefixes ?? [], styles?.roles ?? []).color }));
    } catch (error) {
      console.warn(`Quick capture: no tag suggestions: ${String(error)}`);
      return [];
    }
  };
}
