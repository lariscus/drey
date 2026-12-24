/** The base's transcript and its working indicator, which every chat and every run log draws through. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { textOf } from '../test-support/look/files';

const transcript = textOf('src/app/transcript/transcript.css');

describe('the stream of a transcript is never a centred column (D-103)', () => {
  it('anchors the column at the left edge, with no auto margin', () => {
    const column = /\n\.tx-column \{\n([\s\S]*?)\n\}/.exec(transcript)?.[1] ?? '';
    expect(column).toMatch(/margin:\s*0;/);
    expect(column).not.toMatch(/margin(-inline)?:\s*[^;]*auto/);
  });

  it('keeps the prose at a reading width, still anchored left', () => {
    const prose = transcript.slice(transcript.indexOf('.tx-reply > p,'), transcript.indexOf('.tx-reply > :first-child'));
    expect(prose).toMatch(/max-width:\s*76ch/);
    expect(prose).not.toMatch(/auto/);
  });
});

describe('one working indicator (req-357)', () => {
  it('defines the block and its keyframes once in the app stylesheet', () => {
    const styles = readFileSync('src/styles.css', 'utf8');
    expect(styles.match(/@keyframes model-working-blink/g)).toHaveLength(1);
    expect(styles).toMatch(/content: '▍'/);
    expect(readFileSync('plugins/assistant/renderer/assistant.css', 'utf8')).not.toMatch(/assistant-blink|content: '▍'/);
  });
});
