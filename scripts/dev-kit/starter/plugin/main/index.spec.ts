import { fakeMainContext } from '@drey/kernel/testing';
import { expect, it } from 'vitest';
import plugin from './index';

it('loads', async () => {
  await expect(Promise.resolve(plugin.activate(fakeMainContext({}).ctx))).resolves.toBeUndefined();
});
