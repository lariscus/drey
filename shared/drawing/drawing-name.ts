import { sanitizedAssetFileName } from '../asset-name';

const MOST = 60;

/** `What decides?` as the name of a file, `what-decides`: without spaces, so that the line in the note stays plain. */
export function drawingName(words: string): string {
  const name = words
    .normalize('NFC')
    .toLowerCase()
    .replace(/\.drawio(\.svg|\.png)?$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, MOST)
    .replace(/^-+|-+$/g, '');
  // A name Windows keeps for itself becomes another one.
  return sanitizedAssetFileName(`${name === '' ? 'drawing' : name}.x`, 'x').slice(0, -2);
}
