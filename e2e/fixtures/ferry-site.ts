import * as http from 'node:http';

/**
 * An invented ferry company, served on this computer: its fares are put together by a script, so that a plain fetch
 * finds nothing, and it can ask first whether a person is there. `ferries.example` belongs to nobody (RFC 2606).
 */
const LOOK = `<meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#fbfaf6;color:#26323a;font:16px/25px Georgia,serif;padding:0 52px}header{display:flex;align-items:center;gap:28px;margin:0 -52px 30px;padding:15px 52px;background:#1f5566;color:#fff}
header b{font-size:19px}nav{display:flex;gap:22px;margin-left:auto;font-size:15px}h1{font-size:30px;line-height:38px;margin:0 0 12px}h2{font-size:21px;margin:28px 0 10px}p{margin:0 0 12px;max-width:640px}button{border:0;background:#1f5566;color:#fff;border-radius:4px;padding:8px 16px;font:15px Georgia,serif}
td,th{padding:4px 24px 4px 0;text-align:left}iframe{display:block;width:320px;height:70px;border:1px solid #7b8b94;border-radius:4px;margin:18px 0}</style><header><b>Norderwiek Ferries</b><nav><span>Timetable</span><span>Fares</span><span>Good to know</span></nav></header>`;
const FARES = `<h1>Fares</h1><p>Fares depend on the date and on the tide. All prices are for one way.</p><table><tr><th>Who</th><th>Low season</th><th>1 June to 15 September</th></tr><tr><td>Adult</td><td>€ 32.00</td><td>€ 38.00</td></tr><tr><td>Child, 4 to 14 years</td><td>€ 15.00</td><td>€ 18.00</td></tr><tr><td>Bicycle</td><td>€ 9.00</td><td>€ 9.00</td></tr></table>
<h2>Good to know</h2><p>Children under 4 travel free. Children from 4 to 14 pay the reduced fare.</p><p>Please be at the pier 30 minutes before departure. The crossing takes 55 minutes.</p><h2>Changing your ticket</h2><p>Tickets can be changed until the evening before departure.</p>`;
const CHECK = `<title>One moment, please</title>${LOOK}<h1>One moment, please</h1><p>Please confirm that you are a person. You then go on to the fares.</p><iframe title="Check" src="https://challenges.cloudflare.com/check"></iframe><button onclick="fetch('/confirmed').then(()=>location.reload())">I am a person</button>`;

export class FerrySite {
  /** Asks for the owner before it shows its fares. */
  asks = false;
  /** Holds back the last request of the page, so that it stays unfinished. */
  holds = false;
  /** What was asked of the site, with the cookie that came along. */
  readonly asked: string[] = [];
  private readonly held: http.ServerResponse[] = [];
  private readonly server = http.createServer((request, response) => this.answer(request, response));

  constructor(readonly port: number) {}

  get address(): string {
    return `http://ferries.example:${this.port}/fares`;
  }

  start(): Promise<void> {
    return new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  reset(): void {
    this.asks = false;
    this.letGo();
    this.asked.length = 0;
  }

  letGo(): void {
    this.holds = false;
    this.held.splice(0).forEach((response) => response.end('{}'));
  }

  private answer({ url = '', headers }: http.IncomingMessage, response: http.ServerResponse): void {
    this.asked.push(`${url} ${headers.cookie ?? ''}`.trim());
    const html = (text: string): unknown => response.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'visitor=assistant; Path=/' }).end(`<!doctype html><html lang="en">${text}</html>`);
    if (url === '/confirmed') {
      this.asks = false;
      response.end('{}');
    } else if (url === '/last') {
      if (this.holds) {
        this.held.push(response);
      } else {
        response.end('{}');
      }
    } else if (url === '/fares.js') {
      response.writeHead(200, { 'content-type': 'text/javascript' }).end(`document.querySelector('main').innerHTML=${JSON.stringify(FARES)};fetch('/last')`);
    } else {
      html(this.asks ? CHECK : `<title>Norderwiek Ferries</title>${LOOK}<main></main><script src="/fares.js"></script>`);
    }
  }
}
