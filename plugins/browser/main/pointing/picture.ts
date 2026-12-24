/**
 * The picture of a picked element: cut out of a picture of the page, with everything painted over in which something
 * typed can stand. It is painted here, on the pixels, so the page has no say in it.
 */
import { nativeImage, type NativeImage } from 'electron';
import type { Place } from './read-picked.js';

/** So much of the surroundings, in CSS pixels, shows where the element stands. */
const AROUND = 48;
/** Wider or higher than this adds no detail a model reads. */
const LONGEST = 1600;
/** One grey for red, green and blue. */
const GREY = 190;

/** `place` in the picture's own pixels, cut to it; `grown` pixels larger on every side. */
function scaled(place: Place, scale: number, size: { readonly width: number; readonly height: number }, grown = 0): Place {
  const left = Math.max(0, Math.floor((place.x - grown) * scale));
  const top = Math.max(0, Math.floor((place.y - grown) * scale));
  const right = Math.min(size.width, Math.ceil((place.x + place.width + grown) * scale));
  const bottom = Math.min(size.height, Math.ceil((place.y + place.height + grown) * scale));
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** Paints `places` over in a bitmap of four bytes a pixel, `cut` the part of the page it shows. */
export function paintOver(bitmap: Buffer, cut: Place, places: readonly Place[]): void {
  for (const place of places) {
    const from = Math.max(cut.x, place.x);
    const to = Math.min(cut.x + cut.width, place.x + place.width);
    for (let y = Math.max(cut.y, place.y); y < Math.min(cut.y + cut.height, place.y + place.height) && from < to; y += 1) {
      const row = (y - cut.y) * cut.width;
      bitmap.fill(GREY, (row + from - cut.x) * 4, (row + to - cut.x) * 4);
      for (let x = from; x < to; x += 1) {
        bitmap[(row + x - cut.x) * 4 + 3] = 255;
      }
    }
  }
}

/** Null when the element is not on the picture, or the two do not fit each other. */
export function pictureOf(page: NativeImage, box: Place, viewportWidth: number, fields: readonly Place[]): Uint8Array | null {
  const size = page.getSize();
  const scale = size.width / viewportWidth;
  if (page.isEmpty() || !Number.isFinite(scale) || scale <= 0) {
    return null;
  }
  const cut = scaled(box, scale, size, AROUND);
  if (cut.width === 0 || cut.height === 0) {
    return null;
  }
  const bitmap = page.crop(cut).toBitmap();
  if (bitmap.length !== cut.width * cut.height * 4) {
    return null;
  }
  // One pixel more on every side: page and picture are rounded apart.
  paintOver(bitmap, cut, fields.map((field) => scaled(field, scale, size, 1)));
  const picture = nativeImage.createFromBitmap(bitmap, { width: cut.width, height: cut.height });
  const fits = Math.min(1, LONGEST / Math.max(cut.width, cut.height));
  return (fits === 1 ? picture : picture.resize({ width: Math.round(cut.width * fits), height: Math.round(cut.height * fits) })).toPNG();
}
