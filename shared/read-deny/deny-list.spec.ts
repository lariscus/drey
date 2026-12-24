import { describe, expect, it } from 'vitest';
import { deniedPath, relativeWithin, resolvedRefusal } from './index';

describe('the read deny list (req-540)', () => {
  it.each([
    '.env',
    'app/.env.local',
    'config/prod.env',
    'certs/server.pem',
    'keys/signing.key',
    'id_rsa',
    'home/id_ed25519.pub',
    'credentials.json',
    '.secrets',
    'auth/token.json',
    '.npmrc',
    '.pypirc',
    '.git-credentials',
    '.ssh/config',
    'notes/.aws/config',
    '.git/HEAD',
  ])('refuses the secret %s', (path) => {
    expect(deniedPath(path)?.reason).toBe('secret');
  });

  it.each(['images/shot.png', 'docs/spec.pdf', 'build/app.exe', 'data.sqlite'])('refuses the binary %s', (path) => {
    expect(deniedPath(path)?.reason).toBe('binary');
  });

  it.each(['notes/env.md', 'notes/keys and locks.md', 'daily/2026-11-25.md', 'id_card.md', 'src/token-bucket.ts', 'README.md'])('lets %s through', (path) => {
    expect(deniedPath(path)).toBeNull();
  });

  it('takes backslashes and a leading ./ as the same path', () => {
    expect(deniedPath('.\\config\\.env')?.reason).toBe('secret');
  });

  it('refuses a link that leaves its root, or points at a denied file', () => {
    expect(resolvedRefusal('notes/escape.md', null)?.reason).toBe('outside');
    expect(resolvedRefusal('notes/harmless.md', '.ssh/id_rsa')?.message).toContain('links to .ssh/id_rsa');
    expect(resolvedRefusal('notes/real.md', 'notes/real.md')).toBeNull();
    expect(resolvedRefusal('.env', '.env')?.reason).toBe('secret');
  });
});

describe('relativeWithin', () => {
  it('gives the path inside the root, or null outside it', () => {
    expect(relativeWithin('C:/Vault', 'c:/vault/notes/a.md')).toBe('notes/a.md');
    expect(relativeWithin('/home/me/vault', '/home/me/vault2/x.md')).toBeNull();
    expect(relativeWithin('/home/me/vault/', '/home/me/vault')).toBe('');
    expect(relativeWithin('/home/me/vault', '/etc/passwd')).toBeNull();
  });
});
