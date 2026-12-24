import { cutText } from '../../../shared/cut-text';

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads what a part answered, value by value: only what was checked comes out, so nothing of it can break who draws it
 * or writes it as JSON. What was left out or cut is in {@link problems}, by its place and without the part's own words.
 */
export class CheckedReader {
  private readonly found = new Set<string>();

  get problems(): readonly string[] {
    return [...this.found];
  }

  /** Notes the place, and answers undefined. */
  bad(place: string): undefined {
    this.found.add(place);
    return undefined;
  }

  record(value: unknown, place: string): Readonly<Record<string, unknown>> | undefined {
    return isRecord(value) ? value : this.bad(place);
  }

  /** A text, cut to `max` characters. */
  text(value: unknown, place: string, max: number): string | undefined {
    if (typeof value !== 'string') {
      return this.bad(place);
    }
    if (value.length > max) {
      this.bad(place);
    }
    return cutText(value, max);
  }

  /** The same for a text that may be absent. */
  optionalText(value: unknown, place: string, max: number): string | undefined {
    return value === undefined || value === null ? undefined : this.text(value, place, max);
  }

  /** What `read` makes of each item, those it takes, `max` at most. */
  list<T>(value: unknown, place: string, max: number, read: (item: unknown) => T | undefined): readonly T[] {
    if (!Array.isArray(value)) {
      this.bad(place);
      return [];
    }
    if (value.length > max) {
      this.bad(place);
    }
    return value.slice(0, max).flatMap((item) => {
      const taken = read(item);
      return taken === undefined ? [] : [taken];
    });
  }

  /** A whole number from `min` to `max`. */
  whole(value: unknown, place: string, min: number, max: number): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : this.bad(place);
  }
}

/** `{ [key]: value }`, or nothing for a value that is not there. */
export const given = <K extends string, V>(key: K, value: V | undefined): { readonly [P in K]?: V } => (value === undefined ? {} : ({ [key]: value } as { readonly [P in K]?: V }));
