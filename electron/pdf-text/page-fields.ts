/**
 * What stands in the fields of a filled form, and in text boxes laid over a page. A PDF keeps both beside the page's own
 * text, so a form read without them has its labels only.
 */
import type { Run } from './page-layout';

/** One value and its frame; `top` and `bottom` grow downwards, as in {@link Run}. */
export interface Field {
  readonly lines: readonly string[];
  readonly x: number;
  readonly end: number;
  readonly top: number;
  readonly bottom: number;
  readonly size: number;
}

/** What PDF.js tells of one field or box; it has no type for it. */
interface Told {
  readonly rect?: readonly number[];
  readonly hidden?: boolean;
  readonly fieldType?: string;
  readonly fieldValue?: unknown;
  readonly password?: boolean;
  readonly checkBox?: boolean;
  readonly radioButton?: boolean;
  readonly exportValue?: unknown;
  readonly buttonValue?: unknown;
  readonly options?: readonly { readonly exportValue?: unknown; readonly displayValue?: unknown }[];
  readonly defaultAppearanceData?: { readonly fontSize?: number };
  readonly textContent?: readonly string[];
  readonly contentsObj?: { readonly str?: string };
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function chosen({ fieldValue, options = [] }: Told): string {
  const values = Array.isArray(fieldValue) ? (fieldValue as unknown[]) : [fieldValue];
  return values.map((value) => text(options.find((option) => option.exportValue === value)?.displayValue) || text(value)).filter((one) => one !== '').join(', ');
}

/** What one shows on the page; empty: nothing. */
function shownIn(told: Told): string {
  if (told.checkBox === true || told.radioButton === true) {
    const on = told.checkBox === true ? told.exportValue : told.buttonValue;
    return typeof on === 'string' && told.fieldValue === on ? '[x]' : '[ ]';
  }
  if (told.fieldType === undefined) {
    return told.textContent?.join('\n') ?? '';
  }
  if (told.password === true) {
    return text(told.fieldValue) === '' ? '' : '***';
  }
  return told.fieldType === 'Ch' ? chosen(told) : text(told.fieldValue);
}

const LETTERS = 12;

/** `place`: where a point of the file lies on the upright page. */
export function fieldsOf(annotations: readonly unknown[], place: (x: number, y: number) => readonly [number, number]): Field[] {
  return (annotations as readonly Told[]).flatMap((told) => {
    const [x1, y1, x2, y2] = told.rect ?? [];
    const lines = shownIn(told).split(/\r\n?|\n/);
    while (lines.at(-1)?.trim() === '') {
      lines.pop();
    }
    if (told.hidden === true || lines.length === 0 || x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) {
      return [];
    }
    const [one, other] = [place(x1, y1), place(x2, y2)];
    const [top, bottom] = [Math.min(one[1], other[1]), Math.max(one[1], other[1])];
    const size = told.defaultAppearanceData?.fontSize || Math.min(LETTERS, 0.7 * ((bottom - top) / lines.length)) || LETTERS;
    return [{ lines, x: Math.min(one[0], other[0]), end: Math.max(one[0], other[0]), top, bottom, size }];
  });
}

const last = (runs: readonly Run[], better: (run: Run, than: Run) => boolean): Run | undefined => runs.reduce<Run | undefined>((best, run) => (best === undefined || better(run, best) ? run : best), undefined);

/** Where a field goes among the page's text: behind its label, before one that follows it, or below what stands over it. */
function placed(runs: readonly Run[], field: Field): { readonly at: number; readonly beside?: Run } {
  const level = runs.filter((run) => run.level);
  const row = level.filter((run) => run.y > field.top && run.y < field.bottom + 0.3 * field.size);
  const label = last(row.filter((run) => run.x < field.x), (run, than) => run.x >= than.x);
  if (label !== undefined) {
    return { at: runs.indexOf(label) + 1, beside: label };
  }
  const follows = last(row, (run, than) => run.x < than.x);
  if (follows !== undefined) {
    return { at: runs.indexOf(follows), beside: follows };
  }
  const over = level.filter((run) => run.y <= field.top);
  const near = over.filter((run) => run.x < field.end && run.end > field.x);
  const above = last(near.length > 0 ? near : over, (run, than) => run.y >= than.y);
  return { at: above === undefined ? 0 : runs.indexOf(above) + 1 };
}

/** `runs`, in reading order, with the fields at their places. */
export function withFields(runs: readonly Run[], fields: readonly Field[]): readonly Run[] {
  const out = [...runs];
  for (const field of [...fields].sort((a, b) => a.top - b.top || a.x - b.x)) {
    const { at, beside } = placed(out, field);
    const size = beside?.size ?? field.size;
    const y = beside?.y ?? field.top + size;
    const x = beside !== undefined && beside.x < field.x ? Math.max(field.x, beside.end) : field.x;
    out.splice(at, 0, ...field.lines.map((line, index): Run => ({ text: line, x, end: Math.max(x, field.end), y: y + index * 1.2 * size, size, level: true })));
  }
  return out;
}
