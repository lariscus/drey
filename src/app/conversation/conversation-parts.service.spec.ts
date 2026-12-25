import { describe, expect, it, vi } from 'vitest';
import type { ConversationComposer, ConversationTarget } from '../../../shared/plugin-api/renderer';
import { ConversationPartsService } from './conversation-parts.service';

/** req-945 B2 (SDK 1.174): a guest's composer parts reach only a conversation that takes them and keeps none itself. */
const target = (more: Partial<ConversationTarget>): ConversationTarget => ({ id: 't.x', label: 'X', ...more }) as ConversationTarget;
const parts = (): ConversationComposer => ({}) as ConversationComposer;

describe('ConversationPartsService', () => {
  it("answers a conversation's own parts, a guest's only where it consents, else none", () => {
    const service = new ConversationPartsService();
    const own = parts();
    const guest = parts();
    const asked: string[] = [];
    const off = service.registerParts((one) => (asked.push(one.id), guest));
    expect(service.partsOf(target({ composer: own, guestParts: true }))).toBe(own);
    expect(service.partsOf(target({}))).toBeNull();
    expect(asked).toEqual([]);
    expect(service.partsOf(target({ guestParts: true }))).toBe(guest);
    off();
    expect(service.partsOf(target({ guestParts: true }))).toBeNull();
  });

  it('passes over a provider that throws, and tells its listeners of every change', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const service = new ConversationPartsService();
    const heard = vi.fn();
    service.onChange(heard);
    const guest = parts();
    service.registerParts(() => {
      throw new Error('boom');
    });
    service.registerParts(() => guest);
    const off = service.registerStrip(() => () => undefined);
    expect([service.partsOf(target({ guestParts: true })) === guest, service.strips().length]).toEqual([true, 1]);
    const besideSend = service.registerStrip(() => () => undefined, 'composer');
    expect([service.strips().length, service.strips('composer').length]).toEqual([1, 1]);
    besideSend();
    heard.mockClear();
    off();
    expect([service.strips().length, heard.mock.calls.length, warn.mock.calls.length]).toEqual([0, 1, 1]);
    warn.mockRestore();
  });
});
