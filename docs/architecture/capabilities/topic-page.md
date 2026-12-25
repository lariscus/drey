# The page of a topic

You write `#shed` in a daily note today, in another one next week, and in the note with the offers. In spring you want to read all of it in one go. You click the tag, and a tab opens: the open tasks at the top, below them everything you wrote on it, the newest first, and at the foot a field to write on. Where does that page come from, and what happens to what you type there?

## The idea

**The page is a view and no note.** It is put together from the sections that carry the tag each time it is opened. No file and no list of entries is kept, so the page cannot say something else than the notes do.

**It is read only, with two exceptions.** A tick marks the task in its note, and the field at the foot adds an entry to today's note. Both use the way that exists already: the one of the Tasks panel and the one of [quick capture](daily-notes.md#quick-capture). A text is changed where it stands; the head of an entry leads there.

**It never moves while you read.** When the notes change meanwhile, a button to refresh appears, and the page stays as it is until you click it.

**No model takes part.** Nothing of the page is sent anywhere.

## Who takes part

```mermaid
flowchart TB
    TAG["a click on a tag"] --> TT["TopicTabService<br/>one tab per topic"]
    TT --> TS["TopicSession<br/>one open page"]
    TS --> TD["TopicDrafts<br/>words not saved yet"]
    TS -->|over IPC| TP["TopicPages<br/>puts the page together"]
    TP --> SI["SectionIndex<br/>sections and tags"]
    TP -->|open tasks| TQ["TaskQueryProvider<br/>if a plugin offers one"]
    TP -->|unsaved text| OD["OpenDocsBridge<br/>open tabs"]
    TS -->|write on, over IPC| DW["DayEntryWriter<br/>today's note"]
    TS -->|tick, over IPC| TQ
```

| Component | Decides | Does not decide |
|---|---|---|
| `TopicTabService` | that a topic has one tab, and how long its session lives | what is on the page |
| `TopicSession` | when the page is read again, and when it only says that it is out of date | which sections belong to the topic |
| `TopicDrafts` | where the words in the field are kept until a note has them | when they are given up |
| `TopicPages` | the entries, their dates and their order, and which months are sent | which tags a section has |
| `DayEntryWriter` | whether the open tab or the file of today's note takes the entry | |

The page belongs to the core and not to a plugin: the section index, the tags in the text, the writer of today's note and the Markdown surface are all there. The tasks are the only part that comes from a plugin. The page asks the registered `TaskQueryProvider` for them; with the Tasks plugin off there is none, and the upper part is missing.

## What is on the page

**An entry is a section that carries the tag**, compared as the [search](search.md) does: `#shed/roof` belongs to `#shed`. An entry does not repeat what the page shows elsewhere: the open tasks, and a last line that holds only the topic.

**The date of an entry** is the day of the daily note. In any other note it is the first of these that exists: a date in the heading or in one above it, the note's `updated:`, the last change of the file. The tooltip of the entry's head says which one it was.

**Text that is not saved yet counts.** `TopicPages` asks the open tabs for it. A folder that could not be read is named on the page.

**Each entry is drawn by the surface that shows the note in reading view**, with the note as its document, so pictures and links lead where they lead there. It is drawn when it comes near the visible part.

**Of more than 30 entries, the page gets the newest month.** The others come with their number only, and their entries follow in portions when you unfold them. Nothing is cut off without a word.

## While the page is open

With each entry the page gets a mark per note: a checksum of what the note says on the topic, without the state of its tasks. After a change in the notes, and when the tab comes to the front, `TopicSession` asks for the marks again.

| What is different | What the page does |
|---|---|
| nothing, or only a task was ticked elsewhere | strikes the task through where it stands |
| the text, a new entry or a new task | shows the button to refresh |
| you just wrote on the page | reads itself again and shows the new entry at the top |
| anything, and the page has no entry yet | reads itself again |
| the tab was not in front | reads itself again, at the same place |

A change that is not saved sends no signal. The page sees it when it comes to the front.

## Writing on

`DayEntryWriter` gets the text with the topic and adds the tag to the heading of the entry. It works as for quick capture: a tab with unsaved changes takes the entry as one more, otherwise the file is saved with the guard against conflicts.

**The words leave the field when the note has them, and not before.** If saving fails, they stay, with the reason above the field. `TopicDrafts` keeps them with every letter in the window's storage, per workspace and topic. So nobody is asked when the tab or Drey is closed; the words stand in the field when the page is opened again.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| The words in the field are given up only when the note has them | A thought that is gone is not written twice | `topic-session.spec.ts` |
| An open page never changes its entries by itself, except after you wrote on it | You would lose the line you are reading | `topic-session.spec.ts` |
| A tag in the frontmatter is no topic of the note | Topics stand in the text ([ADR-0017](../../09_architecture_decisions/0017-tags-as-labels-and-section-index.md)) | `section-search.spec.ts` |
| The core imports nothing of the Tasks plugin | The page has to work without it | lint |

## Where a change goes

- Which date an entry has, or what its text leaves out: `electron/topic-page/`.
- What the page shows and does: `src/app/topic-page/`.
- How an entry looks in today's note: `composeTopicEntry`.
