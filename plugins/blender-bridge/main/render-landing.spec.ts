import { describe, expect, it } from 'vitest';
import type { AccessWorkspace } from '../../../shared/vault-tools';
import { DEFAULT_PROJECT } from '../shared/project-file';
import type { BlenderService } from './blender-service';
import { ImageStore } from './image-store';
import type { ProjectContext, VaultFile } from './project-context';
import { renderAsks } from './render-landing';
import { ApprovalPolicy } from '../shared/approvals';
import { RENDER_DECLINED, ToolRunner, type ToolCaller } from './tool-runner';

const WORKSPACE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/diary': 'local' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] };
const caller = (bound: boolean): ToolCaller => ({ bound, mayReadPrivate: true, project: DEFAULT_PROJECT, readPrivate: () => undefined, current: () => true });
const file = (path: string): VaultFile => ({ vaultId: 'v1', path, absolute: `C:/vault/${path}` });

describe('renderAsks — ADR-0141 rule 3 for a render', () => {
  it('asks for a render landing outside Private, not for one landing in it', async () => {
    const deps = { workspaces: async () => [WORKSPACE] };
    await expect(renderAsks(deps, file('proofs/proof-1.png'))).resolves.toBe(true);
    await expect(renderAsks(deps, file('diary/proof-1.png'))).resolves.toBe(false);
  });

  it('judges where the render really lands, and asks when that or the lists cannot be told', async () => {
    const intoPrivate = { workspaces: async () => [WORKSPACE], landingOf: async () => 'diary/proof-1.png' };
    await expect(renderAsks(intoPrivate, file('proofs/proof-1.png'))).resolves.toBe(false);
    const outOfPrivate = { workspaces: async () => [WORKSPACE], landingOf: async () => 'proofs/proof-1.png' };
    await expect(renderAsks(outOfPrivate, file('diary/proof-1.png'))).resolves.toBe(true);
    const unknown = { workspaces: async () => [WORKSPACE], landingOf: () => Promise.reject(new Error('gone')) };
    await expect(renderAsks(unknown, file('diary/proof-1.png'))).resolves.toBe(true);
    await expect(renderAsks({ workspaces: () => Promise.reject(new Error('unreadable')) }, file('diary/proof-1.png'))).resolves.toBe(true);
  });
});

/** A runner whose Blender renders a byte and whose owner answers `allow`. */
function rig(asks: boolean, allow: boolean) {
  const rendered: string[] = [];
  const confirmed: string[] = [];
  const blender = { holdsPrivate: async () => false, render: async (args: { out: string }) => (rendered.push(args.out), Buffer.from([1])) } as unknown as BlenderService;
  const project = { project: DEFAULT_PROJECT, proofTarget: (prefix: string) => file(`proofs/${prefix}-1.png`) } as unknown as ProjectContext;
  const runner = new ToolRunner(blender, project, new ImageStore(), new ApprovalPolicy(), {
    ask: async () => 'deny',
    makeTicket: async () => false,
    announce: () => undefined,
    privateAsks: async () => asks,
    confirmCall: async () => null,
    confirmPrivate: async (target) => (confirmed.push(target.path), allow),
  });
  return { runner, rendered, confirmed };
}

describe('ToolRunner — a render of a bound conversation', () => {
  it('asks before the proof render is saved outside Private, and renders nothing when declined', async () => {
    const { runner, rendered, confirmed } = rig(true, false);
    await expect(runner.run('blender_render_proof', {}, caller(true))).resolves.toBe(RENDER_DECLINED);
    await expect(runner.run('blender_render_user_view', {}, caller(true))).resolves.toBe(RENDER_DECLINED);
    expect(confirmed).toEqual(['proofs/proof-1.png', 'proofs/view-1.png']);
    expect(rendered).toEqual([]);
  });

  it('renders after the owner allowed it; asks nothing unbound or when the landing is Private', async () => {
    const allowed = rig(true, true);
    await expect(allowed.runner.run('blender_render_proof', {}, caller(true))).resolves.toMatch(/^Rendered to proofs\/proof-1\.png/);
    expect(allowed.rendered).toHaveLength(1);
    const unbound = rig(true, false);
    await unbound.runner.run('blender_render_proof', {}, caller(false));
    expect(unbound.confirmed).toEqual([]);
    expect(unbound.rendered).toHaveLength(1);
    const inPrivate = rig(false, false);
    await inPrivate.runner.run('blender_render_proof', {}, caller(true));
    expect(inPrivate.confirmed).toEqual([]);
    expect(inPrivate.rendered).toHaveLength(1);
  });
});
