import { expect, it } from 'vitest';
import { ConnectedParts } from './connected-parts';
import { ServiceConnection } from './service-connection';
import { fakePart } from './service.fake';

it('ends at a quit what the parts without work have beside it, never of one that could not say', async () => {
  const parts = new ConnectedParts(() => undefined);
  const ended: string[] = [];
  const add = (id: string, work: () => Promise<number>): unknown => parts.add({ part: fakePart(id, { work, endIdle: async () => void ended.push(id) }), connection: new ServiceConnection(), plugin: null });
  add('idle', async () => 0);
  add('broken', () => Promise.reject(new Error('gone')));
  expect(await parts.workAtQuit()).toMatchObject({ count: 0, sure: false });
  await parts.endIdle();
  expect(ended).toEqual(['idle']);
});

it('leaves a part that cannot be copied out of the service, with the reason: each start would replace a service without it', () => {
  const parts = new ConnectedParts(() => undefined);
  parts.add({ part: fakePart('notes'), connection: new ServiceConnection(), plugin: null });
  parts.notCopied('notes', 'the disk is full');
  expect(parts.ofService()).toEqual([]);
  expect(parts.leftOut()).toEqual([['notes', new Error('the disk is full')]]);
});
