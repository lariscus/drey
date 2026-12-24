import { describe, expect, it } from 'vitest';
import { frontmatterBlock, frontmatterEnd, frontmatterLineCount, inFrontmatterWhileTyping } from './frontmatter-end';

const body = (text: string): string => text.slice(frontmatterEnd(text));

describe('frontmatterEnd', () => {
  it('ends after the closing line, LF and CRLF alike, with or without a last line end', () => {
    expect(body('---\ntitle: a\n---\nBody\n')).toBe('Body\n');
    expect(body('---\r\ntitle: a\r\n---\r\nBody\r\n')).toBe('Body\r\n');
    expect(body('---\ntitle: a\n---')).toBe('');
    expect(frontmatterBlock('---\r\na: 1\r\nb: 2\r\n---\r\n')?.yaml).toBe('a: 1\r\nb: 2');
  });

  it('counts an empty block and does not run on to a rule in the body', () => {
    expect(body('---\n---\nKept\n\n---\nAlso kept\n')).toBe('Kept\n\n---\nAlso kept\n');
    expect(frontmatterBlock('---\n---\n')).toEqual({ yaml: '', end: 8 });
  });

  it('takes blanks after the closing line, none after the opening one', () => {
    expect(body('---\na: 1\n--- \t\nBody')).toBe('Body');
    expect(frontmatterEnd('--- \na: 1\n---\nBody')).toBe(0);
  });

  it('is nothing for a block closed by `...` or by a longer line, or never closed', () => {
    expect(frontmatterEnd('---\na: 1\n...\nBody')).toBe(0);
    expect(frontmatterEnd('---\na: 1\n----\nBody')).toBe(0);
    expect(frontmatterEnd('---\nBody')).toBe(0);
    expect(frontmatterEnd('Body\n---\na: 1\n---\n')).toBe(0);
  });

  it('does not skip a byte order mark', () => {
    expect(frontmatterEnd('﻿---\na: 1\n---\n')).toBe(0);
  });

  it('counts its lines', () => {
    expect(frontmatterLineCount('---\na: 1\n---\nBody')).toBe(3);
    expect(frontmatterLineCount('---\n---')).toBe(2);
    expect(frontmatterLineCount('Body')).toBe(0);
  });

  it('holds a position in it, and in a block that is still open', () => {
    const text = '---\na: 1\n---\nBody';
    expect(inFrontmatterWhileTyping(text, 5)).toBe(true);
    expect(inFrontmatterWhileTyping(text, frontmatterEnd(text))).toBe(false);
    expect(inFrontmatterWhileTyping('---\na: 1\n---', 12)).toBe(true);
    expect(inFrontmatterWhileTyping('---\na', 5)).toBe(true);
    expect(inFrontmatterWhileTyping('Body', 1)).toBe(false);
  });
});
