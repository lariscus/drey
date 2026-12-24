/**
 * Names a text, so that a change made for one text is never written over another. Both sides of the bridge reckon it, and
 * the window has no synchronous digest of its own: two mixed 32-bit hashes (cyrb53's) and the length, over LF line ends.
 */
export function textId(text: string): string {
  const lf = text.replace(/\r\n/g, '\n');
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < lf.length; i++) {
    const code = lf.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [lf.length, a >>> 0, b >>> 0].map((part) => part.toString(36)).join('-');
}
