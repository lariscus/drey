import { describe, expect, it } from 'vitest';
import { contentOf } from './page-content';

const AT = 'https://fjord.example/trips/thisted?day=1';
const pictures = (html: string) => contentOf(html, AT).pictures;

describe('the pictures of a page', () => {
  it('carry the whole address, of several sizes the largest, and answer to each of them', () => {
    expect(pictures('<img src="a.jpg" srcset="a-400.jpg 400w, /big/a.jpg 1600w" alt="The &amp; harbour">')).toEqual([
      { address: 'https://fjord.example/big/a.jpg', addresses: ['https://fjord.example/trips/a.jpg', 'https://fjord.example/trips/a-400.jpg', 'https://fjord.example/big/a.jpg'], words: 'The & harbour' },
    ]);
  });

  it('are found where the page loads them late, in a picture element, and where it names one for others', () => {
    const html = '<head><meta property="og:image" content="https://cdn.example/share.png"></head><img src="data:image/gif;base64,R0" data-src="late.jpg"><picture><source srcset="wide.webp 2000w"><img src="small.jpg"></picture><img src="last.jpg">';
    expect(pictures(html).map(({ address }) => address)).toEqual(['https://cdn.example/share.png', 'https://fjord.example/trips/late.jpg', 'https://fjord.example/trips/wide.webp', 'https://fjord.example/trips/last.jpg']);
  });

  it('take the words under them over their description', () => {
    expect(pictures('<figure><img src="a.jpg" alt="x"><figcaption>Evening, <b>photo:</b> M. Holm</figcaption></figure><img src="b.jpg" alt="b">').map(({ words }) => words)).toEqual(['Evening, photo: M. Holm', 'b']);
  });

  it('follow the base of the page, and are none of a script, a comment or an address of another kind', () => {
    expect(pictures('<base href="/img/"><script>"<img src=s.jpg>"</script><!-- <img src=c.jpg> --><img src="javascript:x"><img src="file:///c:/a.png"><img src=ok.png>').map(({ address }) => address)).toEqual(['https://fjord.example/img/ok.png']);
  });

  it('are read in a time that grows with the page', () => {
    const started = performance.now();
    pictures('<img src="'.repeat(60_000));
    pictures('<'.repeat(600_000));
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe('the text of a page', () => {
  it('holds every line, the footer too, and nothing of a script', () => {
    expect(contentOf('<head><title>T</title></head><body><p>One <i>two</i></p><script>no()</script><footer>&copy; 2026 M. Holm<br>CC BY 4.0</footer></body>', AT).lines).toEqual(['One two', '© 2026 M. Holm', 'CC BY 4.0']);
  });
});
