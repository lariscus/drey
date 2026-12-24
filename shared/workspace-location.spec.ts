import { describe, expect, it } from 'vitest';
import { cloneFolderOf, isGitUrl, joinFolder, locationFor, repositoryNameOf, workspaceFolderName } from './workspace-location';

describe('workspace location', () => {
  it('turns a name into a folder name Windows accepts', () => {
    expect(workspaceFolderName('Lariscus')).toBe('Lariscus');
    expect(workspaceFolderName('a/b: c?')).toBe('a b c');
    expect(workspaceFolderName('  ...  ')).toBe('Workspace');
  });

  it('joins in the separator the parent uses', () => {
    expect(joinFolder('C:\\Users\\anna\\Drey', 'Lariscus')).toBe('C:\\Users\\anna\\Drey\\Lariscus');
    expect(joinFolder('C:\\Users\\anna\\Drey\\', 'Lariscus')).toBe('C:\\Users\\anna\\Drey\\Lariscus');
    expect(joinFolder('/home/me/Drey', 'Lariscus')).toBe('/home/me/Drey/Lariscus');
  });

  it('follows the name under a parent', () => {
    expect(locationFor('E:\\projects', 'Lariscus')).toBe('E:\\projects\\Lariscus');
  });

  it('clones into a subfolder named after the repository', () => {
    const url = 'https://dev.azure.com/org/project/_git/lariscus';
    expect(repositoryNameOf(url)).toBe('lariscus');
    expect(repositoryNameOf('git@github.com:org/lariscus-docs.git')).toBe('lariscus-docs');
    expect(cloneFolderOf('C:\\Users\\anna\\Drey\\Lariscus', repositoryNameOf(url))).toBe('C:\\Users\\anna\\Drey\\Lariscus\\lariscus');
  });

  it('knows the shapes git clones from', () => {
    for (const ok of [
      'https://dev.azure.com/org/project/_git/lariscus',
      'http://host/repo.git',
      'ssh://git@host/org/repo.git',
      'git@github.com:org/repo.git',
      'file:///E:/repos/x',
      'E:\\repos\\x',
      '\\\\nas\\git\\x',
    ]) {
      expect(isGitUrl(ok), ok).toBe(true);
    }
    for (const bad of ['', 'dev.azure.com lariscus', 'lariscus', 'https://', 'github.com/org/repo']) {
      expect(isGitUrl(bad), bad).toBe(false);
    }
  });

  it('takes a local path that starts at the root only off Windows', () => {
    expect(isGitUrl('/home/me/repos/x.git', true)).toBe(true);
    expect(isGitUrl('/home/me/repos/x.git')).toBe(false);
    expect(isGitUrl('//host/x', true)).toBe(false);
  });
});
