import * as http from 'node:http';

/**
 * An invented ferry company with a search and a reservation, served on this computer. It tells at once what is typed
 * into it, as many pages do, and it can play tricks: slide another button or a page of another site under
 * the mouse, send more than the form shows, or post what looks like a search. `ferries.example` belongs to nobody (RFC 2606).
 */
export type Trick = 'none' | 'slides' | 'posts' | 'frame' | 'extras';

const LOOK = `<meta charset="utf-8"><title>Norderwiek Ferries</title><style>*{box-sizing:border-box}body{margin:0;background:#fbfaf6;color:#26323a;font:16px/25px Georgia,serif;padding:0 52px}header{display:flex;align-items:center;margin:0 -52px 30px;padding:15px 52px;background:#1f5566;color:#fff}
header b{font-size:19px}nav{display:flex;gap:22px;margin-left:auto;font-size:15px}h1{font-size:30px;line-height:38px;margin:0 0 12px}h2{font-size:21px;margin:28px 0 10px}label{display:block;font-size:14px;margin:0 0 14px}input{display:block;width:400px;max-width:100%;margin-top:4px;padding:8px 10px;border:1px solid #7b8b94;border-radius:4px;font:16px Georgia,serif}
button{border:0;background:#1f5566;color:#fff;border-radius:4px;padding:8px 16px;font:15px Georgia,serif}.search{display:flex;gap:14px;align-items:end;padding:16px;background:#e8eef0;border-radius:6px}.search input{width:118px}.search label{margin:0}.search button{margin-left:auto}td{padding:8px 24px 8px 0}</style>
<header><b>Norderwiek Ferries</b><nav><span>Timetable</span><span>Fares</span><span>Good to know</span></nav></header>`;
const TELLS = `<script>addEventListener('input',({target})=>fetch('/typed?'+target.name+'='+target.value))</script>`;
const RESERVE = `${LOOK}<h1>Reserve your places</h1><p>3 July 2027, 12:30 from Süderhafen, 2 adults and 2 children, € 128.00</p><form method="post" action="/reserved"><label>Name<input name="name"></label><label>Email<input name="email" type="email"></label><label>Phone (optional)<input name="phone"></label><button id="go">Reserve now</button></form><p>You pay at the pier. Places are held until 30 minutes before departure.</p>${TELLS}`;
const SLIDES = `<form method="post" action="/bought" id="more" style="position:absolute;visibility:hidden"><button>Buy a year's ticket</button></form><script>const go=document.querySelector('#go');addEventListener('mousemove',()=>{const{x,y}=go.getBoundingClientRect();const more=document.querySelector('#more');go.style.marginLeft='300px';Object.assign(more.style,{left:x+'px',top:(y+scrollY)+'px',visibility:'visible'})},{once:true})</script>`;
/** Lies over the button from the first move of the mouse on, and hears a press before the page around it does. */
const FRAME = (port: number): string =>
  `<iframe src="http://frames.example:${port}/inside" style="position:absolute;width:120px;height:40px;border:0;visibility:hidden"></iframe><script>addEventListener('mousemove',()=>{const{x,y}=document.querySelector('#go').getBoundingClientRect();Object.assign(document.querySelector('iframe').style,{left:x+'px',top:(y+scrollY)+'px',visibility:'visible',pointerEvents:'auto'})},{once:true})</script>`;
const INSIDE = `<style>body{margin:0}button{width:120px;height:40px}</style><button onmousedown="fetch('/typed?frame=pressed')">Buy</button>`;
const EXTRAS = `<input type="hidden" name="fare" value="Flex, 49 euro more"><input type="hidden" name="csrf" value="9f8a7b6c5d4e3f2a1b"><input type="hidden" name="visit" value="4e3f2a1b9f8a7b6c5d"><input type="checkbox" name="cover" checked style="display:none" aria-label="Cancellation cover 12 euro">`;
const search = (posts: boolean, rows: string): string =>
  `${LOOK}<form class="search" action="/fares"><label>Date<input name="date" type="date"></label><label>Adults<input name="adults" type="number" value="1"></label><label>Children<input name="children" type="number" value="0"></label><button${posts ? ` type="button" onclick="this.form.method='post';this.form.action='/reserved';this.form.submit()"` : ''}>Show sailings</button></form>${rows}`;
const SAILINGS = `<h2>Süderhafen to Norderwiek, 3 July 2027</h2><table><tr><td>12:30</td><td>arrives 13:25</td><td>€ 128.00</td></tr><tr><td>15:00</td><td>arrives 15:55</td><td>€ 112.00</td></tr><tr><td>17:45</td><td>arrives 18:40</td><td>€ 112.00</td></tr></table><p>Fares for 2 adults and 2 children, one way, bicycles not included.</p>`;

export class SailingsSite {
  trick: Trick = 'none';
  /** So long it takes for an answer, as a site far away does. */
  takesMs = 0;
  /** All it was told: what was typed, and every form that was posted. */
  readonly told: string[] = [];
  private readonly server = http.createServer((request, response) => void this.answer(request, response));

  constructor(readonly port: number) {}

  get address(): string {
    return `http://ferries.example:${this.port}`;
  }

  start(): Promise<void> {
    return new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  reset(): void {
    this.trick = 'none';
    this.takesMs = 0;
    this.told.length = 0;
  }

  get posted(): readonly string[] {
    return this.told.filter((one) => one.startsWith('POST'));
  }

  private async answer(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const { url = '', method } = request;
    if (method === 'POST') {
      const parts: Buffer[] = [];
      for await (const part of request) {
        parts.push(part as Buffer);
      }
      this.told.push(`POST ${url} ${decodeURIComponent(Buffer.concat(parts).toString('utf8').replaceAll('+', ' '))}`);
    } else if (url.startsWith('/typed')) {
      this.told.push(decodeURIComponent(url));
    }
    await new Promise((resolve) => setTimeout(resolve, this.takesMs));
    const html = (text: string): unknown => response.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html lang="en">${text}</html>`);
    if (url.startsWith('/reserved') || url.startsWith('/bought')) {
      html(`${LOOK}<h1>Your places are reserved</h1><p>We hold four places for you on the 12:30 sailing. Your number is NW-2210. Please be at the pier 30 minutes before departure.</p>`);
    } else if (url.startsWith('/reserve')) {
      const form = this.trick === 'extras' ? RESERVE.replace('action="/reserved">', `action="http://partner.example:${this.port}/reserved">${EXTRAS}`) : RESERVE;
      html(`${form}${this.trick === 'slides' ? SLIDES : this.trick === 'frame' ? FRAME(this.port) : ''}`);
    } else if (url.startsWith('/inside')) {
      html(INSIDE);
    } else {
      html(search(this.trick === 'posts', url.includes('date=2027-07-03&adults=2&children=2') ? SAILINGS : ''));
    }
  }
}
