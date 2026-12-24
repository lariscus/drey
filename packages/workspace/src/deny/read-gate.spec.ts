import { describe, expect, it } from 'vitest';
import { ReadGate } from '../index';

describe('the read gate (D-303): one decision for the repository tools and a paired device', () => {
  it('refuses the built-in folders and secrets, the binary files, and nothing else, with or without a workspace list', () => {
    for (const gate of [ReadGate.BUILT_IN, ReadGate.of(['*.sql']), ReadGate.of(['!.env', 42])]) {
      expect(gate.refusal('.git/config')?.kind).toBe('folder');
      expect(gate.refusal('node_modules/x/index.js')?.kind).toBe('folder');
      expect(gate.refusal('config/.env')?.kind).toBe('secret');
      expect(gate.refusal('certs/server.pem')?.kind).toBe('secret');
      expect(gate.refusal('docs/logo.png')?.kind).toBe('binary');
      expect(gate.refusal('src/app.ts')).toBeNull();
    }
    expect(ReadGate.of(['*.sql']).refusal('db/seed.sql')?.kind).toBe('workspace');
    expect(ReadGate.BUILT_IN.refusal('db/seed.sql')).toBeNull();
  });

  it('ignores case and either separator — a Windows spelling is the same file', () => {
    const gate = ReadGate.of(['private/']);
    for (const path of ['CONFIG\\.ENV', 'Config/.Env.Local', '.GIT\\HEAD', 'src\\Private\\notes.md', 'PRIVATE/x.ts', 'id_RSA']) {
      expect(gate.refusal(path), path).not.toBeNull();
    }
  });

  it('asks every path of a rename: either one on a list refuses it', () => {
    const gate = ReadGate.of(['private/']);
    expect(gate.allows('src/a.ts', 'src/b.ts')).toBe(true);
    expect(gate.allows('private/key.txt', 'public/key.txt')).toBe(false);
    expect(gate.allows('notes.txt', '.env')).toBe(false);
  });

  it('takes a path a reader sent only when it stays inside the repository', () => {
    for (const raw of ['', '  ', '/etc/passwd', '\\x', 'C:/x', 'c:\\x', '~/x', '../x', 'a/../../x', 'a\\..\\x', 'a\0b']) {
      const entry = ReadGate.BUILT_IN.entry(raw);
      expect(entry.ok, JSON.stringify(raw)).toBe(false);
      expect(entry.ok ? null : entry.refusal.kind, JSON.stringify(raw)).toBe('path');
    }
    expect(ReadGate.BUILT_IN.entry(' ./src\\app.ts ')).toEqual({ ok: true, path: 'src/app.ts' });
    expect(ReadGate.BUILT_IN.entry('src/./.env')).toMatchObject({ ok: false, refusal: { kind: 'secret' } });
  });

  it('keeps the reasons the repository tools have always given, naming no pattern', () => {
    expect(ReadGate.BUILT_IN.refusal('.env')?.reason).toBe('it may hold secrets or keys');
    expect(ReadGate.of(['*.sql']).refusal('a.sql')?.reason).toBe("it is on this workspace's deny list");
    expect(ReadGate.of(['*.sql']).refusal('a.sql')?.reason).not.toContain('sql');
  });
});

describe('one secret list (D-303): the union of the repository tools\' list and the read deny list', () => {
  it('refuses what either list refused', () => {
    for (const path of ['deploy/prod.env', '.pgpass', '.credentials', '.secrets', 'api-token.json', 'tokens.yaml', 'service-account-prod.json', 'notes/credentials.md', 'secrets.prod.json', '.env', '.env.example', '.envrc', '.env-local', '.env_prod', 'id_ed25519.pub', 'certs/a.crt', 'credential', 'aws-credentials.json']) {
      expect(ReadGate.BUILT_IN.refusal(path)?.kind, path).toBe('secret');
    }
  });

  it('keeps source code readable where the lists differed, and where both let it through', () => {
    for (const path of ['src/credentials.ts', 'lib/secret.py', 'app/secrets.js', 'tokens.ts', 'token.service.ts', 'styles/design-tokens.css', 'src/token-bucket.ts', 'notes/env.md', 'id_card.md']) {
      expect(ReadGate.BUILT_IN.refusal(path), path).toBeNull();
    }
  });

  it('refuses every document that opens in its own program, not the two that are plain text', () => {
    for (const path of ['a.docm', 'a.dotx', 'a.xlsb', 'a.odp', 'a.ppsx', 'a.vsdx', 'a.msg']) {
      expect(ReadGate.BUILT_IN.refusal(path)?.kind, path).toBe('binary');
    }
    expect(ReadGate.BUILT_IN.refusal('mail.eml')).toBeNull();
    expect(ReadGate.BUILT_IN.refusal('letter.rtf')).toBeNull();
  });

  it('refuses the binary files of both lists', () => {
    for (const path of ['a.png', 'b.avif', 'c.heic', 'd.dat', 'e.sqlite3', 'f.msg', 'g.glb', 'h.nupkg']) {
      expect(ReadGate.BUILT_IN.refusal(path)?.kind, path).toBe('binary');
    }
  });
});

describe('Windows spellings of the same file (D-303)', () => {
  it('strips trailing dots and spaces and a :stream suffix before matching', () => {
    for (const path of ['.env ', 'id_rsa.', '.env::$DATA', 'config/.ENV. . ', '.git./config', 'node_modules /x.js', 'keys/server.pem:Zone.Identifier']) {
      expect(ReadGate.BUILT_IN.refusal(path), JSON.stringify(path)).not.toBeNull();
    }
    expect(ReadGate.of(['private/']).refusal('Private. /plan.txt')?.kind).toBe('workspace');
    expect(ReadGate.BUILT_IN.refusal('src/app.ts.')).toBeNull();
  });
});

describe('several lists, and none that can be read (D-303)', () => {
  it('denies what any of several workspaces denies, each list whole', () => {
    const many = Array.from({ length: 100 }, (_, i) => `f${i}.txt`);
    const gate = ReadGate.ofAll([many, ['*.sql'], undefined]);
    expect(gate.refusal('f99.txt')?.kind).toBe('workspace');
    expect(gate.refusal('db/seed.sql')?.kind).toBe('workspace');
    expect(gate.refusal('README.md')).toBeNull();
  });

  it('refuses every path with its own reason when the lists could not be read', () => {
    expect(ReadGate.UNREAD.refusal('README.md')).toEqual({ kind: 'unread', reason: "the workspace's deny list could not be read" });
    expect(ReadGate.UNREAD.entry('../x')).toMatchObject({ ok: false, refusal: { kind: 'path' } });
  });
});
