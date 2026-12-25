/** Which pages speak of a component, the one that says most about it first. */
interface Named {
  readonly path: string;
  readonly text: string;
}

const SYNTAX = /[\\^$.*+?()[\]{}|/]/g;

/** How much a page says about a name. A heading and the row of a table that begins with it are about it; the rest mentions it. */
export function weightOf(text: string, name: string): number {
  const own = name.replace(SYNTAX, '\\$&');
  const code = `\`${own}(?:\\(\\))?\``;
  const weights: readonly (readonly [RegExp, number])[] = [
    [new RegExp(`^#{1,6}\\s.*${code}`, 'gmu'), 20],
    [new RegExp(`^\\|\\s*${code}`, 'gmu'), 8],
  ];
  const inCode = new RegExp(`(?<![\\p{L}\\p{N}_$])${own}(?![\\p{L}\\p{N}_$])`, 'u');
  // Each piece of code on its own: a pattern over all of it would go through a long line again for each name in it.
  const mentions = (text.match(/`[^`\n]+`/g) ?? []).filter((code) => inCode.test(code)).length;
  return weights.reduce((sum, [test, weight]) => sum + (text.match(test)?.length ?? 0) * weight, mentions);
}

/**
 * The pages that name one of the components of `about`. One that has more of `names`, such as both ends of a connection
 * and the member between them, comes first.
 */
export function pagesNaming<T extends Named>(pages: readonly T[], about: readonly string[], names: readonly string[]): readonly T[] {
  const scored = pages
    .filter(({ text }) => about.some((name) => weightOf(text, name) > 0))
    .map((page) => ({ page, weights: names.map((name) => weightOf(page.text, name)).filter((weight) => weight > 0) }));
  const sum = (weights: readonly number[]): number => weights.reduce((all, weight) => all + weight, 0);
  return scored.sort((a, b) => b.weights.length - a.weights.length || sum(b.weights) - sum(a.weights) || a.page.path.localeCompare(b.page.path)).map(({ page }) => page);
}
