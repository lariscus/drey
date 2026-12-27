import { describe, expect, it } from 'vitest';
import { withoutRemotePictures } from './picture-line';

const written = (text: string, before = ''): string => withoutRemotePictures(before, text);

describe('a picture of the web in a text of the model', () => {
  it.each([
    ['![a](https://x.example/a.png)', '[a](https://x.example/a.png)'],
    ['![a](//x.example/a.png "t")', '[a](//x.example/a.png "t")'],
    ['![a](<HTTP://x.example/a b.png>)', '[a](<HTTP://x.example/a b.png>)'],
    ['[![a](https://x.example/a.png)](https://x.example)', '[[a](https://x.example/a.png)](https://x.example)'],
    ['![a][p]\n\n[p]: https://x.example/a.png', '[a][p]\n\n[p]: https://x.example/a.png'],
    ['![p]\n\n[p]: https://x.example/a.png', '[p]\n\n[p]: https://x.example/a.png'],
    ['text <img alt="a" src="https://x.example/a.png"> on', 'text <a href="https://x.example/a.png">picture</a> on'],
    ['<p>\n<img src=//x.example/a.png>\n</p>', '<p>\n<a href="https://x.example/a.png">picture</a>\n</p>'],
    ['![a](&#104;ttps://x.example/a.png)', '[a](&#104;ttps://x.example/a.png)'],
    ['<img alt="a>b" src="&#x68;ttps&colon;//x.example/a.png">', '<a href="https://x.example/a.png">picture</a>'],
  ])('%s is a link', (text, link) => {
    expect(written(text)).toBe(link);
  });

  it.each(['![a](attachments/a.png)', '![see https://x.example/b.png](attachments/a.png)', '`![a](https://x.example/a.png)`', '```\n![a](https://x.example/a.png)\n```', '[a](https://x.example/a.png)', '![[a.png]] https://x.example', '<b>https://x.example</b>', '<img a" src=https://x.example/a.png>'])('%s stays', (text) => {
    expect(written(text)).toBe(text);
  });

  it('stays where the note had it before', () => {
    const his = '![a](https://x.example/a.png)';
    expect(written(`${his} new`, his)).toBe(`${his} new`);
  });
});
