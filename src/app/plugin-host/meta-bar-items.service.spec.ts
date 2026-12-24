import { TestBed } from '@angular/core/testing';
import { MetaBarItemsService } from './meta-bar-items.service';
import { OpenDocsStore } from '../services/open-docs.store';

/** req-677: the document's one primary meta-bar action, whichever plugin set it (SDK 1.112; the hand-over seam reads it). */
describe('MetaBarItemsService.primaryAction', () => {
  let svc: MetaBarItemsService;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: OpenDocsStore, useValue: { docs: () => [{ key: 'v1::concepts/nuts.md' }] } }] });
    svc = TestBed.inject(MetaBarItemsService);
  });

  it("hands out the primary button's label, params and its own callback; a secondary button or none gives null", () => {
    const run = vi.fn();
    expect(svc.primaryAction('v1', 'concepts/nuts.md')).toBeNull();
    svc.set('other', 'v1', 'concepts/nuts.md', { labelKey: 'x', button: { labelKey: 'concept.build.built', run: () => undefined } });
    expect(svc.primaryAction('v1', 'concepts/nuts.md')).toBeNull();
    svc.set('tickets', 'v1', 'concepts/nuts.md', { labelKey: '', params: { count: 2 }, button: { labelKey: 'concept.build.action', primary: true, run } });
    const action = svc.primaryAction('v1', 'concepts/nuts.md');
    expect(action).toMatchObject({ labelKey: 'concept.build.action', params: { count: 2 } });
    action?.run();
    expect(run).toHaveBeenCalledTimes(1);
    expect(svc.primaryAction(null, 'concepts/nuts.md')).toBeNull();
  });

  it('a primary button that is disabled (disabledKey) is no primary action', () => {
    svc.set('tickets', 'v1', 'concepts/nuts.md', { labelKey: '', button: { labelKey: 'concept.build.action', primary: true, disabledKey: 'concept.build.disabled', run: vi.fn() } });
    expect(svc.primaryAction('v1', 'concepts/nuts.md')).toBeNull();
    svc.set('tickets', 'v1', 'concepts/nuts.md', { labelKey: '', button: { labelKey: 'concept.build.action', primary: true, run: vi.fn() } });
    expect(svc.primaryAction('v1', 'concepts/nuts.md')).toMatchObject({ labelKey: 'concept.build.action' });
  });
});
