import { filePlaces } from './file-links';

const first = (text: string): string[] => filePlaces(text).map((place) => `${place.paths[0]!.path} ${place.line}:${place.column ?? '-'}`);

describe('files named in output', () => {
  it('reads what tsc, eslint, vitest, dotnet and go print', () => {
    expect(first('src/a.ts(12,5): error TS2322: no')).toEqual(['src/a.ts 12:5']);
    expect(first('src/a.ts:12:5 - error TS2322: no')).toEqual(['src/a.ts 12:5']);
    expect(first(' ❯ src/a.spec.ts:7:3')).toEqual(['❯ src/a.spec.ts 7:3']);
    expect(filePlaces(' ❯ src/a.spec.ts:7:3')[0]!.paths.map((one) => one.path)).toContain('src/a.spec.ts');
    expect(first('./main.go:4: undefined: x')).toEqual(['./main.go 4:-']);
    expect(first('Program.cs(10): warning')).toEqual(['Program.cs 10:-']);
  });

  it('takes a path with a drive letter whole, spaces and brackets in it, and from nowhere else', () => {
    const line = '    at run (C:\\My Work (x86)\\app\\a.js:3:4)';
    expect(filePlaces(line)[0]!.paths).toEqual([{ path: 'C:\\My Work (x86)\\app\\a.js', start: line.indexOf('C:') }]);
    expect(first('file:///D:/a b/c.ts:2')).toEqual(['D:/a b/c.ts 2:-']);
    expect(first('C:\\a.ts:3 D:\\b.ts:4')).toEqual(['C:\\a.ts 3:-', 'D:\\b.ts 4:-']);
  });

  it('takes no address of the web for a file', () => {
    expect(filePlaces('http://localhost:3000/a')).toEqual([]);
  });
});
