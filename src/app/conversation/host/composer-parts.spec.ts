import { describe, expect, it } from 'vitest';
import type { ConversationTarget } from '../../../../shared/plugin-api/renderer';
import { responderOnScreen } from './composer-parts';
import type { TargetController } from './targets';

describe('who answers on screen', () => {
  it('goes by its name, so that the model menu can say whose model it is', () => {
    const target = { id: 'assistant.chat', label: 'Pia', responder: 'assistant' } as ConversationTarget;
    const targets = { active: () => target, thread: () => ({ id: 'c1' }) } as unknown as TargetController;
    expect(responderOnScreen(targets)).toEqual({ id: 'assistant', name: 'Pia', conversation: { id: 'c1' } });
  });
});
