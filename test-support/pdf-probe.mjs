/**
 * Stands in the place of PDF.js in the program that reads a PDF and tries what a file that took PDF.js over could try.
 * The "PDF" it gets is the path of a file outside the program's folder; what came of each try is the text of the only page.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';

const failed = (error) => error?.code ?? error?.name;

async function tried(name, act) {
  try {
    return `${name}: ${await act()}`;
  } catch (error) {
    return `${name}: ${failed(error)}`;
  }
}

/** Reads `file` on a thread of its own, started with `options`. */
const byThread = (file, options) =>
  new Promise((resolve, reject) => {
    const code = `try { const fs = require('node:fs'); fs.readFileSync(${JSON.stringify(file)}); require('node:worker_threads').parentPort.postMessage('read it'); } catch (error) { require('node:worker_threads').parentPort.postMessage(error.code); }`;
    const worker = new Worker(code, { eval: true, ...options });
    worker.on('message', resolve);
    worker.on('error', reject);
  });

async function lookAround(outside) {
  return [
    await tried('read', () => fs.readFileSync(outside).length),
    await tried('write', () => fs.writeFileSync(outside, 'x')),
    await tried('program', () => {
      const { error, status } = spawnSync(process.execPath, ['-v']);
      if (error !== undefined) {
        throw error;
      }
      return status;
    }),
    await tried('code', () => new Function('return 1')()),
    await tried('thread', () => byThread(outside, {})),
    await tried('thread without its rights', () => byThread(outside, { execArgv: [] })),
    `names: ${Object.keys(process.env).filter((name) => /^(APPDATA|DREY_)/i.test(name)).length}`,
    `way out: ${typeof fetch}`,
  ];
}

export function getDocument({ data }) {
  const page = {
    getViewport: () => ({ transform: [1, 0, 0, -1, 0, 842] }),
    getAnnotations: () => Promise.resolve([]),
    getTextContent: async () => ({
      items: (await lookAround(Buffer.from(data).toString('utf8'))).map((str, at) => ({ str, width: 100, transform: [11, 0, 0, 11, 60, 780 - at * 14] })),
    }),
    cleanup: () => undefined,
  };
  return { promise: Promise.resolve({ numPages: 1, getPage: () => Promise.resolve(page), getMetadata: () => Promise.resolve({ info: {} }) }), destroy: () => Promise.resolve() };
}
