import { TestBed } from '@angular/core/testing';
import { PdfPageRequests } from '../../pdf-viewer';
import { EditorService } from '../../services/editor.service';
import { VaultService } from '../../vault';
import { LinkLocator } from './link-locator.service';
import { WikilinkService } from './wikilink.service';

describe('a click on a wikilink that names a PDF page', () => {
  const openFileAt = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { openFileAt } },
        { provide: VaultService, useValue: { activeVaultId: () => 'v1' } },
        { provide: LinkLocator, useValue: { locate: (target: string) => ({ path: target, vaultId: 'v1' }), revision: () => 0 } },
      ],
    });
  });

  it('asks the tab of the file for that page', async () => {
    await TestBed.inject(WikilinkService).open('docs/x.pdf', 'page=3', 'v1', 'a.md');
    expect(openFileAt).toHaveBeenCalledWith('docs/x.pdf', 1, 'v1');
    expect(TestBed.inject(PdfPageRequests).of('v1::docs/x.pdf')?.page).toBe(3);
  });

  it('asks for no page without one', async () => {
    await TestBed.inject(WikilinkService).open('docs/y.pdf', null, 'v1', 'a.md');
    expect(TestBed.inject(PdfPageRequests).of('v1::docs/y.pdf')).toBeNull();
  });
});
