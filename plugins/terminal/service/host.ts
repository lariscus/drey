import { searchProgramsOnPathOnly } from '../../../shared/node/program-search';
import { NodePtySpawner } from '../main/pty-host/node-pty-spawner';
import { HostServer } from '../main/service-host/host-server';
import { removeAddress } from '../main/service-host/host-starter';

/**
 * The program of the terminals that outlive Drey, started by the terminal's part of Drey Service. Where it listens and
 * the key come in one line on its input: a command line can be read by every program of the computer.
 */
searchProgramsOnPathOnly();

let order = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (text: string) => {
  order += text;
});
process.stdin.on('end', () => {
  const { address, key } = JSON.parse(order) as { readonly address: string; readonly key: string };
  const exit = (): void => {
    removeAddress(address);
    process.exit(0);
  };
  const server = new HostServer({ address, key, spawner: new NodePtySpawner(), exit });
  server.listen().catch(() => process.exit(1));
});
