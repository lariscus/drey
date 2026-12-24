/** Cuts the design tokens out of Drey's stylesheet: every `:root` rule, with its comments, and nothing that
 * draws. A rule that begins with `:root` and goes on to an element is a style and stays out. */

/** The text of `tokens.css`. Fails when a `:root` rule sets more than variables and the colour scheme. */
export function designTokens(css) {
  const text = css.replaceAll('\r\n', '\n');
  const bare = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => ' '.repeat(comment.length)); // same length: positions stay valid
  const rules = [...bare.matchAll(/^(:root(?:\[[^\]]*\]|:not\([^)]*\))*\s*)\{([^{}]*)\}/gm)];
  if (rules.length === 0) throw new Error('the stylesheet has no :root rule');
  for (const [, selector, body] of rules) {
    const other = body.split(';').map((line) => line.trim()).filter((line) => line !== '' && !/^(?:--[\w-]+|color-scheme)\s*:/.test(line));
    if (other.length > 0) throw new Error(`the :root rule "${selector.trim()}" also sets ${other[0]}`);
  }
  const head = '/* The design tokens of Drey, cut out of its stylesheet. Dark is :root, the other modes restate it. */\n';
  return head + rules.map((rule) => `\n${text.slice(rule.index, rule.index + rule[0].length)}\n`).join('');
}
