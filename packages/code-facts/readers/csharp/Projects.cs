using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace CodeFacts;

/// <summary>Puts the files of a commit together as projects, as far as their project files say it in plain text.</summary>
public sealed class Projects(IReadOnlyDictionary<string, string> texts, Framework framework)
{
    /// <summary>The name of the files that lie below no project.</summary>
    private const string None = "";

    private static readonly string[] Symbols =
    [
        "NET", "NETCOREAPP", "NET10_0", "TRACE", .. Enumerable.Range(5, 6).Select(n => $"NET{n}_0_OR_GREATER"),
        .. new[] { "1_0", "1_1", "2_0", "2_1", "2_2", "3_0", "3_1" }.Select(version => $"NETCOREAPP{version}_OR_GREATER"),
    ];

    private static readonly CSharpParseOptions Language = new(LanguageVersion.Preview, DocumentationMode.Parse, SourceCodeKind.Regular);

    private readonly Dictionary<string, CSharpCompilation> made = new();
    private readonly Dictionary<string, ProjectFile> files = new();
    private readonly Dictionary<string, List<string>> sources = new();
    private readonly HashSet<string> busy = new();

    /// <summary>The projects another one needs and nobody read: those of tests, tools and other languages.</summary>
    public List<ImportGap> Lost { get; } = new();

    public IReadOnlyCollection<CSharpCompilation> All()
    {
        var byFolder = Ending(".csproj").GroupBy(ProjectFile.FolderOf).ToDictionary(group => group.Key, group => group.ToList());
        foreach (var file in Ending(".cs"))
        {
            var folder = ProjectFile.FolderOf(file);
            while (folder != "" && !byFolder.ContainsKey(folder)) folder = ProjectFile.FolderOf(folder);
            // Which files of a folder belong to which of two projects in it is in conditions nobody follows: each gets them all.
            foreach (var project in byFolder.GetValueOrDefault(folder, [None])) SourcesOf(project).Add(file);
        }
        foreach (var project in byFolder.Values.SelectMany(all => all))
        {
            SourcesOf(project).AddRange(FileOf(project).Takes.Where(file => file.EndsWith(".cs", StringComparison.Ordinal) && texts.ContainsKey(file)).Except(SourcesOf(project)).ToList());
        }
        foreach (var project in sources.Keys.Where(project => project != None).ToList())
        {
            Lost.AddRange(FileOf(project).Needs.Where(file => !texts.ContainsKey(file)).Select(file => new ImportGap(project, file[(file.LastIndexOf('/') + 1)..], file)));
        }
        foreach (var project in sources.Keys.ToList()) Make(project);
        return made.Values;
    }

    private List<string> SourcesOf(string project) => sources.TryGetValue(project, out var list) ? list : sources[project] = new();

    private IEnumerable<string> Ending(string end) => texts.Keys.Where(file => file.EndsWith(end, StringComparison.Ordinal)).Order(StringComparer.Ordinal);

    /// <summary>Null = the project needs itself, by way of others: it goes without that one.</summary>
    private CSharpCompilation? Make(string project)
    {
        if (made.TryGetValue(project, out var known)) return known;
        if (!busy.Add(project)) return null;
        var others = new Dictionary<string, CSharpCompilation>();
        if (project != None) NeededBy(project, others);
        var isWeb = project != None && (FileOf(project).IsWeb || others.Keys.Any(other => FileOf(other).IsWeb));
        var references = (isWeb ? framework.Basic.AddRange(framework.Web) : framework.Basic).AddRange(others.Values.Select(other => (MetadataReference)other.ToMetadataReference()));
        // An application and not a library, so that statements at the top of a file are read.
        var options = new CSharpCompilationOptions(OutputKind.ConsoleApplication, allowUnsafe: true, concurrentBuild: false);
        return made[project] = CSharpCompilation.Create(project == None ? "loose" : project.Replace('/', '.'), TreesOf(project), references, options);
    }

    /// <summary>What a needed project needs is seen too.</summary>
    private void NeededBy(string project, Dictionary<string, CSharpCompilation> found)
    {
        foreach (var file in FileOf(project).Needs)
        {
            if (found.ContainsKey(file) || !texts.ContainsKey(file) || Make(file) is not { } other) continue;
            found[file] = other;
            NeededBy(file, found);
        }
    }

    private ProjectFile FileOf(string project) => files.TryGetValue(project, out var file) ? file : files[project] = new(project, texts);

    private List<SyntaxTree> TreesOf(string project)
    {
        var language = Language.WithPreprocessorSymbols(project == None ? Symbols : [.. Symbols, .. FileOf(project).Symbols]);
        var trees = SourcesOf(project).Select(file => CSharpSyntaxTree.ParseText(texts[file], language, file)).ToList();
        var usings = project == None ? [] : FileOf(project).Usings;
        if (usings.Count > 0) trees.Add(CSharpSyntaxTree.ParseText(string.Concat(usings.Select(one => $"global using {one};\n")), language, ""));
        return trees;
    }
}
