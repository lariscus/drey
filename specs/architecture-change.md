# Architecture change

How a planned change of an architecture is written, before it is built: what comes, what becomes different, what goes,
and how the architecture pages read afterwards. A person confirms it, code checks it, and the confirmed texts are woven
into the pages.

For whoever writes such a change, a person or an agent, and for whoever reads one with code. The code is
`shared/architecture-change/`, for a plugin `@drey/kernel/architecture-change`, and
`@drey/kernel/architecture-change/built` for the comparison with what was built. The decision is
[ADR-0159](../docs/09_architecture_decisions/0159-a-planned-change-of-the-architecture-is-text-that-code-checks.md).

The format is Markdown text and says nothing about where the text lies. It can be a file of its own or one chapter among
others. A file of its own is named `<something>.change.md`; Drey offers to show such a file as a picture.

## An example

`````markdown
# A save that finds the note locked is tried again

### Architecture change

- verdict: changes
- why: A save gives up when another program holds the note. You have to notice it and press Ctrl+S again.
- asks: behaviour; false: "A save that finds the note locked fails with an error." in
  docs/architecture/capabilities/saving.md
- asks: component; missing: "A queue decides when a locked save is tried again."
- new: SaveRetryQueue in src/app/services; decides: when a locked save is tried again; not: whether the file may be replaced
- edge: EditorService -> SaveRetryQueue: later
- change: NoteManager.saveNote: answers "locked", where it was an error
- decision: ADR-0060 fits: without the lock, still nothing is written

<!-- page: docs/architecture/capabilities/saving.md -->

```markdown
### When it fails

A save that finds the note locked is tried again after five seconds, at most three times.
```

<!-- end of pages -->
`````

A change that needs nothing new in the architecture is two lines:

```markdown
### Architecture change

- verdict: fits
- why: Only the styles of the header change. No component gets another task.
```

## The chapter

The heading is `### Architecture change`. Below it stands a list of `- key: value`. A long value goes on in the next
lines, set in by two spaces. The list ends at the first page line. The chapter has no headings
of its own: one below it, such as `####`, is refused, because its lines would not count. The chapter ends at its last line
`<!-- end of pages -->`, else at the next heading of the same or a higher level.

| Key | Value | How often |
|---|---|---|
| `verdict` | `fits`, or `changes` | once |
| `why` | The reason, for somebody who does not know the code | once |
| `asks` | Which sentence about the architecture becomes false or is missing: see below | with `changes` at least once, with `fits` never |
| `new` | `Name in folder; decides: ...; not: ...` for a component, `Component.member: ...` for a member, `note:save: ...` for a channel | any |
| `edge` | `A -> B: member`: A begins to use this member of B. The member can be left out. `A in path -> B in path: member` where several files export a name | any |
| `change` | `Component: ...` or `Component.member: ...`: what becomes different | any |
| `gone` | `Component` or `Component.member`, with a reason after a colon if one helps | any |
| `decision` | `ADR-0060 fits: ...`, `ADR-0060 replaced: ...`, or `new: ...` for one that is still to be written | any |

- `fits` allows only `why` and decisions that still fit. `changes` needs at least one line that says what changes, or a page
  text; a decision that is replaced or new counts.
- A **component** is a name the code exports, written as in the code: a class such as `NoteManager`, and just as well a
  function, a constant or a type, such as `trayVerdictOf`.
- `Name in path: ...` says which file or folder is meant where several export the name, such as
  `plugin in plugins/terminal/main/index.ts`. It works for `change`, `gone`, a new member and both ends of an `edge`:
  `- edge: plugin in plugin/main/index.ts -> pickDaily: pickDaily`. The member of an `edge` can also be a name that stands
  beside the component in its file, such as a function that works with a type, or the function itself.
- A component that **moves** stands under `gone` and under `new` with the same name.
- A **channel** such as `note:save` and a **command** such as `terminal.openAt` stand under `new`, `change` and `gone` by
  their id. A command whose first part is also an exported name is read as a member of that component.

### What asks

A person is asked because the picture he has of the project becomes wrong. An `asks` line says where, in one sentence he
can judge without the code:

```
- asks: behaviour; false: "Only the active vault is watched." in docs/architecture/building-blocks/vault.md
- asks: interface; missing: "The engine offers agents a tool that reads one skill."
```

The first word says what kind of change it is:

| Word | Means |
|---|---|
| `interface` | An interface between components comes, goes or becomes different |
| `behaviour` | A component does something else for those who use it, seen from the outside |
| `component` | A component comes or goes |
| `block` | A large functional block comes or goes |

- `false` quotes a sentence that stands on the page now and is not true afterwards, as a whole and with at least three
  words: a piece of a sentence can mean the opposite. The words are the ones of the page. Spaces, line breaks, the point
  at the end and the signs of Markdown do not matter: `**active**` and `active` are the same.
- `missing` is one whole sentence that is true afterwards and that no page says yet. It has at least five words and a
  point, question mark or exclamation mark at its end.
- The path is written as in a page line, without quotation marks around it.

## The page texts

Below the list stands how the pages read afterwards. A page line says which place is meant. After it follows the whole new
text of that place in a code block called `markdown`.

The fence of the block is longer than every fence in the text: four backticks around a text that has a block with three.
So the headings of a text are not taken for headings of the chapter, also when another text takes the chapter in and moves
its headings. Nothing else stands between the blocks.

The last line of a chapter with the verdict `changes` is `<!-- end of pages -->`, also when there is no page text. Without
it the text may have been cut off and is refused. A chapter that `fits` does not need it. What stands after it belongs to
the text around the chapter: it is not read, and that is noted.

| Page line | What happens |
|---|---|
| `<!-- page: a.md -->` | The section whose heading the text begins with reads like this, all sections below it included |
| `<!-- page: a.md; was: ## Old heading -->` | The same for a section that gets another heading |
| `<!-- page: a.md; intro: ## Heading -->` | Only the text between this heading and the next one changes. The text begins with the heading |
| `<!-- page: a.md; after: ## Heading -->` | A new section stands after this one and all below it |
| `<!-- page: a.md; before: ## Heading -->` | A new section stands before this one |
| `<!-- page: a.md; gone: ## Heading -->` | The section goes, with all below it. No text follows |
| `<!-- page: a.md; new -->` | A new page |
| `<!-- page: a.md; gone -->` | The page goes. No text follows |

- The path starts at the top of the project, uses `/` and ends with `.md`. No part of it begins with a dot, holds a sign
  that cannot be seen or turns the direction of the text, or is a name Windows keeps for a device, such as `con`.
- A heading is written with its `#` signs and as the page has it now. Where a page has it more than once, the one above
  it is named too: `was: ## Reading > ### Example`.
- One text is one section. For two sections there are two page lines.
- A text for a whole section names every heading that stood below it. One that is left out on purpose gets a `gone` line
  of its own.
- The text says how it is, not what was changed: it becomes part of the page.

## Reading it

`chapterOf` gives the lines of a text that are the chapter, and nothing around them. Whoever keeps a confirmation keeps that
text. A text with two such chapters has none: that is refused, and neither is picked.

`parseChange` always answers with what it could read, and with findings. Each finding has a line and a weight:

| Weight | Means |
|---|---|
| `refused` | The text cannot be taken for what it says: an unknown key, a line that cannot be read, a missing `why`, a missing last line. Nothing is woven |
| `noted` | The form is unusual, the meaning is clear: `*` for `-`, a key in bold or with a capital, names in backticks, a page line in capitals. Text that belongs to no key is left out and quoted. Signs in a page text that cannot be seen, such as zero-width ones, are named with their line and code point |

An unknown key is refused by its name, also when it looks harmless. A key that nobody checks would look as if it had
been checked.

A line that cannot be read is quoted together with the form its key wants. A text with more than 400,000 characters is
refused without reading it.

## Checking it

`checkChange` compares a change with the facts of the code and with the pages. It reads no file: `CodeFacts` holds the
exported names with their public members, the names of the private ones, the files that use them and those that use one
member for sure, the calls nobody could place, the decisions, and what the reading left out.
`changeFactsOf` of `packages/code-facts` makes them from the facts of a commit. That reader also knows which channels
there are; the check does not ask for them yet.

- `asks` is looked up on the pages. A `false` sentence that the page does not say is a contradiction, and so is a `missing`
  one that a page says already. Whoever checks names all architecture pages of the project. Without that list, or when
  one of them could not be read, a `missing` sentence is `unchecked`.
- Two more weights: `contradicts` when code, decisions or pages say otherwise, and `not_found`.
- **A name that is not among the facts is "not found among the exported names".** The check never says that it does not
  exist.
- Each line gets a standing: `agrees`, `contradicts`, `not_found` or `unchecked`. `agrees` means that everything the line
  needs was looked up and fits. It says nothing about whether the plan is good, nor whether a decision really fits: only
  that the decision is there and accepted.
- `unchecked` is a line the facts cannot settle: every line without facts, a channel or a command, a new component, a new
  use or a removal while something was left out of the reading, a member of a component that the file uses already, and a
  decision that is not accepted yet. A finding says which.
- An end of an `edge` that several files export, where neither the line nor another line of the change gives a path, is
  noted: the finding names the files and the line that would say which. An `edge` that cannot be read is refused, and
  where the code tells what is meant, also by the name of a part, the refusal shows the line that can be read.
- A member that is not found is not called missing where the change can bring it: the function or type is not written out
  in full, or a line says that the component changes. Such a line is `unchecked`.
- A private member is named as private. A new use of one is a contradiction, unless a line under `change` speaks of it.
- A component is new only in its folder. One with the same name in another folder is noted.
- A line that counts on something the change takes away is a contradiction, and so is a decision that does not hold any more.
- `affected` lists the files that use the component that changes and that the change does not speak of. `usersUnknown`
  names what this could not be found out for. `unsure` lists the calls nobody could place that have the name of a member
  that changes: each can mean it. Who has facts of single calls can narrow `affected` down, and marks with `may` whoever
  calls one of several.
- A component or a member that goes while a file with exported names still uses it is a contradiction. A line under `change`, `gone` or
  `new` about a component of that file settles it; an `edge` line does not. A file that exports nothing, which only starts
  or passes on, is listed as affected.
- A name in the new text of a page that is neither in the code nor on the page today is noted. One that the lines of the
  change speak of, or that stands on the page in one line with a new component, is new with it and not noted. `Saver.flush` is one too when
  `Saver` has no `flush`, whoever else has; it is not said of a class that takes members over from another one. The card
  then says how many names were not found, not that nothing contradicts the code.
- For the pages the check asks the same code as the weaving. What would stop the weaving at that moment stands among the
  findings.

`comparePage` gives a page as one list of blocks in which each block and word stays, comes or goes. The text of a
paragraph, an item or a cell is compared sentence by sentence. A sentence that stays is never marked; one that is changed
shows its changed words; one of which less than about half stays goes and comes as a whole. Where a block
does not say what changes on it, its old and its new lines follow as blocks of kind `code`: words that are struck out, the
number of an item, how a table is aligned, a code block that becomes live HTML, the title of a link. Lines no block is
made of, such as the frontmatter, a link definition or a ruler, stand there as `code` too when they change. Such blocks
have `asWritten`: they show lines of the file, and are no part of the page as it reads. Words the page strikes out
itself have the look `struck`. `unseen` is true when two texts differ only in spaces, empty lines or line ends. Two very
long texts are given as gone and new, not word by word. A page that could not be compared is named in
`pagesNotCompared`.

## Comparing it with what was built

`compareBuilt` holds a confirmed change against the code after building. It gets what the reader of code says of the change
(`compareTrees`) and of the commits before and after it (`changeFactsOf`), all as data. Every line gets one item, except `asks` and a
decision that `fits`, and so does every fact of the code that no line speaks of:

| Standing | Means |
|---|---|
| `as_confirmed` | A line says it and the change proves it. That the code looks right is no proof: it may have done so before |
| `not_planned` | The code has it and no line speaks of it |
| `missing` | A line says it and the code speaks against it |
| `not_proven` | The facts cannot say it; `seen` gives the reason |

`label` is what to call an item on a screen, where that is not its `name`: a component that several files export has the
name of its part, and a part has the name it got with the change, both from `docs/architecture/parts-of-code.yaml`.
`mentioned` stands at what is not planned: a sentence of the change or of the whole plan (`planText`) that contains its
name, for a connection the names of both ends. Nobody read what the sentence says of it: it may say that it is not to come.

The verdict is `differs` when something is missing, or when something not planned has the level `stop`. It is `not_proven`
when nothing differs but a line could not be proven, a file of the change was not read, a file has a new import that leads to nothing that was read, or the plan is refused or has no
line about code or decisions. Else it is `agrees`. Without a plan, and with one that `fits` or is refused, no line speaks of anything.
An import nobody could follow that the same file had before, with the same text, stands in `known` of `compareTrees` and
decides nothing.

**Levels.** `shared/architecture-levels` gives each fact one of three levels, and rules of the owner can move them. `stop`
asks him, `list` is told, `silent` is neither. A new class is a component when the section *Building block view* of an
architecture page or a picture beside the pages names it (`namedComponents`): one of them is a stop. Any other new class
is a helper inside a component and is listed, but four new classes in one part are a large block and a stop. A component
that goes is a stop when the pages name it or three other parts used it, so the pages before the change count as well.
A new interface or type with something that can be called is a stop as soon as another part uses it, at run time or in
types: two parts agree on it from then on. One that only holds values is the form of what goes in or comes out, and is
listed (`new-data`). Values are texts, numbers and the like, dates, lists, maps and sets of them, and forms made of them.
What nobody can tell is none: `any`, `unknown`, a type out of a package that was not read, a type parameter, a condition,
a name that also stands for a value. A form that gets something that can be called becomes such an interface with that
change, and is a stop. A line speaks of it as of any other changed interface. What does not stop: a new function that another part calls is listed, a new interface that stays inside its
part is not told at all, and an interface that only takes on more is listed. The interface of code that
decides who may do what is a stop with every change, also an optional addition: one more way to ask can be one more way in.

**The file of the parts.** A change is measured by the parts named before it. A new file that no part named lies in the
part the change gives it, if that part is new as well; else where its folder puts it. A changed file of the parts is no
fact when it only follows the code: with other names, finer parts and new parts for new files. It is a stop when

- it is gone, empty or cannot be read;
- two files that lay in different parts now share one, also a new file that joins a part from outside its folders;
- a part has the name another one had, or a file, a guard, a format or an SDK is no longer named;
- a rule over the levels fits the old name of a part or a region and not the new one, or the other way round
  (`underRules`): the rule would say something else from then on.

**What a line speaks of.** In doubt a fact is not planned.

- `new` speaks of a component of that name in that folder. One that stands elsewhere is missing, and `seen` says where it is.
- A line about a whole component speaks of what its interface takes on and of what still fits its users. A member that is
  gone or no longer fits its users needs a line with its name; else the fact stays and names it. A constructor and the
  call of a function have no name a line could give: there the line about the whole component is enough.
- `new` takes its component out of the count of a large block. The block is planned when fewer than four new classes
  remain that no line speaks of; else it stays and names those. In the new file of a guard, `new` speaks of what else the
  file offers as well.
- `edge` speaks of a new connection between two parts when one of its uses runs between the files of both ends. It is as
  confirmed only when the component it names makes the call. One that another component of the same file makes is not
  proven, and neither is the call of a helper in a file that offers several components.
- A fact that names only a file, such as a first use of the network, needs a line about a component in that file.
- A package, a key of a file format or a changed file with rules has to stand in the plan in backticks or quotation marks.
- Each `decision: new` speaks of one new record, and each `replaced` of the one that takes its place. `replaced` is as
  confirmed when the status of the old one says that it has ended.

**What cannot be proven.** That a function is called is known, what it is handed over is not: an `edge` to a part of what a
function takes says so. A channel or a command is not among the exported names. A change inside a component leaves its
file changed and its interface as it was. A component that is handed over while the program runs leaves no use in the code.
Where several files export a name and no line gives a path, nobody knows which is meant; another component of the same
name is never taken for the one that is planned. A file that was not changed at
all is no such case: a `change` of its component is missing. Whether the pages read as planned is not compared, and
neither is a value, such as 30 days instead of 90. `NOT_COMPARED` names what nobody compares; it is for a review to read.

## Weaving it in

`weaveChange` gets each page as it reads now and as it read at confirmation. It gives the new texts and writes nothing.
**Whoever writes them decides where writing is allowed:** the writer takes only paths in the documentation folder of the
project and makes sure that no link on the disk leads out of it. The format knows neither the folder nor the disk.

- **All or nothing.** If one place of one page stands in the way, no page is given, and the findings name the place.
- **A place is replaced only if it still reads as at confirmation.** Changes elsewhere on the page stay. For a new
  section only the heading beside it has to be there.
- **No text is lost.** Every line outside the places stays byte for byte, with its line end. A heading that a new text
  leaves out stops the weaving unless a line says that it goes.
- **No text stands twice.** A section that is there already stops it. A page that reads as planned already is given back
  as it is, so a second run does no harm.
- **The rest of the page is read as before.** It stops when a new text would swallow what follows it, when a link
  definition that comes or goes would change a link elsewhere on the page, or when sections that stay would come to stand
  below another heading.
- A page with more than 400,000 characters is not worked on.
- Headings are the ones Markdown sees: not a `#` in a code block or a comment, but also an underlined heading.
  Frontmatter is never changed. The page ends with a line break or without one, as it did.
