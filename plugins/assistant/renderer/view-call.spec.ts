import { describe, expect, it, vi } from 'vitest';
import type { ViewProposalVerdict } from '../../../shared/plugin-api/renderer';
import { answerViewCall } from './view-call';

type Api = Parameters<typeof answerViewCall>[0];

function setup(check: () => ViewProposalVerdict) {
  const invoke = vi.fn(async () => undefined);
  const api = { backend: { invoke }, ui: { viewProposals: { check: vi.fn(check) } } } as unknown as Api;
  return { api, invoke };
}

describe('answerViewCall (req-746)', () => {
  it('has the host check the proposal and sends its verdict back', async () => {
    const verdict: ViewProposalVerdict = { ok: true, label: 'R', layout: {}, plan: { columns: [] } };
    const { api, invoke } = setup(() => verdict);
    await answerViewCall(api, { id: 'view-1', proposal: { label: 'R', layout: {} } });
    expect(api.ui.viewProposals.check).toHaveBeenCalledWith({ label: 'R', layout: {} });
    expect(invoke).toHaveBeenCalledWith('chat:viewResult', { id: 'view-1', verdict });
  });

  it('sends a check that throws back as its sentence', async () => {
    const { api, invoke } = setup(() => {
      throw new Error('broken');
    });
    await answerViewCall(api, { id: 'v', proposal: { label: 'R', layout: {} } });
    expect(invoke).toHaveBeenCalledWith('chat:viewResult', { id: 'v', verdict: { ok: false, sentence: 'broken' } });
  });

  it('answers a call without a proposal: the turn waits for it', async () => {
    const { api, invoke } = setup(() => ({ ok: false, sentence: 'The view needs a name.' }));
    await answerViewCall(api, { id: 'v' });
    expect(invoke).toHaveBeenCalledWith('chat:viewResult', { id: 'v', verdict: { ok: false, sentence: 'The view needs a name.' } });
  });

  it('drops a payload that is no call', async () => {
    const { api, invoke } = setup(() => ({ ok: false, sentence: 'x' }));
    await answerViewCall(api, { proposal: {} });
    await answerViewCall(api, null);
    expect(invoke).not.toHaveBeenCalled();
  });
});
