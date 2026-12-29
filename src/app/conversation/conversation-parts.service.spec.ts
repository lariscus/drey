import { describe, expect, it, vi } from 'vitest';
import { ConversationPartsService } from './conversation-parts.service';

describe('ConversationPartsService', () => {
  it('keeps the strips by their place, and tells its listeners of every change', () => {
    const service = new ConversationPartsService();
    const heard = vi.fn();
    service.onChange(heard);
    const off = service.registerStrip(() => () => undefined);
    const besideSend = service.registerStrip(() => () => undefined, 'composer');
    expect([service.strips().length, service.strips('composer').length]).toEqual([1, 1]);
    besideSend();
    heard.mockClear();
    off();
    expect([service.strips().length, heard.mock.calls.length]).toEqual([0, 1]);
  });
});
