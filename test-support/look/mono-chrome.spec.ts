/**
 * Mono-chrome guard (req-631): chrome labels are sentence-case sans -- the path and ticket
 * ids included; mono is for code, source mode, line numbers, the terminal and diff text only. Every
 * `font-family` / `font` declaration of the desktop app's stylesheets (`src/app/`, `src/styles.css`, a plugin's
 * `renderer/`) that names `--font-mono` or a monospace family sits in a rule listed below. A new mono rule
 * needs code content in that sense; a path, an id, a count, a date or a meta line is sans. A TypeScript file
 * that sets a monospace face is listed whole. Mission Control (`libs/mission-ui/`, `apps/`) is not guarded
 * yet: its mono chrome waits on the owner's ruling (req-631).
 */
import { describe, expect, it } from 'vitest';
import { filesIn, linesThat, rulesIn, textOf } from './files';
import { rows, table } from './lists';

/** The CSS rules that may draw mono, per file, and the TypeScript files that set a monospace face themselves. */
const ALLOWED = table('mono');
const ALLOWED_TS = new Set(rows('monoCode'));

const MONO = /(?<![\w-])(font-family|font)\s*:[^;{}]*(--font-mono|var\(--mono\b|monospace|Consolas)/;
const MONO_TS = /(--font-mono|monospace|Consolas)/;

const isDesktop = (file: string): boolean => /^src\//.test(file) || /^plugins\/[^/]+\/renderer\//.test(file);
const FILES = filesIn(['src', 'plugins'], /\.(css|ts)$/).filter(isDesktop);

/** The selectors of a stylesheet's rules that set a monospace face (the last line of the rule's prelude). */
const monoSelectorsOf = (file: string): string[] => rulesIn(file).filter((rule) => MONO.test(rule.body)).map((rule) => rule.selector);

describe('chrome is sans; mono only for code (req-631)', () => {
  it('every monospace rule of a desktop stylesheet is a listed code rule', () => {
    const bad: string[] = [];
    for (const file of FILES.filter((f) => f.endsWith('.css'))) {
      const allowed = ALLOWED[file] ?? [];
      for (const selector of monoSelectorsOf(file)) {
        if (!allowed.includes(selector)) {
          bad.push(`${file}: ${selector}`);
        }
      }
    }
    expect(bad).toEqual([]);
  }, 30_000);

  it('a TypeScript file sets a monospace face only when listed', () => {
    const files = FILES.filter((file) => file.endsWith('.ts') && !ALLOWED_TS.has(file));
    expect(linesThat(files, (line) => MONO_TS.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line) && !/guard:/.test(line))).toEqual([]);
  }, 30_000);

  it('every listed rule still draws mono: the list names nothing that has gone', () => {
    const gone: string[] = [];
    for (const [file, selectors] of Object.entries(ALLOWED)) {
      const found = monoSelectorsOf(file);
      for (const selector of selectors) {
        if (!found.includes(selector)) {
          gone.push(`${file}: ${selector}`);
        }
      }
    }
    for (const file of ALLOWED_TS) {
      if (!MONO_TS.test(textOf(file))) {
        gone.push(file);
      }
    }
    expect(gone).toEqual([]);
  });
});
