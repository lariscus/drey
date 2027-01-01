using System.Xml;
using System.Xml.Linq;
using Microsoft.CodeAnalysis.CSharp;

namespace CodeFacts;

/// <summary>
/// What a `.csproj` says, with the `Directory.Build.props` above it. Both are read as plain XML and never handed to MSBuild,
/// which would run what stands in them: conditions, targets and imports are not followed.
/// </summary>
public sealed class ProjectFile
{
    private const string Shared = "Directory.Build.props";

    private static readonly string[] BasicUsings = ["System", "System.IO", "System.Linq", "System.Net.Http", "System.Threading", "System.Threading.Tasks", "System.Collections.Generic"];

    private static readonly string[] WebUsings =
    [
        "System.Net.Http.Json", "Microsoft.AspNetCore.Builder", "Microsoft.AspNetCore.Hosting", "Microsoft.AspNetCore.Http", "Microsoft.AspNetCore.Routing",
        "Microsoft.Extensions.Configuration", "Microsoft.Extensions.DependencyInjection", "Microsoft.Extensions.Hosting", "Microsoft.Extensions.Logging",
    ];

    private readonly List<XElement> files = new();

    public ProjectFile(string file, IReadOnlyDictionary<string, string> texts)
    {
        var folder = FolderOf(file);
        Take(texts[file]);
        var sdk = files.FirstOrDefault()?.Attribute("Sdk")?.Value ?? "";
        for (var at = folder; ; at = FolderOf(at))
        {
            if (texts.TryGetValue(at == "" ? Shared : $"{at}/{Shared}", out var text)) Take(text);
            if (at == "") break;
        }
        IsWeb = sdk.Contains(".Web") || sdk.Contains(".Razor") || sdk.Contains(".Worker") || Named("FrameworkReference").Any(one => IncludeOf(one) == "Microsoft.AspNetCore.App");
        Usings = UsingsOf(sdk).Distinct().ToList();
        Takes = Named("Compile").SelectMany(one => (IncludeOf(one) ?? "").Split(';')).Where(to => to != "").Select(to => Join(folder, to.Trim().Replace('\\', '/'))).ToList();
        Symbols = Named("DefineConstants").Where(IsAlways).SelectMany(one => one.Value.Split(';', ',')).Select(one => one.Trim()).Where(SyntaxFacts.IsValidIdentifier).ToList();
        Needs = Named("ProjectReference").Select(IncludeOf).OfType<string>().Select(to => Join(folder, to.Replace('\\', '/'))).ToList();
    }

    public bool IsWeb { get; }

    /// <summary>The namespaces every file of the project sees without naming them.</summary>
    public IReadOnlyList<string> Usings { get; }

    /// <summary>The project files it refers to.</summary>
    public IReadOnlyList<string> Needs { get; }

    /// <summary>The files it names beside those of its folder; patterns are not followed.</summary>
    public IReadOnlyList<string> Takes { get; }

    /// <summary>What it defines for `#if` in every build.</summary>
    public IReadOnlyList<string> Symbols { get; }

    public static string FolderOf(string file) => file.Contains('/') ? file[..file.LastIndexOf('/')] : "";

    private IEnumerable<string> UsingsOf(string sdk)
    {
        var isImplicit = Named("ImplicitUsings").FirstOrDefault()?.Value.Trim().ToLowerInvariant() is "enable" or "true";
        var own = Named("Using").Where(one => IncludeOf(one) != null).Select(one =>
        {
            var before = one.Attribute("Static")?.Value == "true" ? "static " : one.Attribute("Alias") is { } alias ? $"{alias.Value} = " : "";
            return before + IncludeOf(one);
        });
        return [.. isImplicit ? BasicUsings : [], .. isImplicit && sdk.Contains(".Web") ? WebUsings : [], .. own];
    }

    private IEnumerable<XElement> Named(string name) => files.SelectMany(file => file.Descendants().Where(one => one.Name.LocalName == name));

    private static bool IsAlways(XElement element) => element.AncestorsAndSelf().All(one => one.Attribute("Condition") == null);

    private static string? IncludeOf(XElement element) => element.Attribute("Include")?.Value;

    private void Take(string text)
    {
        try
        {
            if (XDocument.Parse(text.TrimStart('\uFEFF')).Root is { } root) files.Add(root);
        }
        catch (XmlException)
        {
            // A file that is no XML says nothing; its project has the sources of its folder all the same.
        }
    }

    private static string Join(string folder, string to)
    {
        var parts = new List<string>(folder == "" ? [] : folder.Split('/'));
        foreach (var part in to.Split('/'))
        {
            if (part == ".." && parts.Count > 0) parts.RemoveAt(parts.Count - 1);
            else if (part is not ("." or "..")) parts.Add(part);
        }
        return string.Join('/', parts);
    }
}
