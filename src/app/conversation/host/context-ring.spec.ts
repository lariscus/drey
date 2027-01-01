// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationMessage, ConversationTurnManifest } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { mountContextRing } from './context-ring';

const api = { i18n, ui: { holdOverlay: () => () => undefined } } as unknown as ConversationPanelApi;
const manifest = (totalTokens: number, droppedTurns = 0): ConversationTurnManifest => ({ identityTokens: 1, standingTokens: 1, conversationTokens: 1, conversationTurns: 1, droppedTurns, turnTokens: 1, totalTokens, budgetTokens: 1_000, costUsd: null, toolsOffered: 0, toolsCalled: [] });
const answer = (id: string, known?: ConversationTurnManifest): ConversationMessage => ({ id, role: 'agent', text: id, ...(known === undefined ? {} : { usage: { input: 1, output: 1, manifest: known } }) });

afterEach(() => document.body.replaceChildren());

it('shows the last finished answer, says what was left out, and is gone with its card where nothing is known', async () => {
  let messages: readonly ConversationMessage[] = [];
  const ring = mountContextRing(api, { thread: () => ({ id: 'c', title: 'c', messages }) });
  document.body.append(ring.node);
  const at = (...now: readonly ConversationMessage[]): string | null => ((messages = now), ring.show(), ring.node.hidden ? null : ring.node.title);

  expect(at()).toBeNull();
  expect(at(answer('a', manifest(100)), answer('b', manifest(340)))).toBe('Context 34%');
  // While the next one is written, the last one still holds.
  expect(at(answer('b', manifest(340)), answer('live'))).toBe('Context 34%');
  ring.node.click();
  expect(document.querySelector('.usage-record')?.textContent).toContain('340 of 1,000 tokens');
  expect(document.querySelector('.usage-record')?.textContent).not.toContain('Tools');

  expect(at(answer('c', manifest(990, 2)))).toBe('Context 99% · 2 older messages left out');
  expect(at(answer('c', manifest(990, 2)), answer('d'))).toBeNull();
  await new Promise((done) => requestAnimationFrame(done));
  expect(document.querySelector('.usage-record')).toBeNull();
});
