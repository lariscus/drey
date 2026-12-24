import { describe, expect, it } from 'vitest';
import { isLocalEndpoint } from './local-endpoint';

/** Whether a model call stays on this computer — cost and the manifest only since req-1007, and the flag's one-time seed. */
describe('isLocalEndpoint', () => {
  it('knows a local model only by a local preset on a loopback address', () => {
    expect(isLocalEndpoint('lmstudio', 'http://localhost:1234/v1', 'qwen3')).toBe(true);
    expect(isLocalEndpoint('openai-compat', 'http://127.0.0.1:8080/v1', null)).toBe(true);
    expect(isLocalEndpoint('openai-compat', 'http://gpu-box.lan:8080/v1', 'qwen3')).toBe(false);
    expect(isLocalEndpoint('anthropic', 'http://localhost:1234', 'qwen3')).toBe(false);
    // L-f (round 3): the loopback spellings a working local setup uses; a URL without a scheme stays hosted.
    for (const url of ['http://localhost.:1234/v1', 'http://[::ffff:127.0.0.1]:1234/v1', 'http://0.0.0.0:1234/v1', 'http://LOCALHOST:1234/v1']) {
      expect(isLocalEndpoint('openai-compat', url, 'qwen3')).toBe(true);
    }
    for (const url of ['localhost:1234/v1', '127.0.0.1:1234/v1', 'http://localhost.evil.com/v1', 'http://[::ffff:10.0.0.1]:1234/v1', 'ftp://127.0.0.1/v1']) {
      expect(isLocalEndpoint('openai-compat', url, 'qwen3')).toBe(false);
    }
    expect(isLocalEndpoint('claude-code', '', undefined)).toBe(false);
    expect(isLocalEndpoint('lmstudio', 'not a url', 'qwen3')).toBe(false);
  });

  it('H-b: a cloud model behind the local daemon is hosted, whatever the address', () => {
    expect(isLocalEndpoint('openai-compat', 'http://localhost:11434/v1', 'gpt-oss:120b-cloud')).toBe(false);
    expect(isLocalEndpoint('openai-compat', 'http://localhost:11434/v1', 'qwen3-coder:cloud')).toBe(false);
    expect(isLocalEndpoint('lmstudio', 'http://127.0.0.1:1234/v1', 'Some-Model-CLOUD')).toBe(false);
    expect(isLocalEndpoint('openai-compat', 'http://localhost:11434/v1', 'cloudy-7b')).toBe(true);
  });
});
