using System.Diagnostics;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeFacts;

/// <summary>Turns the projects into what the picture is drawn from: first every name, then who answers for whom, then the uses.</summary>
public static class Reading
{
    /// <summary>The compiler goes down with the code. An expression deeper than this, as only a generator writes it, ends the stack or takes minutes.</summary>
    private const int MostDepth = 800;

    /// <summary>Less than the whole reading has (`code-facts-program.ts`): what is left then is named, and the rest stays.</summary>
    private static readonly TimeSpan MostTime = TimeSpan.FromMinutes(6);

    public static Answer Of(Projects sources)
    {
        var projects = sources.All();
        var (answer, names) = (new Answer(), new Names());
        var (declarations, standIns, uses) = (new Declarations(answer, names), new StandIns(names), new Uses(answer, names));
        var types = projects.SelectMany(project => TypesIn(project.Assembly.GlobalNamespace)).ToList();
        types.ForEach(declarations.Add);
        types.ForEach(standIns.Add);
        var (taken, clock) = (new HashSet<string> { "" }, Stopwatch.StartNew());
        foreach (var project in projects)
        {
            foreach (var tree in project.SyntaxTrees.Where(tree => taken.Add(tree.FilePath)))
            {
                var isTooMuch = clock.Elapsed > MostTime || IsDeep(tree.GetRoot());
                if (isTooMuch || LeavesOut(tree.GetRoot())) answer.Skipped.Add(tree.FilePath);
                if (isTooMuch) continue;
                if (tree.GetDiagnostics().Any(one => one.Severity == DiagnosticSeverity.Error)) answer.Broken.Add(tree.FilePath);
                new FileReader(project.GetSemanticModel(tree), names, standIns, declarations.Methods, uses).Read(tree);
            }
        }
        answer.Lost.AddRange(sources.Lost);
        return answer;
    }

    /// <summary>Whether `#if` hides a part of the file.</summary>
    private static bool LeavesOut(SyntaxNode root)
    {
        for (var at = ((CSharpSyntaxNode)root).GetFirstDirective(); at != null; at = at.GetNextDirective())
        {
            if (at is BranchingDirectiveTriviaSyntax { BranchTaken: false }) return true;
        }
        return false;
    }

    private static bool IsDeep(SyntaxNode root)
    {
        var open = new Stack<(SyntaxNode Node, int Depth)>([(root, 0)]);
        while (open.TryPop(out var at))
        {
            if (at.Depth > MostDepth) return true;
            foreach (var child in at.Node.ChildNodes()) open.Push((child, at.Depth + 1));
        }
        return false;
    }

    private static IEnumerable<INamedTypeSymbol> TypesIn(INamespaceOrTypeSymbol at) => at.GetMembers().SelectMany(member => member switch
    {
        INamespaceSymbol space => TypesIn(space),
        INamedTypeSymbol { IsImplicitlyDeclared: false, DeclaringSyntaxReferences.Length: > 0 } type => TypesIn(type).Prepend(type),
        _ => [],
    });
}
