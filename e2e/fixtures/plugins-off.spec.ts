import { describe, expect, it } from 'vitest';
import optionalPlugins from '../../scripts/optional-plugins.json';
import { pluginsOffByDefault } from './plugins-off';

const OFF = optionalPlugins.unitOnly;

describe('the plugins a launch is seeded with', () => {
  it('switches the unit-only plugins and `sample` off when a test sets nothing', () => {
    expect(pluginsOffByDefault(undefined).disabled).toEqual(['sample', ...OFF]);
  });

  it('keeps what a test disables and adds the unit-only plugins once', () => {
    expect(pluginsOffByDefault({ disabled: ['tickets', 'ocr'] }).disabled).toEqual(['tickets', 'ocr', ...OFF.filter((id) => id !== 'ocr')]);
  });

  it('leaves on a plugin the test asks for in `enabled`', () => {
    const seeded = pluginsOffByDefault({ disabled: ['sample'], enabled: ['model-viewer'] });
    expect(seeded.disabled).not.toContain('model-viewer');
    expect(seeded.disabled).toContain('ocr');
    expect(seeded.enabled).toEqual(['model-viewer']);
  });
});
