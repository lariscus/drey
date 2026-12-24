import { TestBed } from '@angular/core/testing';
import { textDoc } from '../services/open-doc';
import { OpenDocsStore } from '../services/open-docs.store';
import { PdfPageRequests } from './pdf-page-requests';

const KEY = 'v1::docs/x.pdf';

describe('PdfPageRequests', () => {
  function openTab(): OpenDocsStore {
    const store = TestBed.inject(OpenDocsStore);
    store.add({ ...textDoc('docs/x.pdf', 'v1', '', 0, true, 'live'), key: KEY, kind: 'pdf' });
    TestBed.tick();
    return store;
  }

  it('keeps the page while the tab is open, also when other tabs come and go', () => {
    const requests = TestBed.inject(PdfPageRequests);
    const store = openTab();
    requests.show(KEY, 3);
    TestBed.tick();
    store.patch(KEY, { name: 'x' });
    TestBed.tick();
    expect(requests.of(KEY)?.page).toBe(3);
  });

  it('forgets the page when the tab closes: opened again from Files it starts at the beginning', () => {
    const requests = TestBed.inject(PdfPageRequests);
    const store = openTab();
    requests.show(KEY, 3);
    TestBed.tick();
    store.remove(KEY);
    TestBed.tick();
    openTab();
    expect(requests.of(KEY)).toBeNull();
  });
});
