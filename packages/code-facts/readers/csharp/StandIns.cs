using Microsoft.CodeAnalysis;

namespace CodeFacts;

/// <summary>Who can answer for a method: a class for the interfaces it names, and a method for the one it overrides.</summary>
public sealed class StandIns(Names names)
{
    private sealed record StandIn(ISymbol Member, INamedTypeSymbol For);

    private readonly Dictionary<Names.Spot, List<StandIn>> behind = new();

    public void Add(INamedTypeSymbol type)
    {
        if (type.TypeKind is not (TypeKind.Class or TypeKind.Struct)) return;
        foreach (var asked in type.AllInterfaces.SelectMany(one => one.GetMembers().OfType<IMethodSymbol>()))
        {
            if (type.FindImplementationForInterfaceMember(asked) is { } answers) Add(asked, answers);
        }
        foreach (var method in type.GetMembers().OfType<IMethodSymbol>())
        {
            for (var above = method.OverriddenMethod; above != null; above = above.OverriddenMethod) Add(above, method);
        }
    }

    /// <summary>
    /// The methods a call of `asked` can end in, itself left out. A call of `IHandle&lt;Sold&gt;` ends in no handler of something
    /// else; where the type is open on one of the sides, nobody can tell, and it counts.
    /// </summary>
    public IReadOnlyList<Name> Behind(IMethodSymbol asked)
    {
        if (Names.SpotOf(asked) is not { } spot || !behind.TryGetValue(spot, out var all)) return [];
        var owner = asked.ContainingType;
        return all.Where(one => IsOpen(owner) || IsOpen(one.For) || Fits(one.For, owner)).Select(one => names.Of(one.Member)).OfType<Name>().Distinct().ToList();
    }

    /// <summary>Whether one may stand where the other is asked: `ISource&lt;Dog&gt;` for an `ISource&lt;out Animal&gt;`.</summary>
    private static bool Fits(INamedTypeSymbol given, INamedTypeSymbol asked) => asked.OriginalDefinition.TypeParameters.Select((parameter, at) => parameter.Variance switch
    {
        VarianceKind.Out => Leads(given.TypeArguments[at], asked.TypeArguments[at]),
        VarianceKind.In => Leads(asked.TypeArguments[at], given.TypeArguments[at]),
        _ => IsSame(given.TypeArguments[at], asked.TypeArguments[at]),
    }).All(fits => fits);

    private static bool Leads(ITypeSymbol from, ITypeSymbol to)
    {
        if (to.SpecialType == SpecialType.System_Object || from.AllInterfaces.Any(one => IsSame(one, to))) return true;
        for (var at = from; at != null; at = at.BaseType)
        {
            if (IsSame(at, to)) return true;
        }
        return false;
    }

    /// <summary>By name: two projects have symbols of their own. Written in full, a name leaves out whether null is allowed.</summary>
    private static bool IsSame(ITypeSymbol one, ITypeSymbol other) => one.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat) == other.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat);

    private static bool IsOpen(INamedTypeSymbol type) => !type.IsGenericType || type.TypeArguments.Any(HasOpen);

    private static bool HasOpen(ITypeSymbol type) => type.TypeKind is TypeKind.TypeParameter or TypeKind.Error || type is INamedTypeSymbol { IsGenericType: true } named && named.TypeArguments.Any(HasOpen);

    private void Add(ISymbol asked, ISymbol answers)
    {
        if (Names.SpotOf(asked) is not { } spot || names.Of(asked) == null || names.Of(answers) == null || Names.SpotOf(answers) == spot) return;
        (behind.TryGetValue(spot, out var all) ? all : behind[spot] = new()).Add(new(answers, asked.ContainingType));
    }
}
