# Providers: how a request reaches the model

You can use a model on your own computer, one from a provider on the internet, Claude Code, the program of Anthropic, or a model that a plugin brings. The Assistant does not care which. How is that possible, and where does it still make a difference?

## The idea

The Assistant hands over a prompt and a list of tools and gets a text back. In between is a **provider**, a small part of the core that speaks the language of one kind of model server. There are four:

| Provider | Speaks to | How |
|---|---|---|
| `OpenAiCompatProvider` | LM Studio, OpenRouter, and every server that understands the interface of OpenAI | web requests |
| `AnthropicMessagesProvider` | Anthropic, and GLM from z.ai | web requests |
| `ClaudeCodeCliProvider` | Claude Code | starts a program |
| `PluginModelClient` | the program or service behind a plugin | asks the plugin, which hands back a stream |

All four have the same interface, `LlmClient`, and `buildClients` makes the first three from Settings. Each provider says what it can do (`capabilities`): run tools, stream the answer word by word, keep a conversation itself, list its models, take pictures. The Assistant asks for these abilities and never for the name. A new provider therefore works without a change to the Assistant.

One connection from Settings holds for all chats. A [profile](a-turn.md#the-profile-of-a-turn) may name another model of this connection or one of a plugin, and so may a single chat. You can switch in the middle of a chat, because the conversation is in the chat note and not with the provider. Only a [bound chat](../../../../capabilities/private-folders.md#a-conversation-that-has-read-private) refuses a connection that you have not trusted with private folders.

## Three ways to an answer

**With a web request**, Drey is in charge. It sends the prompt, the model asks for a tool, Drey runs it and sends the result. All that the model reads goes through Drey's hands.

**With Claude Code**, a program talks to the model. Drey starts it, passes the prompt in and reads the answer. The program gets no tools, neither Drey's nor its own. Its own would read files past Drey's checks, and it offers no way to run Drey's in this call. So it answers from the prompt alone.

**With a model of a plugin**, a program talks to the model too, but it has Drey's tools. You pick it in the composer, beside the models of the provider: "Sonnet 5.5 · Claude Code". Drey opens a small server for this one answer, and the program calls the tools there. Each call passes the same checks as with a web request and asks you where the others ask. It waits for your click as long as it takes. If the program gives up, you press Stop, or the plugin is switched off, the question disappears and nothing happens any more. Drey sends the whole chat each time and leaves no session with the program ([how](../../../model-connection/README.md#pluginmodelclient-a-model-a-plugin-brings)).

```mermaid
sequenceDiagram
    participant CE as ChatEngine
    participant RO as LlmRouter
    participant WP as Provider for web requests
    participant CP as ClaudeCodeCliProvider
    participant M as Model
    CE->>RO: prompt, tools
    alt a web request
        RO->>WP: chat
        loop until there is an answer
            WP->>M: request
            M-->>WP: tool call
            WP->>WP: run Drey's tool
        end
        M-->>WP: answer
        WP-->>CE: answer, tool calls, usage
    else Claude Code
        RO->>CP: chat, without tools
        CP->>M: start the program without tools, pass the prompt in
        M-->>CP: answer, number of the session
        CP-->>CE: answer, session
    end
```

*The router looks into Settings at each call, so a new choice holds from the next question on.*

| Component | Decides | Does not decide |
|---|---|---|
| `LlmRouter` | which provider gets this call | whether the call may be made |
| Provider | the form of the request, and how an error is named | what the prompt says |
| `runToolLoop` | the rounds, for all providers with web requests | how one round is sent |
| `LlmTaskRegistry` | which running call a Stop belongs to, even if Stop comes before the call has started | what happens after a Stop |

### How much effort

A model can be told how much to think (`EffortLevel`: low, medium, high). The Assistant names the level you picked for this chat, which the chat note keeps, else the one of the profile. With *Medium*, the level of the first profile, a review and a concept still get High. A caller that names none sends none, so Crew's requests stay as they are. What a connection does with a level is its `EffortUse`: `default` takes one with every call, `picked` only one you chose, because nobody knows what an unknown server makes of it.

### If a server does not take tools

Many servers on your own computer can load models that know nothing of tools. Drey cannot see that beforehand. If such a server refuses the very first request, the loop sends it again without tools. The Assistant then notices that the instructions still talked about them and asks once more with fitting ones. It remembers the last server and model that refused, so that you do not wait for it at every question. After a restart, or when another one has refused in between, it has to find out again.

Some models refuse a setting of the request instead, such as the name under which Drey sends the output limit, the temperature or the effort. The provider notices this first, sends the request again without what was refused, and remembers it until Drey quits ([how](../../../model-connection/README.md#building-block-view)). Such a refusal is not taken for one of the tools.

A refusal in a later round counts as an error. The tools have worked before, so the cause is something else.

## Claude Code

Claude Code is a program that you have installed and signed in to yourself. Drey starts it anew for each question.

1. **It is called without a window** (`claude -p`), with the model from Settings if one is set there. It starts in an empty folder and is told to use no built-in tools, no tool servers, no commands and none of your Claude Code settings.
2. **The prompt goes in through standard input** and never as a part of the command line. On Windows the program is started through a shell, and a text in the command line could be read as a command. The model's name and the number of the session do have to be there. They are checked first and may contain only letters, digits and a few harmless signs.
3. **The answer comes line by line** and appears in the chat while it is written.
4. **The session is remembered.** Claude Code keeps the conversation and gives it a number. Drey writes the number into the chat note. At the next question, Drey sends only the instructions and the new message. If that fails for any reason but Stop, it sends the whole chat once.
5. **Stop ends the program** and everything it has started (`killTree`). On Windows Drey ends the tree of processes, elsewhere the program leads a group of processes that is ended as a whole. The same happens when you quit Drey (`endRunningClis`).

**When is a session still good?** Drey cannot take anything back from a session, and cannot see what is in it. So `ChatEngine` goes on with one only if two things hold:

- **It has every turn.** The last answer in the chat came from Claude Code. If another provider answered in between, its answer removes the session from the chat note.
- **It holds nothing that is closed now.** The files of earlier turns are judged again for each question. If one is refused today, the session may go on only if it was started without this file. `ChatSessions` remembers that in memory, so after a restart one refused file is enough to begin a new session.

Otherwise Drey sends the whole chat, without the closed files, and Claude Code begins a new session with it.

What is different for you:

| | Web request | Claude Code |
|---|---|---|
| Tools | Drey's, with your rules for asking | none |
| Private folders | each access is checked | what Drey sends is checked, and the program reads nothing by itself |
| Pictures | yes, in every request of the turn | yes, passed in with the prompt |
| Changes to a note | written at once, or suggested where you did not ask for them | one rewritten note, turned into a suggestion |
| Effort | `output_config.effort` for Anthropic; for other servers only a level you picked | `--effort` |
| Usage and cost | shown | not shown, because its numbers are not those of the turn |
| Sign-in | a key that you enter in Drey | its own |


Pia in Crew can run through Claude Code as well, but in another way: its own tools are switched off as here, and Pia's tools take their place.

### How a model without tools changes a note

It cannot call `vault_edit`. So its instructions tell it to return the whole note in a marked block, together with a sentence about what it did. `extractDocumentFence` finds this block. If the text in it really differs from your note, the window (`AskPreparer`) compares the two and puts the difference into the note as a suggestion. You accept or reject it like any other.

This works only for the note that you attached, and only while it is open in a tab.

## When something fails

| What happens | What you see |
|---|---|
| The server cannot be reached, or it refuses the key | The reason, and your question back in the input field |
| Claude Code is not installed | A sentence that says so. On Windows the program is started through a shell, which reports a missing program only as an error in the language of the system. So Drey looks itself whether `claude` is on the search path (`isOnPath`). |
| Claude Code ends with an error | Its own message, or the last three lines it wrote |
| The connection breaks in the middle of an answer, or the server reports an error there | The reason, and your question back in the input field. The half answer is not kept in the chat note; for web requests it is in the log in Settings. |
| One of these happens after the model has used tools | The question stays, with the steps the tools took and the reason, and **Continue** goes on from there. A tool may have changed a note by then, and the chat must show that. The model connection hands over the steps with the error (`partialOf`). |
| The answer reaches the output limit, or the model's context window is full | The answer, marked as cut off, with the cause. A full window is told apart (`contextFull`) only where the server reports it, as Anthropic's interface and Claude Code do. A cut answer never becomes a change to your note, because the rest of the note would be missing. |
| A PDF is attached, and the model cannot use tools | The answer, and a line that says the PDF was left out |
| A picture is gone, cannot be read or has an unknown format | The answer, and a line that names the picture and the reason |
| A server takes the request and never answers | Nothing. The clock runs until you press Stop. There is no time limit on purpose. |
| You choose another provider while a question is being prepared or answered | The turn ends with an error before the next request goes out |

For web requests, `LlmDebugLog` keeps the last 50 exchanges in memory, without the key, so that you can look at them in Settings. Calls of Claude Code are not among them.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **A question of a call nobody waits for any more goes from the screen.** | Your late click would delete a note after the model has said that it could not. | `late-click.spec.ts` |
| **Nothing you or a model wrote goes into a command line.** The prompt goes through standard input, everything else through `isValidCliToken`. | A question could start a program on your computer. | *No test.* |
| **Claude Code starts without tools and without your settings.** | It would read files past the check for private folders. | `claude-code-cli.spec.ts` |
| **Stop ends everything the program started.** | A helper would go on working, and costing money, unseen. | `cli-base.process.spec.ts`, `shared/node/process-tree.spec.ts` |
| **A session goes on only if it is complete and holds nothing closed.** | The model would answer without part of the talk, or from a file it must not see any more. | `chat-engine-turns.spec.ts` |
| **A key never appears in the log.** | You may pass the log on when you ask for help. | `openai-compat.spec.ts`, `anthropic-messages.spec.ts` |
| **Ask for an ability, never for a name.** | A new provider would need changes all over the Assistant. | Nothing |
| **No provider gets a time limit for its answer.** Only the list of models and the connection test have one, 8 seconds. | A slow model on your own computer would never finish. | Nothing |

## Where a change goes

**A provider that speaks one of the two known languages:** an entry in `buildClients`, plus its name and defaults in the settings.

**A provider with a language of its own:** a new class with the interface `LlmClient`. If it can use tools, give each round to `runToolLoop` and do not write a second loop.

**A program with a tool loop of its own:** a plugin that registers it with `ctx.models` ([guide](../../../../../../plugins/authoring/models.md#models-for-pia)).

**Another program like Claude Code, without tools:** a class based on `CliProviderBase`. It brings starting, stopping and reading line by line. You add the arguments and the reading of one line.

## Architecture decisions

- [Providers behind one interface](../../../../../09_architecture_decisions/0047-llm-provider-abstraction.md)
- [No time limit](../../../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md)
- [Models a plugin brings](../../../../../09_architecture_decisions/0211-a-plugin-brings-models-and-drey-lends-them-its-tools.md)
- [Trust belongs to the connection](../../../../../09_architecture_decisions/0138-private-is-a-connection-flag.md)
