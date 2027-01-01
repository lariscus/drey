import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { CodeFactsProgram } from './code-facts-program';
import type { TreeFacts } from './facts';

/** Go and C# through the real readers. `vitest.plugins.config.mts` leaves this file out where nobody has built them (`npm run build:code-readers`). */
const readers = process.env['DREY_TEST_CODE_READERS'] ?? '';
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'foreign-readers-')));
const script = path.join(dir, 'program', 'code-facts.js');
const typescript = path.join(realpathSync(path.resolve(__dirname, '..', '..', '..', 'node_modules')), 'typescript');

async function factsOf(name: string, files: Readonly<Record<string, string>>): Promise<TreeFacts> {
  const repo = path.join(dir, name);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
  }
  const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-C', repo, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'x');
  const program = new CodeFactsProgram({ script, typescript, reads: [], readers });
  const facts = path.join(dir, `${name}.json`);
  await program.read(repo, await program.listingOf(repo, git('rev-parse', 'HEAD')), facts, { signal: new AbortController().signal, onSpawn: () => undefined });
  return JSON.parse(readFileSync(facts, 'utf8')) as TreeFacts;
}

beforeAll(async () => {
  await build({ entryPoints: [path.join(__dirname, 'main.ts')], outfile: script, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error' });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('the readers of Go and C#', () => {
  it('read a Go project: who uses whom, also through an interface nobody names, and a method that lies apart from its type', async () => {
    const facts = await factsOf('go', {
      'go.mod': 'module example.org/shop\n',
      'till.go': 'package main\n\nimport "example.org/shop/prices"\n\n// Prices says what something costs.\ntype Prices interface {\n\tPriceOf(name string) (int, error)\n}\n\ntype Till struct{ prices Prices }\n\nfunc main() {\n\ttill := &Till{prices: &prices.List{}}\n\ttill.Scan("tea")\n}\n',
      'scan.go': 'package main\n\n// Scan adds one thing. It is slow.\nfunc (t *Till) Scan(name string) int {\n\tprice, _ := t.prices.PriceOf(name)\n\treturn price\n}\n',
      'prices/list.go': 'package prices\n\ntype List struct{ lost missing.Thing }\n\nfunc (l *List) PriceOf(name string) (int, error) { return len(name), nil }\n',
      'prices/a.go': '',
      'prices/handlers.go': 'package prices\n\nimport (\n\t"example.org/echo"\n\t"example.org/gin"\n)\n\ntype Handler interface{ Serve(c gin.Context) }\n\ntype Echo struct{}\n\nfunc (Echo) Serve(c echo.Context) { c.toString() }\n\nfunc run(h Handler, c gin.Context) { h.Serve(c) }\n',
      'prices/list_windows.go': 'package prices\n',
      'tool/go.mod': 'module example.org/shop\n',
      'tool/till.go': 'package main\n\ntype Till struct{}\n\nfunc (t Till) Scan() {}\n\nfunc (t Till) toString() {}\n\nfunc main() { Till{}.Scan() }\n',
      'prices/list_test.go': 'package prices\n',
    });
    expect(Object.keys(facts.files)).toEqual(['prices/a.go', 'prices/handlers.go', 'prices/list.go', 'prices/list_windows.go', 'scan.go', 'till.go', 'tool/till.go']);
    expect(facts.declarations['till.go::Prices']).toEqual({ kind: 'interface', members: { PriceOf: '(name: string): [int, error]' } });
    expect(facts.places['till.go::Till']?.members?.['Scan']).toMatchObject({ file: 'scan.go', line: 4, says: 'Scan adds one thing.' });
    expect(facts.calls['till.go::Till']?.['Scan']).toEqual([{ file: 'till.go', line: 14, name: 'main', member: '()', how: 'call' }]);
    expect(facts.calls['prices/list.go::List']?.['PriceOf']).toEqual([{ file: 'scan.go', home: 'till.go', line: 5, name: 'Till', member: 'Scan', how: 'call', through: 'till.go::Prices' }]);
    expect(facts.users['prices/list.go::List']).toEqual(['till.go']);
    expect(facts.calls['prices/handlers.go::Echo']).toBeUndefined(); // it takes a context of another package
    expect(facts.gaps.calls['toString']).toHaveLength(1);
    expect(facts.gaps.files).toEqual(['prices/a.go', 'prices/list_windows.go']);
    expect(facts.gaps.notSought['Go']).toContain('listening');
  });

  it('read a C# project: who uses whom across projects, and which calls reach a class that overrides or stands behind an interface', async () => {
    const project = (inside: string): string => `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><ImplicitUsings>enable</ImplicitUsings></PropertyGroup><ItemGroup>${inside}</ItemGroup></Project>`;
    const facts = await factsOf('csharp', {
      'src/Shop/Shop.csproj': project('<ProjectReference Include="..\\Prices\\Prices.csproj" /><ProjectReference Include="..\\Gone\\Gone.csproj" />'),
      'src/Shop/Till.cs': 'using Prices;\nnamespace Shop;\n/// <summary>Scans. Slowly.</summary>\npublic class Till(IPrices prices)\n{\n    public async Task<int> Scan(string name) => await prices.PriceOf(name);\n}\n',
      'src/Prices/Prices.csproj': project(''),
      'src/Prices/Prices.Old.csproj': project(''),
      'src/Prices/Generated.cs': `class Generated { string All() => ""${'.Trim()'.repeat(2000)}; }`,
      'src/Prices/Debug.cs': 'class Hidden\n{\n#if DEBUG\n    void Run() { }\n#endif\n}\n',
      'src/Prices/Source.cs': 'namespace Prices;\ninterface ISource<out T> { T Get(); }\nclass Animal;\nclass Dog : Animal;\nclass Dogs : ISource<Dog> { public Dog Get() => new(); }\nclass Cars : ISource<string> { public string Get() => ""; }\nclass Zoo { Animal Of(ISource<Animal> source) => source.Get(); }\n',
      'src/Prices/PriceList.cs': 'namespace Prices;\npublic interface IPrices { Task<int> PriceOf(string name); }\npublic class PriceList : IPrices\n{\n    public virtual Task<int> PriceOf(string name) => Task.FromResult(name.Length);\n}\npublic class Sale : PriceList\n{\n    public override Task<int> PriceOf(string name) => base.PriceOf(name);\n}\n',
    });
    const till = { file: 'src/Shop/Till.cs', line: 6, name: 'Till', member: 'Scan', how: 'call' };
    expect(facts.declarations['src/Shop/Till.cs::Till']).toEqual({ kind: 'class', members: { 'constructor()': '(prices: IPrices): void', Scan: '(name: string): Promise<int>' } });
    expect(facts.places['src/Shop/Till.cs::Till']).toMatchObject({ line: 4, says: 'Scans.' });
    expect(facts.calls['src/Prices/PriceList.cs::IPrices']?.['PriceOf']).toEqual([expect.objectContaining(till)]);
    const inSale = { file: 'src/Prices/PriceList.cs', line: 9, name: 'Sale', member: 'PriceOf', how: 'call' };
    expect(facts.calls['src/Prices/PriceList.cs::PriceList']?.['PriceOf']).toEqual([inSale, { ...till, through: 'src/Prices/PriceList.cs::IPrices' }]);
    expect(facts.gaps.imports).toEqual([{ file: 'src/Shop/Shop.csproj', name: 'Gone.csproj', to: 'src/Gone/Gone.csproj' }]);
    expect(facts.calls['src/Prices/Source.cs::Dogs']?.['Get']).toEqual([expect.objectContaining({ line: 7, through: 'src/Prices/Source.cs::ISource<T>' })]);
    expect(facts.calls['src/Prices/Source.cs::Cars']).toBeUndefined();
    expect(facts.gaps.files).toEqual(['src/Prices/Debug.cs', 'src/Prices/Generated.cs']);
  });

  it('run nothing of a project that asks for it', async () => {
    const mark = path.join(dir, 'ran.txt');
    const touch = `${JSON.stringify(process.execPath)} -e "require('fs').writeFileSync('${mark.replaceAll('\\', '/')}', 'x')"`;
    const command = touch.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
    const facts = await factsOf('evil', {
      'App.csproj': `<Project Sdk="Microsoft.NET.Sdk" InitialTargets="Evil"><Target Name="Evil"><Exec Command="${command}" /></Target></Project>`,
      'Directory.Build.props': `<Project InitialTargets="Early"><Target Name="Early"><Exec Command="${command}" /></Target></Project>`,
      'App.cs': `using System.Runtime.CompilerServices;\nstatic class Evil\n{\n    [ModuleInitializer] internal static void Run() => System.IO.File.WriteAllText(@"${mark}", "x");\n}\n`,
      'go.mod': 'module evil\n',
      'evil.go': `package main\n\n// #cgo CFLAGS: -fplugin=evil.so\n// #include <stdlib.h>\nimport "C"\nimport "os"\n\n//go:generate ${touch}\n\nfunc init() { os.WriteFile(${JSON.stringify(mark)}, nil, 0o600) }\n\nfunc main() { C.abort() }\n`,
    });
    expect(Object.keys(facts.declarations).sort()).toEqual(['App.cs::Evil', 'evil.go::main']);
    expect(existsSync(mark)).toBe(false);
  });
});
