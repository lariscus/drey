import { describe, expect, it, vi } from 'vitest';
import { BUILD_SPEC, BUILD_TOOL_NAME, BuildRelay, buildMetaOf, buildRequestOf, buildResultText, type BuildCall } from './build-tool';
import { crewRequestSpec } from './crew-tool';

const ATTACHED = { vaultId: 'v1', path: 'concepts/nuts.md' };

describe('the build tool (req-684)', () => {
  it('is named build with two optional fields', () => {
    expect(BUILD_SPEC.name).toBe(BUILD_TOOL_NAME);
    expect((BUILD_SPEC.parameters as { required?: string[] }).required).toBeUndefined();
  });

  describe('buildRequestOf', () => {
    it('builds the attached note when both fields are left out', () => {
      expect(buildRequestOf('{}', ATTACHED)).toEqual({ kind: 'note', vaultId: 'v1', path: 'concepts/nuts.md' });
      expect(buildRequestOf('', ATTACHED)).toEqual({ kind: 'note', vaultId: 'v1', path: 'concepts/nuts.md' });
    });

    it('a named note wins, in the attached note\'s vault, with backslashes read as slashes', () => {
      expect(buildRequestOf('{"note":" ideas\\\\a.md "}', ATTACHED)).toEqual({ kind: 'note', vaultId: 'v1', path: 'ideas/a.md' });
      expect(buildRequestOf('{"note":"a.md"}', null)).toEqual({ kind: 'note', vaultId: null, path: 'a.md' });
    });

    it('refuses an absolute or escaping note path', () => {
      for (const note of ['/etc/x.md', 'C:/x.md', '~/x.md', '../x.md', 'a/../../x.md']) {
        expect(buildRequestOf(JSON.stringify({ note }), ATTACHED)).toMatch(/^Error: "note" is a path inside its vault/);
      }
    });

    it('takes a plain order, trimmed, and refuses one that is too long', () => {
      expect(buildRequestOf('{"order":"  add a CSV export "}', null)).toEqual({ kind: 'order', text: 'add a CSV export' });
      expect(buildRequestOf(JSON.stringify({ order: 'x'.repeat(8001) }), null)).toMatch(/^Error: "order" is at most 8000/);
    });

    it('answers an Error with nothing attached and nothing given, and for arguments that are no JSON', () => {
      expect(buildRequestOf('{}', null)).toMatch(/^Error: no note is attached/);
      expect(buildRequestOf('{"order":"  "}', null)).toMatch(/^Error: no note is attached/);
      expect(buildRequestOf('{nope', ATTACHED)).toMatch(/^Error: the arguments are not JSON/);
    });
  });

  describe('buildResultText and buildMetaOf', () => {
    const note = { kind: 'note', vaultId: 'v1', path: 'concepts/nuts.md' } as const;
    const order = { kind: 'order', text: 'x' } as const;

    it('says what started, what was only created, and why nothing started', () => {
      expect(buildResultText(note, { ok: true, ticket: 'T-1', started: true })).toMatch(/^Started the analysis of nuts\.md: T-1\./);
      expect(buildResultText(order, { ok: true, ticket: 'T-2', started: true })).toMatch(/^Started the analysis of the order: T-2\./);
      expect(buildResultText(note, { ok: true, ticket: 'T-3', started: false })).toContain('T-3 was created for the analysis of nuts.md, but the analysis did not start');
      expect(buildResultText(note, { ok: false, sentence: 'Nothing changed.' })).toBe('Error: Nothing changed. Nothing was started.');
    });

    it('keeps the ticket, and the file name only for a note', () => {
      expect(buildMetaOf(note, { ok: true, ticket: 'T-1', started: true })).toEqual({ ticket: 'T-1', note: 'nuts.md' });
      expect(buildMetaOf(order, { ok: true, ticket: 'T-2', started: false })).toEqual({ ticket: 'T-2' });
    });
  });

  describe('BuildRelay', () => {
    const setup = () => {
      const sent: BuildCall[] = [];
      const relay = new BuildRelay((call) => sent.push(call));
      return { sent, relay };
    };

    it('sends a call with an id and resolves it with the renderer\'s answer', async () => {
      const { sent, relay } = setup();
      const pending = relay.request({ kind: 'order', text: 'x' });
      expect(sent).toHaveLength(1);
      expect(sent[0]?.request).toEqual({ kind: 'order', text: 'x' });
      relay.settle({ id: sent[0]?.id, outcome: { ok: true, ticket: 'T-9', started: true } });
      expect(await pending).toEqual({ ok: true, ticket: 'T-9', started: true });
    });

    it('reads a missing started as started, ids are unique, and an answer settles only its own call', async () => {
      const { sent, relay } = setup();
      const one = relay.request({ kind: 'order', text: 'a' });
      const two = relay.request({ kind: 'order', text: 'b' });
      expect(sent[0]?.id).not.toBe(sent[1]?.id);
      relay.settle({ id: sent[1]?.id, outcome: { ok: true, ticket: 'T-2' } });
      expect(await two).toEqual({ ok: true, ticket: 'T-2', started: true });
      const spy = vi.fn();
      void one.then(spy);
      await Promise.resolve();
      expect(spy).not.toHaveBeenCalled();
      relay.settle({ id: sent[0]?.id, outcome: { ok: false, sentence: 'No.' } });
      expect(await one).toEqual({ ok: false, sentence: 'No.' });
    });

    it('junk reads as a refusal; an unknown id or a non-object is dropped', async () => {
      const { sent, relay } = setup();
      relay.settle(null);
      relay.settle({ id: 'build-99', outcome: { ok: true, ticket: 'T-1' } });
      const pending = relay.request({ kind: 'order', text: 'x' });
      relay.settle({ id: sent[0]?.id, outcome: { ok: true, ticket: '' } });
      expect(await pending).toEqual({ ok: false, sentence: 'The build did not answer.' });
    });
  });
});

describe('crewRequestSpec (req-684)', () => {
  it('names building only while there is no build tool beside it', () => {
    expect(crewRequestSpec(false).description).toContain('build a concept or an order');
    expect(crewRequestSpec(true).description).not.toContain('build a concept');
    expect(crewRequestSpec(true).name).toBe('crew_request');
  });
});
