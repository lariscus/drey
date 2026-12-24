# Writing a link

You type `[[`, drag a file into a note, or paste an address. What does Drey write, and why does it write it this way?

## The idea

A link is text, and you can type every link by hand. Drey helps because the right text is not always obvious. Say your vault has two notes called `Palette.md`, one in `art/` and one in `design/`. You want the one in `art/`. `[[Palette]]` typed in `design/Winter mode.md` would open the other one, because a note in the same folder comes first.

So whenever Drey writes a link for you, it first asks the rule that a click uses: *which file would this text open from here?* It writes the bare name only if no other note of the vault has it, and the path otherwise. A note that git ignores does not count here, because a click [finds it last](following-a-link.md#which-file-a-wiki-link-names). Here that is `[[art/Palette]]`. `LinkLocator` knows the notes and whether a name is taken twice, and `wikilinkTargetFor` finds the text. For the note in `design/` it writes `[[design/Palette]]`, although `[[Palette]]` would lead there today. The path stays right when the linking note moves.

## Who takes part

```mermaid
flowchart LR
    C["Completion<br/>after [["]
    D["Drop from<br/>the Files panel"]
    LL["LinkLocator<br/>text for a note"]
    WT["wikilinkTargetFor<br/>name or path that<br/>opens this note"]
    O["Drop or paste of<br/>a file from outside"]
    A["VaultService<br/>saves the copy in<br/>attachments/"]
    P["Paste of<br/>an address"]
    N["The note"]
    C --> LL
    D --> LL
    LL --> WT
    WT --> N
    O --> A --> N
    P --> N
```

*Two ways lead through the rule for names. The others write a path or an address, which has only one meaning.*

| Component | Decides | Does not decide |
|---|---|---|
| `makeWikilinkCompletionSource` (editor extension) | when the list opens, and which notes fit what you typed | what text is inserted |
| `LinkLocator` (class) | the notes that are offered, and whether the name of a note occurs only once | |
| `wikilinkTargetFor` (function) | which text opens exactly this note, the name or a path, or that there is none | whether the name is the only one of its kind |
| `vaultFileLink` (function) | whether a dropped file becomes a wiki link, an embed or a Markdown link | where the file lies |
| `imagePaste` (editor extension) | what happens with a dropped or pasted file | |

## The flow

### Completion

1. You type `[[` and at least one letter. With `Mod-Space` (`Ctrl+Space`) the list opens without a letter.
2. Drey offers notes of the vault in which you write. Names that begin with your letters come first, then notes with the letters somewhere in the path. The list ends at 100. Notes that git ignores are not offered.
3. You choose one. Drey writes the name if only this note has it, otherwise the path without `.md`. If that would open another note, it writes the full path with its ending.
4. Some names cannot stand between double brackets (`fitsWikilink`), for example `C# notes`, because everything after `#` would be taken for a heading. Then Drey writes a Markdown link instead: `[C# notes](../C%23%20notes.md)`.

The list offers notes and no headings. You type a heading yourself, after a `#`. In code and in the properties at the top of a note there is no completion, since nothing there is a link. The notes come from the list of files that Drey also uses to find the target when you click a link. If another program has just created a note, this list may not have it yet, and then completion does not offer it. [Following a link](following-a-link.md#the-list-of-files-and-when-it-is-out-of-date) says when the list is renewed.

### A file from the Files panel

A drop from the Files panel writes a link and never copies the file.

| You drop | Drey writes |
|---|---|
| a note | what completion would write |
| a picture | `![](../art/logo.png)`, a path from the folder of your note |
| a PDF | `![paper.pdf](../art/paper.pdf)` |
| any other file | `[plan.xlsx](../plan.xlsx)` |

A path with a space or a parenthesis is put in angle brackets: `[big plan.xlsx](<../big plan.xlsx>)`. The same function, `markdownLink`, writes the link to a file from outside. Characters with a meaning in a link, such as `#`, are encoded. A file of another vault is refused with a message, because a path cannot leave its vault.

### A file from outside

A picture that you paste or drop is saved in `attachments/` beside the note, under a name made of the time and the content. A PDF keeps its name, with a number behind it if the name is taken. So does any other file that you drop. You can paste such a file only together with a picture or a PDF. It is refused if it has no ending or is over 100 MB. `VaultService` saves the copy, and then the link is written. While the file is being saved, a placeholder stands in the text. If saving fails, the placeholder disappears and you see why.

A picture that you drag from your browser is downloaded and saved in the same way. Below it Drey writes a link to the address it came from.

If you hold `Alt` while you drop an Office document or a mail file, Drey copies nothing and writes a `file:` link to the place where it lies.

### An address

`pasteUrlAsMarkdownLink` handles this. When you paste a single web address, or a mail address with `mailto:` in front, into ordinary text, Drey writes `[address](address)` and selects the words, so you can type better ones. An address that begins with `www.` gets `https://` in front. If you have selected text, the address becomes the link behind it. In code, inside an existing link and in the properties the address is pasted as it is.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| Text that Drey writes for a note opens exactly that note. | You chose a note from a list, and cannot see that another one has the same name. | `src/app/editor/wikilinks/wikilink-targets.spec.ts` |
| A drop from the Files panel is a link, never the text of the file. | A drag must not fill your note with another one. | `src/app/editor/image-paste.spec.ts` |
| Links to files are written by `markdownLink`. It encodes the path, and puts it in angle brackets when it holds a space or a parenthesis. | An unencoded `#` or space ends the path too early, and the link is dead from the start. | `src/app/editor/drop-links.spec.ts` for files from the panel, `src/app/editor/image-paste.spec.ts` for files from outside |
| The path of a saved file already counts from the note. Do not count it from there again. | The link would lead to a folder that does not exist. | `src/app/editor/image-paste.spec.ts` |

## Where a change goes

- **Offer headings after `#`.** `makeWikilinkCompletionSource` would ask for the headings of the chosen note. The window has only names, so the headings need a new source.
- **Another kind of file gets another link.** Change `vaultFileLink` for the Files panel, and `imagePaste` for files from outside.
- **A plugin makes text from a dropped file**, for example from an invitation to a meeting. The SDK offers no way for this, so an `.ics` file is saved like any other. `imagePaste` would need a list of plugins to ask before it saves the file.

## Architecture decisions

- [Wiki links](../../../09_architecture_decisions/0046-wikilinks.md)
