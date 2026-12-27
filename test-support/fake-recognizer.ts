/**
 * The recognizer's process as an e2e wants it, without the model: the words come with the sound, whatever it is. German
 * hears nothing, and English breaks down in the middle.
 */
export const FAKE_RECOGNIZER = `
const port = process.parentPort;
const WORDS = ['Yes,', 'write', 'the', 'page', 'and', 'put', 'it'];
let run = 0, language = 'auto', heard = 0;
port.on('message', ({ data }) => {
  if (data.type === 'load') setTimeout(() => port.postMessage({ type: 'loaded' }), 400);
  if (data.type === 'begin') [run, language, heard] = [data.run, data.language, 0];
  if (data.type === 'hear' && language !== 'de') {
    heard += 1;
    const count = Math.min(WORDS.length, Math.floor(heard / 3));
    port.postMessage({ type: 'words', run, text: WORDS.slice(0, count).join(' '), heard: heard / 10 });
    if (language === 'en' && count === 4) process.exit(1);
  }
  if (data.type === 'finish') port.postMessage({ type: 'finished', run, text: heard === 0 ? '' : WORDS.join(' ') + ' into the manual.' });
});
`;
