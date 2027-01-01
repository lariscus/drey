using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;

namespace CodeFacts;

public static partial class Comments
{
    /// <summary>The first sentence of the comment above a declaration, without its XML.</summary>
    public static string? FirstSentence(SyntaxNode node)
    {
        var lines = node.GetLeadingTrivia().ToFullString().Split('\n').Select(line => line.Trim()).Where(line => line.StartsWith("//", StringComparison.Ordinal));
        var text = string.Join(" ", lines.Select(line => line.TrimStart('/').Trim()));
        var summary = Summary().Match(text);
        text = Tag().Replace(summary.Success ? summary.Groups[1].Value : text, "$1").Trim();
        var first = Sentence().Match(text);
        return text == "" ? null : first.Success ? first.Value : text;
    }

    [GeneratedRegex("<summary>(.*?)</summary>")]
    private static partial Regex Summary();

    /// <summary>A tag with a name in it, as `see cref`, leaves the name.</summary>
    [GeneratedRegex("<[^>\"]*\"(?:[A-Z]:)?([^\"]*)\"[^>]*>|<[^>]+>")]
    private static partial Regex Tag();

    [GeneratedRegex(@"^.*?[.!?](?=\s|$)")]
    private static partial Regex Sentence();
}
