import { writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { deflateSync } from 'node:zlib';

/**
 * Stands in for Blender with its add-on: it answers the plugin's programs for a room with one sofa. Of code it runs it
 * understands the sofa's colour (`#rrggbb`) and its length (`dimensions.x = 2.18`). No Python runs here.
 */
export class BlenderStandIn {
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();
  private sofa = { colour: '#8a8f98', length: 1.6 };
  /** The code that ran, the owner's approval behind it. */
  readonly ran: string[] = [];

  constructor(private readonly file: () => string) {}

  start(port: number): Promise<void> {
    this.server = createServer((socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
      socket.on('error', () => undefined);
      let buffer = '';
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let request: Request;
        try {
          request = JSON.parse(buffer) as Request;
        } catch {
          return; // more to come
        }
        buffer = '';
        socket.write(JSON.stringify({ status: 'success', result: this.answer(request) }));
      });
    });
    return new Promise((resolve) => this.server!.listen(port, '127.0.0.1', resolve));
  }

  async stop(): Promise<void> {
    this.sockets.forEach((socket) => socket.destroy());
    await new Promise<void>((resolve) => (this.server === null ? resolve() : this.server.close(() => resolve())));
  }

  private answer({ type, params }: Request): unknown {
    if (type === 'get_addon_info') {
      return { name: 'MCP for Blender', addon_version: [2, 0], protocol_version: 16, blender_version: '5.3.0', capabilities: ['get_addon_info', 'get_scene_info', 'get_viewport_screenshot', 'execute_code'] };
    }
    if (type === 'get_viewport_screenshot') {
      writeFileSync(String(params['filepath']), room(this.sofa));
      return { width: WIDTH, height: HEIGHT };
    }
    return { executed: true, result: `__DREY__${JSON.stringify(this.program(String(params['code'])))}\n` };
  }

  private program(code: string): unknown {
    const args = argsOf(code);
    if (typeof args['source'] === 'string') {
      const source = args['source'];
      this.ran.push(source);
      this.sofa = { colour: /#[0-9a-f]{6}/.exec(source)?.[0] ?? this.sofa.colour, length: Number(/dimensions\.x = ([\d.]+)/.exec(source)?.[1] ?? this.sofa.length) };
      return { other: false, output: `Sofa ${this.sofa.length} m\n`, exit: null };
    }
    if (typeof args['out'] === 'string') {
      writeFileSync(args['out'], room(this.sofa));
      return { out: args['out'] };
    }
    if (code.includes('uuid.uuid4()')) {
      return { id: 'stand-in', version: '5.3.0', file: this.file(), private: false };
    }
    if (code.includes("'cameras'")) {
      return { file: this.file(), active: 'Living room', scenes: [{ name: 'Living room', objects: 14, camera: 'Window side', engine: 'CYCLES' }], cameras: ['Window side'], selected: [] };
    }
    return { scene: 'Living room', scenes: ['Living room'], props: [{ name: 'daylight', type: 'bool', label: 'Daylight', description: '', value: true, source: 'rna' }] };
  }
}

interface Request {
  readonly type: string;
  readonly params: Record<string, unknown>;
}

function argsOf(code: string): Record<string, unknown> {
  const literal = /^ARGS = json\.loads\((".*")\)$/m.exec(code)?.[1];
  return literal === undefined ? {} : (JSON.parse(JSON.parse(literal) as string) as Record<string, unknown>);
}

const WIDTH = 960;
const HEIGHT = 720;

/** The room as a PNG: window, floor, a lamp and the sofa. */
function room({ colour, length }: { readonly colour: string; readonly length: number }): Buffer {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 3);
  const box = (x: number, y: number, width: number, height: number, hex: string, shade = 1): void => {
    const rgb = [1, 3, 5].map((at) => Math.min(255, Math.round(parseInt(hex.slice(at, at + 2), 16) * shade)));
    for (let row = Math.max(0, y); row < Math.min(HEIGHT, y + height); row++) {
      for (let column = Math.max(0, x); column < Math.min(WIDTH, x + width); column++) {
        pixels.set(rgb, (row * WIDTH + column) * 3);
      }
    }
  };
  box(0, 0, WIDTH, 500, '#ece7de');
  box(0, 500, WIDTH, 220, '#c9ab83');
  Array.from({ length: 9 }, (_, at) => box(at * 110, 500, 2, 220, '#b89a72'));
  box(0, 492, WIDTH, 10, '#ffffff');
  box(560, 70, 300, 270, '#ffffff');
  box(572, 82, 132, 246, '#bcd9ec');
  box(716, 82, 132, 246, '#bcd9ec');
  box(90, 210, 8, 350, '#5a5148');
  box(50, 170, 88, 60, '#f3d58a');
  box(60, 556, 70, 10, '#5a5148');
  const width = Math.round(length * 210);
  const left = 180;
  box(left - 10, 596, width + 20, 14, '#a88b64');
  box(left, 400, width, 110, colour, 0.88);
  box(left, 490, width, 90, colour);
  Array.from({ length: 2 }, (_, at) => box(left + Math.round((width * (at + 1)) / 3), 404, 3, 170, colour, 0.7));
  box(left - 22, 446, 34, 138, colour, 0.78);
  box(left + width - 12, 446, 34, 138, colour, 0.78);
  box(left + 4, 582, 12, 20, '#5a5148');
  box(left + width - 16, 582, 12, 20, '#5a5148');
  return png(pixels);
}

function png(pixels: Buffer): Buffer {
  const rows = Buffer.concat(Array.from({ length: HEIGHT }, (_, row) => Buffer.concat([Buffer.from([0]), pixels.subarray(row * WIDTH * 3, (row + 1) * WIDTH * 3)])));
  const head = Buffer.alloc(13);
  head.writeUInt32BE(WIDTH, 0);
  head.writeUInt32BE(HEIGHT, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([length, body, sum]);
}

function crc(bytes: Buffer): number {
  let sum = 0xffffffff;
  for (const byte of bytes) {
    sum ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
    }
  }
  return (sum ^ 0xffffffff) >>> 0;
}
