export const UNTRUSTED_OPEN = '<untrusted';
export const UNTRUSTED_CLOSE = '</untrusted>';

/** The first `max` characters of a text, one fewer where the cut would go through a character of two halves. */
export function cutText(text: string, max: number): string {
  const head = text.slice(0, max);
  return head.length < text.length && /[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head;
}

/** The first `max` characters of a text that holds marked blocks (`untrusted-block.ts`): a block the cut goes through is closed, one whose opening tag it cuts is left out. */
export function cutWithBlocks(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const head = cutText(text, max);
  const open = head.lastIndexOf(UNTRUSTED_OPEN);
  if (open <= head.lastIndexOf(UNTRUSTED_CLOSE)) {
    return head;
  }
  return head.indexOf('\n', open) < 0 ? head.slice(0, open).trimEnd() : `${head.replace(/<[^\s<>]*$/, '').trimEnd()}\n${UNTRUSTED_CLOSE}`;
}
