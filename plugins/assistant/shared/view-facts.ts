import type { ViewProposalFacts } from '../../../shared/plugin-api';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isSize = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** A dock's limits: a minimum, and a maximum where the window sets one. */
function rangeOf(value: unknown): { readonly min: number; readonly max?: number } | null {
  if (!isRecord(value) || !isSize(value['min']) || (value['max'] !== undefined && !isSize(value['max']))) {
    return null;
  }
  return { min: value['min'], ...(value['max'] === undefined ? {} : { max: value['max'] }) };
}

/**
 * req-746, D-267: what a proposed view may name, as the renderer sent it with the ask. Copied field by field, so only
 * what the tool's spec reads gets through; anything malformed is no facts, and the call goes without `propose_view`.
 */
export function parseViewFacts(value: unknown): ViewProposalFacts | undefined {
  if (!isRecord(value) || !Array.isArray(value['panels']) || !Array.isArray(value['kinds']) || !isSize(value['columns'])) {
    return undefined;
  }
  const panels = value['panels'].flatMap((panel) => (isRecord(panel) && isText(panel['id']) && typeof panel['title'] === 'string' ? [{ id: panel['id'], title: panel['title'] }] : []));
  const side = rangeOf(value['side']);
  const bottom = rangeOf(value['bottom']);
  const panelMin = isRecord(value['bottom']) ? value['bottom']['panelMin'] : undefined;
  if (panels.length !== value['panels'].length || !value['kinds'].every(isText) || side === null || bottom === null || !isSize(panelMin)) {
    return undefined;
  }
  return { panels, kinds: [...value['kinds']], side, bottom: { ...bottom, panelMin }, columns: value['columns'] };
}
