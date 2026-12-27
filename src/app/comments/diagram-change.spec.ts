// @vitest-environment jsdom
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService } from '../i18n';
import { DiagramChange } from './diagram-change';
import { diagramDiff } from './diagram-diff';
import { DiagramChangesService, type DiagramChangeCard } from './diagram-changes.service';

/** req-832 (board J): a diagram Pia changed — the row in its tab, what changed in colour, Before, Keep, Restore. */
describe('DiagramChange — the diagram’s row in its tab (req-832)', () => {
  const cell = (id: string, label: string, x: number): string =>
    `<mxCell id="${id}" value="${label}" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="100" height="40" as="geometry"/></mxCell>`;
  const model = (...cells: string[]): string => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel>`;
  const BEFORE = model(cell('a', 'Work view', 0));
  const AFTER = model(cell('a', 'Work view', 0), cell('x', 'Export job', 200));

  let accept: ReturnType<typeof vi.fn>;
  let reject: ReturnType<typeof vi.fn>;
  const cards = signal<DiagramChangeCard[]>([]);

  beforeEach(async () => {
    accept = vi.fn(async () => undefined);
    reject = vi.fn(async () => undefined);
    cards.set([
      {
        record: { id: 'd1', author: 'Pia', text: '', timestamp: new Date().toISOString(), resolved: false, x_drey_previous: BEFORE } as DiagramChangeCard['record'],
        current: AFTER,
        restorable: true,
        diff: await diagramDiff('export-flow.drawio', BEFORE, AFTER),
      },
    ]);
    TestBed.configureTestingModule({
      providers: [
        { provide: DiagramChangesService, useValue: { cards, target: signal({ vaultId: 'v1', path: 'Chestnut/export-flow.drawio' }), accept, reject } },
        { provide: I18nService, useValue: { t: (key: string, p?: Record<string, unknown>) => (p?.['author'] !== undefined ? `${String(p['author'])} changed` : key), formatDate: () => '', lookup: (key: string) => key } },
      ],
    });
  });

  it('the row: who, Before, Keep and Restore; the new box in colour, nothing labelled', () => {
    const fixture = TestBed.createComponent(DiagramChange);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.meta')?.textContent).toBe('Chestnut/export-flow.drawio');
    expect(root.querySelector('.drow .who')?.textContent).toBe('Pia changed');
    expect(root.querySelectorAll('.part.added').length).toBe(1);
    expect(root.querySelectorAll('.part.same').length).toBe(1);
    expect(root.textContent).not.toContain('new');
    (root.querySelector('[title="comments.diagram.keep"]') as HTMLElement).click();
    expect(accept).toHaveBeenCalledWith('d1');
    (root.querySelector('[title="comments.diagram.restore"]') as HTMLElement).click();
    expect(reject).toHaveBeenCalledWith('d1');
  });

  it('Before shows the earlier version in its place while it is on', () => {
    const fixture = TestBed.createComponent(DiagramChange);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const before = root.querySelector<HTMLButtonElement>('.before')!;
    before.click();
    fixture.detectChanges();
    expect(before.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelectorAll('.part').length).toBe(1);
    before.click();
    fixture.detectChanges();
    expect(root.querySelectorAll('.part').length).toBe(2);
  });
});
