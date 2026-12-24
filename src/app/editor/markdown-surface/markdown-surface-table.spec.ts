import { ApplicationRef, ComponentRef, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createComponent } from '@angular/core';
import { DreyApi } from '../../../../shared/ipc-api';
import { normalizeAppConfig } from '../../../../shared/app-config';
import { MarkdownSurface } from './markdown-surface';

const TABLE = [
  '| ID | Task | Hours |',
  '| --- | --- | --- |',
  '| 1 | Setup | 3 |',
  '|  | Total | =SUM(Hours) |',
  '|  | Check | =Nope |',
  '|  | Divide | =1/0 |',
].join('\n');

/** req-597: the surface hands the catalog's reasons for a cell formula's errors to the table widget, which shows the values. */
describe('MarkdownSurface table formulas (req-597)', () => {
  beforeEach(() => {
    window.dreyApi = { getConfig: () => Promise.resolve(normalizeAppConfig({})) } as unknown as DreyApi;
  });
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  function mount(doc: string): { ref: ComponentRef<MarkdownSurface>; cell: (row: number, col: number) => HTMLTableCellElement } {
    const element = document.createElement('div');
    document.body.append(element);
    const ref = createComponent(MarkdownSurface, {
      environmentInjector: TestBed.inject(EnvironmentInjector),
      hostElement: element,
    });
    TestBed.inject(ApplicationRef).attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();
    ref.instance.loadDocument(doc);
    const cells = [...element.querySelectorAll<HTMLTableCellElement>('.lp-table td')];
    return { ref, cell: (row, col) => cells[row * 3 + col] };
  }

  it('shows the value of a formula and names an error with the reason from the catalog', () => {
    const { ref, cell } = mount(TABLE);
    expect(cell(0, 2).textContent).toBe('3');
    expect(cell(1, 2).textContent).toBe('3');
    expect(cell(1, 2).classList.contains('lp-formula-error')).toBe(false);
    expect(cell(2, 2).textContent).toBe('#ERR');
    expect(cell(2, 2).classList.contains('lp-formula-error')).toBe(true);
    expect(cell(2, 2).title).toBe('Unknown column');
    expect(cell(3, 2).title).toBe('Division by zero');
    ref.destroy();
  });

  it('keeps the formula as the source of the cell', () => {
    const { ref } = mount(TABLE);
    expect(ref.instance.getContent()).toContain('|  | Total | =SUM(Hours) |');
    ref.destroy();
  });
});
