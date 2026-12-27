import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';

/**
 * The proxy of an invented company on this computer, over plain sockets as a real one: it knows names nobody else
 * knows. `windows` lets a connection through that gave `legs` answers of a Windows login, `password` wants one typed.
 */
export type ProxyRule = 'open' | 'windows' | 'password' | 'refuses';

export interface CompanyProxy {
  readonly port: number;
  rule: ProxyRule;
  /** The first line of every request, with the kind of login it carried; never the login itself. */
  readonly asked: string[];
  close(): void;
}

const END = '\r\n\r\n';
const SAYS: Readonly<Record<'407' | '403', string>> = { 407: '407 Proxy Authentication Required', 403: '403 Forbidden' };

/** `names`: where the company's name server leads a host, whatever port is asked. */
export async function companyProxy(names: Readonly<Record<string, number>>, rule: ProxyRule = 'open', legs = 1): Promise<CompanyProxy> {
  const open = new Set<Socket>();
  const asked: string[] = [];
  const server: Server = createServer((client) => {
    open.add(client);
    client.on('close', () => open.delete(client)).on('error', () => client.destroy());
    let given = 0;
    let said = Buffer.alloc(0);
    const answer = (status: '407' | '403', heads: string): unknown => client.write(`HTTP/1.1 ${SAYS[status]}\r\n${heads}Content-Length: 6\r\n${END.slice(2)}closed`);
    const read = (data: Buffer): void => {
      said = Buffer.concat([said, data]);
      const end = said.indexOf(END);
      if (end < 0) {
        return;
      }
      const [first = '', ...heads] = said.toString('latin1', 0, end).split('\r\n');
      const rest = said.subarray(end + END.length);
      said = Buffer.alloc(0);
      const login = heads.map((head) => /^proxy-authorization: (\w+) /i.exec(head)?.[1]).find((kind) => kind !== undefined);
      asked.push(`${first.replace(/ HTTP.*/, '')}${login === undefined ? '' : ` (${login})`}`);
      given += login === undefined ? 0 : 1;
      if (made.rule === 'refuses') {
        answer('403', '');
      } else if (made.rule === 'password') {
        answer('407', 'Proxy-Authenticate: Basic realm="company"\r\n');
      } else if (made.rule === 'windows' && given < legs) {
        answer('407', `Proxy-Authenticate: NTLM${given === 0 ? '' : ' bmV4dA=='}\r\n`);
      } else {
        lead(first, heads, rest);
      }
    };
    const lead = (first: string, heads: readonly string[], rest: Buffer): void => {
      const [method = '', target = ''] = first.split(' ');
      const url = new URL(method === 'CONNECT' ? `https://${target}` : target);
      const port = names[url.hostname];
      if (port === undefined) {
        answer('403', '');
        return;
      }
      if (method === 'HEAD') {
        client.write(`HTTP/1.1 200 OK\r\nContent-Length: 9\r\n${END.slice(2)}`);
        return;
      }
      client.off('data', read);
      const site = connect(port, '127.0.0.1');
      open.add(site);
      site.on('error', () => client.destroy()).on('close', () => (open.delete(site), client.destroy()));
      client.on('close', () => site.destroy());
      if (method === 'CONNECT') {
        client.write(`HTTP/1.1 200 Connection established\r\n${END.slice(2)}`);
      } else {
        const kept = heads.filter((head) => !/^(proxy-|connection)/i.test(head));
        site.write([`${method} ${url.pathname}${url.search} HTTP/1.1`, ...kept, 'Connection: close', '', ''].join('\r\n'));
      }
      site.write(rest);
      site.pipe(client);
      client.pipe(site);
    };
    client.on('data', read);
  });
  const made: CompanyProxy = {
    port: 0,
    rule,
    asked,
    close: () => {
      server.close();
      open.forEach((socket) => socket.destroy());
    },
  };
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return Object.assign(made, { port: (server.address() as AddressInfo).port });
}
