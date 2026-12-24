import { describe, expect, it } from 'vitest';
import type { ConversationPanelApi } from '../panel-api';
import { sendBlocks, wholeParts } from './send-parts';

/**
 * Milestone 937, review round 4 (M3): the selection of a tab that was never saved carries the
 * window's mark, so main admits it as such and refuses any other selection whose vault it does not know.
 */
const api = { conversations: { gatherContext: async () => [] }, i18n: { t: (key: string) => key } } as unknown as Pick<ConversationPanelApi, 'conversations' | 'i18n'>;

describe('the never-saved mark of a selection (M3)', () => {
  it('rides a turn taken whole, and a send’s selection block', async () => {
    const options = { note: null, selection: { text: 'a passage', path: 'Untitled 1', unsaved: true as const } };
    expect(wholeParts(options).blocks?.[0]?.subject).toEqual({ path: 'Untitled 1', text: 'a passage', unsaved: true });
    const other = await sendBlocks(api, { text: 'q' } as never, [], options);
    expect(other[0]?.subject).toEqual({ path: 'Untitled 1', text: 'a passage', unsaved: true });
  });

  it('a selection of a vault file never carries it', async () => {
    const options = { note: null, selection: { text: 'a passage', path: 'open/a.md', vaultId: 'v1' } };
    expect(wholeParts(options).blocks?.[0]?.subject).toEqual({ path: 'open/a.md', text: 'a passage', vaultId: 'v1' });
    const other = await sendBlocks(api, { text: 'q' } as never, [], options);
    expect(other[0]?.subject).toEqual({ path: 'open/a.md', text: 'a passage', vaultId: 'v1' });
  });
});
