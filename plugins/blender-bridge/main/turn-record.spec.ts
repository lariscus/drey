import { describe, expect, it } from 'vitest';
import type { LlmChatResult, TurnManifest } from '../../../shared/llm';
import { DEFAULT_PROJECT } from '../shared/project-file';
import { ImageStore } from './image-store';
import { PiaTurnHost, type TurnPorts } from './pia-turn';

function rig(chat: TurnPorts['chat'], over: Partial<TurnPorts> = {}) {
  const kept: { vaultId: string; manifest: TurnManifest }[] = [];
  const images = new ImageStore();
  const ports: TurnPorts = {
    chat,
    cancel: () => undefined,
    scenePrivate: async () => false,
    capabilities: () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: true }),
    companion: () => null,
    project: async () => ({ project: DEFAULT_PROJECT, closed: false, private: false }),
    vaultId: () => 'v1',
    readsPrivate: () => false,
    contextWindow: () => Promise.resolve(32_000),
    runBlenderTool: async () => {
      images.put({ base64: 'AAAA', mediaType: 'image/png', source: 'viewport', at: new Date().toISOString(), path: null, private: false });
      return 'done';
    },
    changed: () => undefined,
    text: (key) => key,
    connection: () => ({ provider: 'anthropic', model: 'some-model', local: false }),
    offered: (options) => (options['tools'] as { name: string }[]).map(({ name }) => name),
    keep: async (vaultId, manifest) => void kept.push({ vaultId, manifest }),
    ...over,
  };
  return { host: new PiaTurnHost(ports, images), kept };
}

const usage = { inputTokens: 900, outputTokens: 40, rounds: 2 };

describe('the turn manifest of the Blender conversation', () => {
  it('is kept for an answered call: the layers, the tools, the usage, the model', async () => {
    const trace = [{ role: 'assistant', content: null, tool_calls: [{ id: '1', type: 'function', function: { name: 'blender_props', arguments: '{}' } }] }];
    const { host, kept } = rig(async () => ({ text: 'Done.', toolTrace: trace, usage }) as unknown as LlmChatResult);
    const { id } = await host.send('Which switches are there?');
    expect(kept).toHaveLength(1);
    const { vaultId, manifest } = kept[0]!;
    expect(vaultId).toBe('v1');
    expect(manifest).toMatchObject({ v: 1, conversation: id, provider: 'anthropic', model: 'some-model', local: false, contextWindow: 32_000, usage: { input: 900, output: 40, rounds: 2 } });
    expect(manifest.assembly.layers.map((layer) => layer.id)).toEqual(['identity', 'blender', 'message']);
    expect(manifest.tools.offered).toContain('blender_look');
    expect(manifest.tools.called).toEqual(['blender_props']);
  });

  it('is kept once more for the call that carries a picture', async () => {
    let calls = 0;
    const { host, kept } = rig(async (_messages, options) => {
      if (++calls === 1) {
        await (options['onToolCall'] as (name: string, args: string) => Promise<string>)('blender_look', '{}');
      }
      return { text: 'Dark.', usage } as LlmChatResult;
    });
    await host.send('Look.');
    expect(kept).toHaveLength(2);
  });

  it('is kept for a failed call too, and without a vault', async () => {
    const fails = async (): Promise<LlmChatResult> => Promise.reject(new Error('offline'));
    const failed = rig(fails);
    await failed.host.send('Look.');
    expect(failed.kept).toHaveLength(1);
    expect(failed.kept[0]!.manifest).toMatchObject({ usage: null, costUsd: null, tools: { called: [] } });
    const homeless = rig(fails, { vaultId: () => null });
    await homeless.host.send('Look.');
    expect(homeless.kept.map(({ vaultId }) => vaultId)).toEqual(['no-vault']);
  });
});
