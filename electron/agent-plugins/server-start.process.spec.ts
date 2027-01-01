import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { createMcpClientManager } from '../mcp-client';
import { atomicWriteFile } from '../safe-file';
import { AgentPlugins } from './agent-plugins';
import { AgreedStore } from './agreed-store';
import { BroughtSkills } from './brought-skills';
import { GithubSkills } from './github';
import { FakeGithub } from './github-client.fake';

const root = mkdtempSync(path.join(os.tmpdir(), 'drey-agent-server-'));
const PATH = process.env['PATH'];
afterEach(() => {
  process.env['PATH'] = PATH;
  rmSync(root, { recursive: true, force: true });
});

it('starts the server of the sample folder with its two folders, and ends it when it is taken out', async () => {
  process.env['PATH'] = `${path.dirname(process.execPath)}${path.delimiter}${PATH ?? ''}`;
  const clients = createMcpClientManager('1', () => undefined);
  const plugins: AgentPlugins = new AgentPlugins({
    store: new AgreedStore({ root, replace: atomicWriteFile }),
    github: new GithubSkills(new FakeGithub()),
    brought: new BroughtSkills(() => []),
    judge: async () => ({ closed: null, private: false }),
    changed: () => clients.sync(plugins.servers()),
    news: () => undefined,
    discard: async (folder) => rmSync(folder, { recursive: true }),
    log: () => undefined,
  });
  const folder = path.join(__dirname, 'fixture');
  const picked = await plugins.pick(folder);
  await plugins.agree(folder, picked.kind === 'look' ? picked.look.seen : '');
  const { id } = plugins.servers()[0]!;
  await clients.reconnect(id);
  expect(clients.status()).toMatchObject([{ id, state: 'ready', tools: ['when'] }]);
  expect(await clients.call(`mcp__${id}__when`, {})).toContain(`kept in ${path.join(realpathSync(root), 'data', 'tide-table-')}`);
  await plugins.remove('tide-table');
  expect(clients.status()).toEqual([]);
});
