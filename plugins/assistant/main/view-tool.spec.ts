import { describe, expect, it } from 'vitest';
import type { ViewProposalFacts } from '../../../shared/plugin-api';
import { SeenFiles, ViewRelay, pathsIn, planLine, proposeViewSpec, viewAskOf, viewMetaOf, viewResultText, type ViewCall } from './view-tool';

const FACTS: ViewProposalFacts = {
  panels: [
    { id: 'calendar', title: 'Calendar' },
    { id: 'files', title: 'Files' },
  ],
  kinds: [],
  side: { min: 180 },
  bottom: { min: 100, panelMin: 260 },
  columns: 6,
};

const seenOf = (...texts: string[]): SeenFiles => {
  const seen = new SeenFiles();
  texts.forEach((text) => seen.add(text));
  return seen;
};

describe('proposeViewSpec (req-746)', () => {
  it('hands in the panels, the limits and the files of this call', () => {
    const spec = proposeViewSpec(FACTS, ['Garden/plan.md']);
    expect(spec.name).toBe('propose_view');
    expect(spec.description).toContain('Panels: calendar (Calendar), files (Files).');
    expect(spec.description).toContain('A side dock is at least 180 px wide; the bottom dock at least 100 px high, each of its panels at least 260 px wide.');
    expect(spec.description).toContain('at most 6 columns');
    expect(spec.description).toContain('Files you have seen so far: Garden/plan.md.');
    expect(spec.description).not.toContain('Document kinds');
  });

  it('keeps the schema flat: a label, a sentence, up to three regions and a list of columns, no top strip', () => {
    const parameters = proposeViewSpec(FACTS, []).parameters as { properties: Record<string, { properties?: Record<string, unknown> }>; required: string[] };
    expect(Object.keys(parameters.properties)).toEqual(['label', 'sentence', 'layout']);
    expect(Object.keys(parameters.properties['layout'].properties ?? {})).toEqual(['left', 'right', 'bottom', 'documents']);
    expect(parameters.required).toEqual(['label', 'layout']);
  });

  it('offers a document kind only while one is registered', () => {
    const tab = (facts: ViewProposalFacts): string => JSON.stringify(proposeViewSpec(facts, []).parameters);
    expect(tab(FACTS)).not.toContain('"kind"');
    expect(tab({ ...FACTS, kinds: ['diff'] })).toContain('"enum":["diff"]');
  });
});

describe('viewAskOf (req-746)', () => {
  const ask = (layout: unknown, seen = new SeenFiles()): ReturnType<typeof viewAskOf> => viewAskOf(JSON.stringify({ label: 'Review', layout, sentence: 'The note left.' }), seen);

  it('passes a layout with no files to the host as written', () => {
    expect(ask({ left: { size: 320, panels: ['files'] } })).toEqual({ label: 'Review', layout: { left: { size: 320, panels: ['files'] } }, sentence: 'The note left.' });
  });

  it('refuses arguments that are not JSON', () => {
    expect(viewAskOf('{', new SeenFiles())).toBe('Error: the arguments are not JSON. No card was shown.');
  });

  it('refuses a name too long for a tab', () => {
    expect(viewAskOf(JSON.stringify({ label: 'x'.repeat(61), layout: {} }), new SeenFiles())).toBe('Error: the name is at most 60 characters. No card was shown.');
  });

  it('refuses a file she has not seen', () => {
    expect(ask({ documents: [{ tabs: [{ file: 'Garden/plan.md' }] }] })).toBe(
      'Error: "Garden/plan.md" is not a file you read or found in this conversation; read it first, or leave it out. No card was shown.',
    );
  });

  it('accepts a file she read or found', () => {
    const seen = seenOf('{"path":"Garden/plan.md"}');
    expect(ask({ documents: [{ tabs: [{ file: 'Garden/plan.md' }] }] }, seen)).toMatchObject({ label: 'Review' });
  });

  it('refuses a path that is not vault-relative', () => {
    const seen = seenOf('C:/vault/a.md ../a.md');
    expect(ask({ documents: [{ tabs: [{ file: 'C:/vault/a.md' }] }] }, seen)).toBe('Error: "C:/vault/a.md" is not a vault-relative path. No card was shown.');
    expect(ask({ documents: [{ tabs: [{ file: '../a.md' }] }] }, seen)).toBe('Error: "../a.md" is not a vault-relative path. No card was shown.');
  });

  it('leaves the label to the host: an empty one goes there to be refused in its sentence', () => {
    expect(viewAskOf(JSON.stringify({ label: '', layout: {} }), new SeenFiles())).toEqual({ label: '', layout: {}, sentence: '' });
  });

  it('keeps her sentence out of the meta comment\'s way', () => {
    expect(viewAskOf(JSON.stringify({ label: 'R', layout: {}, sentence: 'a --> b' }), new SeenFiles())).toMatchObject({ sentence: 'a -> b' });
  });
});

describe('SeenFiles (req-746)', () => {
  it('sees a whole path only, not the tail or the head of a longer one', () => {
    const seen = seenOf('read Garden/plan.md and notes/a.md.bak');
    expect(seen.has('Garden/plan.md')).toBe(true);
    expect(seen.has('plan.md')).toBe(false);
    expect(seen.has('notes/a.md')).toBe(false);
  });

  it('reads Windows separators as vault separators', () => {
    expect(seenOf('{"path":"Garden\\\\plan.md"}').has('Garden/plan.md')).toBe(true);
  });

  it('lists the files of a text that were seen', () => {
    const seen = seenOf('Found: Garden/plan.md, Recipes/bread.md');
    expect(seen.list(pathsIn('Found: Garden/plan.md, Recipes/bread.md'))).toEqual(['Garden/plan.md', 'Recipes/bread.md']);
  });
});

describe('the answer and the turn (req-746)', () => {
  const plan = { left: { size: 320, panels: ['Calendar', 'Files'] }, right: { size: 360, panels: ['Assistant'] }, columns: [{ tabs: [{ name: 'a.md' }], width: 8 }, { tabs: [{ name: 'main', kind: 'diff' }], width: 4 }] };

  it('says the clamped plan in a line', () => {
    expect(planLine(plan)).toBe('left 320 px (Calendar, Files), right 360 px (Assistant), 2 columns (8 + 4 twelfths)');
    expect(planLine({ columns: [] })).toBe('the frame as it is');
  });

  it('a refusal is the error the model relays', () => {
    expect(viewResultText({ ok: false, sentence: 'The view needs a name.' })).toBe('Error: The view needs a name. No card was shown.');
  });

  it('the turn keeps the label, the clamped layout, the plan and her sentence', () => {
    const verdict = { ok: true as const, label: 'R', layout: { left: { size: 320, panels: ['files'] } }, plan };
    expect(viewMetaOf({ label: 'R', layout: {}, sentence: 'Why.' }, verdict)).toEqual({ label: 'R', layout: verdict.layout, plan, sentence: 'Why.' });
    expect(viewMetaOf({ label: 'R', layout: {}, sentence: '' }, verdict)).not.toHaveProperty('sentence');
  });
});

describe('ViewRelay (req-746)', () => {
  it('carries a call to the renderer and its verdict back', async () => {
    const sent: ViewCall[] = [];
    const relay = new ViewRelay((call) => sent.push(call));
    const pending = relay.check({ label: 'R', layout: {} });
    expect(sent).toEqual([{ id: 'view-1', proposal: { label: 'R', layout: {} } }]);
    relay.settle({ id: 'view-1', verdict: { ok: true, label: 'R', layout: {}, plan: { columns: [] } } });
    expect(await pending).toEqual({ ok: true, label: 'R', layout: {}, plan: { columns: [] } });
  });

  it('reads junk as a refusal and drops an unknown id', async () => {
    const relay = new ViewRelay(() => undefined);
    const pending = relay.check({ label: 'R', layout: {} });
    relay.settle({ id: 'view-9', verdict: { ok: true } });
    relay.settle({ id: 'view-1', verdict: { ok: true } });
    expect(await pending).toEqual({ ok: false, sentence: 'The view could not be checked.' });
  });
});
