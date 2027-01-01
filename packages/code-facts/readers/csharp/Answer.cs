using System.Text.Json.Serialization;

namespace CodeFacts;

// The types of this file are the part of `facts.ts` a reader answers.

public sealed class Input
{
    public Dictionary<string, string> Files { get; set; } = new();
}

public sealed record Declaration(string Kind, SortedDictionary<string, string> Members)
{
    public bool? IsData { get; init; }
}

public class Place
{
    public string File { get; set; } = "";
    public int Line { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.Never)] public string? Name { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.Never)] public string? Member { get; set; }
    public string? Inside { get; set; }
    public string? Home { get; set; }
}

public sealed class Use : Place
{
    public required string How { get; init; }
    public string? Through { get; init; }
    public int? OneOf { get; init; }
}

public sealed class MemberPlace
{
    public string? File { get; init; }
    public int Line { get; init; }
    public int Lines { get; init; }
    public bool? Hidden { get; init; }
    public string? Does { get; init; }
    public string? Says { get; init; }
    public Dictionary<string, int>? Calls { get; set; }
}

public sealed class DeclarationPlace
{
    public int Line { get; init; }
    public int Lines { get; init; }
    public string? Says { get; init; }
    public Dictionary<string, MemberPlace> Members { get; } = new();
}

public sealed class Edge
{
    public int Runtime { get; set; }
    public int Types { get; set; }
    public List<string> Names { get; } = new();
}

public sealed record ImportGap(string File, string Name, string To);

/// <summary>See `Answer` in `foreign-readers.ts`.</summary>
public sealed class Answer
{
    public SortedDictionary<string, Declaration> Declarations { get; } = new(StringComparer.Ordinal);
    public SortedDictionary<string, DeclarationPlace> Places { get; } = new(StringComparer.Ordinal);
    public SortedDictionary<string, SortedSet<string>> Users { get; } = new(StringComparer.Ordinal);
    public SortedDictionary<string, Edge> Edges { get; } = new(StringComparer.Ordinal);
    public SortedDictionary<string, SortedDictionary<string, List<Use>>> Calls { get; } = new(StringComparer.Ordinal);
    public SortedDictionary<string, List<Place>> Unsure { get; } = new(StringComparer.Ordinal);
    public List<string> Broken { get; } = new();
    public List<string> Skipped { get; } = new();
    public List<ImportGap> Lost { get; } = new();
}

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(Input))]
[JsonSerializable(typeof(Answer))]
public sealed partial class AnswerJson : JsonSerializerContext;
