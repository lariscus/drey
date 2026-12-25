import { describe, expect, it } from 'vitest';
import { factsWith } from './tiny-tree.fake';

describe('the inside of a component', () => {
  it('names each member with what it does, its comment and what it calls, and the helpers of a function', () => {
    const { places, lines } = factsWith({
      'app/box.ts': `/** Keeps things (ABC-12). More. */
export class Box {
  size = 0;
  /** ABC-7. Puts one in. */
  readonly put = (): void => { this.count(); };
  constructor() {}
  take(): void {
    this.count();
    this.put();
    this.size.toFixed();
  }
  private count(): void {}
}
/** Opens \`Box\`. */
export function open(): void { first(); }
const second = (): void => { first(); };
function first(): void { second(); }
function unused(): void {}
`,
    });
    expect(places['app/box.ts::Box']).toEqual({
      line: 2, lines: 12, says: 'Keeps things.',
      members: {
        size: { line: 3, lines: 1 },
        put: { line: 5, lines: 1, does: 'method', says: 'Puts one in.', calls: { count: 5 } },
        'constructor()': { line: 6, lines: 1 },
        take: { line: 7, lines: 5, does: 'method', calls: { count: 8, put: 9 } },
        count: { line: 12, lines: 1, hidden: true, does: 'method' },
      },
    });
    expect(places['app/box.ts::open']).toEqual({
      line: 15, lines: 1, says: 'Opens Box.', calls: { first: 15 },
      members: { first: { line: 17, lines: 1, hidden: true, does: 'method', calls: { second: 17 } }, second: { line: 16, lines: 1, hidden: true, does: 'method', calls: { first: 16 } } },
    });
    expect(lines['app/box.ts']).toBe(18);
  });

  it('does not take a parameter for the function of the file that has the same name', () => {
    const { places } = factsWith({ 'app/one.ts': 'const write = (): void => {};\nexport const run = (write: () => void): void => write();\nexport const own = (): void => write();\n' });
    expect([places['app/one.ts::run']!.calls, places['app/one.ts::own']!.calls]).toEqual([undefined, { write: 3 }]);
  });
});
