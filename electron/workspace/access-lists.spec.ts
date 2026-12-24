import { describe, expect, it } from 'vitest';
import type { PiaAccess, WorkspaceDefinition } from '../../packages/workspace/src/index';
import { piaAccessOf } from '../../packages/workspace/src/index';
import { withListsOf } from './access-lists';

const definition = (pia: PiaAccess): WorkspaceDefinition => ({ id: 'w', name: 'W', color: '', icon: '', purpose: '', folders: [], pia }) as unknown as WorkspaceDefinition;
const MAIN = { key: 'main', path: 'C:/w' };
const CODE = { key: 'code', path: 'C:/w/code' };

/** The shared lists after the ones of this device were put into them: what stands on a folder. */
function merged(shared: PiaAccess, mine: PiaAccess): (source: string, folder: string) => string {
  const pia = withListsOf(definition(shared), definition(mine), { from: [MAIN, { ...CODE, key: 'app' }], to: [MAIN, CODE] }).pia;
  return (source, folder) => piaAccessOf(pia, source, folder);
}

describe('the lists of this device put into a shared definition: the stricter side wins', () => {
  it.each(['local', 'none'] as const)('a default of %s here is opened by no shared Allow', (state) => {
    const at = merged({ default: 'open', sources: { code: 'open' }, folders: { 'main/docs': 'open', 'code/lib': 'open' } }, { default: state });
    expect([at('main', 'x'), at('main', 'docs'), at('code', ''), at('code', 'lib')]).toEqual([state, state, state, state]);
  });

  it('a closed folder here is opened by no shared Allow inside it', () => {
    const at = merged({ default: 'open', folders: { 'main/docs/public': 'open' } }, { default: 'ask', folders: { 'main/docs': 'local' } });
    expect([at('main', 'docs'), at('main', 'docs/public'), at('main', 'x')]).toEqual(['local', 'local', 'open']);
  });

  it('what both sides allow stays allowed, and a stricter shared rule stays', () => {
    const at = merged({ default: 'none', folders: { 'main/docs': 'open', 'main/keys': 'none' } }, { default: 'local', folders: { 'main/docs': 'open', 'main/keys': 'local' } });
    expect([at('main', 'docs'), at('main', 'keys'), at('main', 'x')]).toEqual(['open', 'none', 'none']);
  });
});
