import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from './project-file';
import { BLENDER_RULES, blenderLayerText } from './prompt';

describe('the Blender layer of Pia’s turns', () => {
  it('req-664: tells her to do the work in the scene, whatever her identity says about the board', () => {
    expect(BLENDER_RULES).toContain('Here you do the work the owner asks for in the scene');
    // req-840: the patch for a stale copy of her identity is gone.
    expect(BLENDER_RULES).not.toContain('does not apply here');
    expect(blenderLayerText(DEFAULT_PROJECT)).toContain('Here you do the work the owner asks for in the scene');
  });

  it('says when the project file is closed to the connection, instead of leaving it out silently', () => {
    expect(blenderLayerText(DEFAULT_PROJECT, true)).toContain('.drey/blender.md is closed to this connection');
    expect(blenderLayerText(DEFAULT_PROJECT)).not.toContain('closed to this connection');
  });

  it('keeps the persistence rule of the project file', () => {
    expect(blenderLayerText({ ...DEFAULT_PROJECT, persist: 'live' })).toContain('This project allows live changes');
    expect(blenderLayerText({ ...DEFAULT_PROJECT, persist: 'scripts' })).toContain('Lasting changes go into the project scripts');
  });
});
