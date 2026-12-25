type Raw = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Raw => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Reads the fields of a file somebody wrote, and names everything in it that is not as it should be. */
export class Fields {
  readonly faults: string[] = [];

  /** The object a text holds; null when it holds none. */
  parse(json: string, known: readonly string[]): Raw | null {
    let value: unknown;
    try {
      value = JSON.parse(json.replace(/^\uFEFF/, ''));
    } catch (error) {
      this.faults.push(`This is no JSON: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
    return this.record(value, 'The file', known);
  }

  /** `known`: a field with another name is a slip of the pen, and what it says would be lost without a word. */
  record(value: unknown, at: string, known: readonly string[]): Raw {
    if (!isRecord(value)) {
      this.faults.push(`${at} is no object`);
      return {};
    }
    Object.keys(value).filter((key) => !known.includes(key)).forEach((key) => this.faults.push(`${at} has the unknown field "${key}"`));
    return value;
  }

  text(value: unknown, at: string): string {
    if (typeof value !== 'string' || value.trim() === '') {
      this.faults.push(`${at} is missing`);
      return '';
    }
    return value.trim();
  }

  /** A text that may be left out. */
  maybe(value: unknown, at: string): string {
    return value === undefined || value === '' ? '' : this.text(value, at);
  }

  whole(value: unknown, at: string, most: number): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > most) {
      this.faults.push(`${at} is no whole number from 0 to ${most}`);
      return 0;
    }
    return value;
  }

  list<T>(value: unknown, at: string, read: (one: unknown, at: string) => T): readonly T[] {
    if (value !== undefined && !Array.isArray(value)) {
      this.faults.push(`${at} is no list`);
    }
    return (Array.isArray(value) ? (value as readonly unknown[]) : []).map((one, i) => read(one, `${at}[${i + 1}]`));
  }

  /** An object whose names are free. */
  entries<T>(value: unknown, at: string, read: (one: unknown, at: string) => T): Readonly<Record<string, T>> {
    if (value !== undefined && !isRecord(value)) {
      this.faults.push(`${at} is no object`);
    }
    return Object.fromEntries(Object.entries(isRecord(value) ? value : {}).map(([name, one]) => [name, read(one, `${at}.${name}`)]));
  }
}
