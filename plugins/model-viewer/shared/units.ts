/**
 * Lengths in the unit of Settings → 3D models (req-637). Models are measured
 * in scene units; glTF and most OBJ/STL exports treat one unit as one metre, so the
 * size is taken as metres. An FBX file names its own unit (often centimetres); the loader leaves the model as it is and
 * only notes the factor (`userData.unitScaleFactor`), which is not applied.
 */

export type LengthUnit = 'm' | 'cm' | 'mm';

export const LENGTH_UNITS: readonly LengthUnit[] = ['m', 'cm', 'mm'];

const FACTOR: Readonly<Record<LengthUnit, number>> = { m: 1, cm: 100, mm: 1000 };

/** Decimals that keep a value readable in each unit: 1.94 m, 279.5 cm, 1940 mm. */
const DECIMALS: Readonly<Record<LengthUnit, number>> = { m: 3, cm: 1, mm: 0 };

export function isLengthUnit(value: unknown): value is LengthUnit {
  return value === 'm' || value === 'cm' || value === 'mm';
}

/** The value in `unit`, rounded, trailing zeros dropped (`279.5`, `77`, `1.94`). */
export function lengthValue(metres: number, unit: LengthUnit): string {
  if (!Number.isFinite(metres)) {
    return '0';
  }
  const scaled = metres * FACTOR[unit];
  const fixed = scaled.toFixed(DECIMALS[unit]);
  return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
}

/** One length with its unit: `279.5 cm`. */
export function formatLength(metres: number, unit: LengthUnit): string {
  return `${lengthValue(metres, unit)} ${unit}`;
}

/** Width × depth × height, the unit once at the end: `77 × 39 × 147 cm`. */
export function formatDimensions(size: Dimensions, unit: LengthUnit): string {
  return `${lengthValue(size.width, unit)} × ${lengthValue(size.depth, unit)} × ${lengthValue(size.height, unit)} ${unit}`;
}

/** A bounding box in metres, named by what it means in a Y-up scene (three.js): x wide, z deep, y high. */
export interface Dimensions {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

/** A file size the way Explorer reads it: `948 B`, `3.2 MB`. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value).toString()} ${units[index]}`;
}
