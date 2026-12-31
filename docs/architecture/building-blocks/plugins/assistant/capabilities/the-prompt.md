# The prompt: what the model gets to read

A model knows nothing about you, your notes or the question before this one. Everything it should know has to be in the text it gets, the **prompt**. What is in it, in which order, and what happens when it gets too long?

## The idea

You ask the third question about `winter-mode.md`: "Is ten centimetres of snow realistic?" Drey does not send one sentence. It sends something like this:

| Part | In our example |
|---|---|
| **Instructions** | Who you are, how you work with a note. You can use these tools, and these are the rules for them. |
| **The conversation so far** | Your first two questions with the answers, and what the tools found |
| **Your message** | When you sent it, "Is ten centimetres of snow realistic?", then what you changed in the note since the last answer, then the note, or its name and size if it is long |

Three things are not obvious.

**What stays the same comes first, what is new comes last.** Many providers keep the beginning of a prompt ready and charge less for it when the next one starts in the same way. So nothing that changes from question to question may be in the instructions, nor in the descriptions of the tools, which stand even before them. The time, the weekday and the time zone (`timeLine`) and the number of open comments are in your message, not above. An earlier message keeps the time it was sent.

**A long note is named, not sent.** Your message says that `winter-mode.md` is open, that it is a Markdown note of 400 lines, and whether it has changes you have not saved. The model reads what it needs with `vault_read`, and that tool gives it the text you see in the tab. Attached files are named in the same way. A PDF is always named, with its size, its number of pages and its title; a Word document with its words, comments and changes, a workbook with its sheets. So a long note does not fill the prompt when the question is about one paragraph.

A short text goes along (`ridesAlong`): a file of up to 6,000 characters, and up to 10,000 for the note and all files together, in their order. Whatever no longer fits is named, and so is everything after it. Reading a file costs a further round, in which the whole prompt is sent again, about 12,000 characters before anything is attached, and you wait for it. For a short file that saves nothing.

A text goes along at any length where no tool can fetch it: a tab that was never saved, a file outside the vaults, the note of a review, whose task is about all of it, and everything for a model that cannot use tools. The passage you selected is always text, because it is exactly what you mean. A note sent in full is in the prompt once, with the newest message. In older messages, one line stands in its place.

**The instructions are made for this one request.** They name `web_search` only if the model can really call it now. The same goes for every other tool. If the web is out of reach, they say so in plain words, with the reason.

## Who takes part

```mermaid
flowchart TB
    CO["Companion<br/>who she is, what she remembers"]
    SL["systemLayers<br/>role, tools, rules"]
    RE["buildReplayMessages<br/>the conversation so far"]
    UM["buildAskUserMessage<br/>your message"]
    NP["buildNotePrompt"]
    AS["assemble (core)<br/>order and length"]
    LA["AssistantPromptLayers<br/>your own wording"]
    M(["Model"])
    CO --> NP
    SL --> NP
    RE --> NP
    UM --> NP
    NP --> AS --> LA --> M
```

*Four sources, and one place that puts them together.*

| Component | Decides | Does not decide |
|---|---|---|
| `systemLayers` | the text of the instructions, from the list of tools | which tools there are |
| `buildReplayMessages` | how an earlier turn is sent again | how many turns fit |
| `buildAskUserMessage` | the order inside your message | what may be attached |
| `namingOf` | which files this request only names | whether the model may read them, and how long a short text is (`ridesAlong` in `shared/conversation`) |
| `lessonsBlock` | which lines of earlier work go in, and how many | for whom a line is; the plugin that keeps them does |
| `buildNotePrompt` | what goes in at all | the length |
| `assemble` | the order of the parts, and what is dropped | what a part says |
| `AssistantPromptLayers` | whether a text of yours replaces or extends one of Drey's | when that text is used |

## The flow

**1. The tools come first.** `ChatEngine` asks the plugin context which tools this request will really carry (`toolSpecs`). It is the same function that later runs the request, so the two cannot differ.

**2. The instructions are written in parts**, called *layers*:

| Layer | Says |
|---|---|
| Companion | Who is speaking in a question or a reply about an ordinary note. Without Crew it is the short built-in identity of Drey's own assistant (`seedIdentity`), with the name from Settings. With Crew it is Pia. |
| Memory (`memoryLayer`) | [What is remembered](../../../../capabilities/pias-memory.md): the lines about you, and the titles of what is known about the project. It goes along in every question, for the architect too, but not in a review. When and how to keep something stands there only while the tools for it go along. What Crew brings of a memory of its own is left out (`withoutOwnMemory`). |
| Architect (`conceptArchitect`) | Who is speaking on a concept note, and how a concept is worked out. |
| Role | What this conversation is: a question about a note or a question without one. In a review (`REVIEW_SYSTEM`) it says who is speaking: the reviewer of this document. |
| Your instructions | Only for the architect and the reviewer: what you wrote on your page in Crew for everybody who writes for you. In the other cases it is among the companion's parts. |
| What earlier work learned (`lessonsBlock`) | Only on a concept note, for the architect and the reviewer, and only where a plugin has such lines: at most 20 lines and 1,000 tokens, yours first, then the most used, then the newest (`lessonsWithin`). If one lies in a folder with text from others, the chat is marked with that folder. Of the companion nothing else comes along. |
| Working with notes (`noteVoice`) | How to write, how to review, when to draw a diagram |
| Surroundings | The vaults and what is open to the model there |
| Tools, and rules for them | One line for each kind of tool in this request, and when it asks you first |
| Orders (`ordersRule`) | Only when this request can change something, and not in a comment thread or a review: every order in the message is carried out before the answer ends, and *add this* with a file named beside it goes into that file. Without it a model takes such an order for a remark. |
| Reports (`REPORT_RULE`) | Only with `file_report`: what counts as a report, that the folders are looked at when one is ready, and that the answer then holds the main findings and not the text. |
| The web (`webReachText`) | Only when this request cannot search the web: why (the **Web** button is off, nothing is set up, private notes were read, a comment thread or a review, a connection without tools) and how you get there. It names no tool but `needs_web`, where that one goes along. Without it a model says that Drey cannot search at all, and answers with dates from memory. |
| Guides (`guideLayer`) | One line for each [guide](tools.md#guides) the model can read, and when to read one before it answers. With the guide of the tags also the rule when to set some: in every text the model writes into a note or reworks, but not for a single correction. Only when `guide_read` goes along |
| Skills (`skillLayer`) | The name and one line of each of your [skills](tools.md#skills) in use. Only when `owner_skill_read` goes along. The text of a skill you chose with `/` stands in your message instead |
| An open skill (`SKILL_OPEN_ROLE`) | Only when the note of the chat is a skill: it is improved here, not followed, and how its line should read |
| Links | How to write a link to a note |

**3. The conversation is read from the chat note** and turned back into messages. If Drey still has a message of yours in memory (`ChatSessions`), it sends the same text again, with one line in place of the note. Otherwise, or if one of its files is now closed to this model, `replayUserTurn` builds the message again. It takes the time from the chat note, which holds no time zone, reads the files anew, and names the long ones that the model can read itself. A model without tools never gets a message that only names a file: it is built again with the text. The model's answers always come from the chat note. Results of tools go along as they were; only where the window of the model is not known are long ones cut to 2,000 characters, with a remark that the tool can be called again. The model's own thinking is not sent again, and an old picture is only mentioned. The full list is on [Conversations](../../../../capabilities/conversations/what-the-model-remembers.md#what-is-sent-again).

**4. Your message is put together** in this order: when you sent it, your question, the skills you put on it, your answers to cards of the last turn, the comment you replied to or the task of a review (`reviewHandOver`), the passage you selected, what you changed since the last answer, the note, the other files. `namingOf` decides for each request which of them are only named, so a model that turns out to know no tools is asked again with the texts. If you asked in the chat panel and comments on the note are waiting, a last block gives their number and says how to deal with them.

*What you changed* is a comparison with the text of the last turn in which the model saw the note, section by section (`sectionChangesBlock`). If it is longer than 8,000 characters, only the changed sections are named. So the model does not have to compare two versions itself, which it is bad at.

**5. `assemble` checks the length.** Every model has a **context window**, the amount of text it can take in at once. Drey keeps room free for the answer and for the descriptions of the tools, at most half of the window.

```mermaid
flowchart TD
    R["Shorten old results of tools,<br/>if the window is known<br/>and three quarters full"] --> A{"Does it fit?"}
    A -->|yes| S["Send"]
    A -->|no| B["Leave out the oldest turn"]
    B --> C{"Any turns left?"}
    C -->|yes| A
    C -->|no| D["Send all that remains,<br/>even if it is too long"]
```

*Instructions and your message are never cut. If they alone are too long, the provider may refuse the request, and you see its reason.*

Old results of tools give way before any word does ([how](../../../../capabilities/conversations/what-the-model-remembers.md#when-it-gets-too-long)). A question and its answer always go together, so the conversation never begins with an answer to nothing. Drey does not summarise what it leaves out. The model doesn't know it, and you see it only in the answer's *Details*.

If no size is set for a model in Settings, Drey assumes (`defaultContextWindow`) 32,768 tokens (pieces of words) for a server on your own computer, 200,000 for Anthropic and 400,000 for other hosted providers.

**6. Your own wording is put in.** You can replace or extend three of Drey's texts, once for all your work and once for a workspace: the rule for texts that are addressed to you, the rule for plain writing, and the profile of the architect. The files with your wording are read by `PromptLibrary`, which Crew uses for its workers too. This happens in the instructions as the very last step, so their length is measured with Drey's own text, and in the task of a review. Your question, the attached note and the other files are never changed, even if they quote one of the three texts.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Name a tool only if it goes along.** Text about a tool belongs into `systemLayers`, with a check for this tool. | The model would promise something and then fail, or claim that it had done it. | `system-prompt.spec.ts` for tools in general, `engine.spec.ts` for the web, `chat-engine-one-note.spec.ts` for a tool server that is not connected, `chat-engine-companion.spec.ts` for Pia's journal |
| **Nothing that changes from question to question belongs into the instructions.** | The provider could no longer reuse its work. Every question would be slower and cost more. | `system-prompt.spec.ts` compares two times of one day, `context-assembler.spec.ts` two different messages, `chat-engine.spec.ts` the tools of two turns |
| **One identity, and it comes first.** The companion, the architect and the reviewer never speak in the same request. | A model that reads two descriptions of itself answers as a mixture: the architect becomes a helper. | `chat-engine-companion.spec.ts`, "who answers" |
| **Of the companion, the architect and the reviewer get two parts by name:** your instructions, and what earlier work learned. | Her character or her journal would speak in their place. The memory goes along with the architect as facts, not as a voice. | `chat-engine-companion.spec.ts`, "what earlier work learned" |
| **Never cut who the model is, or what you just wrote.** | An answer to half a question is worse than a refusal. | `context-assembler.spec.ts` |
| **Drop an old turn whole.** | A result without its call is refused by some providers. | `context-assembler.spec.ts` |
| **Name a file only where `vault_read` reaches it in this request.** | The model would be sent to a file it cannot open, and would answer without it. | `chat-engine-naming.spec.ts` |
| **A short text goes along, and one place says what is short.** | A read of a few lines costs you seconds and saves nothing. | `named-file.spec.ts`, `chat-engine-naming.spec.ts` |
| **There is one place that builds prompts, `assemble`.** Do not join texts beside it. | Length and order would no longer be right, and the record of the turn would be wrong. | Nothing |

## Where a change goes

**A new instruction:** a line in the fitting layer of `system-prompt.ts` or `note-voice.ts`. First ask whether it holds for a question, a reply and a review alike, because each has its own set.

**A new kind of information with every question:** a block in `buildAskUserMessage`. Decide at the same time what the history keeps of it. The text of a note, for example, shrinks to one line.

**A part that may be left out when it gets tight:** give the layer a `dropRank`. The core then drops it after the old turns, lowest number first. Crew uses this, the Assistant does not yet.

**Changing how old turns are sent:** `chat-replay.ts` for the whole, `replay-user-turn.ts` for your messages. A change to your messages shows only once the message is no longer in memory, so restart Drey before you look. Answers and results of tools are built anew each time and show it at once.

## Architecture decisions

- [Your own layers over the shipped prompts](../../../../../09_architecture_decisions/0131-default-prompts-with-a-personal-and-a-workspace-layer.md)
- [Lessons for the architect and the reviewers](../../../../../09_architecture_decisions/0166-the-architect-gets-lessons-through-one-named-block.md)
- [Tools are named only when they go along](../../../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)
