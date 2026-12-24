// @vitest-environment jsdom
import { mountHeaderPart } from './header-mount';

describe('mountHeaderPart (req-853): a header part in two places', () => {
  it('runs the cleanup while its part is still in the host', () => {
    const part = document.createElement('span');
    const dispose = vi.fn(() => part.remove());
    const host = document.createElement('div');
    const cleanup = mountHeaderPart((el) => (el.append(part), dispose), host, () => undefined);
    cleanup();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('leaves the part alone when the other place took it in the meantime', () => {
    const part = document.createElement('span');
    const dispose = vi.fn(() => part.remove());
    const dockHost = document.createElement('div');
    const tabHost = document.createElement('div');
    const fromDock = mountHeaderPart((el) => (el.append(part), dispose), dockHost, () => undefined);
    mountHeaderPart((el) => (el.append(part), dispose), tabHost, () => undefined);
    fromDock();
    expect(dispose).not.toHaveBeenCalled();
    expect(tabHost.firstChild).toBe(part);
  });

  it('reports a failing mount and still gives a cleanup', () => {
    const onError = vi.fn();
    const cleanup = mountHeaderPart(() => {
      throw new Error('boom');
    }, document.createElement('div'), onError);
    expect(onError).toHaveBeenCalled();
    expect(() => cleanup()).not.toThrow();
  });
});
