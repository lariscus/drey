import { describe, expect, it } from 'vitest';
import type { ChatAttachment } from '../../../shared/llm';
import { pdfLine } from '../../../shared/pdf-text';
import type { AskFile } from '../shared/ask';
import { turnScans } from './turn-scans';

const PAGE: ChatAttachment = { kind: 'image', mediaType: 'image/jpeg', base64: 'QQ==' };
const scan = (path: string): AskFile => ({ path, body: pdfLine(1, { kind: 'pages', count: 9, read: [{ page: 1, lines: [] }] }) }) as unknown as AskFile;

describe('attached scans for a model without tools', () => {
  it('go along while there is room; the next one, and one that is gone, are left out with that reason', async () => {
    const ports = { resolveAssetPath: (path: string) => (path === 'gone.pdf' ? null : path), pagesOf: async (_file: string, count: number) => Array.from({ length: count }, () => PAGE) };
    const made = await turnScans(ports, [scan('gone.pdf'), scan('a.pdf'), scan('b.pdf')], 3);
    expect(made.attachments).toHaveLength(3);
    expect([...made.lines.keys()]).toEqual([1]);
    expect([...made.refusals]).toEqual([[0, 'missing'], [2, 'over-budget']]);
  });

  it('a model that takes PDFs gets each one whole, with text or without', async () => {
    const PDF: ChatAttachment = { kind: 'pdf', mediaType: 'application/pdf', base64: 'QQ==' };
    const ports = { resolveAssetPath: (path: string) => path, pagesOf: async () => [PDF] };
    const text = { path: 'b.pdf', body: pdfLine(1, { kind: 'pages', count: 1, read: [{ page: 1, lines: ['Hello'] }] } as never) } as unknown as AskFile;
    const made = await turnScans(ports, [scan('a.pdf'), text, { path: 'n.md', body: 'x' } as unknown as AskFile], 8, { whole: true });
    expect(made.attachments).toEqual([PDF, PDF]);
    expect([...made.lines]).toEqual([[0, '[PDF, attached to this message as a file]'], [1, '[PDF, attached to this message as a file]']]);
  });
});
