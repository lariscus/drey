using System.Collections.Immutable;
using System.IO.Compression;
using Microsoft.CodeAnalysis;

namespace CodeFacts;

/// <summary>The reference assemblies of .NET and of ASP.NET, out of the archive that ships with the reader.</summary>
public sealed class Framework
{
    public Framework(byte[] zip)
    {
        using var archive = new ZipArchive(new MemoryStream(zip));
        Basic = In(archive, "basic/");
        Web = In(archive, "web/");
    }

    public ImmutableArray<MetadataReference> Basic { get; }

    public ImmutableArray<MetadataReference> Web { get; }

    private static ImmutableArray<MetadataReference> In(ZipArchive archive, string folder) =>
        archive.Entries.Where(entry => entry.FullName.StartsWith(folder, StringComparison.Ordinal) && entry.Name != "").Select(ReferenceOf).ToImmutableArray();

    private static MetadataReference ReferenceOf(ZipArchiveEntry entry)
    {
        using var packed = entry.Open();
        using var bytes = new MemoryStream();
        packed.CopyTo(bytes);
        return MetadataReference.CreateFromImage(bytes.ToArray());
    }
}
