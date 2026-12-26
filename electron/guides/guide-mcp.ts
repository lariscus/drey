/**
 * The guides on Drey's MCP server (ADR-0175), for the programs connected to it: the same tool, with the list in its
 * description, since no prompt of theirs carries it. It is read fresh at every listing.
 */
import { GUIDE_READ_TOOL, guideLines, guideReadSpec } from '../../shared/guides';
import type { PluginMcpToolProvider } from '../../shared/plugin-api';
import type { GuideRegistry } from './guide-registry';

export function guideMcpTools(guides: Pick<GuideRegistry, 'list' | 'read'>, vaultIds: () => readonly string[]): PluginMcpToolProvider {
  return {
    tools: () => {
      const list = guides.list();
      if (list.length === 0) {
        return [];
      }
      const { name, description, parameters } = guideReadSpec(guideLines(list));
      return [{ name, description, inputSchema: { type: 'object' as const, properties: parameters.properties, required: ['id'] } }];
    },
    call: async (name, args) => {
      if (name !== GUIDE_READ_TOOL) {
        return { text: `Error: there is no tool "${name}" here.`, isError: true };
      }
      const text = await guides.read({ argsJson: JSON.stringify(args), vaultIds: vaultIds() });
      return { text, ...(text.startsWith('Error:') ? { isError: true } : {}) };
    },
  };
}
