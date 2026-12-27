import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChatAttachment, MainPluginContext } from '../../../shared/plugin-api';
import type { PiaAccessState } from '../../../packages/workspace/src/pia-access';
import strings from '../strings.en.json';
import { runOcr } from './index';

const IMAGE = 'scans/receipt.png';

interface Sent {
  readonly attachments: readonly ChatAttachment[];
}

interface FakeSetup {
  readonly state?: PiaAccessState;
  readonly provider?: string;
  readonly baseUrl?: string;
  readonly mayReadPrivate?: boolean;
  readonly workspaces?: () => Promise<unknown[]>;
  /** What the host makes of the file; absent = {@link DRAWN}. */
  readonly made?: () => Promise<readonly (ChatAttachment | null)[] | null>;
  /** The host's read point where the image really lies (SDK 1.189); absent = an older host. */
  readonly judgeRead?: (path: string, opts: { vaultId?: string; mayReadPrivate: boolean }) => Promise<{ closed: string | null; private: boolean }>;
}

/** The image as the host draws it anew: other bytes than the file's. */
const DRAWN: ChatAttachment = { kind: 'image', mediaType: 'image/jpeg', base64: 'ZHJhd24=' };

let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ocr-gate-'));
  await writeFile(join(dir, 'receipt.png'), Buffer.from([1, 2, 3]));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const t = (key: string, params?: Record<string, unknown>): string =>
  (strings as Record<string, string>)[key]!.replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ''));

function fakeCtx(setup: FakeSetup): { ctx: MainPluginContext; sent: Sent[] } {
  const sent: Sent[] = [];
  const workspaces = setup.state === undefined ? [] : [{ active: true, pia: { default: 'open', folders: { 'main/scans': setup.state } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }, { name: 'Other', kind: 'folder', vaultId: 'v2' }] }];
  const ctx = {
    llm: {
      enabled: () => true,
      capabilities: () => ({ imageAttachments: true }),
      picturesFor: setup.made ?? (() => Promise.resolve([DRAWN])),
      chat: (_messages: unknown, options: { attachments: readonly ChatAttachment[] }) => {
        sent.push({ attachments: options.attachments });
        return Promise.resolve({ text: 'Total 12.40' });
      },
    },
    appConfig: { get: () => ({ llm: { provider: setup.provider ?? 'anthropic', baseUrl: setup.baseUrl ?? 'https://api.anthropic.com', mayReadPrivate: setup.mayReadPrivate === true } }) },
    vault: {
      listWorkspaces: setup.workspaces ?? (() => Promise.resolve(workspaces)),
      listVaults: () => Promise.resolve([{ id: 'v1', name: 'Home', active: true }]),
      resolveAssetPath: () => join(dir, 'receipt.png'),
      ...(setup.judgeRead === undefined ? {} : { judgeRead: setup.judgeRead }),
    },
    i18n: { t },
    ipc: { emit: () => undefined },
  } as unknown as MainPluginContext;
  return { ctx, sent };
}

describe('OCR behind the access lists (milestone 896)', () => {
  it('an image in a Deny folder never reaches the provider', async () => {
    const { ctx, sent } = fakeCtx({ state: 'none', provider: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1' });
    await expect(runOcr(ctx, { imageVaultPath: IMAGE })).rejects.toThrow(/on Deny/);
    expect(sent).toEqual([]);
  });

  it('req-1007: an image in a Private folder reaches only a connection with the flag — never by its address', async () => {
    const loopback = fakeCtx({ state: 'local', provider: 'lmstudio', baseUrl: 'http://localhost:1234/v1' });
    await expect(runOcr(loopback.ctx, { imageVaultPath: IMAGE })).rejects.toThrow(/Private/);
    expect(loopback.sent).toEqual([]);
    const trusted = fakeCtx({ state: 'local', mayReadPrivate: true });
    expect(await runOcr(trusted.ctx, { imageVaultPath: IMAGE })).toEqual({ kind: 'ok', text: 'Total 12.40' });
    expect(trusted.sent).toHaveLength(1);
    const denied = fakeCtx({ state: 'none', mayReadPrivate: true });
    await expect(runOcr(denied.ctx, { imageVaultPath: IMAGE })).rejects.toThrow(/on Deny/);
    expect(denied.sent).toEqual([]);
  });

  it('sends nothing when Settings change the connection while the image is read', async () => {
    const { ctx, sent } = fakeCtx({ state: 'local', mayReadPrivate: true });
    const llm = ctx.appConfig.get().llm;
    const resolve = ctx.vault.resolveAssetPath;
    Object.assign(ctx.appConfig, { get: () => ({ llm }) });
    Object.assign(ctx.vault, {
      resolveAssetPath: (path: string) => {
        Object.assign(llm, { provider: 'openrouter', mayReadPrivate: false });
        return resolve(path);
      },
    });
    await expect(runOcr(ctx, { imageVaultPath: IMAGE })).rejects.toThrow(/connection changed/);
    expect(sent).toEqual([]);
  });

  it('sends the picture the host drew anew, never the file with its place and camera', async () => {
    const { ctx, sent } = fakeCtx({});
    await runOcr(ctx, { imageVaultPath: IMAGE });
    expect(sent).toEqual([{ attachments: [DRAWN] }]);
  });

  it('sends nothing to a model that sees no pictures, nor of a file that holds none', async () => {
    const blind = fakeCtx({ made: () => Promise.resolve(null) });
    await expect(runOcr(blind.ctx, { imageVaultPath: IMAGE })).rejects.toThrow(t('ocr.main.blind'));
    const broken = fakeCtx({ made: () => Promise.resolve([null]) });
    await expect(runOcr(broken.ctx, { imageVaultPath: IMAGE })).rejects.toThrow(t('ocr.main.no_picture', { path: IMAGE }));
    expect([...blind.sent, ...broken.sent]).toEqual([]);
  });

  it('a stop while the picture is drawn cancels the run, and a connection changed meanwhile gets nothing', async () => {
    const stopped = fakeCtx({ made: () => Promise.reject(new DOMException('stopped', 'AbortError')) });
    expect(await runOcr(stopped.ctx, { imageVaultPath: IMAGE })).toEqual({ kind: 'cancelled' });
    const moved = fakeCtx({ state: 'local', mayReadPrivate: true });
    const config = moved.ctx.appConfig.get();
    Object.assign(moved.ctx.appConfig, { get: () => config });
    Object.assign(moved.ctx.llm, { picturesFor: () => (Object.assign(config.llm, { mayReadPrivate: false }), Promise.resolve([DRAWN])) });
    await expect(runOcr(moved.ctx, { imageVaultPath: IMAGE })).rejects.toThrow(/connection changed/);
    expect([...stopped.sent, ...moved.sent]).toEqual([]);
  });

  it('asks for as much text as a chat answer may have, and says when that was not enough', async () => {
    const { ctx } = fakeCtx({});
    const limits: (number | undefined)[] = [];
    let limit: number | null = null;
    const config = ctx.appConfig.get();
    Object.assign(ctx.appConfig, { get: () => ({ ...config, llm: { ...config.llm, maxOutputTokens: limit } }) });
    Object.assign(ctx.llm, { chat: (_messages: unknown, options: { maxOutputTokens?: number }) => (limits.push(options.maxOutputTokens), Promise.resolve({ text: '```\nLine 1\nLi', truncated: true })) });
    expect(await runOcr(ctx, { imageVaultPath: IMAGE })).toEqual({ kind: 'ok', text: 'Line 1\nLi', cut: true });
    limit = 40_000;
    await runOcr(ctx, { imageVaultPath: IMAGE });
    expect(limits).toEqual([16_384, 40_000]);
  });

  it('an image on request runs: the owner started OCR on it himself', async () => {
    const { ctx, sent } = fakeCtx({ state: 'ask' });
    expect(await runOcr(ctx, { imageVaultPath: IMAGE })).toEqual({ kind: 'ok', text: 'Total 12.40' });
    expect(sent).toHaveLength(1);
  });

  it('runs outside a workspace as before (decision 7)', async () => {
    const { ctx, sent } = fakeCtx({});
    expect((await runOcr(ctx, { imageVaultPath: IMAGE })).kind).toBe('ok');
    expect(sent).toHaveLength(1);
  });

  it('refuses when the workspaces cannot be read', async () => {
    const { ctx, sent } = fakeCtx({ workspaces: () => Promise.reject(new Error('registry')) });
    await expect(runOcr(ctx, { imageVaultPath: IMAGE })).rejects.toThrow(/could not be read/);
    expect(sent).toEqual([]);
  });

  it('L2: judges the image where it really lies — a link from an open folder to a closed image never reaches the provider', async () => {
    const asked: unknown[] = [];
    const judgeRead = (path: string, opts: { vaultId?: string; mayReadPrivate: boolean }) => {
      asked.push({ path, ...opts });
      return Promise.resolve({ closed: 'Error: "private/" in "Home" is private.', private: false });
    };
    const { ctx, sent } = fakeCtx({ state: 'open', judgeRead });
    await expect(runOcr(ctx, { imageVaultPath: IMAGE })).rejects.toThrow(t('ocr.main.not_readable', { path: IMAGE }));
    expect(sent).toEqual([]);
    expect(asked).toEqual([{ path: IMAGE, vaultId: 'v1', mayReadPrivate: false }]);
  });

  it('L2: an image the read point lets through runs, with the connection’s flag asked for', async () => {
    const asked: boolean[] = [];
    const judgeRead = (_path: string, opts: { mayReadPrivate: boolean }) => (asked.push(opts.mayReadPrivate), Promise.resolve({ closed: null, private: true }));
    const { ctx, sent } = fakeCtx({ state: 'local', mayReadPrivate: true, judgeRead });
    expect((await runOcr(ctx, { imageVaultPath: IMAGE })).kind).toBe('ok');
    expect(sent).toHaveLength(1);
    expect(asked).toEqual([true]);
  });

  it('judges and reads the image in the vault the request names, not the same path of the active vault', async () => {
    const judged: unknown[] = [];
    const judgeRead = (path: string, opts: { vaultId?: string }) => (judged.push([opts.vaultId, path]), Promise.resolve({ closed: null, private: false }));
    // The active vault v1 closes the folder; the clicked image lies in v2, which is open.
    const { ctx, sent } = fakeCtx({ state: 'none', judgeRead });
    const read: unknown[] = [];
    Object.assign(ctx.vault, { resolveAssetPath: (path: string, opts?: { vaultId?: string }) => (read.push([opts?.vaultId, path]), join(dir, 'receipt.png')) });
    expect((await runOcr(ctx, { imageVaultPath: IMAGE, vaultId: 'v2' })).kind).toBe('ok');
    expect(sent).toHaveLength(1);
    expect(judged).toEqual([['v2', IMAGE]]);
    expect(read).toEqual([['v2', IMAGE]]);
  });

  it('a request without a vault is judged and read in the active vault', async () => {
    const { ctx } = fakeCtx({ state: 'open' });
    const read: unknown[] = [];
    Object.assign(ctx.vault, { resolveAssetPath: (_path: string, opts?: { vaultId?: string }) => (read.push(opts?.vaultId), join(dir, 'receipt.png')) });
    expect((await runOcr(ctx, { imageVaultPath: IMAGE })).kind).toBe('ok');
    expect(read).toEqual(['v1']);
  });
});
