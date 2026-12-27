import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpWriteRequest } from '../../../shared/ipc-api';
import { ConfirmationService } from '../llm';
import { McpBridgeService } from './mcp-bridge.service';

type ConfirmationRequest = Parameters<ConfirmationService['request']>[0];

/**
 * ADR-0141 rule 3: a change a conversation that read Private asks for carries the small Private tag beside the
 * confirm's title (a catalog key); any other change shows none.
 */
describe('McpBridgeService — the reason of a rule-3 confirm', () => {
  let shown: ConfirmationRequest[];
  let push: ((request: McpWriteRequest) => void) | undefined;
  const resolved: Array<[number, boolean]> = [];

  beforeEach(() => {
    shown = [];
    push = undefined;
    resolved.length = 0;
    (window as unknown as { dreyApi: unknown }).dreyApi = {
      onMcpWriteRequest: (listener: (request: McpWriteRequest) => void) => (push = listener),
      resolveMcpWrite: async (id: number, approved: boolean) => void resolved.push([id, approved]),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: ConfirmationService, useValue: { request: async (request: ConfirmationRequest) => (shown.push(request), true) } }],
    });
    TestBed.inject(McpBridgeService).start();
  });

  afterEach(() => {
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
    vi.restoreAllMocks();
  });

  const request = (over: Partial<McpWriteRequest> = {}): McpWriteRequest => ({ id: 1, path: 'open/a.md', before: 'a', after: 'b', mode: 'overwrite', origin: 'assistant', ...over });

  it('tags the confirm Private when the conversation read Private', async () => {
    push?.(request({ reason: 'private-read' }));
    await vi.waitFor(() => expect(resolved).toEqual([[1, true]]));
    expect(shown[0]?.tag).toBe('Private');
  });

  it('says Create for a new file and names its vault (SDK 1.191)', async () => {
    push?.(request({ before: '', mode: 'create', vaultId: 'v1', vaultName: 'Notes' }));
    await vi.waitFor(() => expect(resolved).toEqual([[1, true]]));
    expect(shown[0]?.summary).toBe('Create open/a.md in folder Notes');
  });

  it('says that a reply goes into the comments of a note, not that it overwrites the note (SDK 1.201)', async () => {
    push?.(request({ path: 'notes/plan.md', before: '', after: 'One sentence.', mode: 'reply', vaultId: 'v1', vaultName: 'Notes', reason: 'private-read' }));
    await vi.waitFor(() => expect(resolved).toEqual([[1, true]]));
    expect(shown[0]).toMatchObject({ title: 'Reply to a comment', summary: 'Add this reply to the comments of notes/plan.md in folder Notes', tag: 'Private' });
  });

  it('shows no tag for any other change', async () => {
    push?.(request());
    await vi.waitFor(() => expect(resolved).toEqual([[1, true]]));
    expect(shown[0]?.tag).toBeUndefined();
  });

  it('names the program that asks by its key, or says that it is a connected program', async () => {
    push?.(request({ origin: undefined, program: 'Claude Desktop\u202e' }));
    push?.(request({ id: 2, origin: undefined, program: null }));
    await vi.waitFor(() => expect(resolved).toHaveLength(2));
    expect(shown.map(({ title }) => title)).toEqual(['Apply a change from Claude Desktop\\u202e', 'Apply a change from a connected program']);
  });
});

/** A turn he stopped leaves no dialog behind. */
it('McpBridgeService takes the dialog away when main waits no longer', async () => {
  let push: ((request: McpWriteRequest) => void) | undefined;
  let withdraw: ((id: number) => void) | undefined;
  const shown: number[] = [];
  (window as unknown as { dreyApi: unknown }).dreyApi = {
    onMcpWriteRequest: (listener: typeof push) => (push = listener),
    onMcpWriteWithdrawn: (listener: typeof withdraw) => (withdraw = listener),
    resolveMcpWrite: async () => undefined,
    mcpWriteShown: async (id: number) => void shown.push(id),
  };
  TestBed.resetTestingModule();
  TestBed.inject(McpBridgeService).start();
  push?.({ id: 7, path: 'open/a.md', before: 'a', after: 'b', mode: 'overwrite', origin: 'assistant' });
  const confirm = TestBed.inject(ConfirmationService);
  expect(confirm.pending()).not.toBeNull();
  expect(shown).toEqual([7]);
  withdraw?.(7);
  expect(confirm.pending()).toBeNull();
  delete (window as unknown as { dreyApi?: unknown }).dreyApi;
});
