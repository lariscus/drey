import { describe, expect, it, vi } from 'vitest';
import type { ScreenAnswer } from '../../../shared/plugin-api/renderer';
import type { SpeakRequest, SpeakResult } from '../shared/voice';
import type { VoiceSetup } from '../shared/voice-setup';
import { installedLanguage, voiceSetup } from '../../../test-support/voice-setup';
import { Speaker } from './speaker';
import { Voice } from './voice';

const READY = voiceSetup({ de: installedLanguage(), en: installedLanguage() });

/** A voice whose sentences end only when the spec says so. */
async function voice(setup: VoiceSetup = READY, on = true) {
  const asked: { request: SpeakRequest; end(result: SpeakResult): Promise<void> }[] = [];
  const queue = { play: vi.fn(), pause: vi.fn(), ahead: () => 0, clear: vi.fn() };
  const halt = vi.fn();
  const tell = vi.fn();
  const keep = vi.fn();
  let speaker!: Speaker;
  const made = new Voice({
    speaker: (listener) =>
      (speaker = new Speaker({
        queue,
        halt,
        speak: (request) => new Promise((resolve) => asked.push({ request, end: async (result) => (resolve(result), await settled()) })),
        ...listener,
      })),
    setup: () => Promise.resolve(setup),
    keep,
    tell,
  });
  await made.start(on);
  return { voice: made, speaker, asked, queue, halt, tell, keep, texts: () => asked.map(({ request }) => request.text) };
}

/** Two conversations on screen. */
const PANEL = {};
const TAB = {};

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn++) {
    await Promise.resolve();
  }
};
const answer = (text: string, state: ScreenAnswer['state'] = 'writing', no = 1): ScreenAnswer => ({ no, text, state });

describe('Voice', () => {
  it('says each sentence once, in order, while the answer grows', async () => {
    const { voice: made, asked, texts } = await voice();
    made.hear(PANEL, answer('Eins ist da. Zwei'));
    made.hear(PANEL, answer('Eins ist da. Zwei ist da. Dr'));
    expect(texts()).toEqual(['Eins ist da.']);
    await asked[0]!.end({ kind: 'said' });
    made.hear(PANEL, answer('Eins ist da. Zwei ist da. Drei', 'done'));
    await asked[1]!.end({ kind: 'said' });
    expect(texts()).toEqual(['Eins ist da.', 'Zwei ist da.', 'Drei.']);
    await asked[2]!.end({ kind: 'said' });
    expect(made.speaking).toBe(false);
  });

  it.each([
    ['a new answer', (made: Voice) => made.hear(PANEL, answer('', 'writing', 2))],
    ['Stop or a new message', (made: Voice) => made.hear(PANEL, answer('Eins ist da. Zwei ist da. D', 'left'))],
    ['a closed conversation', (made: Voice) => made.leave(PANEL)],
    ['the button', (made: Voice) => made.press()],
  ])('is silent at once after %s, and takes no sound that comes late', async (_what, act) => {
    const { voice: made, speaker, asked, queue, halt } = await voice();
    made.hear(PANEL, answer('Eins ist da. Zwei ist da. D'));
    const { id } = asked[0]!.request;
    speaker.sound({ id, samples: new Uint8Array(4) });
    act(made);
    expect(queue.clear).toHaveBeenCalledOnce();
    expect(halt).toHaveBeenCalledOnce();
    expect(made.speaking).toBe(false);
    speaker.sound({ id, samples: new Uint8Array(4) });
    expect(queue.play).toHaveBeenCalledOnce();
    await asked[0]!.end({ kind: 'stopped' });
    expect(asked).toHaveLength(1);
  });

  it('does not take up a stopped answer again, but reads the next one', async () => {
    const { voice: made, texts } = await voice();
    made.hear(PANEL, answer('Eins ist da. Z'));
    made.press();
    made.hear(PANEL, answer('Eins ist da. Zwei ist da.', 'done'));
    expect([texts(), made.on]).toEqual([['Eins ist da.'], true]);
    made.hear(PANEL, answer('Neu ist das. U', 'writing', 2));
    expect(texts()).toEqual(['Eins ist da.', 'Neu ist das.']);
  });

  it('is one reading from the first words to the end, also while the next sentence is still written', async () => {
    const { voice: made, asked } = await voice();
    const seen: boolean[] = [];
    made.subscribe(() => seen.push(made.reading));
    made.hear(PANEL, answer('Eins ist da. Zw'));
    await asked[0]!.end({ kind: 'said' });
    expect([made.speaking, made.reading]).toEqual([false, true]);
    made.press();
    expect([made.reading, made.on]).toEqual([false, true]);
    made.hear(PANEL, answer('Eins ist da. Zwei ist da. D'));
    expect(asked).toHaveLength(1);
    expect(seen).toEqual([true, true, false]);
  });

  it('reads the conversation that answers, whatever another one shows', async () => {
    const { voice: made, asked, texts } = await voice();
    made.hear(PANEL, answer('Eins ist da. Z'));
    made.hear(TAB, null);
    made.leave({});
    expect(made.speaking).toBe(true);
    made.hear(TAB, answer('Im Tab. U'));
    await asked[0]!.end({ kind: 'stopped' });
    made.hear(PANEL, answer('Eins ist da. Zwei ist da. D'));
    await asked[1]!.end({ kind: 'said' });
    expect(texts()).toEqual(['Eins ist da.', 'Im Tab.']);
    made.hear(PANEL, answer('Eins ist da.', 'left'));
    expect(made.speaking).toBe(false);
  });

  it('switched on reads an answer that is written now, not one that stands there', async () => {
    const { voice: made, keep, texts } = await voice(READY, false);
    made.hear(PANEL, answer('Alt ist das.', 'done'));
    made.press();
    made.hear(PANEL, answer('Alt ist das.', 'done'));
    expect([texts(), keep.mock.calls]).toEqual([[], [[true]]]);
    made.press();
    made.hear(PANEL, answer('Neu ist das. U', 'writing', 2));
    made.press();
    expect(texts()).toEqual(['Neu ist das.']);
  });

  it('tells a crash once and leaves the rest of the answer', async () => {
    const { voice: made, asked, tell } = await voice();
    made.hear(PANEL, answer('Eins ist da. Zwei ist da. D'));
    await asked[0]!.end({ kind: 'failed', words: 'kaputt' });
    made.hear(PANEL, answer('Eins ist da. Zwei ist da. Drei ist da.', 'done'));
    expect(tell.mock.calls).toEqual([['kaputt']]);
    expect([asked.length, made.speaking]).toEqual([1, false]);
  });

  it('says nothing while something is missing', async () => {
    const { voice: made, asked } = await voice({ ...READY, fault: 'no_voice' });
    made.hear(PANEL, answer('Eins ist da.', 'done'));
    expect(asked).toEqual([]);
  });

  it('reads an answer in the language of its first sentence, whatever comes later', async () => {
    const { voice: made, asked, texts } = await voice();
    made.hear(PANEL, answer('Das ist ein deutscher Satz. T'));
    await asked[0]!.end({ kind: 'said' });
    made.hear(PANEL, answer('Das ist ein deutscher Satz. The rest of it is in English and that is the most of the text.\n\n```\nx\n```\n', 'done'));
    await asked[1]!.end({ kind: 'said' });
    expect(asked.map(({ request }) => request.language)).toEqual(['de', 'de', 'de']);
    expect(texts()[2]).toBe('Hier steht Code.');
  });

  it('reads an answer that does not tell its language like the one before, the first one with what is installed', async () => {
    const { voice: made, asked } = await voice(voiceSetup({ en: installedLanguage() }));
    made.hear(PANEL, answer('OK.', 'done', 1));
    made.hear(PANEL, answer('Das ist gut.', 'done', 2));
    made.hear(PANEL, answer('OK.', 'done', 3));
    expect(made.setup?.fault).toBeNull();
    await asked[0]!.end({ kind: 'stopped' });
    expect(asked.map(({ request }) => request.language)).toEqual(['en', 'de', 'de']);
  });

  it('speaks the sample of the language that is tried', async () => {
    const { voice: made, asked, texts } = await voice();
    made.tryIt('de');
    expect([texts()[0], made.trying, asked[0]!.request.language]).toEqual(['So klingen die Antworten.', 'de', 'de']);
    made.stop();
    expect(made.trying).toBeNull();
  });

  it('is silent while somebody dictates, and does not read that answer afterwards either', async () => {
    const { voice: made, texts, halt } = await voice();
    made.hear(PANEL, answer('Eins ist da. Z'));
    made.hush(true);
    expect([made.speaking, halt.mock.calls.length > 0]).toEqual([false, true]);
    made.hear(PANEL, answer('', 'writing', 2));
    made.hear(PANEL, answer('Zwei ist da. D', 'writing', 2));
    made.hush(false);
    made.hear(PANEL, answer('Zwei ist da. Drei ist da.', 'done', 2));
    expect(texts()).toEqual(['Eins ist da.']);
    made.hear(PANEL, answer('Vier ist da.', 'done', 3));
    expect(texts()).toEqual(['Eins ist da.', 'Vier ist da.']);
  });

  it('reads in a conversation whatever the switch says, and leaves the switch as it was', async () => {
    const { voice: made, texts, keep } = await voice(READY, false);
    made.converse(true);
    made.hear(PANEL, answer('Eins ist da. Zwei'));
    expect(texts()).toEqual(['Eins ist da.']);
    made.converse(false);
    expect([made.on, made.reading]).toEqual([false, false]);
    expect(keep).not.toHaveBeenCalled();
  });

  it('says in his language that something waits for him, and nothing while it is off', async () => {
    const { voice: made, texts } = await voice(READY, false);
    made.announce('Kannst du das bitte machen?');
    expect(texts()).toEqual([]);
    made.converse(true);
    made.announce('Kannst du das bitte machen?');
    expect(texts()).toEqual(['Ich brauche deine Entscheidung auf dem Bildschirm.']);
  });
});
