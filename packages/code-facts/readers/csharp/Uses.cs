using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeFacts;

/// <summary>Writes down who uses a name and who calls a member.</summary>
public sealed class Uses(Answer answer, Names names)
{
    /// <summary>The facts ask for a few names of an edge.</summary>
    private const int NamesOfEdge = 6;

    public void Made(Name type, SyntaxNode at)
    {
        if (answer.Declarations[type.Key].Kind == "class") Add(type.Key, Declarations.Constructor, new() { How = "call" }, at);
    }

    /// <summary>A use of a method counts for the method itself and for everybody who can answer for it.</summary>
    public void Count(Name to, IReadOnlyList<Name> behind, bool hasBody, string how, SyntaxNode at)
    {
        NoteInside(to, at);
        if (to.IsHidden) return;
        var bodies = behind.Count + (hasBody ? 1 : 0);
        int? oneOf = bodies > 1 ? bodies : null;
        Add(to.Key, to.Member, new() { How = how, OneOf = oneOf }, at);
        foreach (var one in behind) Add(one.Key, one.Member, new() { How = how, Through = to.Key, OneOf = oneOf }, at);
    }

    /// <summary>A call whose owner is not known; `*` = not even its name.</summary>
    public void Unsure(string name, SyntaxNode at) => (answer.Unsure.TryGetValue(name, out var all) ? all : answer.Unsure[name] = new()).Add(Placed(new Place(), at));

    /// <summary>A file uses a name of another one. What is used through a value counts as a use in types.</summary>
    public void Connect(Name to, bool isAtRunTime, SyntaxNode at)
    {
        var ((home, name), file) = (to.Split(), at.SyntaxTree.FilePath);
        if (home == file) return;
        (answer.Users.TryGetValue(to.Key, out var users) ? users : answer.Users[to.Key] = new(StringComparer.Ordinal)).Add(file);
        var between = $"{file}>{home}";
        var edge = answer.Edges.TryGetValue(between, out var found) ? found : answer.Edges[between] = new();
        if (isAtRunTime) edge.Runtime++;
        else edge.Types++;
        if (edge.Names.Count < NamesOfEdge && !edge.Names.Contains(name)) edge.Names.Add(name);
    }

    private void Add(string key, string member, Use use, SyntaxNode at)
    {
        var members = answer.Calls.TryGetValue(key, out var all) ? all : answer.Calls[key] = new(StringComparer.Ordinal);
        (members.TryGetValue(member, out var uses) ? uses : members[member] = new()).Add(Placed(use, at));
    }

    /// <summary>A call from one member of a type to another one of it, by its first line.</summary>
    private void NoteInside(Name to, SyntaxNode at)
    {
        var from = Placed(new Place(), at);
        var member = from.Member ?? from.Inside;
        if (member == null || member == to.Member || $"{from.Home ?? from.File}::{from.Name}" != to.Key) return;
        if (answer.Places[to.Key].Members.TryGetValue(member, out var place)) (place.Calls ??= new()).TryAdd(to.Member, from.Line);
    }

    /// <summary>
    /// Gives the place its line and the nearest declaration around it. Expressions are passed over: none is a declaration, and
    /// measuring each of a long chain costs the square of its length.
    /// </summary>
    private T Placed<T>(T place, SyntaxNode at) where T : Place
    {
        place.File = at.SyntaxTree.FilePath;
        place.Line = Names.LineOf(at.SyntaxTree, at.Span);
        if (at.Ancestors().Where(node => node is not ExpressionSyntax).Select(names.At).FirstOrDefault(name => name != null) is not { } around) return place;
        var (home, name) = around.Split();
        place.Name = name;
        place.Home = home == place.File ? null : home;
        place.Member = around.IsHidden || around.Member == "" ? null : around.Member;
        place.Inside = around.IsHidden ? around.Member : null;
        return place;
    }
}
