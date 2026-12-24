import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** What redraws colours it read from the tokens hears every attribute that changes them. */
describe('watchers of the theme on <html>', () => {
  it.each([
    'src/app/terminal/terminal-seam.service.ts',
    'plugins/model-viewer/renderer/model-scene.ts',
    'plugins/drawio/renderer/frame-theme.ts',
  ])('%s watches the mode and the palette', (file) => {
    const filter = /attributeFilter: \[([^\]]*)\]/.exec(readFileSync(join(__dirname, '..', file), 'utf8'))?.[1] ?? '';
    expect(filter).toContain("'data-theme'");
    expect(filter).toContain("'data-palette'");
  });
});
