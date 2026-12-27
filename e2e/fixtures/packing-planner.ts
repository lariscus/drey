import * as http from 'node:http';

/** An invented app of the owner's own on this computer: a packing list to try out. It keeps what it was sent. */
interface Item {
  readonly name: string;
  readonly count: number;
  packed: boolean;
}

const LOOK = `<meta charset="utf-8"><title>Packing planner</title><style>*{box-sizing:border-box}body{margin:0;background:#fbfaf6;color:#26323a;font:16px/25px Georgia,serif;padding:0 52px}header{display:flex;align-items:center;margin:0 -52px 30px;padding:15px 52px;background:#4a3d6e;color:#fff}header b{font-size:19px}nav{display:flex;gap:22px;margin-left:auto;font-size:15px}nav a{color:#fff;text-decoration:none}h1{font-size:30px;line-height:38px;margin:0 0 12px}
form.add{display:flex;gap:14px;align-items:end;margin:24px 0}form.add label{font-size:14px}form.add input,form.add select{display:block;height:38px;margin-top:4px;padding:0 12px;border:1px solid #7b8b94;border-radius:4px;font:15px Georgia,serif;background:#fff}form.add button{height:41px;border:0;background:#4a3d6e;color:#fff;border-radius:4px;padding:0 16px;font:15px Georgia,serif}ul{list-style:none;padding:0;margin:0;max-width:640px}li{display:flex;gap:10px;align-items:center;padding:10px 4px;border-bottom:1px solid #d5d8d6}li b{margin-left:auto;font-weight:400}li form{margin:0 14px 0 38px}li button{border:0;background:none;color:#4a3d6e;text-decoration:underline;font:15px Georgia,serif}input[type=checkbox]{width:20px;height:20px;accent-color:#4a3d6e}</style>
<header><b>Packing planner</b><nav><a href="/lists/island-trip">Lists</a><a href="/people">People</a><a href="/moved">Settings</a></nav></header>`;

export class PackingPlanner {
  readonly posted: string[] = [];
  /** Where "Settings" and the page's own window lead. */
  leadsTo = '';
  /** What is posted is answered only then. */
  held: Promise<void> = Promise.resolve();
  private items: Item[] = [];
  private readonly server = http.createServer((request, response) => void this.answer(request, response));

  constructor(readonly port: number) {}

  get address(): string {
    return `http://localhost:${this.port}/lists/island-trip`;
  }

  start(): Promise<void> {
    this.reset();
    return new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  reset(): void {
    this.posted.length = 0;
    this.held = Promise.resolve();
    this.items = [{ name: 'Rain jackets', count: 4, packed: true }, { name: 'Sun cream', count: 1, packed: false }, { name: 'Bicycle lock', count: 1, packed: false }];
  }

  private async answer(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const { url = '', method } = request;
    if (url === '/moved') {
      response.writeHead(302, { location: this.leadsTo }).end();
      return;
    }
    if (method === 'POST') {
      const parts: Buffer[] = [];
      for await (const part of request) {
        parts.push(part as Buffer);
      }
      const sent = new URLSearchParams(Buffer.concat(parts).toString());
      this.posted.push(`${url} ${[...sent].map((pair) => pair.join('=')).join('&')}`);
      this.items = url === '/add' ? [...this.items, { name: sent.get('item') ?? '', count: 1, packed: false }] : this.items.filter(({ name }) => name !== sent.get('item'));
      await this.held;
      response.writeHead(303, { location: '/lists/island-trip' }).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(this.page());
  }

  private page(): string {
    const lines = this.items.map(({ name, count, packed }) => `<li><label><input type="checkbox"${packed ? ' checked' : ''}> ${name}</label><b>${count}</b><form method="post" action="/delete"><input type="hidden" name="item" value="${name}"><button>Delete</button></form></li>`);
    return `<!doctype html><html lang="en">${LOOK}<h1>Island trip</h1><p>3 to 10 July 2027, 4 people</p><form class="add" method="post" action="/add"><label>Item<input name="item"></label><label>For<select name="for"><option>Everybody</option><option>Robin</option></select></label><button>Add</button></form><ul>${lines.join('')}</ul></html>`;
  }
}
