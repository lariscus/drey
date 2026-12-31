import { describe, expect, it } from 'vitest';
import { projectText } from './guide';
import { DEFAULT_PROJECT } from './project-file';

describe('what a look at the scene says of the project', () => {
  it('says when the project file is closed to the chat, instead of leaving it out silently', () => {
    expect(projectText(DEFAULT_PROJECT, true)).toContain('.drey/blender.md is closed to this chat');
    expect(projectText(DEFAULT_PROJECT)).not.toContain('closed to this chat');
  });

  it('keeps the persistence rule of the project file', () => {
    expect(projectText({ ...DEFAULT_PROJECT, persist: 'live' })).toContain('This project allows live changes');
    expect(projectText({ ...DEFAULT_PROJECT, persist: 'scripts' })).toContain('Lasting changes go into the project scripts');
  });
});
