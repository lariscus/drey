import { expect, it } from 'vitest';
import { FrameReader } from './frames';

function frame(kind: number, id: number, content: Buffer = Buffer.alloc(0), length = content.length): Buffer {
  const head = Buffer.alloc(12);
  [kind, id, length].forEach((value, at) => head.writeUInt32LE(value, at * 4));
  return Buffer.concat([head, content]);
}

it('puts frames together, wherever the pipe cuts them', () => {
  const stream = Buffer.concat([frame(1, 0, Buffer.from('card')), frame(2, 7, Buffer.from([1, 2, 3, 4])), frame(3, 7)]);
  for (const size of [1, 5, 13, stream.length]) {
    const reader = new FrameReader();
    const frames = [];
    for (let at = 0; at < stream.length; at += size) {
      frames.push(...reader.take(stream.subarray(at, at + size))!);
    }
    expect(frames.map(({ kind, id, content }) => [kind, id, [...content]])).toEqual([['ready', 0, [...Buffer.from('card')]], ['sound', 7, [1, 2, 3, 4]], ['end', 7, []]]);
  }
});

it('takes nothing from a stream that is none', () => {
  const whole = frame(2, 1, Buffer.alloc(2));
  for (const wrong of [frame(0, 1), frame(6, 1), frame(2, 1, Buffer.alloc(3)), frame(2, 1, Buffer.alloc(0), 0xffffffff), Buffer.from('HTTP/1.1 200 OK')]) {
    expect(new FrameReader().take(wrong)).toBeNull();
    expect(new FrameReader().take(Buffer.concat([whole, wrong]))).toBeNull();
  }
});
