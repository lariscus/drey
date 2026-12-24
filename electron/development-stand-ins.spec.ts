import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reportDevelopmentStandIns } from './startup-reports';
import { standInsOf } from './development-stand-ins';

const showMessageBox = vi.hoisted(() => vi.fn(() => Promise.resolve({ response: 0 })));
vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: { showMessageBox } }));

const plugin = (name: string, replacesBuiltin: boolean) => ({ manifest: { name }, replacesBuiltin });

describe('the notice about a development folder', () => {
  beforeEach(() => showMessageBox.mockClear());

  it('names the folder and what it replaces, once for all plugins', () => {
    const found = standInsOf('E:/work/plugins', [plugin('Crew', true), plugin('Mine', false), plugin('Terminal', true)]);
    expect(found).toEqual({ folder: 'E:/work/plugins', names: ['Crew', 'Terminal'] });
    reportDevelopmentStandIns(found!, null);
    expect(showMessageBox).toHaveBeenCalledOnce();
    const text = JSON.stringify(showMessageBox.mock.calls[0]);
    for (const part of ['E:/work/plugins', 'Crew, Terminal', 'DREY_EXTRA_PLUGIN_DIR']) expect(text).toContain(part);
  });

  it('is not given when the folder replaces nothing or there is none', () => {
    expect(standInsOf('E:/work/plugins', [plugin('Mine', false)])).toBeNull();
    expect(standInsOf(null, [])).toBeNull();
  });
});
