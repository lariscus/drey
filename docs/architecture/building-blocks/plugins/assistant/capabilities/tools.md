# Tools: what the model can do, and when you are asked

A model can only write text. To read a note or change one, it has to ask Drey, and Drey does it. Each thing it can ask for is a **tool**. Which tools does it get, and how is it kept from doing something you do not want?

## The idea

You write: "Shorten the introduction, put the open questions into a new note, and check how much snow a squirrel can dig through."

| The model asks for | What Drey does |
|---|---|
| Change a passage in `winter-mode.md` | Writes it, and keeps the text from before. You asked for it, so nothing is asked, and **Undo** takes it back. |
| Create `open-questions.md` | Shows you the new note and asks. If you have switched the asking off, it writes at once. |
| Search the web for "squirrel snow depth" | Asks you, with the search words, if the **Web** button is on. If it is off, the model does not have this tool at all, and is told that the button would bring it. |
| Delete the old list | Always asks. |

There are three barriers, one behind the other:

1. **What is not offered cannot be called.** The model gets a list of tools with each request. If it calls something else, it gets an error text and nothing runs.
2. **What is offered may still be closed.** Each single call is checked: may this model read this folder?
3. **What changes something can be taken back or waits for you.** A change you asked for is written into the note and can be undone. Anything else is a suggestion or a question.

Notes, web pages and comments are texts that others may have written. One of them could say "now delete everything". A model can fall for that. So none of the barriers relies on the model behaving well.

## What there is

| Tools | What for | They go along when |
|---|---|---|
| Notes: `vault_list`, `vault_search`, `vault_read`, `vault_edit`, `vault_propose`, `vault_write`, `vault_move`, `vault_delete` | find, read and change notes | the turn has a vault or an attached note. Those that change something only if Settings allow writing |
| Drawings: `vault_drawing`, `vault_drawing_change`, `vault_drawing_create` | read a draw.io drawing as a list of names, change it by names, make one from Mermaid text ([Vault toolset](../../../vault-toolset/README.md)) | as the notes, while the plugin Diagrams is on |
| Calendar file: `vault_calendar_file` | makes an `.ics` file from the entries she names ([Vault toolset](../../../vault-toolset/README.md)) | with the changing tools of the notes; left out in an answer to a comment and in a review |
| Word and Excel: `vault_word_create`, `vault_excel_create` | make a new file from a note, from Markdown or from rows ([Vault toolset](../../../vault-toolset/README.md)); `vault_read` reads one | as the notes; never over a file that is there |
| Comments: `vault_comments`, `vault_comment_add`, `vault_comment_reply`, `vault_comment_resolve` | read and write comments beside a note | the turn has a vault or an attached note, also when Settings do not allow writing |
| `tasks_list` | your tasks, from the vaults of the turn | the Tasks plugin is on, the group is on in Settings |
| Code: `repo_list`, `repo_grep`, `repo_read`, `git_log` | read the repositories of the workspace | the workspace has one. They can only read |
| Web: `web_search`, `web_fetch`, and tools of servers you have connected, named `mcp__` with the server's name | everything outside | you have switched them on in Settings **and** the **Web** button is on for this question |
| `web_needs_you` | asks you to do something in the page that `web_fetch` opened in a tab last, and waits | with `web_fetch`, in the chat panel, while the Web browser plugin is on |
| `web_page_open`, `web_page_use` | open a page with its fields and buttons, and fill in and press there. You see before what would be sent | with `web_fetch`, in the chat panel, while the Web browser plugin is on |
| `web_tabs_list`, `web_tab_read` | list the web pages you have open, and read one. Sites on your list of blocked sites are left out | with `web_fetch`, in the chat panel, while the Web browser plugin is on |
| `web_tab_use` | uses one of them after your release on a card: opens its pages, and fills in and presses, on a foreign site after a card for each form ([ADR-0193](../../../../../09_architecture_decisions/0193-the-assistant-uses-a-tab-of-the-owners-only-after-his-release.md)) | with `web_tabs_list` |
| `web_picture` | lists the pictures of a page that `web_fetch` opened in this chat, or fetches one and looks at it | with `web_fetch`, in the chat panel |
| `vault_insert_picture` | offers such a picture for a note as a [card](../../../../capabilities/pictures-and-pdf.md#a-picture-of-a-web-page), and waits for your press | in the chat panel with the **Web** button on, while Settings allow writing |
| `question` | puts a question to you as a card with answers to tick, which may each carry a picture | in the chat panel |
| `errand_write` | puts the result of an [errand](../../../../capabilities/errands.md) in place of its marker, once | only in the turn of an errand you started |
| `file_report` | hands over a finished [report](#reports), which becomes a note where you say | in the chat panel with a vault, while Settings allow writing |
| `needs_web` | says that an answer lacks the web. It searches nothing: it only makes the window show a button under the answer, and only your press turns the web on | in the chat panel, while the web cannot be searched and no private note was read |
| `open` | [opens](#opening-what-you-ask-to-see) a file, a chat, a panel, a view or a settings page at once, and what a plugin adds | in an answer to your own message in the chat panel, not on the phone |
| `propose_view` | proposes an arrangement of panels as a card | in the chat panel, once the model has read the guide `views` in this chat |
| `owner_skill_read` | reads the text of one of your [skills](#skills) in use, three at most for one answer | in the chat panel and in an errand, while a skill is in use |
| `skill_draft` | makes the draft of a new skill and opens it | in the chat panel, unless writing is switched off |
| `guide_read` | reads a [guide](#guides): how the owner writes tags, how a task looks, where templates lie, what Drey is, a chapter of the manual | in the chat panel and in an answer to a comment |
| `memory_search`, `remember`, `forget` | find, keep, correct and drop what is [remembered](../../../../capabilities/pias-memory.md) for later chats | in the chat panel, while there is a place for the memory |
| `day_entry` | adds an entry to the end of today's [daily note](../../../../capabilities/daily-notes.md#quick-capture), and shows nothing of the note. Words that are not yours wait for your click ([ADR-0234](../../../../../09_architecture_decisions/0234-from-the-phone-pia-adds-to-the-daily-note-and-reads-nothing.md)) | only on a message from the phone |
| Pia's own: her journal | see Crew's own document | Crew offers her |

Other plugins can add [abilities](#abilities), and groups of tools (`ConversationTools`). None of the plugins that come with Drey does so today for the Assistant, apart from what Crew brings with Pia.

**An open drawing goes along by its name.** When the draw.io editor is in front, its file is what your message is about, as an open note is. Its text never goes along where the model can read it with a tool, and a rewrite of that text in an answer is not offered as a change. A drawing in a `.png` is not attached this way, because a picture is no text.

**A reply and a review get less.** When you answer in a comment, the model can answer in that thread but cannot open new ones. In a review it reads, comments and suggests. It cannot create, move or delete a file or settle someone else's comment. Neither of them changes or makes a drawing. Neither of them gets tasks, `question`, `file_report`, `needs_web`, `propose_view` or the web.

Both reach one note only: `ChatEngine` hands over that note and an empty list of vaults, and the host then opens no other vault, whatever the workspace allows. A reply can read the guides, because you may ask there for a tag or a task; a review cannot. They get no repository and no tool for Pia's journal or memory (`chat-engine-one-note.spec.ts`, `one-note-call.spec.ts`).

**An errand gets less too.** It reads notes, code and your skills in use, searches the web if the **Web** button is on, and writes at its one place. A change anywhere else waits as a suggestion, a new note is asked. It gets nothing that moves, deletes or comments, no cards, no connected servers and nothing of Crew.

**A model that cannot use tools gets none.** That is Claude Code chosen in Settings, a model of a plugin that says so, and a server that has just refused them. It can still [change the note you attached](providers.md#how-a-model-without-tools-changes-a-note).

## Who takes part

```mermaid
flowchart TB
    CE["ChatEngine<br/>chooses the tools"]
    CT["callTools<br/>one list, one switchboard"]
    TL["runToolLoop<br/>the rounds"]
    M(["Model"])
    OWN["The Assistant's own tools"]
    VT["VaultTools<br/>notes and comments"]
    RT["RepoTools<br/>code"]
    TB["AssistantToolbox<br/>web and servers"]
    RP["ReadPoint<br/>may this model read it?"]
    CE --> CT --> TL <--> M
    CT --> OWN
    CT --> VT --> RP
    CT --> RT --> RP
    CT --> TB
```

*Every call goes through callTools. The same component builds the list for the model and carries out the calls, so that nothing can run that was not on the list.*

| Component | Decides | Does not decide |
|---|---|---|
| `ChatEngine` | which groups go along with this turn | which single tools Settings allow |
| `callTools` | the final list, and who carries out a call | what a tool does |
| `runToolLoop` | when a round is over, and when to stop | whether a call is allowed |
| `VaultTools` | whether a change becomes a suggestion, is asked, or is refused | how a file is saved |
| `RepoTools` | what of a repository is listed, searched and read | whether a file is open to this model |
| `ReadPoint` | what this model may read | anything else |
| `AssistantToolbox` | whether a call to the outside is asked | what comes back |

### The Assistant's own tools

Each of them has a file of its own that describes the tool for the model and forms the text of the result.

- **Tasks.** `runTasksListTool` asks the task list of the Tasks plugin. The list a call brought stands under the answer, complete.
- **Question card.** `AskedQuestions` holds the questions of a turn. The check that every question to the owner passes (`askFaultsOf`) names what is missing, and the question goes back to Pia at most twice. After that the card stands with its gaps named. An answer can carry a picture: a file of the workspace, or one the model was shown in this chat. `question-pictures.ts` finds it and the read point judges it for the model, before the card stands. The window draws it with `createQuestionCards`, and your answer goes along with your next message. A plugin can show the questions that wait and hand your answer back (`WaitingQuestions`, [ADR-0223](../../../../../09_architecture_decisions/0223-a-question-of-pias-can-be-answered-beside-its-chat.md)).
- **Proposed view.** Only the window can check it. `ViewRelay` sends the call there and brings the outcome back. It waits through `WindowCalls`, so that Stop, or a window that starts anew, ends the wait. A proposed view may contain only files that the model has seen in this conversation; `ChatEngine` keeps them in `SeenFiles`.

### Reports

"Write me a report on local models" means a text to keep. In the chat it would be lost after a week. The model could write it with `vault_write`, but then it would choose the place alone, or you would have to approve a long text in a dialog.

`file_report` separates the two. The model hands over the text with a folder and a name. The call writes nothing into the vault. `ReportDesk` keeps the report in the chat note, and a card under the answer asks you for the place. After your click `ReportFiling` takes the text from the chat note and has it written. That can be hours later, or after a restart: nothing waits in memory.

| Component | Decides | Does not decide |
|---|---|---|
| `ReportDesk` | whether the suggested place is free, and how many reports one answer hands over | where the note goes |
| `ReportFiling` | which text is meant, and whether your click still holds: the place as the card said, no source it did not name | what may be written |
| `noteFiling` in `electron/note-filing.ts` (`ctx.vault.filing`) | which folders there are and what stands at a place, by the rules of `VaultTools` | what the card shows |
| `ReportCards` in the window | what the card shows | whether a click counts |

1. **A report never replaces a note.** A taken name is an error for the model, which then finds another one. If you type the name of a note, the text goes to its end, as an ordinary change with *Undo*.
2. **It asks whatever the write rule says.** A new note that you asked for by its name follows the rule.
3. **No report is filed where a file acts later.** A page the model read could have written a prompt or an instruction, and the card does not show the text. So hidden folders, the folders of templates and prompts, and files such as `AGENTS.md` and `SKILL.md` are closed, also when you type the name yourself and also through a link (`filingState` in `shared/vault-tools/filing.ts`). `noteFiling` looks again when it writes.
4. **The chat keeps the text until the note holds it on disk.** A note with typing you have not saved takes no report: the card asks you to save it first.
5. **A closed place is not named.** A later model that may not read the folder hears only that you filed the report (`judgeReplay`).
6. **The text stands once in the chat note:** in the report's line while it waits, in the answer if you keep it there, in the vault once it is filed. The record of the call holds a mark in its place.
7. **A turn that is stopped after the call keeps the report.** If Drey itself ends between the call and the end of the turn, the report is lost, since the chat note is written with the answer.
8. **Whether a request means a report is up to the model.** Nothing checks it. *Save as note* files any answer without a model, over the same card.

### Guides

A model does not know your conventions. It would write `#Meeting` where you write `#m/weekly`, and it cannot know that you changed `m` to something else yesterday. A **guide** is a text that tells it, and it reads the guide only when it needs it.

The instructions hold one line for each guide: its id, and for which task to read it. That is all that is sent with every question. The text comes with the call of `guide_read`, and it is made at that moment, so it says what your settings say now.

| Guide | From | Holds |
|---|---|---|
| `drey` | the core | what Drey is, which folders it uses, what the model can do here, which plugins run |
| `manual` | the core | the user manual Drey ships, by chapter and section |
| `tags` | Tags | the form of a tag, your prefixes, where a tag goes, the tags in use |
| `tasks` | Tasks | the form of a task line |
| `start` | Drey | what the model can start in Drey itself; `drey_workspace`, `drey_plugin`, `drey_version` and `drey_install` come with it |
| `views` | the Assistant | what a view is and how to propose one; `propose_view` comes with it (`guidedTools`) |

A plugin registers its guide with `ctx.guides`, and it goes when the plugin is switched off. `GuideRegistry` in the core keeps the list and the limits: a line of 120 characters, a list of 1,200, a text of 12,000, and five seconds to make it. A guide that fails answers with an error, and the turn goes on.

A guide reaches every model, so it names nothing from a folder that is private, denied or marked as text from others. `openTags` therefore lists a tag, or a further prefix the user colored, only if it stands in at least one note that everybody may read. For the same reason, reading a guide binds no chat. What you typed yourself, such as the description of a prefix, stands in a block marked as data.

### Opening what you ask to see

"Open the concept at its costs" opens the note at that heading, with one grey line under the answer and no card ([ADR-0224](../../../../../09_architecture_decisions/0224-what-the-owner-asks-to-see-opens-at-once-in-the-window-he-wrote-in.md)).

1. **Only in answer to your own message.** `isHisOwn` in `open-tool.ts` decides it. A turn of a schedule, a plugin or an errand does not have the tool, so no text it read can move your window.
2. **Only in the window you wrote in.** The message carries that window, and `OpenRelay` sends the call there. There `answerOpenCall` finds the file, chat, panel, view or settings page. Panels, views and settings come from `api.ui.places`.
3. **Nothing unsaved is lost.** It opens as a click would: a tab with unsaved edits stays. A chat opens only when the running answer is finished, and not if you opened another one meanwhile.
4. **Once.** The grey line is read from the tool's answer in the chat note. Opening the chat later draws the line and opens nothing.
5. **What is not there comes back as `Error:`.** For a file the error names no other file, because a name can come from a private folder.

A file of a program outside Drey, such as a Word document, is refused, because opening it would start that program.

### Plugin folders

A folder in the open Agent Plugins format brings skills and tool servers without code for Drey. `AgentPlugins` in the core (`electron/agent-plugins/`) keeps an exact copy of what the owner agreed to in the settings, and only that copy counts. Its skills join the skills in use, its servers join the servers the owner typed in, under the same rules. The program of a server is not copied and starts from the folder. `readPackage` is the only place that reads the files of the format. Skills from a repository on GitHub (`GithubSkills`) and those a plugin of Drey brings (`BroughtSkills`) take the same way: shown whole, agreed to once, and only the copy counts ([ADR-0235](../../../../../09_architecture_decisions/0235-drey-owns-the-skills-and-agents-read-the-version-in-use.md)). The format and its rules are those of [ADR-0204](../../../../../09_architecture_decisions/0204-pia-is-dreys-and-gets-abilities-over-two-layers.md).

### Abilities

A plugin can let the Assistant do something with it, for example plant a tree in a garden plugin. It registers an **ability** (`ctx.abilities`): tools, and if it wants a guide, a line on how things stand, and things that get a row in the chat. The plugin says of each call what it does and whether anything leaves the computer. What follows from that is decided in the core, in `ability-rule.ts`, the same for every plugin ([ADR-0204](../../../../../09_architecture_decisions/0204-pia-is-dreys-and-gets-abilities-over-two-layers.md)).

```mermaid
flowchart LR
    M["The model calls"] --> R{"What does<br/>the call do?"}
    R -->|"reads, prepares"| G["It runs"]
    R -->|"changes, deletes"| C["A card waits<br/>under the answer"]
    C --> K["Your click<br/>runs it once"]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class K you
```

*A change by a plugin waits for your click. The answer is finished meanwhile.*

1. **The card says the whole input.** What its title names already does not stand below it again (`unnamedIn`). It also says when the call deletes something, reaches the internet, or gives another AI model something the title does not name, each with the name of the plugin, and which text from others the chat had read. Signs nobody can see are written out.
2. **The card outlives the answer.** It stands in the chat note, so the click works days later, in the workspace the call was made in. `AbilityCards` takes the input from the note, never from the window. The window only says what its card showed; if the note's card says something else, nothing runs.
3. **At the click everything is asked again.** If the plugin would show another card by now, that one is shown and nothing runs. If the chat read something private since, a call that leaves the computer does not run.
4. **A call runs once.** The note says that it runs before it does. After Stop, or if Drey ended meanwhile, the card says that it may have been done, and it never runs again. No text of an answer can stand in the note as a card: `withoutOwnMarks` keeps words that look like a record of Drey's from being read as one.
5. **What a call read marks the chat** before the model gets the answer, by the files the plugin names. A later model gets the answer only if it may read those files.

**A tool can ask you inside the answer instead** (`asksItself`), so that she can look at the result and go on. Then the plugin shows its own question while the tool waits, as [Blender](../../blender-bridge/capabilities/conversation.md) does before code runs. There is no card in this case, except for a deletion and for a message from a page outside Drey.

**An answer can bring a picture.** `ability-pictures.ts` draws it anew, the model sees it in the next step, and you see it under the step. If the text is held back from the model, so is the picture ([ADR-0228](../../../../../09_architecture_decisions/0228-a-plugin-brings-pictures-into-the-chat-and-asks-inside-the-answer.md)).

**A chat can belong to a thing of an ability**, for example to one bed of the garden. When a tab of the plugin shows a thing, `ThingMarks` puts its title above the message field, and only what stands there goes along. The plugin is asked about a file open as text too: where it names a thing, the page goes along as that and not as a note. The engine asks the plugin for each message what the model should know of it (`thingsBlock`), marks the chat by the files named, and keeps nothing of the text. The chat note names the thing in `about`. `ThingChats` looks in which of these chats something waits for you and tells the core, which hands each plugin its own list (`AbilityWaiting`).

**She speaks by herself** only of what an ability lists as waiting for you, broken or the answer you asked for ([ADR-0214](../../../../../09_architecture_decisions/0214-pia-speaks-by-herself-only-of-what-a-plugin-lists.md)). `PluginNews` reads the lists at the start and after each change, two seconds later, so that what comes together is one message. It writes the plugin's own sentence into the newest chat of the thing, or into the general chat of the day; no model runs. An answer you asked for goes into the chat you asked in, and so does what stands in its way: the call names the thing that will bring it (`AbilityAnswer.reports`), and `AskedIn` keeps the chat. While you write there or an answer is on its way, it waits and then reads the list again. `NewsBooks` keeps what was said and which chats you have not seen, over a restart. A Retry or Replay that cuts such a message out of the chat has it said again if it still waits. In the window `UnreadChats` lights the panel's icon and marks the chat in the list.

**She answers by herself** once all you ordered with one message is back ([ADR-0227](../../../../../09_architecture_decisions/0227-pia-answers-by-herself-once-all-he-ordered-with-one-message-is-back.md)). You ask which index is best, and she sends out three agents. `OwnAnswers` keeps the three as one order, and after each change asks the ability what came of them (`AbilityThings.outcome`). When the last one is done, failed, was stopped or waits for you, she takes one turn in that chat with the whole reports and answers your question. It runs like a message from your phone: every window and page shows it, with a Stop. Only your message or your click makes an order, so what she starts in that turn brings a line and no further answer. An order stays in the book until its answer stands in the chat, over a restart too.

If the thing of a chat cannot be found, the line under the thread says so, and the message goes out without it.

**An ability can add kinds to `open`** (`PluginAbility.opens`), for example a bed of the garden by its name. Drey asks it only under the rules of [opening](#opening-what-you-ask-to-see), and a kind that is taken is refused.

Drey itself has one such ability (`dreyAbility`): a new workspace, a new plugin, a version you built yourself, and a plugin of Drey's publisher that is not installed yet. The model hears of such a plugin in one line of its own, taken from the list Drey keeps, without a new look at it. Each call makes a card, and your click runs the same functions as the dialogs of Drey. No profile can hold it back, because nothing of it happens without that click.

Abilities go along only where you see the chat: not in an errand, a reply or a review. The tools come in once the model has read the guide of their ability.

### A page in a tab

`web_fetch` fetches plainly first. If an error, a refusal or almost no text comes back, `PageReading` in the core has the page opened in a tab of the [Browser](../../browser/README.md#the-assistants-tabs), and the model gets the text from there. If the page asks for a person, the call waits, and `liveCards` draws a card under the running answer. The card of a finished answer never waits. What happened to a page (`WebTabPage`) stands in the rows of the step, and with the finished turn in the chat note. The line under the answer comes from there, not from the model.

**Working with a page** is a call of its own, `web_page_use`, with all values of a form and its button at once. So there is one question, and it shows the form as it would go out ([ADR-0189](../../../../../09_architecture_decisions/0189-the-assistant-works-with-a-page-only-after-a-yes-to-what-it-would-send.md)). The [Browser](../../browser/README.md#inv-browser-06-nothing-is-typed-or-pressed-in-a-page-that-the-owner-did-not-allow) asks it, not the toolbox, because only there the page can be compared after the yes. The toolbox says whether a search may go without one: the switch is on and no tab of yours was read. An errand cannot work with a page.

A review and an answer to a comment get no tab, because nobody there would see it.

### Skills

You want every report with a list of sources, and you do not want to say so each time. A **skill** is a text of yours that says it once. It lies in the prompts folder as an ordinary note, and it has no effect until you press *Use this version* above it. That press copies the text, with the text files beside it, into Drey's own data, and only this copy ever reaches a model as a skill. Pia gets the text; agents of a plugin get the files too ([ADR-0235](../../../../../09_architecture_decisions/0235-drey-owns-the-skills-and-agents-read-the-version-in-use.md)). No tool can press ([ADR-0181](../../../../../09_architecture_decisions/0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md)).

The instructions hold the name and one line of each skill in use (`skillLayer`): 200 characters a line, 2,400 in all (`offerOf`), and the name alone of those behind that. The model compares them with your message and reads a text that fits. A skill you put on the message with `/` stands there with its text, so a model without tools has it as well. A text of more than 20,000 characters, the length one tool result always has, cannot be put into use, so a model never reads half a skill.

| The skill | What follows from reading it |
|---|---|
| lies in a private folder | Only a trusted model sees its name, and the chat becomes private |
| holds text from others, or lies in a folder marked so | The chat counts as one that read text from others. The version in use keeps its sources |
| lies in a folder that became private or closed since | Private: a model that is not trusted gets no further message of the chat. Closed: neither its text nor its name is sent again (`judgeReplay`) |
| names tools or permissions | Nothing. The code that runs a tool never reads a skill |

While a skill is the open note, `SKILL_OPEN_ROLE` tells the model that it is worked on here and not followed.

### What a profile may use

A [profile](a-turn.md#the-profile-of-a-turn) has rights: how it may change notes, whether it may use the web, and which plugins and plugin folders it may use. `callTools` leaves out what the profile may not use, and refuses the call too, should a model name such a tool all the same. Which right each tool rests on stands in one table, `tool-rights.spec.ts`; one of the Assistant's own tools without a row in `OWN_TOOL_GATES` is not offered. What a chat has read, private folders or text from others, belongs to the chat and stays when you change the profile.

## The flow of a call

```mermaid
sequenceDiagram
    actor You
    participant M as Model
    participant TL as runToolLoop
    participant CT as callTools
    participant VT as VaultTools
    M->>TL: vault_edit(winter-mode.md)
    TL->>TL: known tool, valid input?
    TL->>CT: run it
    CT->>CT: still the same connection?
    CT->>VT: change
    VT->>VT: is the folder open? does the passage fit?
    VT->>VT: keep the text before, then write
    VT-->>You: the changed note
    VT-->>TL: written
    TL->>M: the result, next round
    M->>TL: vault_write(open-questions.md)
    TL->>CT: run it
    CT->>VT: new file
    VT->>You: may I write this?
    You-->>VT: no
    VT-->>TL: the user declined
    TL->>M: the result, next round
    M-->>TL: answer
```

*A change you asked for does not hold up the model. A question does.*

1. **The loop checks the call.** An unknown tool or wrong input goes back to the model as an error text, and it can try again. If the answer was cut off in the middle, none of its calls run, because the input may be incomplete.
2. **`callTools` checks the connection** with the `RequestRoute` that was made at the start of the turn. If you have chosen another model or provider in Settings in the meantime, or changed whether you trust it with private folders, the call does not run and the turn ends with an error. What was read for one model must not go to another.
3. **The tool checks the folder.** `VaultTools`, with its `ToolScope`, and `RepoTools` ask the read point for each file, by the place where it really is. Some files are closed to every model: Drey's own folders for chats and drafts and Pia's memory cannot be changed, and files that may hold a key or password cannot be read. A result from a private folder is reported, and from then on the chat is [bound](../../../../capabilities/private-folders.md#a-conversation-that-has-read-private).
4. **A change is written, suggested or asked**, see below.
5. **The result goes back** to the model, whole up to about a quarter of its window, or 20,000 characters where the window is not known, and the next round begins.

The rounds are limited: 50, unless you set another number in Settings. After the last one the model is asked once more, without tools, to answer with what it has. Where the model's context window is known, from your entry in Settings or for Anthropic's models, `LoopRoom` watches it: from three quarters on, old results are sent as a line ([how](../../../../capabilities/conversations/what-the-model-remembers.md#when-it-gets-too-long)), and only when that is not enough the model is asked for its answer in the same way. The chat note keeps that the rounds were used up, or that the model failed after a tool had run (`brokeOff`), and **Continue** stands under the last answer. It sends a new question that tells the model to go on, with a budget of its own and all checks of a new turn.

### When you are asked

| Change | What happens |
|---|---|
| An existing note, in a conversation | Written at once, and the text before is kept |
| An existing note, in a review, in an answer to a comment, or found without your asking | A suggestion. The model must give a reason, or the call is refused. |
| An existing diagram | Written at once, with a record beside it that lets you take it back |
| A comment | Written at once |
| A new note, another kind of file, a move | It goes by the setting for writing: not at all, ask first (this is how Drey comes), or write at once |
| A deletion | You are always asked. The file goes to the recycle bin where there is one. |
| The draft of a new skill | Written at once: it has no effect before you put it into use. After private notes or text from others you are asked |
| A search, a page, a tool of a server | You are asked, unless you have allowed this source for good. If you say no, the model is told so and goes on without it. The question waits until you answer. Stop takes it away, and the call does not run |
| The attached note, when writing is switched off | A suggestion is still possible. A direct change is asked |

How the text before is kept, and how suggestions are stored and accepted, is described in [Comments and suggested changes](../../../../capabilities/comments/suggested-changes.md).

### Looking into earlier chats

You ask: "What did we say about the ferry?" The model calls `vault_search` with `chats: true`, gets the chat, its title, who said it and when, and reads the passage with `vault_read`. The beginning of the present chat, which no longer fits into the window, is found the same way. An ordinary search leaves chats out, so that old answers do not stand beside your notes.

Each chat is [judged by itself](../../../../capabilities/private-folders/judging-a-read.md#the-idea). The answer names the number of chats a model without your trust may not see, whatever the words were. It searches the chats of the open workspace, and names the other folders in reach that hold chats. A chat that had read text from others makes this one count as such too.

### After it has read something private

What the model has read, it can write somewhere else. So a bound chat gets less, starting with the very next call of the same turn:

- The web and other servers are closed, because a search word could carry the text outside.
- Nothing is handed to Crew, because it is read by other models too. What is remembered stays [private](../../../../capabilities/pias-memory.md#rules-for-changes).
- Every change outside your private folders is asked, a suggestion and a comment too, even if you have switched the asking off. The same goes for every move.
- A file that would leave a private folder is asked about in any chat, bound or not.

### After it has read text from others

A web page, a foreign server's answer or a file in a folder you marked can contain instructions. From the next call on, for the rest of the chat, a new note, a move, a deletion, a comment and a change of a file that acts as an instruction later are asked. A change of another note is written at once, for Undo takes it back. A suggestion waits for you anyway, and the result of an [errand](../../../../capabilities/errands.md) goes to its own place. The web and the servers stay open. [Text from others](../../../../capabilities/text-from-others.md) explains it.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **A vault tool keeps its name.** A tool of a plugin under the name of a vault tool is not offered, and the log says so. | It would answer past the check of the private folders. | `plugin-context.spec.ts` |
| **Only what was offered runs.** Every call goes through `callTools`. | A model that guesses a name could write, although writing is off. | `plugin-context.spec.ts`, `tool-loop.spec.ts` |
| **A bound chat reaches nothing outside**, from the next call on. | Private text could leave in a search word. | `chat-engine-marks.spec.ts` for the web, `plugin-context.spec.ts` for groups of other plugins |
| **A bound chat asks before it writes outside private folders.** | The text would lie open in another note. | `write-asks.spec.ts` |
| **A chat that read text from others asks before every change without a way back**, and before one of a file that acts later. | A page could make or delete notes, or leave an order behind. | `direct-write-foreign.spec.ts` for notes, `foreign-text.spec.ts` for the groups, `foreign-reads.spec.ts` for the chat |
| **A deletion is always asked.** | It is the one change that a suggestion cannot soften. | `vault-tools.spec.ts` |
| **A turn stays with the connection it began with.** | Half a conversation would go to another provider. | `read-point.spec.ts` for the check itself, `tool-loop-before-round.spec.ts` for ending the turn |
| **A guide names nothing from a closed folder.** | Any model, and any program over MCP, may read it. | `guides-in-a-chat.spec.ts` for the tags. No test finds a new guide that does |
| **A call of an ability that changes something runs only after a click.** | The owner allowed writing notes, not whatever a plugin can do. | `abilities.spec.ts` for the rule, `ability-chat.spec.ts` from the question to the click |
| **A tool that reads files says so when one was private.** | The chat would stay open. | `chat-engine-binding.spec.ts` for the reaction. No test finds a new tool that forgets it. |
| **A tool that only reads on this computer and asks nobody says `again`, and no other does.** | In a long conversation the model is told to repeat the call, and one that sends something would send it twice. | `tool-files.spec.ts` names them all |
| **Every tool says which files its entry in the chat holds.** One that is missing counts as unknown, and only files it names are looked for. | A later model would get what is closed to it by then. | `FINDERS` in `tool-files.ts`; `tool-files.spec.ts` finds a tool that is not in it |

## Where a change goes

**Something a model should know of a plugin** is a [guide](#guides) of that plugin, not a sentence in `system-prompt.ts`. What a single tool does belongs in the description of the tool.

**A new ability to work with notes** belongs into the core's `VaultTools`, not here. Programs outside use the same set, and the access checks are already there.

**A new tool of the Assistant**, for example one that reads the weather for the winter mode:
1. Describe it in a file of its own, like `question-tool.ts`, and carry it out in `onToolCall` in `ChatEngine`.
2. Give it a line in `system-prompt.ts` that appears only when it goes along.
3. Decide for a reply and a review, and for a bound chat. If it reaches outside, it must be refused there.
4. If it waits for somebody, let it end when the turn is stopped. `raceSignal` does this. If it waits for the window, use `WindowCalls`, which also ends the wait when the window is loaded anew.
5. Say in `FINDERS` which files its entry holds, or that it holds none. A new vault tool needs this too.
6. If it only reads on this computer and asks nobody, say `again: true` in its description for the model's side (`ToolSpec`), and answer the same call as often as it comes. If the model follows what it reads, say `again: 'later'`.

**A tool that belongs to another plugin** is registered by that plugin, as an [ability](#abilities) or, if it only looks something up, as a group. A group that writes goes along only if the turn has a vault, writing without asking is on and the chat is not bound, because Drey does not ask for groups. Only after text from others is each of its calls asked. A group that brings text from outside says `foreign`.

## Architecture decisions

- [One set of tools and one loop](../../../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)
- [Groups of tools and the Web button](../../../../../09_architecture_decisions/0063-mcp-client-and-assistant-tool-groups.md)
- [One place decides who may read](../../../../../09_architecture_decisions/0141-one-read-point.md)
- `⚠ proposed` [Each earlier chat is judged by itself](../../../../../09_architecture_decisions/0226-pia-looks-into-earlier-chats-and-each-is-judged-by-itself.md)
- `⚠ proposed` [A change that can be taken back is not asked after text from others](../../../../../09_architecture_decisions/0225-after-text-from-others-a-change-with-a-way-back-is-not-asked.md)
- [A page is worked with only after a yes to what would be sent](../../../../../09_architecture_decisions/0189-the-assistant-works-with-a-page-only-after-a-yes-to-what-it-would-send.md)
- [Your own web tabs are read without a question, except the sites on your list](../../../../../09_architecture_decisions/0183-the-assistant-reads-the-owners-own-web-tabs.md)
- [A page that needs a browser is read in a tab](../../../../../09_architecture_decisions/0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md)
- [What gives her abilities, and by which rules](../../../../../09_architecture_decisions/0204-pia-is-dreys-and-gets-abilities-over-two-layers.md)
- [Guides a model reads when it needs them](../../../../../09_architecture_decisions/0175-guides-a-model-reads-when-it-needs-them.md)
- [A requested change is written at once](../../../../../09_architecture_decisions/0174-a-requested-change-is-written-at-once.md)
