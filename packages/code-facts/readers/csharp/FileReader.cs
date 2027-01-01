using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeFacts;

/// <summary>Goes through one file and asks the compiler what each name and each call means.</summary>
public sealed class FileReader(SemanticModel model, Names names, StandIns standIns, IReadOnlySet<string> methods, Uses uses)
{
    public void Read(SyntaxTree tree)
    {
        foreach (var node in tree.GetRoot().DescendantNodes())
        {
            switch (node)
            {
                case InvocationExpressionSyntax call when !IsNameof(call): ReadCall(call); break;
                case BaseObjectCreationExpressionSyntax made when names.Of(model.GetTypeInfo(made).Type) is { } type: uses.Made(type, made); break;
                case SimpleNameSyntax name: ReadName(name); break;
            }
        }
    }

    private void ReadCall(InvocationExpressionSyntax call)
    {
        var name = NameIn(call.Expression);
        SyntaxNode at = name ?? (SyntaxNode)call;
        var method = MethodOf(model.GetSymbolInfo(call));
        if (method == null)
        {
            if (name == null || model.GetSymbolInfo(name).Symbol is ILocalSymbol or IParameterSymbol or IFieldSymbol or IPropertySymbol) uses.Unsure("*", call);
            else if (methods.Contains(name.Identifier.Text)) uses.Unsure(name.Identifier.Text, name);
        }
        else if (method.MethodKind == MethodKind.DelegateInvoke) uses.Unsure("*", call);
        else if (method.MethodKind == MethodKind.LocalFunction) return;
        else if (names.Of(method) is { } to) Count(to, method, "call", at);
        // A method of the framework that a class of the tree can stand behind.
        else if ((method.IsAbstract || method.IsVirtual || method.IsOverride) && methods.Contains(method.Name)) uses.Unsure(method.Name, at);
    }

    private void ReadName(SimpleNameSyntax name)
    {
        var info = model.GetSymbolInfo(name);
        var symbol = info.Symbol ?? (info.CandidateSymbols.Length == 1 ? info.CandidateSymbols[0] : null);
        if (symbol is IMethodSymbol { ReducedFrom: { } extension }) symbol = extension;
        if (symbol is IMethodSymbol { MethodKind: MethodKind.Constructor }) symbol = symbol.ContainingType;
        if (names.Of(symbol) is not { } to) return;
        uses.Connect(to, symbol!.IsStatic || name.Parent is BaseObjectCreationExpressionSyntax or BaseTypeSyntax, name);
        if (symbol is IMethodSymbol { MethodKind: not MethodKind.LocalFunction } method && !IsCalled(name) && !name.Ancestors().OfType<InvocationExpressionSyntax>().Any(IsNameof)) Count(to, method, "named", name);
    }

    /// <summary>`base.Run()` means that one method, whoever overrides it.</summary>
    private void Count(Name to, IMethodSymbol method, string how, SyntaxNode at)
    {
        var isSure = at.Parent is MemberAccessExpressionSyntax { Expression: BaseExpressionSyntax };
        uses.Count(to, isSure ? [] : standIns.Behind(method), !method.IsAbstract, how, at);
    }

    /// <summary>
    /// Where a type of an installed package stands among the arguments, the compiler cannot choose between overloads: the name is
    /// sure when all of them belong to one type.
    /// </summary>
    private static IMethodSymbol? MethodOf(SymbolInfo info)
    {
        var all = (info.Symbol != null ? [info.Symbol] : info.CandidateSymbols).OfType<IMethodSymbol>().Select(method => method.ReducedFrom ?? method).ToList();
        return all.Select(method => method.ContainingType?.OriginalDefinition).Distinct(SymbolEqualityComparer.Default).Count() == 1 ? all[0] : null;
    }

    private static SimpleNameSyntax? NameIn(ExpressionSyntax called) => called switch
    {
        SimpleNameSyntax name => name,
        MemberAccessExpressionSyntax member => member.Name,
        MemberBindingExpressionSyntax member => member.Name,
        _ => null,
    };

    private static bool IsNameof(InvocationExpressionSyntax call) => call.Expression is IdentifierNameSyntax { Identifier.Text: "nameof" };

    private static bool IsCalled(SimpleNameSyntax name)
    {
        var whole = name.Parent is MemberBindingExpressionSyntax || name.Parent is MemberAccessExpressionSyntax member && member.Name == name ? name.Parent : name;
        return whole.Parent is InvocationExpressionSyntax call && call.Expression == whole;
    }
}
