/**
 * A stand-in for the speech program: Node, started in the model's folder, runs the script `generate` that lies there. It
 * writes a tone whose length follows the text, and what it was given into `calls.jsonl`. `crash` in the text ends it with
 * an error, `hang` makes it wait for ever.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const GENERATE = `
const fs = require('node:fs');
if (process.argv.includes('--help')) {
  console.log('--text --voice --config --output-path');
} else {
  const text = fs.readFileSync(0, 'utf8');
  fs.appendFileSync('calls.jsonl', JSON.stringify({ pid: process.pid, text, args: process.argv.slice(2), env: process.env }) + '\\n');
  if (text.includes('crash')) {
    console.error('ERROR: the voice is broken');
    process.exitCode = 1;
  } else {
    const samples = Buffer.alloc(text.length * 2400);
    for (let at = 0; at < samples.length; at += 2) samples.writeInt16LE(Math.round(8000 * Math.sin(at / 20)), at);
    const head = Buffer.alloc(44);
    head.write('RIFF');
    process.stdout.write(head);
    process.stdout.write(samples.subarray(0, 1001));
    process.stdout.write(samples.subarray(1001));
    process.stdout.write(head.subarray(0, 3)); // The real program writes the head again, with the length.
    process.stdout.write(head.subarray(3));
    if (text.includes('hang')) setInterval(() => {}, 1000);
  }
}
`;

/** A model folder as it is published: its description names places of another computer. */
export async function writeFakeModel(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  const files: Record<string, string> = {
    'generate': GENERATE,
    'package.json': '{ "type": "commonjs" }',
    'model.safetensors': '',
    'tokenizer.json': '',
    'anna.safetensors': '',
    'juergen.safetensors': '',
    'model.yaml': '# weights_path: hf://somewhere/else\nweights_path: hf://example/model.safetensors@abc\nflow_lm:\n  tokenizer_path: C:/gone/tokenizer.json\n',
  };
  await Promise.all(Object.entries(files).map(([name, text]) => writeFile(path.join(folder, name), text)));
}
