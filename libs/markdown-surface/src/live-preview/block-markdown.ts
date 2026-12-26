import MarkdownIt from 'markdown-it';
import { applyExtendedMarkdown } from '../../../../shared/markdown/markdown-it-extended';
import { highlightFence } from '../preview-highlight';

/**
 * Table blocks are rendered through markdown-it (`html: false`, core GFM
 * tables + inline formatting inside cells) -- reusing the exact renderer the
 * old preview mode used for full fidelity, scoped to one block. The
 * extended-Markdown rules ride along (`==mark==`, `~sub~`, `^sup^`,
 * `:emoji:`, bare-URL linkify); math renders as a styled SOURCE span —
 * the editor's KaTeX copy is widget-side, and cells stay sync-rendered.
 *
 * The text a note had before (`changes/`) is drawn with it too.
 */
export const blockMarkdown = new MarkdownIt({ html: false });
applyExtendedMarkdown(blockMarkdown, { fenceHighlight: highlightFence });
