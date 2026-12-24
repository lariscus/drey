import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { createVaultMcpServer } from './server';
import type { VaultTools } from './vault-tools';

describe('the introduction of the MCP server', () => {
  it('comes with the answer to initialize, and is short', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createVaultMcpServer({ list: () => [] } as unknown as VaultTools, '9.9.9').connect(serverSide);
    const client = new Client({ name: 'spec', version: '1' }, { capabilities: {} });
    await client.connect(clientSide);

    const instructions = client.getInstructions() ?? '';
    expect(instructions).toContain('inline #tags');
    expect(instructions.length).toBeLessThan(1500);
  });
});
