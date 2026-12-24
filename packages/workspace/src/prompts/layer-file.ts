/**
 * One layer file of a prompt (req-842): plain Markdown the owner writes, with an optional frontmatter of
 * two keys — `mode: replace` (absent or anything else: the file adds to the default) and, for a
 * replacement, `drey-prompt-version: <n>`, the default's version it replaced. The body is the text.
 * Tolerant: a frontmatter that does not read leaves the whole file the body of an addition.
 */

import { frontmatterBlock } from '../../../../shared/frontmatter-end';
export interface LayerFile {
  readonly mode: 'add' | 'replace';
  /** The default's version a replacement names; 0 when none. */
  readonly replaced: number;
  /** The text, CRLF folded and trimmed; '' = the layer adds nothing. */
  readonly body: string;
}

function valueOf(head: string, key: string): string | null {
  for (const line of head.split('\n')) {
    const match = /^([\w-]+)\s*:\s*(.*?)\s*$/.exec(line);
    if (match !== null && match[1] === key) {
      return match[2]!.replace(/^["']|["']$/g, '');
    }
  }
  return null;
}

/** Pure: the file's mode, the version it replaced and its body. */
export function parseLayerFile(raw: string): LayerFile {
  const text = raw.replace(/\r\n/g, '\n').replace(/^﻿/, '');
  const block = frontmatterBlock(text);
  if (block === null) {
    return { mode: 'add', replaced: 0, body: text.trim() };
  }
  const head = block.yaml;
  const version = Number(valueOf(head, 'drey-prompt-version') ?? '0');
  return {
    mode: valueOf(head, 'mode') === 'replace' ? 'replace' : 'add',
    replaced: Number.isInteger(version) && version > 0 ? version : 0,
    body: text.slice(block.end).trim(),
  };
}
