import type { AppServices } from './app-services';

/** How long a quit waits for a running service: to ask about its runs while it is still being connected, and for a change it was given last. */
export const QUIT_WAITS_MS = 5_000;

export interface LastParts {
  /** Null when Drey ends before its services were there. */
  readonly services: Pick<AppServices, 'appConfig' | 'mcpHttp' | 'mcpClients' | 'plantuml' | 'vaultWatcher' | 'pluginHost' | 'dreyService' | 'updateService' | 'ownVersions' | 'offeredPlugins' | 'pluginProjects'> | null;
  readonly endRunningClis: () => void;
  readonly shortcuts: { unregisterAll(): void };
  readonly splash: { close(): void } | null;
}

/** What ends with Drey. Only the plugins, a change given to Drey Service last, a project of a new plugin that has to go, and the start of an installation are waited for, each for its short limit. */
export async function lastSteps({ services, endRunningClis, shortcuts, splash }: LastParts): Promise<void> {
  // The answers that still run end with Drey; the CLIs behind them would not.
  endRunningClis();
  shortcuts.unregisterAll();
  splash?.close();
  void services?.mcpHttp.stop();
  void services?.mcpClients.dispose();
  services?.plantuml.dispose();
  services?.offeredPlugins.plugins.close();
  void services?.vaultWatcher.stop();
  // Plugin will-quit hooks first (native teardown, e.g. the browser
  // plugin's WebContentsViews), then deactivate.
  services?.pluginHost.runWillQuitHooks();
  // From here on nothing brings the service back; it hears that this Drey is gone.
  const project = services?.pluginProjects.close(QUIT_WAITS_MS);
  const left = services?.dreyService.close(QUIT_WAITS_MS);
  await services?.pluginHost.deactivateAll();
  await left;
  await project;
  // A confirmed update install runs its installer now (ADR-0074): all
  // windows are gone, the exit prompt already decided over dirty tabs.
  if (services?.ownVersions != null && services.appConfig.get().updates.channel === 'own') {
    await services.ownVersions.versions.noteChanged().catch(() => undefined); // the plugins have saved theirs
  }
  await services?.updateService.finishQuit();
}
