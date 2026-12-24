import { describe, expect, it, vi } from 'vitest';
import { dictationApi } from './dictation-api';

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Drey';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Drey';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) Drey';

describe('dictationApi (req-876, SDK 1.152)', () => {
  it('is available on Windows only', () => {
    const bridge = { startDictation: vi.fn() };
    expect(dictationApi(WINDOWS, bridge).available).toBe(true);
    expect(dictationApi(MAC, bridge).available).toBe(false);
    expect(dictationApi(LINUX, bridge).available).toBe(false);
  });

  it('starts through the one IPC call', async () => {
    const bridge = { startDictation: vi.fn().mockResolvedValue({ ok: true }) };
    await expect(dictationApi(WINDOWS, bridge).start()).resolves.toEqual({ ok: true });
    expect(bridge.startDictation).toHaveBeenCalledTimes(1);
  });
});
