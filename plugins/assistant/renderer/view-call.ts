/**
 * req-746: the renderer's half of the Assistant's `propose_view`. Main sends the call (`chat:view`: a label and
 * a layout); the host checks and clamps it (`api.ui.viewProposals.check`, SDK 1.125) and the verdict goes back
 * (`chat:viewResult`) for the model's answer and the turn's card. Nothing is made here: the card's *Keep* does.
 */
import type { DreyPluginApi, ViewProposalVerdict } from '../../../shared/plugin-api/renderer';

type ViewApi = Pick<DreyPluginApi, 'backend'> & { readonly ui: Pick<DreyPluginApi['ui'], 'viewProposals'> };

/** Checks one `chat:view` call and answers it, one without a proposal as well: the turn waits. A payload without an id is dropped. */
export async function answerViewCall(api: ViewApi, data: unknown): Promise<void> {
  const call = (data ?? {}) as { id?: unknown; proposal?: { label?: unknown; layout?: unknown } };
  const proposal = call.proposal ?? {};
  if (typeof call.id !== 'string') {
    return;
  }
  let verdict: ViewProposalVerdict;
  try {
    verdict = api.ui.viewProposals.check({ label: typeof proposal.label === 'string' ? proposal.label : '', layout: proposal.layout });
  } catch (error) {
    verdict = { ok: false, sentence: error instanceof Error ? error.message : String(error) };
  }
  await api.backend.invoke('chat:viewResult', { id: call.id, verdict });
}
