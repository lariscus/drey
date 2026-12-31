/**
 * Markdown -> self-contained HTML for the "Export as PDF…" feature. Pure
 * string in, pure string out -- no filesystem, no Electron, no DOM -- so
 * main (`electron/pdf-export.ts`) renders with it and the renderer test
 * suite can pin its behavior, the same split as `shared/frontmatter.ts`.
 *
 * The output is a full document with an embedded light "paper" stylesheet:
 * white pages, print-friendly, typography borrowed from the app's token
 * stacks (`src/styles.css`) -- sans body, serif headings, mono code. The
 * PDF is meant to leave the vault, so it deliberately does NOT follow the
 * dark app theme.
 *
 * Mermaid fences render as diagrams when the caller passes the mermaid
 * runtime script (`mermaidRuntime`, read main-side from the packaged
 * dependency): it is inlined into the page together with a bootstrap that
 * swaps each rendered SVG in for its code block. Without the runtime -- or
 * on a parse error / per-diagram timeout -- the fence stays a code block.
 * `[[wikilinks]]` stay literal text by decision (they name in-vault
 * targets a PDF reader can't follow). PDF embeds (`![[x.pdf]]`, a
 * hand-written `![](x.pdf)`) print as a visible note instead of an
 * `<img>` — an image tag cannot rasterize a PDF, so the spot would be
 * blank.
 */
import { fenceBlocks, fencedLineFlags } from './markdown/fences';
import MarkdownIt from 'markdown-it';
import { imageExtension, pdfExtension } from './asset-name';
import { splitFrontmatter } from './frontmatter';
import { parseImageEmbed } from './image-embed';
import { applyExtendedMarkdown } from './markdown/markdown-it-extended';
import { hasMathSyntax } from './markdown/math';
import { MAP_FENCE, paperMap, type ShownMap } from './place-map';

export interface PdfHtmlOptions {
  /** The full note text; a frontmatter fence is stripped here. */
  markdown: string;
  /** `<title>` / `<h1>` fallback when the body starts with no heading. */
  title?: string;
  /**
   * Rewrites an image reference to a loadable URL. `null` drops the image
   * (its alt text stays). Called for Markdown images AND raw-HTML `<img>`
   * tags from `html: true` blocks; absent, `http(s)`/`data` URLs pass
   * through and relative ones are dropped.
   */
  resolveImageSrc?: (rawUrl: string) => string | null;
  /**
   * The mermaid UMD bundle (`mermaid/dist/mermaid.min.js`, exposes
   * `globalThis.mermaid`), inlined verbatim so the print window can render
   * ` ```mermaid ` fences. Embedded only when the note actually has a
   * mermaid fence; absent → the fences stay code blocks.
   */
  mermaidRuntime?: { script: string };
  /**
   * The KaTeX runtime for `$…$` / `$$…$$` math: the UMD script (exposes
   * `globalThis.katex`) plus its stylesheet with every font inlined as a
   * `data:` URL (the print page is one self-contained file). Embedded only
   * when the note actually has math; absent → the LaTeX stays visible as
   * `.drey-math` source text.
   */
  katexRuntime?: { script: string; css: string };
  /** The maps that are shown, as they stand; a `map` fence without one prints as the list of its places. */
  maps?: readonly ShownMap[];
}

/** Task-list glyphs (GFM checkboxes don't exist in print CSS). */
const TASK_OPEN = '☐';
const TASK_DONE = '☑';

/** `- [ ] ` / `1. [x] ` style task items -> the glyph, outside code fences. */
const TASK_ITEM = /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]\s+/;

/**
 * Rewrites task-list markers to glyphs, line by line, tracking fenced code
 * blocks (``` / ~~~) so their contents stay verbatim.
 */
export function replaceTaskMarkers(markdown: string): string {
  return mapUnfencedLines(markdown, (line) =>
    line.replace(TASK_ITEM, (_, lead: string, mark: string) => `${lead}${mark === ' ' ? TASK_OPEN : TASK_DONE} `),
  );
}

/** `map` over every line outside a fenced block. */
function mapUnfencedLines(markdown: string, map: (line: string) => string): string {
  const lines = markdown.split('\n');
  const fenced = fencedLineFlags(lines);
  return lines.map((line, i) => (fenced[i] ? line : map(line))).join('\n');
}

/**
 * Strips `<script>` blocks and inline `on*="…"` handler attributes from
 * raw HTML -- defense in depth for `html: true` note HTML alongside the
 * sandboxed print window, not a sanitizer claim. The `on*` pass anchors
 * inside a tag (`<tag … on…=`), so plain text like "one = 2" survives.
 */
export function stripActiveHtml(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/(<[a-z][^>]*?)\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '$1');
}

/**
 * Rewrites Obsidian-style media embeds (milestone 31; ADR-0046):
 * `![[name.png]]` / `![[name.pdf]]` — image or PDF extension, a `#anchor`
 * dropped, of an `|alias` only the size kept — become standard Markdown
 * images, so the markdown-it pass renders them and the shared
 * image-resolution chain (with its `attachments/` fallback) applies.
 * `[[note]]` links stay literal text (they name in-vault targets a PDF
 * reader can't follow). Fenced code is left alone, same fence
 * tracking as `replaceTaskMarkers`.
 */
export function rewriteEmbedWikilinks(markdown: string): string {
  return mapUnfencedLines(markdown, (line) =>
    line.replace(/!\[\[([^\[\]\n]+?)\]\]/g, (whole: string, target: string) => {
      const name = target.split(/\\?\||#/)[0].trim();
      if (imageExtension(name) === null && pdfExtension(name) === null) {
        return whole;
      }
      // Angle brackets: asset names like `Pasted image 20260427105518.png`
      // contain spaces, which end an ordinary CommonMark destination.
      return `![${imageExtension(name) === null ? '' : sizeSuffix(target)}](<${name}>)`;
    }),
  );
}

/** `|300` or `|300x200` of an embed's alias, as the Markdown image's alt text takes it; `\|` stays so in a table. */
function sizeSuffix(target: string): string {
  const bar = /\\?\|/.exec(target);
  if (bar === null) {
    return '';
  }
  const alias = target.slice(bar.index + bar[0].length).trim();
  const { width, height } = parseImageEmbed(/^\d+(x\d+)?$/.test(alias) ? `|${alias}` : alias);
  return width === null ? '' : `${bar[0]}${width}${height === null ? '' : `x${height}`}`;
}

/**
 * Whether the note contains a ` ```mermaid ` fenced block (fence tracking
 * like {@link replaceTaskMarkers}; the info string's first token decides,
 * the same predicate the Live Preview widget uses via `fenceLang`). Main
 * uses this to skip reading the ~3.5 MB mermaid runtime for notes that
 * have no diagram.
 */
export function hasMermaidFence(markdown: string): boolean {
  const lines = markdown.split('\n');
  return fenceBlocks(lines).some(({ open }) => /(`{3,}|~{3,})\s*mermaid(\s|$)/i.test(lines[open]!));
}

/**
 * Makes a script safe to inline into a `<script>` element: a literal
 * `</script` anywhere in the text (string literal, regex, …) would close
 * the element early. `<\/script` is the same character sequence once the
 * JS engine reads it (`\/` === `/` in strings and templates, an escaped
 * slash in regexes), and outside those it cannot occur in valid JS.
 */
function escapeInlineScript(script: string): string {
  return script.replace(/<\/script/gi, '<\\/script');
}

/**
 * Runs after the KaTeX bundle has loaded: renders every `.drey-math`
 * placeholder (LaTeX in its text, display mode in `data-display`) in
 * place. A parse error keeps the LaTeX visible and flags the span.
 * Synchronous by design — `katex.render` needs no settle wait (unlike
 * mermaid). Plain ES5 style — it is inlined into the generated page.
 */
export const KATEX_BOOTSTRAP = `
(function () {
  'use strict';
  var spans = Array.prototype.slice.call(document.querySelectorAll('.drey-math'));
  if (spans.length === 0 || typeof window.katex === 'undefined') {
    return;
  }
  spans.forEach(function (span) {
    var latex = span.textContent;
    var display = span.getAttribute('data-display') === '1';
    span.textContent = '';
    try {
      window.katex.render(latex, span, {
        displayMode: display,
        throwOnError: true,
        strict: false,
        trust: false
      });
    } catch (error) {
      span.classList.add('drey-math-error');
      span.textContent = latex;
      span.setAttribute('title', String((error && error.message) || error));
    }
  });
})();
`.trim();

/**
 * Runs after the mermaid bundle has loaded: initialises mermaid for the
 * light paper page (the editor's dark config is deliberately not reused --
 * the PDF leaves the vault), renders every ` ```mermaid ` code block and
 * replaces it with a `<figure class="mermaid-figure">`. A parse/render
 * error or the 20 s per-diagram cap leaves that block untouched, and the
 * `__dreyMermaidSettled` promise tells main when every diagram has
 * settled. Plain ES5 style -- it is inlined into the generated page.
 *
 * Exposed for the renderer unit suite, which executes it against a stub
 * `mermaid` in a real iframe (the same suite runs in Chrome).
 */
export const MERMAID_BOOTSTRAP = `
(function () {
  'use strict';
  var blocks = Array.prototype.slice.call(
    document.querySelectorAll('pre > code.language-mermaid'));
  if (blocks.length === 0 || typeof window.mermaid === 'undefined') {
    return;
  }
  window.mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'default',
    darkMode: false,
    suppressErrorRendering: true,
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', 'Helvetica Neue', sans-serif"
  });
  var seq = 0;
  function withCap(promise, cap) {
    return Promise.race([promise, new Promise(function (resolve) {
      setTimeout(resolve, cap);
    })]);
  }
  window.__dreyMermaidSettled = Promise.all(blocks.map(function (code) {
    var id = 'drey-pdf-' + (seq += 1);
    var pre = code.parentElement;
    var done = window.mermaid.render(id, code.textContent)
      .then(function (result) {
        var fig = document.createElement('figure');
        fig.className = 'mermaid-figure';
        fig.innerHTML = result.svg;
        if (pre !== null && pre.parentElement !== null) {
          pre.parentElement.replaceChild(fig, pre);
        }
      })
      .catch(function () {
        /* Parse or layout failure: the code block stays. */
      })
      .then(function () {
        var leftover = document.getElementById('d' + id);
        if (leftover !== null) {
          leftover.remove();
        }
      });
    return withCap(done, 20000);
  }));
})();
`.trim();

/**
 * Runs in the print page once it is loaded or stopped, as
 * `(PICTURE_SETTLE)(capMs)`: every picture that does not decode within
 * `capMs` is replaced by a line naming it, so the PDF shows what is missing
 * instead of an empty spot. Plain ES5 style, like the bootstraps.
 */
export const PICTURE_SETTLE = `
function (cap) {
  'use strict';
  return Promise.all(Array.prototype.slice.call(document.images).map(function (img) {
    if (img.complete && img.naturalWidth > 0) {
      return null;
    }
    return Promise.race([img.decode(), new Promise(function (resolve, reject) {
      setTimeout(reject, cap);
    })]).catch(function () {
      var note = document.createElement('span');
      note.className = 'pdf-embed-note';
      note.textContent = 'Picture not loaded: ' + (img.getAttribute('alt') || img.getAttribute('src'));
      img.replaceWith(note);
    });
  })).then(function () {});
}
`.trim();

/**
 * Renders the note to a complete HTML document. `[[wikilinks]]` pass
 * through as literal text (markdown-it leaves unknown syntax alone;
 * media embeds are rewritten to images first, see
 * {@link rewriteEmbedWikilinks}). Mermaid fences stay code blocks in the
 * markup -- when {@link PdfHtmlOptions.mermaidRuntime} is given they are
 * rendered in the page by the inlined runtime before the print.
 */
/**
 * The raw reference if it names a PDF, percent-encoding decoded (markdown-it
 * normalizes destinations, so `my report.pdf` arrives as `my%20report.pdf`).
 * Non-PDF (or undecodable) references return `null`.
 */
function pdfRefName(raw: string): string | null {
  const candidate = raw.trim();
  let decoded = candidate;
  try {
    decoded = decodeURIComponent(candidate);
  } catch {
    /* keep the raw text */
  }
  return pdfExtension(decoded) !== null ? decoded : null;
}

/**
 * The visible stand-in for a PDF embed: an `<img>` cannot rasterize a PDF,
 * so the spot would print empty — an honest, identifiable note prints
 * instead.
 */
function pdfEmbedNote(name: string, escapeHtml: (text: string) => string): string {
  return `<span class="pdf-embed-note">PDF embed, not printable: <code>${escapeHtml(name)}</code>. The file stays in the folder.</span>`;
}

export function buildNotePdfHtml(options: PdfHtmlOptions): string {
  const { markdown, title, resolveImageSrc, mermaidRuntime, katexRuntime } = options;
  const body = rewriteEmbedWikilinks(splitFrontmatter(markdown).body);
  const md = new MarkdownIt({ html: true, typographer: true });
  // The extended dialect (milestone 71): linkify, ==mark==, sub/sup,
  // :emoji:, callouts, footnotes — and math as `.drey-math` placeholders
  // the inlined KaTeX bootstrap typesets (see KATEX_BOOTSTRAP).
  applyExtendedMarkdown(md, { math: 'placeholder', footnotes: true });

  // Markdown-source images: run the raw url through the callback; a null
  // drops the <img> but keeps the alt text. Mirrors markdown-it's own
  // default rule (alt from the rendered children, then renderToken), with
  // the `|300` of the alt text taken as the size, as the editor does.
  // A PDF reference never becomes an <img> — it would print empty — and
  // gets the visible note instead.
  md.renderer.rules['image'] = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const rawSrc = String(token.attrGet('src') ?? '');
    const pdfName = resolveImageSrc ? pdfRefName(rawSrc) : null;
    if (pdfName !== null) {
      return pdfEmbedNote(pdfName, (s) => md.utils.escapeHtml(s));
    }
    const { alt, width, height } = parseImageEmbed(self.renderInlineAsText(token.children ?? [], options, env));
    const src = resolveImageSrc ? resolveImageSrc(rawSrc) : rawSrc;
    if (src === null) {
      return md.utils.escapeHtml(alt);
    }
    token.attrSet('src', src);
    token.attrSet('alt', alt);
    if (width !== null) {
      token.attrSet('width', String(width));
    }
    if (height !== null) {
      token.attrSet('height', String(height));
    }
    return self.renderToken(tokens, idx, options);
  };

  const fence = md.renderer.rules['fence']!;
  md.renderer.rules['fence'] = (tokens, idx, ...rest) => {
    const { info, content } = tokens[idx];
    return info.trim().split(/\s+/)[0].toLowerCase() === MAP_FENCE ? paperMap(content, options.maps ?? [], (text) => md.utils.escapeHtml(text)) : fence(tokens, idx, ...rest);
  };

  let html = stripActiveHtml(md.render(replaceTaskMarkers(body)));

  if (resolveImageSrc) {
    // Raw-HTML `<img>` tags (html: true lets them through verbatim). Srcs
    // that are already final (https/data from the note, file:// from the
    // markdown rule above) are left alone -- only relative references go
    // through the callback here. A PDF src gets the same visible note as
    // the Markdown route.
    html = html.replace(/<img\b[^>]*>/gi, (tag: string) => {
      const src = tag.match(/\ssrc\s*=\s*("([^"]*)"|'([^']*)')/i);
      if (src === null) {
        return '';
      }
      const raw = src[2] ?? src[3] ?? '';
      const pdfName = pdfRefName(raw);
      if (pdfName !== null) {
        return pdfEmbedNote(pdfName, (s) => md.utils.escapeHtml(s));
      }
      if (/^(https?:|data:|file:)/i.test(raw.trim())) {
        return tag;
      }
      const resolved = resolveImageSrc(raw);
      return resolved === null ? '' : tag.replace(src[0], ` src="${resolved}"`);
    });
  }

  const safeTitle = (title ?? '').trim();
  const headingHtml =
    safeTitle && !/^<h[1-6]\b/m.test(html.trim()) ? `<h1>${md.utils.escapeHtml(safeTitle)}</h1>\n` : '';
  // Appended AFTER stripActiveHtml: the note's own markup never yields a
  // script tag; these two are ours (bundle + bootstrap).
  const mermaidScripts =
    mermaidRuntime !== undefined && hasMermaidFence(body)
      ? `\n<script>${escapeInlineScript(mermaidRuntime.script)}</script>\n<script>${MERMAID_BOOTSTRAP}</script>\n`
      : '';
  // Math rides the same pattern: only notes with math pay the ~300 KB
  // script (fonts ride the stylesheet as data URLs).
  const katexParts =
    katexRuntime !== undefined && hasMathSyntax(body)
      ? `\n<style>${katexRuntime.css}</style>\n<script>${escapeInlineScript(katexRuntime.script)}</script>\n<script>${KATEX_BOOTSTRAP}</script>\n`
      : '';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${md.utils.escapeHtml(safeTitle || 'Export')}</title>
<style>
${PAPER_CSS}
</style>
</head>
<body>
${headingHtml}${html}${mermaidScripts}${katexParts}
</body>
</html>
`;
}

/**
 * Light paper stylesheet. Font stacks mirror `src/styles.css` tokens
 * (`--font-sans` / `--font-serif` / `--font-mono`) so the PDF reads as the
 * app's typography; Newsreader/IBM Plex Mono simply fall back like they do
 * in the app when the platform lacks them. Code/table fills rely on
 * `printToPDF({ printBackground: true })`.
 */
const PAPER_CSS = `
  /* No @page rule on purpose: CSS @page margins would override the
     printToPDF margins, and margin: 0 here is exactly the "bleeds to the
     page edge" bug. Page geometry comes from printToPDF alone. */
  html {
    background: #ffffff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    margin: 0;
    color: #1f2328;
    font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', sans-serif;
    font-size: 11pt;
    line-height: 1.6;
  }
  h1, h2, h3, h4, h5, h6 {
    font-family: 'Newsreader', Georgia, 'Times New Roman', serif;
    line-height: 1.3;
    color: #111418;
    break-after: avoid;
  }
  h1 { font-size: 22pt; margin: 0 0 0.6em; }
  h2 { font-size: 16pt; margin: 1.4em 0 0.5em; border-bottom: 1px solid #e4e6e8; padding-bottom: 0.2em; }
  h3 { font-size: 13pt; margin: 1.2em 0 0.4em; }
  h4, h5, h6 { font-size: 11.5pt; margin: 1em 0 0.3em; }
  p { margin: 0.5em 0; }
  a { color: #c96442; text-decoration: none; }
  code, pre, kbd {
    font-family: 'IBM Plex Mono', ui-monospace, 'Cascadia Code', 'Consolas', monospace;
    font-size: 9.5pt;
  }
  code { background: #f2f4f6; border-radius: 3px; padding: 0.1em 0.35em; }
  pre {
    background: #f6f8fa;
    border: 1px solid #e4e6e8;
    border-radius: 6px;
    padding: 0.7em 0.9em;
    overflow-x: hidden;
    white-space: pre-wrap;
    word-wrap: break-word;
    break-inside: avoid;
  }
  pre code { background: none; padding: 0; }
  table { border-collapse: collapse; margin: 0.8em 0; break-inside: avoid; }
  th, td { border: 1px solid #d7dadd; padding: 0.35em 0.7em; text-align: left; }
  th { background: #f2f4f6; }
  blockquote {
    margin: 0.8em 0;
    padding: 0.1em 1em;
    border-left: 3px solid #d7dadd;
    color: #57606a;
  }
  img { max-width: 100%; }
  hr { border: none; border-top: 1px solid #e4e6e8; margin: 1.5em 0; }
  mark { background: #fff3a3; border-radius: 2px; padding: 0 0.1em; }
  /* req-432: [text]{.red} -- the palette in print colours (the page is light). */
  .md-color-red { color: #cf222e; } .md-color-orange { color: #bc4c00; } .md-color-yellow { color: #9a6700; }
  .md-color-green { color: #1a7f37; } .md-color-blue { color: #0969da; } .md-color-purple { color: #8250df; } .md-color-muted { color: #57606a; }
  sub, sup { line-height: 0; }
  /* Callouts (GitHub alerts / Obsidian callouts), light palette. */
  .callout {
    border-left: 3px solid #d7dadd;
    border-radius: 6px;
    background: #f6f8fa;
    padding: 0.15em 0.9em;
    margin: 0.8em 0;
    break-inside: avoid;
  }
  .callout p { margin: 0.35em 0; }
  .callout-title { font-weight: 600; margin: 0.45em 0 0.1em; }
  .callout-icon { margin-right: 0.35em; }
  .callout-note .callout-title { color: #0969da; }
  .callout-note { border-left-color: #0969da; }
  .callout-tip .callout-title { color: #1a7f37; }
  .callout-tip { border-left-color: #1a7f37; }
  .callout-important .callout-title { color: #8250df; }
  .callout-important { border-left-color: #8250df; }
  .callout-warning .callout-title { color: #9a6700; }
  .callout-warning { border-left-color: #9a6700; }
  .callout-caution .callout-title { color: #cf222e; }
  .callout-caution { border-left-color: #cf222e; }
  /* Footnotes (markdown-it-footnote markup). */
  .footnotes-sep { margin: 2em 0 1em; }
  section.footnotes { font-size: 0.85em; color: #57606a; }
  section.footnotes ol { padding-left: 1.4em; }
  /* Math: typeset output (KaTeX) and the two fallback states. */
  .katex-display { margin: 0.8em 0; break-inside: avoid; }
  .drey-math-src {
    font-family: 'IBM Plex Mono', ui-monospace, 'Cascadia Code', 'Consolas', monospace;
    background: #f2f4f6;
    border-radius: 3px;
    padding: 0 0.2em;
    font-size: 0.9em;
  }
  .drey-math-error {
    font-family: 'IBM Plex Mono', ui-monospace, 'Cascadia Code', 'Consolas', monospace;
    color: #cf222e;
    font-size: 0.85em;
  }
  .mermaid-figure {
    margin: 1em 0;
    break-inside: avoid;
  }
  .mermaid-figure svg {
    max-width: 100%;
    height: auto;
  }
  .map-block { margin: 1em 0; break-inside: avoid; }
  .map-paper { position: relative; overflow: hidden; margin-bottom: 0.8em; background: #f2f4f6; }
  .map-paper img { position: absolute; width: 256px; height: 256px; max-width: none; }
  .map-paper .pdf-embed-note { display: none; } /* a part of the map that did not load: the places stand there all the same */
  .map-paper .map-number { position: absolute; transform: translate(-50%, -50%); outline: 2px solid #ffffff; }
  .map-credit { position: absolute; right: 0; bottom: 0; padding: 0 4px; background: #ffffff; color: #1f2328; font-size: 8.5pt; }
  .map-group { margin-bottom: 0.5em; }
  .map-wrong { color: #57606a; }
  .map-number {
    display: inline-block; box-sizing: border-box; min-width: 20px; height: 20px; padding: 0 4px; border-radius: 999px;
    color: #ffffff; font-size: 9pt; font-weight: 600; line-height: 20px; text-align: center;
  }
  /* The colours of the groups, as src/styles.css has them. */
  .map-colour-1 { background: #1f6fb2; } .map-colour-2 { background: #b0500c; } .map-colour-3 { background: #2a7a45; } .map-colour-4 { background: #8250c4; }
  .map-colour-5 { background: #bb372a; } .map-colour-6 { background: #0f7680; } .map-colour-7 { background: #b0327a; } .map-colour-8 { background: #6b6359; }
  .pdf-embed-note {
    display: block;
    margin: 1em 0;
    padding: 0.5em 0.9em;
    border: 1px solid #d7dadd;
    border-radius: 6px;
    color: #57606a;
    break-inside: avoid;
  }
`;
