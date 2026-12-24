/**
 * The model price table: a
 * small, static list of USD-per-1M-token rates for the models this repo runs — the fallback when
 * a provider reports no cost of its own (OpenCode's coding plans and flat-rate sessions report
 * nothing or a meaningless 0, and the fleet's ledger must still be able to say what a run cost).
 *
 * It lives here since req-581 so that every turn manifest counts its cost from the one table: the
 * tickets engine's runs and Pia's turns (through `core/config/model-prices.ts`), and the
 * assistant's note turns.
 *
 * APPROXIMATE, EDITORIALLY MAINTAINED: the numbers are generous public
 * list rates (Anthropic's published Claude tiers, Z.ai's GLM tiers,
 * Moonshot's Kimi rate), not a live price feed. A provider-reported cost
 * always wins over this table — the table only fills the gap. An unknown
 * model stays null: a guessed 0 would be a fake measurement.
 */

/**
 * USD per 1M tokens: the input and the output side separately; a cache read and a cache write where
 * the provider prices them apart (D-210) — absent, they bill at the input rate (generous).
 */
export interface ModelPrice {
  readonly input: number;
  readonly output: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  /**
   * req-852: a dearer tier for a long prompt — above `promptTokens` in one request the tier's rates apply to
   * the whole request (Haiku 5.5). A turn's rounds are averaged: the table never sees a single request.
   */
  readonly above?: { readonly promptTokens: number; readonly price: Omit<ModelPrice, 'above'> };
}

/**
 * Bare model ids → rates. Keys are matched on the id AFTER the provider
 * prefix (`zai/glm-5.3` → `glm-5.3`), lowercase; a `-flash` tier carries
 * its own cheaper row.
 */
export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  // Anthropic's published list rates (approximate, editorially maintained).
  opus: { input: 15, output: 75 },
  sonnet: { input: 3, output: 15 },
  haiku: { input: 1, output: 5 },
  // D-210: the Claude 5 ids the Anthropic provider sends — Anthropic's first-party list rates as of
  // 2026-11-03 (cache reads as listed; a cache write at 1.25x the input rate, the 5-minute write).
  // Haiku 5.5's rate is its tier up to 100K prompt tokens, 0.50 / 2.50 beyond (req-852).
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, above: { promptTokens: 100_000, price: { input: 0.5, output: 2.5, cacheWrite: 0.625 } } },
  // Z.ai GLM tiers (approximate, editorially maintained — the flagship's
  // rate estimated generously above the GLM-4.6 list price).
  'glm-5.3': { input: 1, output: 3 },
  'glm-5.3-flash': { input: 0.2, output: 0.8 },
  'glm-5.2': { input: 0.6, output: 2.2 },
  // Moonshot's Kimi K2 list rate (approximate, editorially maintained).
  'kimi-k2': { input: 0.6, output: 2.5 },
  // The Kimi Code CLI's aliases (E10-8) bill at the same editorial rate; the
  // highspeed tiers cost twice the usage, not twice the tokens — not modelled.
  k3: { input: 0.6, output: 2.5 },
  'k3-256k': { input: 0.6, output: 2.5 },
  'k3.1-pro': { input: 0.6, output: 2.5 },
  'k3.1-pro-highspeed': { input: 0.6, output: 2.5 },
  'kimi-for-coding': { input: 0.6, output: 2.5 },
  'kimi-for-coding-highspeed': { input: 0.6, output: 2.5 },
  'glm-5.3-highspeed': { input: 1, output: 3 },
};

/** The table key for a wire model string: the part after the last `/`, lowercase. */
export function priceKeyOf(model: string | null | undefined): string | null {
  const bare = (model ?? '').trim().toLowerCase();
  if (bare === '') {
    return null;
  }
  const slashAt = bare.lastIndexOf('/');
  return (slashAt === -1 ? bare : bare.slice(slashAt + 1)) || null;
}

/** The ledger's four-digit dollar rounding — one house convention everywhere. */
function round4(usd: number): number {
  return Math.round(usd * 10_000) / 10_000;
}

/** One turn's tokens as the provider counted them: the uncached input, the cache's reads and writes, the output. */
export interface TurnTokens {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  /** req-852: how many requests the turn took — a long-prompt tier is judged on the average request; absent = one. */
  readonly rounds?: number;
}

/**
 * D-210: a turn's estimated cost in dollars, the cache's reads and writes at their own rates where the
 * table has them; null when the model has no price or nothing was counted (never a 0 fake).
 */
export function turnCostOf(model: string | null | undefined, tokens: TurnTokens): number | null {
  if (tokens.input + tokens.cacheRead + tokens.cacheWrite <= 0 && tokens.output <= 0) {
    return null;
  }
  const listed = MODEL_PRICES[priceKeyOf(model) ?? ''];
  if (listed === undefined) {
    return null;
  }
  const perRequest = (tokens.input + tokens.cacheRead + tokens.cacheWrite) / Math.max(1, tokens.rounds ?? 1);
  const price = listed.above !== undefined && perRequest > listed.above.promptTokens ? listed.above.price : listed;
  const usd =
    tokens.input * price.input +
    tokens.cacheRead * (price.cacheRead ?? price.input) +
    tokens.cacheWrite * (price.cacheWrite ?? price.input) +
    tokens.output * price.output;
  return round4(usd / 1_000_000);
}
