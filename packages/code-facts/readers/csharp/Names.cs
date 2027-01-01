using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Text;

namespace CodeFacts;

/// <summary>A name of the answer: `&lt;file&gt;::&lt;name&gt;`, and the member of it; "" = the type itself.</summary>
public sealed record Name(string Key, string Member, bool IsHidden)
{
    public (string File, string Own) Split()
    {
        var at = Key.LastIndexOf("::", StringComparison.Ordinal);
        return (Key[..at], Key[(at + 2)..]);
    }
}

/// <summary>
/// Finds the name of a symbol by where it is written. A project another one refers to has symbols of its own there, and only
/// the place is the same.
/// </summary>
public sealed class Names
{
    private readonly Dictionary<Spot, Name> names = new();

    public void Add(SyntaxTree tree, TextSpan span, Name name) => names[new(tree.FilePath, span)] = name;

    public Name? Of(ISymbol? symbol) => SpotOf(symbol) is { } spot ? names.GetValueOrDefault(spot) : null;

    public Name? At(SyntaxNode node) => names.GetValueOrDefault(new(node.SyntaxTree.FilePath, node.Span));

    public static Spot? SpotOf(ISymbol? symbol) => symbol?.OriginalDefinition.DeclaringSyntaxReferences.FirstOrDefault() is { } written ? new(written.SyntaxTree.FilePath, written.Span) : null;

    public static int LineOf(SyntaxTree tree, TextSpan span) => tree.GetLineSpan(span).StartLinePosition.Line + 1;

    /// <summary>Where a symbol is written first. By the file and not its tree: two projects can share a file, each with a tree of its own.</summary>
    public readonly record struct Spot(string File, TextSpan Span);
}
