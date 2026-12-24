import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A browser tab's page is a native view painted above the whole window (ADR-0042), so a dialog or menu that does not
 * hold the overlay guard can open behind it: the owner is asked and sees nothing. Every overlay of the app's templates
 * carries `appOverlayGuard`; a component that forgets to import the directive would leave it a plain attribute. What
 * code puts on the page: `test-support/look/overlay-guard.spec.ts`.
 */
const APP = join(__dirname, '..', 'src', 'app');
const templates = (readdirSync(APP, { recursive: true }) as string[])
  .filter((name) => name.endsWith('.html'))
  .map((name) => join(APP, name));

const count = (text: string, pattern: RegExp): number => (text.match(pattern) ?? []).length;

/** The overlays a template can open: one per backdrop, else one per menu or dialog. */
function overlaysOf(html: string): number {
  const backdrops = count(html, /<\w[^>]*\sclass="[^"]*(?:backdrop|overlay)[^"]*"/g);
  return backdrops > 0 ? backdrops : count(html, /<\w[^>]*\s(?:role="(?:menu|dialog|alertdialog)"|class="ctx-menu[ "])/g);
}

describe('overlays above a browser page', () => {
  it('every dialog and menu of the app holds the overlay guard', () => {
    const missing = templates.filter((file) => {
      const html = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      return overlaysOf(html) > count(html, /\sappOverlayGuard(?=[\s>])/g);
    });
    expect(missing.map((file) => relative(APP, file).replaceAll('\\', '/'))).toEqual([]);
  });

  it('every template that names the guard has a component that imports it', () => {
    const without = templates.filter((file) => /\sappOverlayGuard[\s>]/.test(readFileSync(file, 'utf8')) && !readFileSync(file.replace(/\.html$/, '.ts'), 'utf8').includes('OverlayGuardDirective'));
    expect(without).toEqual([]);
  });
});
