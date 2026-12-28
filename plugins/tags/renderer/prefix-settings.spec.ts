// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { mountPrefixCards, type PrefixCards } from './prefix-settings';

interface Harness {
  cards: PrefixCards;
  store: Map<string, unknown>;
  ready: Promise<void>;
  said: string[];
}

function mount(stored: Record<string, unknown>, isLocked = false): Harness {
  const store = new Map<string, unknown>(Object.entries(stored));
  let settle: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    settle = resolve;
  });
  let first = true;
  const said: string[] = [];
  const api = {
    i18n: { t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key) },
    settings: {
      get: async (key: string) => store.get(key),
      set: async (key: string, value: unknown) => {
        if (isLocked) {
          throw new Error('locked');
        }
        store.set(key, JSON.parse(JSON.stringify(value)));
      },
    },
    backend: { invoke: async () => ({}) },
    ui: {
      pickColor: () => {},
      showMessage: async (text: string) => void said.push(text),
      settings: {
        card: () => {
          const element = document.createElement('section');
          return { element, block: (node: HTMLElement) => element.appendChild(node) };
        },
      },
    },
  } as unknown as DreyPluginApi;
  const cards = mountPrefixCards(api, () => {
    if (first) {
      first = false;
      settle();
    }
  });
  document.body.append(cards.roles, cards.colors);
  return { cards, store, ready, said };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function setField(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('change'));
}

describe('mountPrefixCards (req-595)', () => {
  it('draws the three role rows with their defaults', async () => {
    const h = mount({});
    await h.ready;
    const prefixes = [...h.cards.roles.querySelectorAll<HTMLInputElement>('.tags-settings-prefix')].map((i) => i.value);
    expect(prefixes).toEqual(['m', 'p', 't']);
    expect(h.cards.roles.querySelector('.link-danger')).toBeNull();
    h.cards.dispose();
  });

  it('marks a stored free row that holds a role prefix, and the role wins in styles()', async () => {
    const h = mount({ prefixColors: [{ prefix: 'p', color: '#ff0000' }] });
    await h.ready;
    const field = h.cards.colors.querySelector<HTMLInputElement>('.tags-settings-prefix')!;
    expect(field.classList.contains('invalid')).toBe(true);
    expect(field.title).toContain('tags.settings.prefix_taken_by_role');
    h.cards.dispose();
  });

  it('refuses a free prefix a role holds and does not save it', async () => {
    const h = mount({ prefixColors: [{ prefix: 'proj', color: '#4f9a90' }] });
    await h.ready;
    const field = h.cards.colors.querySelector<HTMLInputElement>('.tags-settings-prefix')!;
    setField(field, 'm');
    await flush();
    expect(field.classList.contains('invalid')).toBe(true);
    expect(h.store.get('prefixColors')).toEqual([{ prefix: 'proj', color: '#4f9a90' }]);
    h.cards.dispose();
  });

  it('refuses a role prefix another role holds, and saves a valid rename', async () => {
    const h = mount({});
    await h.ready;
    const [meeting] = h.cards.roles.querySelectorAll<HTMLInputElement>('.tags-settings-prefix');
    setField(meeting, 'p');
    expect(meeting.classList.contains('invalid')).toBe(true);
    setField(meeting, 'mtg');
    await flush();
    const roles = h.store.get('prefixRoles') as Array<{ role: string; prefix: string }>;
    expect(roles.map((r) => r.prefix)).toEqual(['mtg', 'p', 't']);
    h.cards.dispose();
  });

  it('says so when the prefixes cannot be saved, and keeps what he entered', async () => {
    const h = mount({}, true);
    await h.ready;
    setField(h.cards.roles.querySelector<HTMLInputElement>('.tags-settings-prefix')!, 'meet');
    await flush();
    expect(h.said).toEqual(['tags.settings.not_saved']);
    expect(h.cards.roles.querySelector<HTMLInputElement>('.tags-settings-prefix')!.value).toBe('meet');
  });

  it('saves a description for a role and drops an empty one', async () => {
    const h = mount({});
    await h.ready;
    const [, person] = h.cards.roles.querySelectorAll<HTMLInputElement>('.tags-settings-desc-input');
    setField(person, '  Colleagues and customers ');
    await flush();
    let roles = h.store.get('prefixRoles') as Array<{ role: string; description?: string }>;
    expect(roles[1].description).toBe('Colleagues and customers');
    setField(h.cards.roles.querySelectorAll<HTMLInputElement>('.tags-settings-desc-input')[1], ' ');
    await flush();
    roles = h.store.get('prefixRoles') as Array<{ role: string; description?: string }>;
    expect(roles[1].description).toBeUndefined();
    h.cards.dispose();
  });
});
