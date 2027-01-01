using Microsoft.CodeAnalysis;

namespace CodeFacts;

/// <summary>Turns the projects into what the picture is drawn from: first every name, then who answers for whom, then the uses.</summary>
public static class Reading
{
    public static Answer Of(Projects sources)
    {
        var projects = sources.All();
        var (answer, names) = (new Answer(), new Names());
        var (declarations, standIns, uses) = (new Declarations(answer, names), new StandIns(names), new Uses(answer, names));
        var types = projects.SelectMany(project => TypesIn(project.Assembly.GlobalNamespace)).ToList();
        types.ForEach(declarations.Add);
        types.ForEach(standIns.Add);
        foreach (var project in projects)
        {
            foreach (var tree in project.SyntaxTrees.Where(tree => tree.FilePath != ""))
            {
                if (tree.GetDiagnostics().Any(one => one.Severity == DiagnosticSeverity.Error)) answer.Broken.Add(tree.FilePath);
                new FileReader(project.GetSemanticModel(tree), names, standIns, declarations.Methods, uses).Read(tree);
            }
        }
        answer.Lost.AddRange(sources.Lost);
        return answer;
    }

    private static IEnumerable<INamedTypeSymbol> TypesIn(INamespaceOrTypeSymbol at) => at.GetMembers().SelectMany(member => member switch
    {
        INamespaceSymbol space => TypesIn(space),
        INamedTypeSymbol { IsImplicitlyDeclared: false, DeclaringSyntaxReferences.Length: > 0 } type => TypesIn(type).Prepend(type),
        _ => [],
    });
}
