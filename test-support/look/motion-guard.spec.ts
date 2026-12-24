import { describe, expect, it } from 'vitest';
import { filesIn, textOf } from './files';

/** What moves and what has the keyboard, in every stylesheet of the desk (req-414, req-415). The tokens: `shared/motion-guard.spec.ts`, `shared/edges-guard.spec.ts`. */
const STYLES = filesIn(['src', 'plugins'], /\.css$/);

const milliseconds = (declaration: string): number[] =>
  [...declaration.matchAll(/(\d*\.?\d+)(ms|s)\b/g)].map(([, value, unit]) => (unit === 's' ? Number(value) * 1000 : Number(value)));

describe('the styles of the base and the plugins', () => {
  it('never let a transition run longer than 200 ms', () => {
    const offenders = STYLES.flatMap((file) =>
      [...textOf(file).matchAll(/transition(?:-duration)?:([^;]+);/g)].filter((match) => milliseconds(match[1]!).some((ms) => ms > 200)).map((match) => `${file}: ${match[0]}`),
    );
    expect(offenders).toEqual([]);
  });

  it('keep every component focus ring at 2 px accent (insets aside)', () => {
    const offenders: string[] = [];
    for (const file of STYLES) {
      for (const [, selector, body] of textOf(file).matchAll(/([^{}]*:focus-visible[^{}]*)\{([^{}]*)\}/g)) {
        const outline = /outline:\s*([^;]+);/.exec(body!)?.[1]?.trim();
        if (outline !== undefined && outline !== 'none' && outline !== '2px solid var(--accent)') {
          offenders.push(`${file}: ${selector!.trim()} -> ${outline}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
