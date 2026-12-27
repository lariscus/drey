/**
 * Rich card bodies for the chat (SDK 1.11): a deliberately small
 * Markdown subset — paragraphs, `-`/`*` bullet lists, `1.` ordered lists,
 * `**bold**`, `*italic*`, `` `code` `` — composed with `[[wikilinks]]`
 * from the base-owned `api.links` grammar. Everything becomes DOM nodes
 * (never `innerHTML`): model output is untrusted text.
 *
 * Wikilinks render as buttons with a sync resolve probe for styling
 * (resolved = accent, unresolved = muted dotted) and editor click
 * semantics: `api.links.open` follows the target — or CREATES the note.
 * A same-file `[[#anchor]]` (no target) has nothing to navigate to from
 * a chat, so it stays plain text. An address on the web — a Markdown link
 * or a bare one — is a link of the same colour that opens the browser
 * (`links.openExternal`, req-808).
 */
import { visibleLine } from '../../../../shared/visible-text';
import type { DreyPluginApi, InlineSegment } from '../../../../shared/plugin-api/renderer';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

type PlainSpan = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'web'; readonly label: string; readonly url: string };

/**
 * An address on the web (req-808): `http` or `https`, no whitespace, and one level of balanced
 * parentheses — Wikipedia's `…/Foo_(bar)` — belongs to it. In a Markdown link `[title](address)` and
 * bare alike it is a link in the desk's link colour, as the wikilinks; a click opens it in the browser
 * (`links.openExternal`, SDK 1.138). A Markdown link to anything else stays the text the model wrote.
 */
const ADDRESS = String.raw`https?:\/\/[^\s<>"'\x60\]]+(?:\([^\s()]*\)[^\s<>"'\x60\]]*)*`;
const MARKDOWN_LINK = new RegExp(String.raw`\[([^\]\n]+)\]\((${ADDRESS})\)`, 'g');
const BARE_ADDRESS = new RegExp(String.raw`\b(${ADDRESS})`, 'g');

/** The address without the sentence's marks: a trailing `.,;:!?` and a closing parenthesis nobody opened. */
function addressOf(raw: string): string {
  let url = raw.replace(/[.,;:!?]+$/, '');
  while (url.endsWith(')') && (url.match(/\)/g) ?? []).length > (url.match(/\(/g) ?? []).length) {
    url = url.slice(0, -1).replace(/[.,;:!?]+$/, '');
  }
  return url;
}

/** One plain-text run cut into text and addresses: Markdown links first, bare addresses in what is left. */
export function parseWebLinks(text: string): PlainSpan[] {
  const cut: PlainSpan[] = [];
  let cursor = 0;
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    const index = match.index;
    if (index > cursor) {
      cut.push({ kind: 'text', text: text.slice(cursor, index) });
    }
    cut.push({ kind: 'web', label: match[1]!, url: match[2]! });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) {
    cut.push({ kind: 'text', text: text.slice(cursor) });
  }
  const spans: PlainSpan[] = [];
  /** A text span joins the text before it: the parser's caller sees one run, whatever was cut out of it. */
  const push = (span: PlainSpan): void => {
    const last = spans.at(-1);
    if (span.kind === 'text' && last?.kind === 'text') {
      spans[spans.length - 1] = { kind: 'text', text: last.text + span.text };
      return;
    }
    spans.push(span);
  };
  for (const span of cut) {
    if (span.kind === 'web') {
      push(span);
      continue;
    }
    let at = 0;
    for (const match of span.text.matchAll(BARE_ADDRESS)) {
      const raw = match[1]!;
      const url = addressOf(raw);
      if (match.index > at) {
        push({ kind: 'text', text: span.text.slice(at, match.index) });
      }
      push({ kind: 'web', label: url, url });
      // What the address shed — a comma, a closing parenthesis — is the sentence's again.
      if (raw.length > url.length) {
        push({ kind: 'text', text: raw.slice(url.length) });
      }
      at = match.index + match[0].length;
    }
    if (at < span.text.length) {
      push({ kind: 'text', text: span.text.slice(at) });
    }
  }
  return spans;
}

/**
 * Vault-path mentions (`daily/2026/09/x.md`, at least one slash so a bare
 * file name stays prose) become buttons when they resolve — deterministic
 * source links even when the model writes plain paths instead of
 * wikilinks. Unresolved names stay text (never minted from prose).
 */
const VAULT_PATH = /(?:^|[\s(])((?:[\p{L}\p{N}_.\-]+\/)+[\p{L}\p{N}_.\-]+\.md)(?=$|[\s).,;:!?])/gu;

/** What a vault path opens now, as text: '' for nothing. */
const placeOf = (resolved: { readonly vaultId: string; readonly path: string } | null): string =>
  resolved === null ? '' : `${resolved.vaultId}:${resolved.path}`;

/** One vault path: a button that opens the note, or its text while no vault has it. */
function pathNode(api: DreyPluginApi, path: string): HTMLElement {
  const resolved = api.links.resolve(path);
  if (resolved === null) {
    const text = el('span', undefined, path);
    text.dataset['vaultPath'] = path;
    text.dataset['opens'] = '';
    return text;
  }
  const button = el('button', 'chat-link', path);
  button.type = 'button';
  button.dataset['vaultPath'] = path;
  button.dataset['opens'] = placeOf(resolved);
  button.title = api.i18n.t('conversation.link.note', { path });
  button.addEventListener('click', () => {
    void api.documents.open(resolved.path, undefined, { vaultId: resolved.vaultId });
  });
  return button;
}

function pathLinkNodes(api: DreyPluginApi, text: string): Node[] {
  const nodes: Node[] = [];
  let cursor = 0;
  for (const match of text.matchAll(VAULT_PATH)) {
    const path = match[1];
    const start = match.index + match[0].length - path.length;
    if (start > cursor) {
      nodes.push(document.createTextNode(text.slice(cursor, start)));
    }
    nodes.push(pathNode(api, path));
    cursor = start + path.length;
  }
  if (cursor < text.length) {
    nodes.push(document.createTextNode(text.slice(cursor)));
  }
  return nodes;
}

/**
 * One address on the web as a link — the wikilinks' look; its address is the tooltip, a click the browser. Behind a label
 * that is not the address itself stands the address, drawn where the thread asks for it (conversation-host.css).
 */
function webLinkNodes(api: DreyPluginApi, link: { readonly label: string; readonly url: string }): Node[] {
  const button = el('button', 'chat-link chat-link-web');
  button.type = 'button';
  button.textContent = link.label;
  button.title = api.i18n.t('conversation.link.external', { url: link.url });
  button.addEventListener('click', () => {
    void api.links.openExternal(link.url);
  });
  if (link.label === link.url) {
    return [button];
  }
  const address = el('span', 'chat-link-address');
  address.dataset['address'] = visibleLine(link.url);
  return [button, address];
}

/** The nodes for one plain-text run: addresses on the web and vault paths as links, the rest as text. */
function plainNodes(api: DreyPluginApi, text: string): Node[] {
  const nodes: Node[] = [];
  for (const span of parseWebLinks(text)) {
    nodes.push(...(span.kind === 'web' ? webLinkNodes(api, span) : pathLinkNodes(api, span.text)));
  }
  return nodes;
}

/** Draws a wikilink as the click will take it: found, or muted while nothing has that name. */
function styleWikilink(api: DreyPluginApi, button: HTMLElement): void {
  const target = button.dataset['wikilink'] ?? '';
  const anchor = button.dataset['anchor'];
  const hint = api.links.hint(target);
  const title = anchor !== undefined && hint.title === `[[${target}]]` ? `[[${target}#${anchor}]]` : hint.title;
  if (button.classList.contains('unresolved') === hint.found) {
    button.classList.toggle('unresolved', !hint.found);
  }
  if (button.title !== title) {
    button.title = title;
  }
}

/** Looks up every link below `root` again: a note came or went since it was drawn. One that leads where it did is left alone. */
export function refreshLinks(api: DreyPluginApi, root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-wikilink]').forEach((button) => styleWikilink(api, button));
  root.querySelectorAll<HTMLElement>('[data-vault-path]').forEach((node) => {
    const path = node.dataset['vaultPath'] ?? '';
    if (node.dataset['opens'] !== placeOf(api.links.resolve(path))) {
      node.replaceWith(pathNode(api, path));
    }
  });
}

/** One `[[…]]` as a button — or plain text for a same-file anchor. */
function wikilinkNode(api: DreyPluginApi, segment: Extract<InlineSegment, { kind: 'wikilink' }>): Node {
  if (segment.target === '') {
    return document.createTextNode(segment.alias ?? `[[#${segment.anchor ?? ''}]]`);
  }
  const button = el('button', 'chat-link');
  button.type = 'button';
  button.textContent = segment.alias ?? segment.target;
  button.dataset['wikilink'] = segment.target;
  if (segment.anchor !== null) {
    button.dataset['anchor'] = segment.anchor;
  }
  styleWikilink(api, button);
  button.addEventListener('click', () => {
    void api.links.open(segment.target, segment.anchor);
  });
  return button;
}

/**
 * Plain text with its wikilinks, its addresses on the web (req-808) and its vault paths as links, no
 * other formatting: the inline hook the base chat transcript runs its text through (req-390) — code,
 * bold and italic are the transcript's own.
 */
export function linkNodes(api: DreyPluginApi, text: string): Node[] {
  const nodes: Node[] = [];
  for (const segment of api.links.parseInline(text)) {
    nodes.push(...(segment.kind === 'wikilink' ? [wikilinkNode(api, segment)] : plainNodes(api, segment.text)));
  }
  return nodes;
}
