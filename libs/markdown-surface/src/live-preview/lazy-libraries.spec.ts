// @vitest-environment jsdom
import { lazyLibrary } from './lazy-library';
import { renderMathToHtml } from './math-widget';

// The two libraries themselves are not mocked here: the specs of this suite share one module registry per worker, so a
// widget whose library an earlier file has loaded would never load it again.
describe('a library loaded with its first use', () => {
  it('is loaded once for uses at the same time and later', async () => {
    const load = vi.fn(async () => 'library');
    const library = lazyLibrary(load);
    expect(load).not.toHaveBeenCalled();
    expect(await Promise.all([library(), library()])).toEqual(['library', 'library']);
    expect(await library()).toBe('library');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('is loaded again after a load that failed, as of a chunk that could not be fetched', async () => {
    const load = vi.fn(async () => 'library').mockRejectedValueOnce(new Error('chunk not loaded'));
    const library = lazyLibrary(load);
    await expect(library()).rejects.toThrow('chunk not loaded');
    await expect(library()).resolves.toBe('library');
  });

  it('links the stylesheet of formulas once', async () => {
    await renderMathToHtml('x', false);
    await renderMathToHtml('y', false);
    expect(document.querySelectorAll('#drey-katex-css')).toHaveLength(1);
  });
});
