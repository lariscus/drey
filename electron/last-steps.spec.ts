import { describe, expect, it, vi } from 'vitest';
import { lastSteps, type LastParts } from './last-steps';

describe('the last steps of Drey', () => {
  it('ends the CLIs first, then the services, then the plugins, and starts the installer when those and the last change for the service are over', async () => {
    const steps: string[] = [];
    const step = (name: string) => (): void => void steps.push(name);
    let pluginsOver: () => void = () => undefined;
    let changeStored: () => void = () => undefined;
    const services = {
      mcpHttp: { stop: step('mcp server') },
      mcpClients: { dispose: step('mcp clients') },
      plantuml: { dispose: step('plantuml') },
      offeredPlugins: { plugins: { close: step('plugin list') } },
      vaultWatcher: { stop: step('watcher') },
      pluginHost: { runWillQuitHooks: step('quit hooks'), deactivateAll: () => (steps.push('plugins'), new Promise<void>((resolve) => (pluginsOver = resolve))) },
      dreyService: { close: () => (steps.push('service left alone'), new Promise<void>((resolve) => (changeStored = resolve))) },
      pluginProjects: { close: step('new plugin') },
      updateService: { finishQuit: step('installer') },
    } as unknown as LastParts['services'];
    const over = lastSteps({ services, endRunningClis: step('clis'), shortcuts: { unregisterAll: step('shortcuts') }, splash: { close: step('splash') } });
    const before = ['clis', 'shortcuts', 'splash', 'mcp server', 'mcp clients', 'plantuml', 'plugin list', 'watcher', 'quit hooks', 'new plugin', 'service left alone', 'plugins'];
    await Promise.resolve();
    expect(steps).toEqual(before);
    pluginsOver();
    await Promise.resolve();
    expect(steps).toEqual(before);
    changeStored();
    await over;
    expect(steps).toEqual([...before, 'installer']);
  });

  it('ends a Drey whose services never came up', async () => {
    const endRunningClis = vi.fn();
    await lastSteps({ services: null, endRunningClis, shortcuts: { unregisterAll: vi.fn() }, splash: null });
    expect(endRunningClis).toHaveBeenCalledTimes(1);
  });
});
