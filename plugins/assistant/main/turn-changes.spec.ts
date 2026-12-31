import { describe, expect, it } from 'vitest';
import { TurnChanges } from './turn-changes';

const at = { vaultId: 'v', path: 'a.md' };

describe('TurnChanges', () => {
  it('names every changed note once, with the places counted from the texts', () => {
    const changes = new TurnChanges();
    changes.add({ ...at, before: 'a\n\nb\n\nc\n', after: 'A\n\nb\n\nc\n', step: 's1' });
    changes.add({ ...at, before: 'A\n\nb\n\nc\n', after: 'A\n\nb\n\nC\n', step: 's1' });
    changes.add({ vaultId: 'v', path: 'b.md', before: 'x\n', after: 'y\n', step: 's2' });
    expect(changes.written(null)).toEqual([
      { kind: 'written', path: 'a.md', sections: [], vault: 'v', step: 's1', places: 2 },
      { kind: 'written', path: 'b.md', sections: [], vault: 'v', step: 's2', places: 1 },
    ]);
  });

  it('counts the changed parts of a drawing as its tool says, never from its texts', () => {
    const changes = new TurnChanges();
    changes.add({ vaultId: 'v', path: 'a.drawio', before: '<x/>', after: '<y/>', record: 'r1', places: 2 });
    changes.add({ vaultId: 'v', path: 'a.drawio', before: '<y/>', after: '<z/>', record: 'r1', places: 1 });
    expect(changes.written(null)).toEqual([{ kind: 'written', path: 'a.drawio', sections: [], vault: 'v', record: 'r1', places: 3 }]);
  });

  it('says nothing of a change the turn took back itself', () => {
    const changes = new TurnChanges();
    changes.add({ ...at, before: 'a\n', after: 'b\n', step: 's1' });
    changes.add({ ...at, before: 'b\n', after: 'a\n', step: 's1' });
    expect(changes.written(null)).toEqual([]);
  });

  it('has a line for a file that opens in another program, also when it was changed', () => {
    const changes = new TurnChanges();
    changes.add({ vaultId: 'v', path: 'Crete.ics', before: 'x', after: 'y' });
    expect(changes.written(null)).toEqual([{ kind: 'written', path: 'Crete.ics', sections: [], vault: 'v', created: true }]);
  });

  it('names the sections of the attached note where no step is kept, and of no other note', () => {
    const changes = new TurnChanges();
    changes.add({ ...at, before: '# One\na\n', after: '# One\nb\n' });
    changes.add({ vaultId: 'v', path: 'made.md', before: '', after: 'new\n' });
    expect(changes.written(at)).toEqual([{ kind: 'written', path: 'a.md', sections: ['One'] }]);
  });
});
