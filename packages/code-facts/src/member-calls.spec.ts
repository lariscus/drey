import { describe, expect, it } from 'vitest';
import type { MemberUse, TreeFacts } from './facts';
import { factsWith } from './tiny-tree.fake';

const STORE = 'packages/core/src/notes/store.ts';
const shown = ({ file, line, name, member, how, through }: MemberUse): string => `${file}:${line} ${name}.${member} ${how}${through === undefined ? '' : ` through ${through}`}`;
const callsOf = (facts: TreeFacts, key: string, member: string): string[] => (facts.calls[key]?.[member] ?? []).map(shown);

describe('who calls which member', () => {
  it('names the member that calls, and finds the class behind an interface', () => {
    const facts = factsWith({
      'app/reader.ts': "import type { Store } from '@core/notes/store';\nexport class Reader {\n  constructor(private readonly store: Store) {}\n  title(): string { return this.store.read('a'); }\n  private secret(): string { return this.store.read('b'); }\n}\n",
      'app/direct.ts': "import { FileStore as Files } from '@core/notes/store';\nimport { upper } from '../packages/core/src/words/text';\nconst { read } = new Files();\nexport const all = ['a'].map(upper);\nexport const load = (): string => read('a');\n",
    });
    expect(callsOf(facts, `${STORE}::Store`, 'read')).toEqual(['app/reader.ts:4 Reader.title call', 'app/reader.ts:5 Reader.null call']);
    expect(callsOf(facts, `${STORE}::FileStore`, 'read')).toEqual([
      'app/direct.ts:5 load.() call',
      `app/reader.ts:4 Reader.title call through ${STORE}::Store`,
      `app/reader.ts:5 Reader.null call through ${STORE}::Store`,
    ]);
    expect(callsOf(facts, `${STORE}::FileStore`, 'constructor()')).toEqual(['app/direct.ts:3 null.null call', 'app/main.ts:3 list.null call']);
    expect(callsOf(facts, 'packages/core/src/words/text.ts::upper', '()')).toEqual(['app/direct.ts:4 all.null named']);
  });

  it('finds the class behind an interface it does not name, where an object of it is handed over', () => {
    const facts = factsWith({
      'app/log.ts': 'export interface Sink { add(line: string): void; }\nexport function log(sink: Sink): void { sink.add("a"); }\n',
      'app/lines.ts': 'export class Lines { add(line: string): void {} }\nexport class Other { add(line: string): void {} }\n',
      'app/start.ts': "import { log } from './log';\nimport { Lines } from './lines';\nconst lines = new Lines();\nlog(lines);\n",
    });
    expect(callsOf(facts, 'app/lines.ts::Lines', 'add')).toEqual(['app/log.ts:2 log.() call through app/log.ts::Sink']);
    expect(facts.calls['app/lines.ts::Other']).toBeUndefined();
  });

  it('finds the member of a class that Angular injects', () => {
    const facts = factsWith({ 'app/view.ts': "import { inject } from '@angular/core';\nimport { FileStore } from '@core/notes/store';\nexport class View {\n  private readonly store = inject(FileStore);\n  show(): string { return this.store.read('a'); }\n}\n" });
    expect(callsOf(facts, `${STORE}::FileStore`, 'read')).toEqual(['app/view.ts:5 View.show call']);
  });

  it('says which calls it could not place, and which classes a template may call', () => {
    const facts = factsWith({
      'app/unsure.ts': "import { make } from 'left';\nimport { FileStore } from '@core/notes/store';\nexport function go(name: 'read', any: any): void {\n  any.read('a');\n  any.unheardOf();\n  make().read('a');\n  new FileStore()[name]('a');\n}\n",
      'app/page.ts': "import { Component } from '@angular/core';\n@Component({ templateUrl: './page.html' })\nexport class Page { save(): void {} }\n",
    });
    expect(facts.gaps.calls).toEqual({ '*': [{ file: 'app/unsure.ts', line: 7, name: 'go', member: '()' }], read: [{ file: 'app/unsure.ts', line: 4, name: 'go', member: '()' }] });
    expect(facts.gaps.templates).toEqual(['app/page.ts::Page']);
  });
});
