import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { catalogKeys } from '../../shared/i18n';
import { bundledPluginMessages } from '../plugin-catalogs';
import { filesIn, textOf } from './files';
import { rows } from './lists';
import { findLiteralStrings, findTemplateStrings, looksLikeText, optsIn } from './literal-guard';

/**
 * The literal-string guard (ADR-0091): first the detector on small
 * sources, then the repo scan — every `.ts` / `.html` under a guarded path
 * (and every file carrying the opt-in marker under the same roots) holds
 * no user-visible literal and names no key the catalog lacks.
 */
describe('looksLikeText', () => {
  it('reads a capitalised word or two letter words as text', () => {
    for (const text of ['Accept', 'Paused', 'Ready to try', 'in total', 'no estimate yet (first run)', 'Resume at']) {
      expect(looksLikeText(text), text).toBe(true);
    }
  });

  it('reads code-shaped literals as code', () => {
    for (const text of [
      'settings.service.action.start',
      'decision.send_back',
      'mc-app-bar',
      'seg seg-on',
      'flex items-center gap-2',
      'McState',
      'SCREAMING_CASE',
      './x.html',
      'https://example.test/a',
      '1px solid',
      'px',
      'en',
      '#fff',
      '',
      ' ',
    ]) {
      expect(looksLikeText(text), text).toBe(false);
    }
  });
});

describe('findLiteralStrings (TypeScript)', () => {
  it('flags text literals where a user could see them', () => {
    const source = [
      `const label = 'Ready to try';`,
      `el.textContent = "Accept";`,
      'button.title = `Stop now`;',
    ].join('\n');
    expect(findLiteralStrings(source).map((f) => [f.line, f.text, f.reason])).toEqual([
      [1, 'Ready to try', 'text'],
      [2, 'Accept', 'text'],
      [3, 'Stop now', 'text'],
    ]);
  });

  it('passes the ordinary non-text literals of a component', () => {
    const source = [
      `import { Component } from '@angular/core';`,
      `import { Thing } from './thing';`,
      `@Component({ selector: 'mc-autopilot', templateUrl: './autopilot.html', styleUrl: './autopilot.css' })`,
      `class A { readonly cls = 'row row-on'; }`,
      `const o = { 'Spaced Key': 1, kind: 'card' };`,
      `const v = o['Spaced Key'];`,
      `switch (x) { case 'Ready to try': break; }`,
      `if (s === 'Paused' || s !== 'Off') {}`,
      `console.warn('Something went wrong here');`,
      `type T = 'Paused' | 'Off';`,
      `enum E { A = 'Alpha' }`,
    ].join('\n');
    expect(findLiteralStrings(source)).toEqual([]);
  });

  it('treats the first argument of t() / lookup() / has() as a key and checks it against the catalog', () => {
    const known = new Set(['settings.service.action.start']);
    const source = [
      `const a = i18n.t('settings.service.action.start');`,
      `const b = t('settings.service.action.startt');`,
      `const c = api.i18n.lookup('state.' + id);`,
      `const d = this.i18n.t('settings.service.action.start', { time: 'Resume now' });`,
    ].join('\n');
    expect(findLiteralStrings(source, 'x.ts', known).map((f) => [f.line, f.text, f.reason])).toEqual([
      [2, 'settings.service.action.startt', 'unknown-key'],
      [4, 'Resume now', 'text'],
    ]);
    // Without the catalog the keys are simply not text.
    expect(findLiteralStrings(source)).toEqual([{ line: 4, text: 'Resume now', reason: 'text' }]);
  });

  it('reads the opt-in marker in a template as well as in code', () => {
    expect(optsIn('<!-- i18n: catalog -->\n<p>x</p>')).toBe(true);
    expect(optsIn('// i18n: catalog\nconst a = 1;')).toBe(true);
    expect(optsIn('<p>i18n: catalog</p>')).toBe(false);
  });

  it('exempts a line marked i18n-ignore, on the same or the preceding line', () => {
    const source = [
      `const brand = 'Drey Crew'; // i18n-ignore: the product name`,
      `// i18n-ignore -- a mono id the owner wants verbatim`,
      `const id = 'Ticket Id';`,
      `const other = 'Not exempt';`,
    ].join('\n');
    expect(findLiteralStrings(source).map((f) => f.text)).toEqual(['Not exempt']);
  });
});

describe('findTemplateStrings (Angular templates)', () => {
  it('flags text nodes and plain text attributes, not bindings or interpolations', () => {
    const source = [
      `<button title="Stop all" [attr.aria-label]="label()">`,
      `  Accept`,
      `</button>`,
      `<span>{{ 'settings.service.title' | t }}</span>`,
      `<input placeholder="Search notes" />`,
      `<img [alt]="alt()" src="x.png" class="icon icon-lg" />`,
      `@if (open()) { <p>{{ count() }}</p> } @else { <p>None yet</p> }`,
      `<!-- Inbox -->`,
    ].join('\n');
    expect(findTemplateStrings(source).map((f) => [f.line, f.text])).toEqual([
      [1, 'Stop all'],
      [2, 'Accept'],
      [5, 'Search notes'],
      [7, 'None yet'],
    ]);
  });

  it('checks the key of a t pipe against the catalog and honours i18n-ignore', () => {
    const known = new Set(['settings.service.title']);
    const source = [
      `<span>{{ 'settings.service.title' | t }}</span>`,
      `<span>{{ 'settings.service.titel' | t }}</span>`,
      `<!-- i18n-ignore --><b>Drey</b>`,
    ].join('\n');
    expect(findTemplateStrings(source, known).map((f) => [f.line, f.text, f.reason])).toEqual([
      [2, 'settings.service.titel', 'unknown-key'],
    ]);
  });
});

describe('optsIn', () => {
  it('recognises the marker in the first lines only', () => {
    expect(optsIn('// i18n: catalog\nexport const a = 1;')).toBe(true);
    expect(optsIn('/** doc */\n\n// i18n: catalog-only\n')).toBe(true);
    expect(optsIn(`${'\n'.repeat(10)}// i18n: catalog`)).toBe(false);
    expect(optsIn('const s = "i18n: catalog";')).toBe(false);
  });
});

/** The roots an opted-in file may live under: the four UI-bearing parts. */
const OPT_IN_ROOTS = ['src', 'libs', 'apps', 'plugins', 'packages/tickets-engine/src'];

describe('the guarded surfaces carry no literal user-visible string', () => {
  const guarded = rows('literalFree');
  const known = new Set<string>([...catalogKeys(), ...Object.keys(bundledPluginMessages)]);
  const guardedFiles = new Set(filesIn(guarded, /\.(ts|html)$/));
  const optedIn = filesIn(OPT_IN_ROOTS, /\.(ts|html)$/).filter((file) => !guardedFiles.has(file) && optsIn(textOf(file)));
  const files = [...guardedFiles, ...optedIn];

  it('lists guarded paths as repo-relative directories with forward slashes', () => {
    for (const dir of guarded) {
      expect(existsSync(dir), dir).toBe(true);
      expect(dir, dir).toMatch(/^[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)+$/);
    }
    expect(new Set(guarded).size).toBe(guarded.length);
  });

  // Circuit breaker (D-228): the scan parses every guarded and opted-in file with the TypeScript
  // parser, 1.3 s of work alone that grows with the tree and cannot be awaited; on a busy machine
  // it ran past the default 5 s. The 30 s only bound a scan that hangs.
  it('finds no text literal and no unknown key in any guarded or opted-in file', { timeout: 30_000 }, () => {
    const hits = files.flatMap((file) => {
      const source = textOf(file);
      const findings = file.endsWith('.html') ? findTemplateStrings(source, known) : findLiteralStrings(source, file, known);
      return findings.map((f) => `${file}:${f.line} [${f.reason}] ${f.text}`);
    });
    expect(hits).toEqual([]);
  });
});
