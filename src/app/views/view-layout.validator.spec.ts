import { CLAMP_TABLE } from '../dock';
import type { ViewLayoutDescription } from './view-layout';
import { ViewLayoutValidator } from './view-layout.validator';

/** The panels a build has registered, as the validator asks about them. */
const PANELS = { has: (id: string): boolean => ['calendar', 'files', 'find', 'outline', 'outline', 'assistant', 'tickets'].includes(id) };

/** A description on the frame, as a plugin's view or a model might hand it in. */
const REVIEW: ViewLayoutDescription = {
  left: { size: 320, panels: ['tickets'] },
  right: { size: 360, panels: ['assistant'] },
  bottom: { size: 220, panels: ['outline'] },
  documents: [{ tabs: [{ kind: 'tickets-run', path: 'req-731/run-9' }] }],
};

/** The description as the validator understands it, or null when it refuses it. */
function understood(input: unknown): ViewLayoutDescription | null {
  const verdict = new ViewLayoutValidator().validate(input, PANELS);
  return verdict.ok ? verdict.layout : null;
}

function reasons(input: unknown): readonly string[] {
  const verdict = new ViewLayoutValidator().validate(input, PANELS);
  return verdict.ok ? [] : verdict.reasons;
}

describe('the validator of a description (req-743)', () => {
  it('understands a description and hands it back as it was', () => {
    expect(understood(REVIEW)).toEqual(REVIEW);
    expect(understood({ left: { size: 320, panels: ['calendar', 'files'] } })).toEqual({ left: { size: 320, panels: ['calendar', 'files'] } });
    expect(understood({})).toEqual({});
    expect(understood({ top: false })).toEqual({});
  });

  it('leaves out what the description does not declare: no open list is every listed panel open, no share an equal column', () => {
    const read = understood({ ...REVIEW, documents: [{ tabs: [{ kind: 'k', path: '1' }] }, { tabs: [{ kind: 'k', path: '2' }], width: 4 }] });
    expect(read?.open).toBeUndefined();
    expect(read?.documents).toEqual([{ tabs: [{ kind: 'k', path: '1' }] }, { tabs: [{ kind: 'k', path: '2' }], width: 4 }]);
  });

  it('reads a collapsed panel as open, and a region folded away', () => {
    const read = understood({ right: { size: 360, panels: ['find', 'outline'] }, collapsed: ['outline'], folded: ['bottom'] });
    expect(read).toEqual({ right: { size: 360, panels: ['find', 'outline'] }, collapsed: ['outline'], folded: ['bottom'] });
    expect(understood({ right: { size: 360, panels: ['find'] }, collapsed: ['find'] })).toEqual({ right: { size: 360, panels: ['find'] }, collapsed: ['find'] });
  });

  it('refuses what is not an object, and a key this build does not know -- at the root, in a region, in a column, in a tab', () => {
    expect(reasons(null)).toEqual(['layout is not an object']);
    expect(reasons('left')).toEqual(['layout is not an object']);
    expect(reasons([])).toEqual(['layout is not an object']);
    expect(reasons({ ...REVIEW, whole: true })).toEqual(['layout: "whole" is not a key this build understands']);
    expect(reasons({ left: { size: 320, panels: ['files'], min: 180 } })).toEqual(['left: "min" is not a key this build understands']);
    expect(reasons({ documents: [{ tabs: [{ kind: 'k', path: '1' }], split: true }] })).toEqual(['documents[0]: "split" is not a key this build understands']);
    expect(reasons({ documents: [{ tabs: [{ file: 'daily/x.md', path: 'x' }] }] })).toEqual(['documents[0].tabs[0]: "file" is not a key this build understands']);
    expect(reasons({ documents: [{ tabs: [{ kind: 'k', path: '1', diff: true }] }] })).toEqual(['documents[0].tabs[0]: "diff" is not a key this build understands']);
  });

  it('refuses a region with no size', () => {
    expect(reasons({ left: { panels: ['files'] } })).toEqual(['left declares no size']);
    expect(reasons({ left: {} })).toEqual(['left declares no size', 'left.panels is not a list']);
  });

  it("refuses a size outside the clamp table's least for its region, and one that is not a number; at the least it stands", () => {
    expect(CLAMP_TABLE.side.min).toBe(180);
    expect(CLAMP_TABLE.bottom.min).toBe(100);
    expect(reasons({ left: { size: 179, panels: ['files'] } })).toEqual(['left.size is 179, under the 180 px the clamp table draws a side dock at']);
    expect(reasons({ right: { size: 100, panels: ['outline'] } })).toEqual(['right.size is 100, under the 180 px the clamp table draws a side dock at']);
    expect(reasons({ bottom: { size: 99, panels: ['outline'] } })).toEqual(['bottom.size is 99, under the 100 px the clamp table draws the bottom dock at']);
    expect(reasons({ left: { size: '320', panels: ['files'] } })).toEqual(['left.size is not a number']);
    expect(reasons({ left: { size: Number.NaN, panels: ['files'] } })).toEqual(['left.size is not a number']);
    expect(reasons({ left: { size: Number.POSITIVE_INFINITY, panels: ['files'] } })).toEqual(['left.size is not a number']);
    expect(understood({ left: { size: 180, panels: ['files'] }, bottom: { size: 100, panels: ['outline'] } })).not.toBeNull();
  });

  it('declares no upper limit for a size: the window is the limit when the view is drawn', () => {
    expect(understood({ left: { size: 5000, panels: ['files'] } })).toEqual({ left: { size: 5000, panels: ['files'] } });
  });

  it('refuses a panel that is not registered, one in two regions, and one named twice', () => {
    expect(reasons({ left: { size: 320, panels: ['nope'] } })).toEqual(['left.panels: "nope" is not a registered panel']);
    expect(reasons({ left: { size: 320, panels: ['files', 'files'] } })).toEqual(['left.panels names "files" twice']);
    expect(reasons({ left: { size: 320, panels: ['files'] }, right: { size: 360, panels: ['files'] } })).toEqual([
      'right.panels: "files" is already in the left region',
    ]);
    expect(reasons({ left: { size: 320, panels: [320] } })).toEqual(['left.panels names a panel that is not an id']);
    expect(reasons({ left: { size: 320 } })).toEqual(['left.panels is not a list']);
  });

  it('refuses an open list naming a panel no region holds, and a collapsed one that is not open', () => {
    expect(reasons({ left: { size: 320, panels: ['files'] }, open: ['outline'] })).toEqual(['open: "outline" is not a panel a region holds']);
    expect(reasons({ left: { size: 320, panels: ['files', 'calendar'] }, open: ['files'], collapsed: ['calendar'] })).toEqual([
      'collapsed: "calendar" is not an open panel',
    ]);
    expect(understood({ left: { size: 320, panels: ['files', 'calendar'] }, open: ['files', 'calendar'], collapsed: ['calendar'] })).not.toBeNull();
  });

  it('refuses a folded region that is not one of the three, and a list that is not one', () => {
    expect(reasons({ folded: ['top'] })).toEqual(['folded: top is not a region']);
    expect(reasons({ folded: 'left' })).toEqual(['folded is not a list']);
  });

  it("refuses a column with no tab, a tab that is not a document's kind and key, one named twice, and a share that is not a number over 0", () => {
    expect(reasons({ documents: 'one' })).toEqual(['documents is not a list of columns']);
    expect(reasons({ documents: [{ tabs: [] }] })).toEqual(['documents[0].tabs is not a list of at least one tab']);
    expect(reasons({ documents: [{}] })).toEqual(['documents[0].tabs is not a list of at least one tab']);
    expect(reasons({ documents: [{ tabs: ['k 1'] }] })).toEqual(['documents[0].tabs[0] is not an object']);
    expect(reasons({ documents: [{ tabs: [{ kind: 'k' }] }] })).toEqual(["documents[0].tabs[0] is not a tab: a document's kind and its key, two non-empty strings"]);
    expect(reasons({ documents: [{ tabs: [{ kind: 'k', path: '' }] }] })).toEqual(["documents[0].tabs[0] is not a tab: a document's kind and its key, two non-empty strings"]);
    expect(reasons({ documents: [{ tabs: [{ kind: 'k', path: '1' }, { kind: 'k', path: '1' }] }] })).toEqual([
      'documents[0].tabs names the tab k 1 twice',
    ]);
    expect(reasons({ documents: [{ tabs: [{ kind: 'k', path: '1' }], width: 0 }] })).toEqual(['documents[0].width is not a number over 0']);
    expect(reasons({ documents: [{ tabs: [{ kind: 'k', path: '1' }], width: 'third' }] })).toEqual(['documents[0].width is not a number over 0']);
  });

  it('understands a vault file and a diff as tabs (req-745), each form with its own keys only', () => {
    const columns = [{ tabs: [{ file: 'daily/x.md' }, { kind: 'k', path: '1' }] }, { tabs: [{ diff: { repo: 'drey', ref: 'main' } }] }];
    expect(understood({ documents: columns })?.documents).toEqual(columns);
    expect(reasons({ documents: [{ tabs: [{ file: '' }] }] })).toEqual(["documents[0].tabs[0].file is not a file's path"]);
    expect(reasons({ documents: [{ tabs: [{ file: 'a.md', diff: true }] }] })).toEqual(['documents[0].tabs[0]: "diff" is not a key this build understands']);
    expect(reasons({ documents: [{ tabs: [{ diff: { repo: 'drey' } }] }] })).toEqual(['documents[0].tabs[0].diff is not a repository and a ref, two non-empty strings']);
    expect(reasons({ documents: [{ tabs: [{ diff: { repo: 'drey', ref: 'main', path: 'x' } }] }] })).toEqual([
      'documents[0].tabs[0].diff is not a repository and a ref, two non-empty strings',
    ]);
    expect(reasons({ documents: [{ tabs: [{ file: 'a.md' }, { file: 'a.md' }] }] })).toEqual(['documents[0].tabs names the tab file a.md twice']);
  });

  it("refuses a strip that is not a boolean", () => {
    expect(reasons({ top: 'yes' })).toEqual(['top is not a boolean']);
    expect(understood({ top: true })).toEqual({ top: true });
  });

  it('names every problem it met, in order, and refuses the whole description for one', () => {
    expect(reasons({ left: { size: 100, panels: ['nope'] }, whole: true, top: 1 })).toEqual([
      'layout: "whole" is not a key this build understands',
    ]);
    expect(reasons({ left: { size: 100, panels: ['nope'] }, right: { panels: ['files'] }, top: 1 })).toEqual([
      'left.size is 100, under the 180 px the clamp table draws a side dock at',
      'left.panels: "nope" is not a registered panel',
      'right declares no size',
      'top is not a boolean',
    ]);
  });
});
