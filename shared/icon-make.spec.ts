/**
 * The one icon make (req-412; 18 px and stroke 1.5 since req-727): the constants of `shared/icon-make.ts`, and the three
 * places of Drey that take them by another way than a factory. Which file may draw an SVG:
 * `test-support/look/icon-make.spec.ts`. `src/app/icons/icon.spec.ts` pins the component.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHEVRON_SIZE, ICON_SIZE, ICON_STROKE, applyIconMake, iconMarkup, iconSizeFor } from './icon-make';
import { PLUGIN_API_VERSION } from './plugin-api/versions';

describe('the one icon make (req-412, req-727)', () => {
  it('is 18 px at a 1.5 stroke, and 16 px for a disclosure chevron', () => {
    expect(ICON_SIZE).toBe(18);
    expect(ICON_STROKE).toBe(1.5);
    expect(CHEVRON_SIZE).toBe(16);
    // `api.ui.icon(name, size)`: only the chevron size is honoured, anything else is the icon size (req-412).
    expect(iconSizeFor(undefined)).toBe(ICON_SIZE);
    for (const asked of [12, 14, 20, 0, -1]) {
      expect(iconSizeFor(asked), String(asked)).toBe(ICON_SIZE);
    }
    expect(iconSizeFor(CHEVRON_SIZE)).toBe(CHEVRON_SIZE);
  });

  it('writes the make onto an element and opens it as markup', () => {
    const attributes: Record<string, string> = {};
    applyIconMake({ setAttribute: (name, value): void => void (attributes[name] = value) });
    expect(attributes).toEqual({
      width: '18',
      height: '18',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.5',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    const opener = 'viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    expect(iconMarkup()).toBe(`<svg ${opener}`);
    expect(iconMarkup(CHEVRON_SIZE)).toContain('width="16" height="16"');
    expect(iconMarkup(CHEVRON_SIZE)).toContain('stroke-width="1.5"');
  });

  it("the callout icons of the shared editor library take the make from the editor's theme", () => {
    const theme = readFileSync('libs/markdown-surface/src/live-preview/theme.ts', 'utf8');
    expect(theme).toMatch(/strokeWidth: String\(ICON_STROKE\)/);
    expect(theme).toMatch(/'\.lp-callout-icon': \{\r?\n\s+width: `\$\{ICON_SIZE\}px`,\r?\n\s+height: `\$\{ICON_SIZE\}px`,/);
    expect(theme).toMatch(/'\.lp-callout-chevron-icon': \{\r?\n\s+width: `\$\{CHEVRON_SIZE\}px`,\r?\n\s+height: `\$\{CHEVRON_SIZE\}px`,/);
    expect(readFileSync('libs/markdown-surface/src/live-preview/extended-widgets.ts', 'utf8')).not.toMatch(/setAttribute\(["'](width|height|stroke-width)["']/);
  });

  it('the plugin API honours the chevron size under SDK 1.122', () => {
    expect(PLUGIN_API_VERSION.major * 1000 + PLUGIN_API_VERSION.minor).toBeGreaterThanOrEqual(1122);
    const contract = readFileSync('shared/plugin-api/plugin-api.ts', 'utf8');
    expect(contract).toMatch(/Every icon is 18 px with a 1\.5[\s*]+stroke/);
    expect(contract).toMatch(/SDK 1\.122/);
    const host = readFileSync('src/app/plugin-host/plugin-api-impl.ts', 'utf8');
    expect(host).toMatch(/icon: \(name, size\) => createIconElement\(name, size\)/);
  });

  it('the Service window icon defaults to the make: 1.5 stroke and 18 px (req-730)', () => {
    expect(readFileSync('apps/service-window/src/app/ui/icon.ts', 'utf8')).toMatch(/readonly size = input\(18\)/);
    expect(readFileSync('apps/service-window/src/app/ui/icon.html', 'utf8')).toMatch(/stroke-width="1\.5"/);
  });
});
