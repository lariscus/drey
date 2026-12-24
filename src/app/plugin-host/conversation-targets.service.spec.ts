import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { ConversationTarget, ConversationTargetProvider } from '../../../shared/plugin-api/renderer';
import { ConversationTargetsService } from './conversation-targets.service';

const target = (id: string): ConversationTarget => {
  const empty = { id: null, title: '', messages: [] };
  return {
    id,
    label: id,
    thread: () => Promise.resolve(empty),
    send: () => Promise.resolve(empty),
    act: () => Promise.resolve(empty),
    newThread: () => Promise.resolve(empty),
  };
};

function provider(initial: readonly ConversationTarget[]) {
  let targets = initial;
  const listeners = new Set<() => void>();
  const p: ConversationTargetProvider = {
    targets: () => targets,
    onChange: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return {
    p,
    set: (next: readonly ConversationTarget[]) => {
      targets = next;
      listeners.forEach((l) => l());
    },
    listeners,
  };
}

describe('ConversationTargetsService', () => {
  let svc: ConversationTargetsService;
  beforeEach(() => {
    svc = TestBed.inject(ConversationTargetsService);
  });

  it('lists the targets of every provider in registration order, the first id winning', () => {
    svc.register('a', provider([target('a.x'), target('a.y')]).p);
    svc.register('a', provider([target('a.y'), target('a.z')]).p);
    svc.register('b', provider([target('b.y')]).p);
    expect(svc.targets().map((t) => t.id)).toEqual(['a.x', 'a.y', 'a.z', 'b.y']);
    expect(svc.ownerOf('b.y')).toBe('b');
  });

  it("refuses and logs once a target outside its plugin's namespace: no plugin stands in for another's (review of req-943)", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    svc.register('tickets', provider([target('assistant.chat'), target('tickets.'), target('tickets.mission-control')]).p);
    expect(svc.targets().map((t) => t.id)).toEqual(['tickets.mission-control']);
    expect(svc.ownerOf('assistant.chat')).toBeNull();
    svc.targets();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('tells listeners when a provider changes or goes away', () => {
    const prov = provider([target('a.x')]);
    let heard = 0;
    svc.onTargetsChange(() => (heard += 1));
    const off = svc.register('a', prov.p);
    prov.set([target('a.x'), target('a.w')]);
    expect(svc.targets().map((t) => t.id)).toEqual(['a.x', 'a.w']);
    off();
    expect(svc.targets()).toEqual([]);
    expect(prov.listeners.size).toBe(0);
    expect(heard).toBe(3); // register, change, unregister
  });

  it('hands an owner’s select (SDK 1.67) to every listener, and keeps one nobody heard for the first listener only', () => {
    svc.select('early');
    const first: string[] = [];
    const second: string[] = [];
    const offFirst = svc.onSelect((id) => first.push(id));
    expect(first).toEqual(['early']);
    svc.onSelect((id) => second.push(id));
    expect(second).toEqual([]);
    svc.select('t.shape');
    expect(first).toEqual(['early', 't.shape']);
    expect(second).toEqual(['t.shape']);
    offFirst();
    svc.select('again');
    expect(first).toEqual(['early', 't.shape']);
    expect(second).toEqual(['t.shape', 'again']);
  });

  it('a failing select listener does not stop the others', () => {
    const heard: string[] = [];
    svc.onSelect(() => {
      throw new Error('boom');
    });
    svc.onSelect((id) => heard.push(id));
    svc.select('x');
    expect(heard).toEqual(['x']);
  });

  it('hands on the chat a select names, null for a new one, and keeps it for a host that comes later (SDK 1.174)', () => {
    const seen: unknown[][] = [];
    svc.select('a.x', undefined, 'chats/x.md');
    svc.onSelect((...args) => seen.push(args));
    svc.select('a.x', undefined, null);
    svc.select('a.x', 'T-1');
    expect(seen).toEqual([['a.x', undefined, 'chats/x.md'], ['a.x', undefined, null], ['a.x', 'T-1', undefined]]);
  });
});
