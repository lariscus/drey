// @vitest-environment jsdom
import * as autocomplete from '@codemirror/autocomplete';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ComposerContext, ConversationTarget } from '../../../../shared/plugin-api/renderer';
import { mount, settle, withResizeObserver } from './composer-fixtures';

/** The composer's `+`, `/` and model menus ask about the conversation on screen (req-880, req-881), from the Assistant's spec (req-940). */

withResizeObserver({ beforeAll, afterAll });
let destroy: () => void = () => undefined;
afterEach(() => {
  destroy();
  destroy = () => undefined;
  document.body.textContent = '';
});

const chat = { id: 'a.chat', label: 'Assistant', responder: 'assistant' } as unknown as ConversationTarget;
const onScreen = { responderId: 'assistant', conversation: { id: 's-1' } };

describe("the composer's menus and the conversation on screen", () => {
  it('the / menu asks the base for it', async () => {
    const asked: unknown[] = [];
    let heard: () => void = () => undefined;
    const first = new Promise<void>((resolve) => (heard = resolve));
    const slash = (query: string, context: ComposerContext): Promise<[]> => {
      asked.push({ query, context });
      heard();
      return Promise.resolve([]);
    };
    const c = mount(chat, { api: { conversations: { slash } } });
    destroy = () => c.composer.destroy();
    c.editor.dispatch({ changes: { from: 0, insert: '/fi' }, selection: { anchor: 3 } });
    autocomplete.startCompletion(c.editor);
    await first; // CodeMirror asks its sources after its own short delay
    expect(asked[0]).toEqual({ query: 'fi', context: onScreen });
  });

  it('the model menu is read for it, and for the next chat once he moves there', () => {
    const models: unknown[][] = [];
    const read = (...args: unknown[]): Promise<null> => (models.push(args), Promise.resolve(null));
    const c = mount(chat, { api: { conversations: { models: read } } });
    destroy = () => c.composer.destroy();
    expect(models.at(-1)).toEqual(['assistant', { id: 's-1' }]);
    c.open('s-2');
    c.composer.render();
    expect(models.at(-1)).toEqual(['assistant', { id: 's-2' }]);
  });
});
