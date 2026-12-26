import { describe, expect, it, vi } from 'vitest';
import { UpReport } from './up-report';

describe('the report that Drey is up', () => {
  it('waits for the window, the plugins and the service, and is told once', async () => {
    const tell = vi.fn(() => Promise.resolve());
    const report = new UpReport(() => Promise.resolve(['crew']), (id) => id === 'crew', tell);
    await report.ready('plugins');
    await report.ready('service');
    await report.ready('service');
    expect(tell).not.toHaveBeenCalled();
    await report.ready('window');
    await report.ready('window');
    expect(tell).toHaveBeenCalledOnce();
  });

  it('does not come when a plugin of the version does not run: it failed, or Drey refused it', async () => {
    const tell = vi.fn(() => Promise.resolve());
    const report = new UpReport(() => Promise.resolve(['maps', 'crew']), (id) => id !== 'crew', tell);
    for (const part of ['window', 'plugins', 'service'] as const) await report.ready(part);
    expect(tell).not.toHaveBeenCalled();
  });
});
