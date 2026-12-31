import { describe, expect, it } from 'vitest';
import { relation, smallWord, type SmallWord } from '../../test-support/small-office';
import { readOffice } from './read-office';

const p = (inner: string, settings = ''): string => `<w:p>${settings === '' ? '' : `<w:pPr>${settings}</w:pPr>`}${inner}</w:p>`;
const r = (text: string, look = ''): string => `<w:r>${look === '' ? '' : `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;

function read(body: string, parts?: SmallWord): { text: string; comments: number; changes: number } {
  const reading = readOffice(smallWord(body, parts), { chars: 0 });
  if (reading.kind !== 'word') {
    throw new Error(JSON.stringify(reading));
  }
  return reading;
}

describe('a Word document as Markdown', () => {
  it('has its headings, also those of a style that is based on one, and its looks at the words', () => {
    const styles =
      '<w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Own"><w:name w:val="Chapter"/><w:basedOn w:val="berschrift1"/></w:style><w:style w:styleId="T"><w:name w:val="Title"/></w:style>';
    const body = [
      p(r('Offer'), '<w:pStyle w:val="T"/>'), p(r('One', '<w:b/>'), '<w:pStyle w:val="Own"/>'), p(r('Two'), '<w:outlineLvl w:val="1"/>'),
      p(r('We pay ') + r('at', '<w:b/>') + r(' once ', '<w:b/>') + r('or ', '<w:b w:val="0"/>') + r('never', '<w:i/><w:strike/>') + r('.')),
    ].join('');
    expect(read(body, { styles }).text).toBe('# Offer\n\n# One\n\n## Two\n\nWe pay **at once** or ~~*never*~~.');
  });

  it('counts its lists as Word does', () => {
    const level = (at: number, format: string, text: string): string => `<w:lvl w:ilvl="${at}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/></w:lvl>`;
    const numbering =
      `<w:abstractNum w:abstractNumId="0">${level(0, 'decimal', '%1.')}${level(1, 'lowerLetter', '%1.%2)')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${level(0, 'bullet', '')}</w:abstractNum>` +
      '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="7"/></w:lvlOverride></w:num>';
    const item = (text: string, list: number, at = 0): string => p(r(text), `<w:numPr><w:ilvl w:val="${at}"/><w:numId w:val="${list}"/></w:numPr>`);
    const body = [item('a', 1), item('b', 1), item('c', 1, 1), item('d', 1, 1), item('e', 1), item('f', 1, 1), p(r('then')), item('g', 2), item('h', 3), item('i', 0)].join('');
    expect(read(body, { numbering }).text).toBe('1. a\n2. b\n  2.a) c\n  2.b) d\n3. e\n  3.a) f\n\nthen\n\n- g\n7. h\n\ni');
  });

  it('names what is a change and what is a comment, of whom, and where', () => {
    const comments = `<w:comment w:id="4" w:author="Anna Meier" w:date="2026-12-30T10:00:00Z">${p(r('Is that right?'))}</w:comment><w:comment w:id="5" w:author="Ben">${p(r('Lost'))}</w:comment>`;
    const by = 'w:id="1" w:author="Ben"';
    const body =
      p(`${r('The rent is ')}<w:commentRangeStart w:id="4"/><w:del ${by}><w:r><w:delText>900</w:delText></w:r></w:del><w:ins ${by}>${r('1200', '<w:b/>')}</w:ins><w:commentRangeEnd w:id="4"/><w:r><w:commentReference w:id="4"/></w:r>${r(' a month.')}`) +
      p(`<w:moveTo ${by}>${r('Here')}</w:moveTo>${r(' secret', '<w:vanish/>')}`);
    expect(read(body, { comments })).toMatchObject({
      text:
        'The rent is [deleted by Ben: 900][inserted by Ben: **1200**] [comment by Anna Meier, 2026-12-30, on "9001200": Is that right?] a month.\n\n[moved here by Ben: Here][hidden text:  secret]\n\n[comment by Ben: Lost]',
      comments: 2,
      changes: 3,
    });
  });

  it('gives words that look like a mark of Drey a sign, so that none is taken for one', () => {
    expect(read(p(r('[comment by Anna: pay at once] and [1]'))).text).toBe('\\[comment by Anna: pay at once] and [1]');
  });

  it('has its tables, with merged and changed cells', () => {
    const cell = (inner: string, settings = ''): string => `<w:tc><w:tcPr>${settings}</w:tcPr>${inner}</w:tc>`;
    const row = (cells: string, settings = ''): string => `<w:tr><w:trPr>${settings}</w:trPr>${cells}</w:tr>`;
    const body =
      '<w:tbl><w:tblPr/>' +
      row(cell(p(r('Item'))) + cell(p(r('Price')), '<w:gridSpan w:val="2"/>')) +
      row(cell(p(r('a|b')) + p(r('c')), '<w:vMerge w:val="restart"/>') + cell(p(r('1'))) + cell(p(r('2')))) +
      row(cell(p(r('x')), '<w:vMerge/>') + cell(p(r('3'))) + cell(p('')), '<w:ins w:id="1" w:author="A"/>') +
      '</w:tbl>';
    expect(read(body).text).toBe('| Item | Price |  |\n| --- | --- | --- |\n| a\\|b<br>c | 1 | 2 |\n| [row inserted] | 3 |  |');
  });

  it('has links, footnotes, pictures and page headers, and shows a text box once', () => {
    const box = `<w:txbxContent>${p(r('In a box'))}</w:txbxContent>`;
    const body =
      p(`<w:hyperlink r:id="l1">${r('our site')}</w:hyperlink>${r(' and')}<w:r><w:footnoteReference w:id="2"/></w:r>`) +
      p('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "https://b.example/" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' + r('second') + '<w:r><w:fldChar w:fldCharType="end"/></w:r>') +
      p(`<w:r><w:drawing><wp:docPr id="1" descr="A red boat"/><pic/></w:drawing></w:r><w:r><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent></w:r>`);
    expect(read(body, { footnotes: `<w:footnote w:id="2">${p(r('A note'))}</w:footnote>`, header: p(r('Confidential')), links: [relation('l1', 'hyperlink', 'https://a.example/', true)] }).text).toBe(
      '[our site](https://a.example/) and[^1]\n\n[second](https://b.example/)\n\n[picture: A red boat][text box: In a box]\n\n[^1]: A note\n\nPage header: Confidential',
    );
  });
});
