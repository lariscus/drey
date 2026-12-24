import { describe, expect, it } from 'vitest';
import { clipboardWrite, markedLink } from './osc';

describe('a link a program marks itself', () => {
  it.each(['file:///C:/Windows/System32/calc.exe', 'ms-msdt:/id', 'javascript:alert(1)', 'vscode://file/x', 'C:\\tools\\run.exe', 'example.com', ''])('%s leads nowhere', (uri) => {
    expect(markedLink(uri)).toBeNull();
  });

  it('names the host it really leads to', () => {
    expect(markedLink('https://drey.example@evil.example/login')).toEqual({ href: 'https://drey.example@evil.example/login', host: 'evil.example' });
    expect(markedLink('https://\u0430pple.example/')?.host).toMatch(/^xn--/);
  });
});

describe('a program at the clipboard', () => {
  const base64 = (text: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

  it('may write a text', () => {
    expect(clipboardWrite(`c;${base64('Grüße')}`)).toBe('Grüße');
    expect(clipboardWrite(`;${base64('x')}`)).toBe('x');
  });

  it.each(['c;?', ';?', 'c;', 'c;%%%', 'c;/w==', 'p;eA==', 'c'])('gets nothing for %s', (data) => {
    expect(clipboardWrite(data)).toBeNull();
  });

  it('gets nothing for more than 1 MB', () => {
    expect(clipboardWrite(`c;${btoa('x'.repeat(1024 * 1024))}`)).toHaveLength(1024 * 1024);
    expect(clipboardWrite(`c;${btoa('x'.repeat(1024 * 1024 + 3))}`)).toBeNull();
  });
});
