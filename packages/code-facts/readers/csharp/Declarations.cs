using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeFacts;

/// <summary>Writes down the types of the projects with their members.</summary>
public sealed partial class Declarations(Answer answer, Names names)
{
    public const string Constructor = "constructor()";

    private static readonly SymbolDisplayFormat Short = SymbolDisplayFormat.MinimallyQualifiedFormat;

    /// <summary>The names of methods somebody could mean with a call nobody can follow.</summary>
    public HashSet<string> Methods { get; } = new();

    public void Add(INamedTypeSymbol type)
    {
        if (names.Of(type) != null) return; // of a file that two projects share
        // A type in several pieces belongs to the file that has its name, else to the first one.
        var pieces = type.DeclaringSyntaxReferences
            .OrderBy(piece => Path.GetFileNameWithoutExtension(piece.SyntaxTree.FilePath) == type.Name ? 0 : 1)
            .ThenBy(piece => piece.SyntaxTree.FilePath, StringComparer.Ordinal).ToList();
        var node = pieces[0].GetSyntax();
        var key = $"{node.SyntaxTree.FilePath}::{NameOf(type)}";
        if (answer.Declarations.ContainsKey(key)) key = $"{node.SyntaxTree.FilePath}::{type.ContainingNamespace.Name}.{NameOf(type)}";
        foreach (var piece in pieces) names.Add(piece.SyntaxTree, piece.Span, new(key, "", false));

        var place = new DeclarationPlace { Line = Names.LineOf(node.SyntaxTree, TokenOf(node).Span), Lines = LinesOf(node), Says = Comments.FirstSentence(node) };
        var shapes = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (var member in type.GetMembers().Where(IsWritten)) AddMember(member, key, place, shapes);
        if (type.DelegateInvokeMethod is { } called) shapes["="] = ShapeOf(called).Replace("): ", ") => ");
        if (ParentsOf(type) is { Count: > 0 } parents) shapes["extends"] = $"extends {string.Join(", ", parents)}";
        var kind = KindOf(type, place);
        answer.Declarations[key] = new(kind, shapes) { IsData = kind == "type" && type.TypeKind != TypeKind.Delegate ? true : null };
        answer.Places[key] = place;
    }

    private static bool IsWritten(ISymbol member) =>
        !member.IsImplicitlyDeclared && member.DeclaringSyntaxReferences.Length > 0 && member is not INamedTypeSymbol
        && member is not IMethodSymbol { MethodKind: MethodKind.PropertyGet or MethodKind.PropertySet or MethodKind.EventAdd or MethodKind.EventRemove };

    private static string KindOf(INamedTypeSymbol type, DeclarationPlace place) => type.TypeKind switch
    {
        TypeKind.Interface => "interface",
        TypeKind.Enum => "enum",
        TypeKind.Delegate => "type",
        _ => type.IsAbstract || place.Members.Values.Any(member => member.Does != null) ? "class" : "type",
    };

    private static List<string> ParentsOf(INamedTypeSymbol type)
    {
        if (type.TypeKind == TypeKind.Enum) return [];
        var parents = type.Interfaces.Select(one => one.ToDisplayString(Short)).ToList();
        if (type.BaseType is { SpecialType: SpecialType.None } parent) parents.Insert(0, parent.ToDisplayString(Short));
        return parents;
    }

    private void AddMember(ISymbol member, string key, DeclarationPlace place, SortedDictionary<string, string> shapes)
    {
        var node = member.DeclaringSyntaxReferences[0].GetSyntax();
        // `IShop.Sell` answers for an interface under the name it has there.
        var name = member is IMethodSymbol { MethodKind: MethodKind.Constructor or MethodKind.StaticConstructor } ? Constructor : member.Name[(member.Name.LastIndexOf('.') + 1)..];
        // A protected member is not hidden: a class that derives from this one is another component and calls it.
        var isHidden = member.DeclaredAccessibility == Accessibility.Private && member is not IMethodSymbol { ExplicitInterfaceImplementations.Length: > 0 };
        foreach (var piece in member.DeclaringSyntaxReferences) names.Add(piece.SyntaxTree, piece.Span, new(key, name, isHidden));
        var does = DoesOf(member, node);
        if (does == "method") Methods.Add(name);
        // Several methods of one name are one member here, and the first one written stands for them.
        place.Members.TryAdd(name, new()
        {
            File = key.StartsWith($"{node.SyntaxTree.FilePath}::", StringComparison.Ordinal) ? null : node.SyntaxTree.FilePath,
            Line = Names.LineOf(node.SyntaxTree, TokenOf(node).Span),
            Lines = LinesOf(node),
            Hidden = isHidden ? true : null,
            Does = does,
            Says = Comments.FirstSentence(node),
        });
        if (!isHidden) shapes.TryAdd(name, ShapeOf(member));
    }

    private static string? DoesOf(ISymbol member, SyntaxNode node) => (member, node) switch
    {
        (IMethodSymbol { MethodKind: MethodKind.Constructor or MethodKind.StaticConstructor }, _) => node is ConstructorDeclarationSyntax { Body.Statements.Count: > 0 } or ConstructorDeclarationSyntax { ExpressionBody: not null } ? "work" : null,
        (IMethodSymbol, _) => "method",
        (IPropertySymbol, PropertyDeclarationSyntax property) => property.ExpressionBody != null || property.AccessorList?.Accessors.Any(one => one.Body != null || one.ExpressionBody != null) == true ? "work" : null,
        _ => null,
    };

    private static SyntaxToken TokenOf(SyntaxNode node) => node switch
    {
        BaseTypeDeclarationSyntax type => type.Identifier,
        DelegateDeclarationSyntax type => type.Identifier,
        MethodDeclarationSyntax method => method.Identifier,
        PropertyDeclarationSyntax property => property.Identifier,
        ConstructorDeclarationSyntax constructor => constructor.Identifier,
        VariableDeclaratorSyntax variable => variable.Identifier,
        _ => node.GetFirstToken(),
    };

    private static int LinesOf(SyntaxNode node)
    {
        var span = node.SyntaxTree.GetLineSpan(node.Span);
        return span.EndLinePosition.Line - span.StartLinePosition.Line + 1;
    }

    private static string NameOf(INamedTypeSymbol type)
    {
        var own = type.TypeParameters.Length == 0 ? type.Name : $"{type.Name}<{string.Join(",", type.TypeParameters.Select(one => one.Name))}>";
        return type.ContainingType == null ? own : $"{NameOf(type.ContainingType)}.{own}";
    }

    private static string ShapeOf(ISymbol member) => member switch
    {
        IMethodSymbol method => ShapeOf(method),
        IPropertySymbol property => property.Type.ToDisplayString(Short),
        IFieldSymbol field => field.Type.ToDisplayString(Short),
        IEventSymbol raised => raised.Type.ToDisplayString(Short),
        _ => "",
    };

    /// <summary>A function as the facts write it: `(name: string): Promise&lt;int&gt;`.</summary>
    private static string ShapeOf(IMethodSymbol method)
    {
        var takes = method.Parameters.Select(one => $"{one.Name}{(one.IsOptional ? "?" : "")}: {one.Type.ToDisplayString(Short)}");
        var gives = TaskType().Replace(method.ReturnType.ToDisplayString(Short), task => $"Promise<{(task.Groups[1].Success ? task.Groups[1].Value : "void")}>");
        return $"({string.Join(", ", takes)}): {gives}";
    }

    [GeneratedRegex("^(?:Value)?Task(?:<(.*)>)?$")]
    private static partial Regex TaskType();
}
