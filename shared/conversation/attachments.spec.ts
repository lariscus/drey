import { describe, expect, it } from 'vitest';
import { ATTACHMENT_PATH_MAX, attachmentKey, attachmentPath, IMAGE_DATA_MAX_BYTES, IMAGE_DATA_MAX_COUNT, IMAGE_DATA_TOTAL_BYTES, isImageData, parseTurnAttachment, parseTurnAttachments, sortTurnAttachments, type TurnAttachment } from './attachments';
import { deskTurn, remoteTurn, scopedTurn } from './remote-turn';
import { selectionBlock } from './context';
import type { TurnRequest } from './responder';
import { attachedText } from './target-responder';

describe('turn attachments (req-944, SDK 1.169)', () => {
  it('reads an attachment from untrusted data, never casts it', () => {
    expect(parseTurnAttachment({ kind: 'file', path: 'a.md', text: 'x', extra: 1 })).toEqual({ kind: 'file', path: 'a.md', text: 'x' });
    expect(parseTurnAttachment({ kind: 'scratch', path: 'Untitled', snapshot: '.drafts/u.md' })).toEqual({ kind: 'scratch', path: 'Untitled', snapshot: '.drafts/u.md' });
    expect(parseTurnAttachment({ kind: 'image', path: 'p.png' })).toEqual({ kind: 'image', path: 'p.png' });
    expect(parseTurnAttachment({ kind: 'image-data', mime: 'image/png', data: 'xjaf' })).toEqual({ kind: 'image-data', mime: 'image/png', data: 'xjaf' });
    for (const bad of [null, 'a.md', { kind: 'file' }, { kind: 'file', path: '' }, { kind: 'file', path: 'a', text: 3 }, { kind: 'image-data', mime: 'text/html', data: 'xjaf' }, { kind: 'script', path: 'a' }]) {
      expect(parseTurnAttachment(bad)).toBeNull();
    }
  });

  it("keeps the valid ones of a list and names the rest (milestone 857's second later change)", () => {
    expect(parseTurnAttachments([{ kind: 'image', path: 'p.png' }, { kind: 'nope' }])).toEqual([{ kind: 'image', path: 'p.png' }]);
    expect(parseTurnAttachments('no list')).toEqual([]);
    expect(sortTurnAttachments([{ kind: 'image', path: 'p.png' }, { kind: 'nope', path: 'x.md' }, 7]).refused).toEqual([
      { path: 'x.md', reason: 'malformed' },
      { path: 'attachment', reason: 'malformed' },
    ]);
  });

  it('takes an image a client sent only as a listed type, as base64, under the cap — never SVG', () => {
    expect(parseTurnAttachment({ kind: 'image-data', mime: 'image/svg+xml', data: 'PHN2Zz4=' })).toBeNull();
    for (const mime of ['image/png', 'image/jpeg', 'image/webp', 'image/gif']) {
      expect(parseTurnAttachment({ kind: 'image-data', mime, data: 'AAAA' })).not.toBeNull();
    }
    expect(['AAAA', 'AAA=', 'AA=='].map(isImageData)).toEqual([true, true, true]);
    expect(['', 'AAA', 'A*AA', 'data:image/png;base64,AAAA', 'AAAA\n'].map(isImageData)).toEqual([false, false, false, false, false]);
    const cap = (IMAGE_DATA_MAX_BYTES / 3) * 4;
    expect(isImageData('A'.repeat(Math.ceil(cap / 4) * 4))).toBe(IMAGE_DATA_MAX_BYTES % 3 === 0);
    expect(isImageData('A'.repeat((Math.ceil(cap / 4) + 1) * 4))).toBe(false);
  });

  it('names a vault-relative path, never one out of the vault', () => {
    expect(['a.md', ' notes/a.md ', 'notes\\a.md'].map(attachmentPath)).toEqual(['a.md', 'notes/a.md', 'notes/a.md']);
    expect(['', '/etc/passwd', 'C:/x.md', '../a.md', 'notes/../../a.md', 'notes//a.md', '\\\\server\\x'].map(attachmentPath)).toEqual([null, null, null, null, null, null, null]);
  });

  it('review of req-944: refuses the name forms Windows opens as another name — a trailing dot or space, any colon', () => {
    const forms = ['.env.', '.env. ', 'key.pem.', 'id_rsa::$DATA', 'id_rsa:alt', 'Private./x.md', 'Private /x.md', 'notes/./a.md', 'a\u0000.md', 'x'.repeat(ATTACHMENT_PATH_MAX + 1)];
    expect(forms.map(attachmentPath)).toEqual(forms.map(() => null));
    // Spaces around the whole path are trimmed: what is left is the name Windows opens, and the deny list judges it.
    expect(['.env', ' .env ', 'notes/a b.md', 'v1.2/notes.md'].map(attachmentPath)).toEqual(['.env', '.env', 'notes/a b.md', 'v1.2/notes.md']);
  });

  it('review of req-944: a file, an image and a tab name a vault-relative path — the tab its label too, its snapshot', () => {
    expect(parseTurnAttachment({ kind: 'file', path: 'notes\\a.md' })).toEqual({ kind: 'file', path: 'notes/a.md' });
    for (const bad of [
      { kind: 'file', path: '.env.' },
      { kind: 'image', path: 'C:/p.png' },
      { kind: 'scratch', path: '../x.md' },
      { kind: 'scratch', path: 'untitled.md', snapshot: '.drafts/u.md:alt' },
    ]) {
      expect(parseTurnAttachment(bad)).toBeNull();
    }
  });

  it('review of req-944: at most a few images a client sent ride one turn, and not past their bytes together — the rest named', () => {
    const small = { kind: 'image-data', mime: 'image/png', data: 'AAAA' };
    expect(parseTurnAttachments(Array.from({ length: IMAGE_DATA_MAX_COUNT + 2 }, () => small))).toHaveLength(IMAGE_DATA_MAX_COUNT);
    const big = { kind: 'image-data', mime: 'image/png', data: 'A'.repeat(Math.floor(IMAGE_DATA_MAX_BYTES / 3) * 4) };
    const fit = Math.floor(IMAGE_DATA_TOTAL_BYTES / IMAGE_DATA_MAX_BYTES);
    expect(parseTurnAttachments([...Array.from({ length: fit + 1 }, () => big), { kind: 'file', path: 'a.md' }])).toHaveLength(fit + 1);
    expect(sortTurnAttachments(Array.from({ length: IMAGE_DATA_MAX_COUNT + 1 }, () => small)).refused).toEqual([{ path: 'image/png', reason: 'over-budget' }]);
  });

  it('D-253 in one place: a remote turn keeps its words, model web switch and the images the client sent, nothing of the vault', () => {
    const image = { kind: 'image-data' as const, mime: 'image/png', data: 'AAAA' };
    const full: TurnRequest = {
      turnId: 't',
      conversation: { id: 'chats/a.md' },
      text: 'Hi',
      model: 'm',
      context: 'OLD',
      blocks: [{ source: 'base.document', text: 'NOTE' }, { source: 'base.selection', text: 'SEL', subject: { path: 'a.md', text: 'SEL' } }, { source: 'assistant.note', text: '', subject: { path: 'a.md', text: 'x' } }],
      vaults: ['v1'],
      web: true,
      attachments: [{ kind: 'file', path: 'a.md', text: 'x' }, { kind: 'scratch', path: 'U', text: 'y' }, { kind: 'image', path: 'p.png' }, image],
    };
    expect(remoteTurn(full)).toEqual({ turnId: 't', conversation: { id: 'chats/a.md' }, text: 'Hi', model: 'm', vaults: [], web: true, attachments: [image], remote: true });
    expect(scopedTurn(remoteTurn(full))).toEqual(remoteTurn(full));
    expect(scopedTurn(full)).toBe(full);
  });

  it('a window cannot mark its own turn remote: main strips it', () => {
    const turn: TurnRequest = { turnId: 't', conversation: { id: null }, text: 'Hi', remote: true };
    expect(deskTurn(turn)).toEqual({ turnId: 't', conversation: { id: null }, text: 'Hi' });
  });

  it('tells two attachments apart by kind and path', () => {
    expect(attachmentKey({ kind: 'file', path: 'a.md' })).not.toBe(attachmentKey({ kind: 'image', path: 'a.md' }));
    expect(attachmentKey({ kind: 'file', path: 'a.md', text: 'x' })).toBe(attachmentKey({ kind: 'file', path: 'a.md' }));
  });

  it('a target reads them as text: a file main read with its text, one it did not admit neither read nor named, an image named', () => {
    expect(attachedText([{ kind: 'file', path: 'a.md', text: 'Inhalt' }, { kind: 'file', path: 'b.md' }, { kind: 'image', path: 'p.png' }]).split('\n\n')).toEqual([
      'ATTACHED FILE a.md — read-only reference.\nInhalt',
      'ATTACHED IMAGE p.png — an image in the vault.',
    ]);
  });

  it('names the vault of each file, by which its place is judged again later', () => {
    const attached: TurnAttachment[] = [{ kind: 'file', path: 'a.md', vaultId: 'v1', text: 'Inhalt' }, { kind: 'image', path: 'p.png', vaultId: 'v1' }];
    expect(attachedText(attached)).toBe('ATTACHED FILE v1:a.md — read-only reference.\nInhalt\n\nATTACHED IMAGE v1:p.png — an image in the vault.');
    expect(selectionBlock('one', 'a.md', 'v1').text).toMatch(/^SELECTION in v1:a\.md — /);
  });
});
