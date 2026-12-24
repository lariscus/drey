# Architecture change

How a planned change of an architecture is written, before it is built: what comes, what becomes different, what goes,
and how the architecture pages read afterwards. A person confirms it, code checks it, and the confirmed texts are woven
into the pages.

For whoever writes such a change, a person or an agent, and for whoever reads one with code. The code is
`shared/architecture-change/`, for a plugin `@drey/kernel/architecture-change`. The decision is
[ADR-0159](../docs/09_architecture_decisions/0159-a-planned-change-of-the-architecture-is-text-that-code-checks.md).

The format is Markdown text and says nothing about where the text lies. It can be a file of its own or one chapter among
others.

## An example

```markdown
# A save that finds the note locked is tried again

### Architecture change

- verdict: changes
- why: A save gives up when another program holds the note. You have to notice it and press Ctrl+S again.
- new: SaveRetryQueue in src/app/services; decides: when a locked save is tried again; not: whether the file may be replaced
- edge: EditorService -> SaveRetryQueue: later
- change: NoteManager.saveNote: answers "locked", where it was an error
- decision: ADR-0060 fits: without the lock, still nothing is written

<!-- page: docs/architecture/capabilities/saving.md -->

### When it fails

A save that finds the note locked is tried again after five seconds, at most three times.

<!-- end of pages -->
```

A change that needs nothing new in the architecture is two lines:

```markdown
### Architecture change

- verdict: fits
- why: Only the styles of the header change. No component gets another task.
```

## The chapter

The heading is `### Architecture change`. Below it stands a list of `- key: value`. A long value goes on in the next
lines, set in by two spaces. The list ends at the first page line or at the next heading.

| Key | Value | How often |
|---|---|---|
| `verdict` | `fits`, or `changes` | once |
| `why` | The reason, for somebody who does not know the code | once |
| `status` | `planned`, or `example` for one that is only to be looked at. Without the line it is `planned` | at most once |
| `new` | `Name in folder; decides: ...; not: ...` for a component, `Component.member: ...` for a member | any |
| `edge` | `A -> B: member`: A begins to use this member of B. The member can be left out | any |
| `change` | `Component: ...` or `Component.member: ...`: what becomes different | any |
| `gone` | `Component` or `Component.member`, with a reason after a colon if one helps | any |
| `decision` | `ADR-0060 fits: ...`, `ADR-0060 replaced: ...`, or `new: ...` for one that is still to be written | any |

- `fits` allows only `why`, `status` and `decision`. `changes` needs at least one other line or a page text.
- A **component** is a name the code exports, written as in the code.
- `Name in path: ...` says which file or folder is meant where several export the name, such as
  `plugin in plugins/terminal/main/index.ts`. It works for `change`, `gone` and a new member.
- A component that **moves** stands under `gone` and under `new` with the same name.
- A **channel** such as `note:save` can stand under `change` and `gone`.

## The page texts

Below the list stands how the pages read afterwards. A page line says which place is meant, and the whole new text of
that place follows. After the last text, and only when there is a page line, stands `<!-- end of pages -->`. A text that
was cut off is recognized by that.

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

- The path starts at the top of the project, uses `/` and ends with `.md`.
- A heading is written with its `#` signs and as the page has it now. Where a page has it more than once, the one above
  it is named too: `was: ## Reading > ### Example`.
- One text is one section. For two sections there are two page lines.
- A text for a whole section names every heading that stood below it. One that is left out on purpose gets a `gone` line
  of its own.
- The text says how it is, not what was changed: it becomes part of the page.

## Reading it

`parseChange` always answers with what it could read, and with findings. Each finding has a line and a weight:

| Weight | Means |
|---|---|
| `refused` | The text cannot be taken for what it says: an unknown key, a line that cannot be read, a missing `why`, page texts without their end. Nothing is woven |
| `noted` | The form is unusual, the meaning is clear: `*` for `-`, a key in bold or with a capital, names in backticks. Text that belongs to no key is left out and quoted |

An unknown key is refused by its name, also when it looks harmless. A key that nobody checks would look as if it had
been checked.

`writeChange` writes the chapter so that the same change is read out of it.

## Checking it

`checkChange` compares a change with the facts of the code and with the pages. It reads no file: `CodeFacts` holds the
exported names with their public members and the files that use them, the decisions, and what the reading left out.

- Two more weights: `contradicts` when code, decisions or pages say otherwise, and `not_found`.
- **A name that is not among the facts is "not found among the exported names".** The check never says that it does not
  exist.
- Each line gets a standing: `agrees`, `contradicts`, `not_found` or `unchecked`. Without facts every line is
  `unchecked`, and so is a channel, which the facts do not hold.
- `affected` lists the files that use what changes and that the change does not speak of. `usersUnknown` names what this
  could not be found out for. The facts know who uses a component, not who uses one member of it.
- A component that goes while a file with exported names still uses it is a contradiction, unless the change speaks of a
  component in that file. A file that exports nothing, which only starts or passes on, is listed as affected.

`comparePage` gives a page as one list of blocks in which each block and word stays, comes or goes. `unseen` is true when
two texts differ in something the blocks do not show. A page that could not be compared is named in `pagesNotCompared`.

## Weaving it in

`weaveChange` gets each page as it reads now and as it read at confirmation. It gives the new texts and writes nothing.

- **All or nothing.** If one place of one page stands in the way, no page is given, and the findings name the place.
- **A place is replaced only if it still reads as at confirmation.** Changes elsewhere on the page stay. For a new
  section only the heading beside it has to be there.
- **No text is lost.** Every line outside the places stays byte for byte, with its line end. A heading that a new text
  leaves out stops the weaving unless a line says that it goes.
- **No text stands twice.** A section that is there already stops it. A page that reads as planned already is given back
  as it is, so a second run does no harm.
- **The rest of the page is read as before.** It stops when a new text would swallow what follows it, or when sections
  that stay would come to stand below another heading.
- Headings are the ones Markdown sees: not a `#` in a code block or a comment, but also an underlined heading.
  Frontmatter is never changed. The page ends with a line break or without one, as it did.
