import { openPluginModal } from './plugin-modal';
import { PluginRegistrations } from '../../../shared/plugin-lifetime';

describe('openPluginModal', () => {
  const press = (): void => void document.querySelector('.plugin-modal-backdrop')?.dispatchEvent(new MouseEvent('mousedown'));

  it('closes on a press beside it and lets the browser pages back', () => {
    const release = vi.fn();
    openPluginModal((box) => (box.textContent = 'x'), {}, { holdOverlay: () => release, failed: () => undefined });
    press();
    expect(document.querySelector('.plugin-modal-backdrop')).toBeNull();
    expect(release).toHaveBeenCalledOnce();
  });

  it('holds the keyboard while it is open and gives it back', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const close = openPluginModal(() => undefined, { keepOpen: true }, { holdOverlay: () => () => undefined, failed: () => undefined });
    await Promise.resolve();
    expect(document.activeElement).toBe(document.querySelector('.plugin-modal'));
    close();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('stays with keepOpen until it is closed', () => {
    const close = openPluginModal(() => undefined, { keepOpen: true }, { holdOverlay: () => () => undefined, failed: () => undefined });
    press();
    expect(document.querySelector('.plugin-modal-backdrop')).not.toBeNull();
    close();
    expect(document.querySelector('.plugin-modal-backdrop')).toBeNull();
  });

  describe('onClose', () => {
    const open = (options: Parameters<typeof openPluginModal>[1], failed = vi.fn()) => ({ failed, close: openPluginModal(() => undefined, options, { holdOverlay: () => () => undefined, failed }) });

    it('is called once, after the dialog is gone, by a press beside it or by the returned function', () => {
      for (const way of ['press', 'close'] as const) {
        const seen: boolean[] = [];
        const { close } = open({ onClose: () => seen.push(document.querySelector('.plugin-modal-backdrop') !== null) });
        expect(seen).toEqual([]);
        if (way === 'press') {
          press();
        }
        close();
        close();
        expect(seen, way).toEqual([false]);
      }
    });

    it('may close the dialog again itself', () => {
      let calls = 0;
      const { close } = open({ onClose: () => (calls++, close()) });
      close();
      expect(calls).toBe(1);
    });

    it('is called when the plugin is deactivated, and not again after it closed', () => {
      const onClose = vi.fn();
      const registrations = new PluginRegistrations((letGo) => letGo(), () => undefined);
      const show = (): (() => void) => registrations.untilEnd((ended) => openPluginModal(() => undefined, { onClose }, { holdOverlay: () => ended, failed: () => undefined }));
      show()();
      expect(onClose).toHaveBeenCalledTimes(1);
      show();
      registrations.end();
      expect(onClose).toHaveBeenCalledTimes(2);
      expect(document.querySelector('.plugin-modal-backdrop')).toBeNull();
    });

    it('that throws is reported, and the dialog is closed', () => {
      const error = new Error('x');
      const { close, failed } = open({ onClose: () => { throw error; } });
      close();
      expect(failed).toHaveBeenCalledExactlyOnceWith('onClose', error);
      expect(document.querySelector('.plugin-modal-backdrop')).toBeNull();
    });
  });
});
