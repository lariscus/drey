/**
 * The shares of the document area's columns in twelfths (req-746): a
 * proposal's twelfths that do not sum to 12 are clamped, not refused. Pure.
 *
 * Undefined when no column declares a share (equal shares, as declared), or when one declared share is not a
 * number over 0 (the validator's to refuse). Otherwise one whole share per column, each at least 1, summing to
 * 12: a column with none takes an even part of what the declared ones leave -- or the declared ones' mean, when
 * they leave nothing -- and the whole is scaled to 12 by the largest remainder.
 */
export function twelfths(widths: readonly unknown[]): number[] | undefined {
  if (widths.length === 0 || widths.length > 12 || widths.every((width) => width === undefined)) {
    return undefined;
  }
  const declared = widths.filter((width): width is number => typeof width === 'number' && Number.isFinite(width) && width > 0);
  if (declared.length !== widths.filter((width) => width !== undefined).length) {
    return undefined;
  }
  const sum = declared.reduce((total, width) => total + width, 0);
  const missing = widths.length - declared.length;
  const filler = missing === 0 ? 0 : sum < 12 ? (12 - sum) / missing : sum / declared.length;
  const raw = widths.map((width) => (typeof width === 'number' ? width : filler));
  const total = raw.reduce((all, width) => all + width, 0);
  const exact = raw.map((width) => (width * 12) / total);
  const shares = exact.map((share) => Math.max(1, Math.floor(share)));
  const byRemainder = exact.map((share, at) => ({ at, rest: share - Math.floor(share) })).sort((a, b) => b.rest - a.rest || a.at - b.at);
  let given = shares.reduce((all, share) => all + share, 0);
  for (let i = 0; given < 12; i = (i + 1) % byRemainder.length) {
    shares[byRemainder[i].at] += 1;
    given += 1;
  }
  for (let i = byRemainder.length - 1; given > 12; i = (i - 1 + byRemainder.length) % byRemainder.length) {
    const at = byRemainder[i].at;
    if (shares[at] > 1) {
      shares[at] -= 1;
      given -= 1;
    }
  }
  return shares;
}
