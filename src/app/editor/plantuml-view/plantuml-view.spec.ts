// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import type { PlantUmlJob, PlantUmlOutcome } from '@markdown-surface/live-preview';
import type { PlantUmlRender } from '../../../../shared/ipc-api';
import { ImageLightboxService } from '../../image-viewer';
import { outcomeOf, PlantUmlService } from '../../services/plantuml.service';
import { PlantUmlView } from './plantuml-view';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect/></svg>';

class FakePlantUml {
  readonly sources: string[] = [];
  cancelled = 0;
  private answer: (o: PlantUmlOutcome) => void = () => undefined;

  render(source: string): PlantUmlJob {
    this.sources.push(source);
    return {
      outcome: new Promise<PlantUmlOutcome>((resolve) => (this.answer = resolve)),
      cancel: () => {
        this.cancelled++;
        this.answer({ cancelled: true });
      },
    };
  }

  reply(outcome: PlantUmlOutcome): void {
    this.answer(outcome);
  }
}

describe('PlantUmlView (req-654c)', () => {
  let fake: FakePlantUml;
  let zoomed: string[];

  beforeEach(() => {
    fake = new FakePlantUml();
    zoomed = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: PlantUmlService, useValue: fake },
        { provide: ImageLightboxService, useValue: { open: (src: string) => zoomed.push(src) } },
      ],
    });
  });

  function mount(source: string, compact = false) {
    const fixture = TestBed.createComponent(PlantUmlView);
    fixture.componentRef.setInput('source', source);
    fixture.componentRef.setInput('compact', compact);
    fixture.detectChanges();
    return fixture;
  }

  it('renders the source and shows the diagram as an image with a full-view button', async () => {
    const fixture = mount('A -> B');
    const root = fixture.nativeElement as HTMLElement;
    expect(fake.sources).toEqual(['A -> B']);
    expect(root.querySelector('.puml-pending')?.textContent).toContain('Rendering diagram…');
    fake.reply({ svg: SVG });
    await fixture.componentInstance.idle();
    fixture.detectChanges();
    expect(root.querySelector<HTMLImageElement>('img.puml-img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    root.querySelector<HTMLButtonElement>('.puml-zoom')!.click();
    expect(zoomed).toHaveLength(1);
  });

  it('without a renderer shows the source and the quiet line; compact leaves the line out', async () => {
    const fixture = mount('A -> B');
    fake.reply({ unavailable: true });
    await fixture.componentInstance.idle();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.puml-source')?.textContent).toBe('A -> B');
    expect(root.querySelector('.puml-note')?.textContent).toBe('PlantUML needs Java and plantuml.jar');

    const compact = mount('A -> B', true);
    fake.reply({ unavailable: true });
    await compact.componentInstance.idle();
    compact.detectChanges();
    expect((compact.nativeElement as HTMLElement).querySelector('.puml-note')).toBeNull();
  });

  it('a failure names the message; the stop button and a new source cancel the running render', async () => {
    const fixture = mount('A -> B');
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.puml-stop')!.click();
    expect(fake.cancelled).toBe(1);
    await fixture.componentInstance.idle();

    fixture.componentRef.setInput('source', 'A -> C');
    fixture.detectChanges();
    fixture.componentRef.setInput('source', 'A -> D');
    fixture.detectChanges();
    expect(fake.cancelled).toBe(2);
    fake.reply({ error: 'broken jar' });
    await fixture.componentInstance.idle();
    fixture.detectChanges();
    expect(root.querySelector('.puml-note')?.textContent).toBe('PlantUML: broken jar');
  });
});

describe('outcomeOf', () => {
  it('translates each IPC answer', () => {
    const cases: [PlantUmlRender, PlantUmlOutcome][] = [
      [{ kind: 'svg', svg: SVG }, { svg: SVG }],
      [{ kind: 'unavailable', missing: 'java' }, { unavailable: true }],
      [{ kind: 'error', message: 'x' }, { error: 'x' }],
      [{ kind: 'cancelled' }, { cancelled: true }],
    ];
    for (const [render, outcome] of cases) {
      expect(outcomeOf(render)).toEqual(outcome);
    }
  });
});
