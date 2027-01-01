using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Text.Json;

[assembly: SupportedOSPlatform("browser")]

namespace CodeFacts;

/// <summary>What `foreign-readers.ts` calls. Texts go in and facts come out; there is no file and no network in between.</summary>
public static partial class Program
{
    public static void Main() { }

    [JSExport]
    public static string Read(string input, byte[] framework)
    {
        var tree = JsonSerializer.Deserialize(input, AnswerJson.Default.Input)!;
        return JsonSerializer.Serialize(Reading.Of(new Projects(tree.Files, new Framework(framework))), AnswerJson.Default.Answer);
    }
}
