// @vitest-environment jsdom
import { listNode, parseListItem, type ListItem } from './transcript-list';

function html(text: string): string {
  const [first, ...rest] = text.split('\n').map((line) => parseListItem(line) as ListItem);
  return listNode(first!, rest, (parent, t) => parent.append(t)).outerHTML;
}

describe("the chat's lists (req-989)", () => {
  it('nests an item two columns further in, and comes back out', () => {
    expect(html('- a\n  - b\n    - c\n- d')).toBe('<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>');
  });

  it('nests bullets under a number and keeps the count', () => {
    expect(html('3. a\n   - b\n4. c')).toBe('<ol start="3"><li>a<ul><li>b</li></ul></li><li>c</li></ol>');
  });

  it('takes a tab as a level and one column as none', () => {
    expect(html('- a\n\t- b\n - c')).toBe('<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>');
  });

  it('opens a second list beside the first when the marker changes inside an item', () => {
    expect(html('- a\n  - b\n  1. c')).toBe('<ul><li>a<ul><li>b</li></ul><ol><li>c</li></ol></li></ul>');
  });

  it('reads no item where there is no marker', () => {
    expect(parseListItem('-a')).toBeNull();
    expect(parseListItem('a - b')).toBeNull();
  });
});
