/** The pipeline side of the Git plugin: puts its parts together and registers them. */
import type { MainPluginContext } from '../../../../shared/plugin-api';
import { GhProgram } from './gh-program';
import { GitHubHost } from './github-host';
import { endWords, PipelineAbility, type PipelineAbilityDeps, type PipelineText } from './pipeline-ability';
import { RunWatches, type RunWatch } from './run-watches';

const WATCHES = 'pipelineWatches';

/** Returns what ends it with the plugin. */
export function startPipeline(ctx: MainPluginContext, repos: PipelineAbilityDeps['repos']): () => void {
  const host = new GitHubHost(new GhProgram());
  const text: PipelineText = (key, params) => ctx.i18n.t(key, params);
  const listeners = new Set<() => void>();
  const watches = new RunWatches({
    host,
    load: async () => (await ctx.config.get<readonly RunWatch[]>(WATCHES)) ?? [],
    save: (all) => ctx.config.set(WATCHES, all),
    changed: () => listeners.forEach((listener) => listener()),
    over: (watch) => {
      const window = ctx.app.getMainWindow();
      if (window !== null && !window.isDestroyed()) {
        ctx.ipc.emitTo(window.webContents.id, 'pipeline-over', { title: endWords(watch, text), body: watch.run.title, tag: watch.id });
      }
    },
    log: (message) => ctx.log(message, 'warn'),
  });
  const pipeline = new PipelineAbility({
    host,
    watches,
    repos,
    text,
    openPage: (url, windowId) => ctx.ipc.emitTo(windowId, 'pipeline-open', url),
    onChange: (changed) => {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
  });
  ctx.abilities.register(pipeline.ability(text('git.settings.label')));
  watches.resume();
  return () => watches.dispose();
}
