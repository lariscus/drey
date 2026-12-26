/**
 * The longest common subsequence of two token rows, as the steps from the one to the other: what the tracked changes
 * of a review (`shared/review/tracked-changes.ts`) and the comparison of a rewritten note (`shared/change-blocks/`)
 * both cut their words from. Pure; the caller bounds the size, the table takes `a.length * b.length` cells.
 */
export interface Token {
  readonly text: string;
  readonly at: number;
}

export type TokenOp =
  | { readonly kind: 'same'; readonly a: Token; readonly b: Token }
  | { readonly kind: 'del'; readonly a: Token }
  | { readonly kind: 'add'; readonly b: Token };

/** `weight` says how much keeping a token is worth (default 1): a word is worth more than the space beside it. */
export function tokenOps(a: readonly Token[], b: readonly Token[], weight: (token: Token) => number = () => 1): TokenOp[] {
  const n = a.length;
  const m = b.length;
  const kept: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    const worth = weight(a[i]!);
    for (let j = m - 1; j >= 0; j--) {
      kept[i]![j] = a[i]!.text === b[j]!.text ? kept[i + 1]![j + 1]! + worth : Math.max(kept[i + 1]![j]!, kept[i]![j + 1]!);
    }
  }
  const ops: TokenOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i]!.text === b[j]!.text) {
      ops.push({ kind: 'same', a: a[i++]!, b: b[j++]! });
    } else if (j < m && (i === n || kept[i]![j + 1]! >= kept[i + 1]![j]!)) {
      ops.push({ kind: 'add', b: b[j++]! });
    } else {
      ops.push({ kind: 'del', a: a[i++]! });
    }
  }
  return ops;
}
