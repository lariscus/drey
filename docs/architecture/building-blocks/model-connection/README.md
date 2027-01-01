# Model connection

The model connection is how Drey reaches a model and what a model reaches outside the machine. It turns one request form into the wire format of each provider, runs the tool calls of the answer, and guards the keys. It is a block of its own so that a feature can ask a model without knowing which provider is set, and so that outgoing traffic is in a few places.

This page opens the block *Model connection* of [Drey](../../README.md#5-building-block-view).

## Context and scope

### Responsibility

A **model connection** is one configured way to reach a model: provider, address, key and the owner's flag *May read private folders*. A **provider** is the service or program behind it. A **dialect** is the wire format a provider speaks.

**It is responsible for**

- one call form for every provider, and picking the provider from Settings;
- the two HTTP dialects (OpenAI-compatible and Anthropic Messages), the command-line program, and the models plugins bring;
- the tool loop: the model asks for a tool, Drey runs it, the result goes back;
- cancelling a generation, and a log of the HTTP traffic for the owner;
- web search, web fetch and external tool servers, with the owner's approval;
- the sealing of keys on disk, and the monthly spend per key.

**It is not responsible for**

- what may be sent to a model: the read point decides ([Private folders](../../capabilities/private-folders.md));
- which tools a call offers and what each does: the plugin host merges them, and the vault toolset runs the vault tools;
- prompts, history and chats: the responder and the [conversation core](../conversation-core/README.md);
- Pia's and the coding agents' calls, which Crew makes itself.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| `LlmClient` | Plugin host, `ConversationTitleService`, settings screen | Chat, list models, test a connection, ask what a provider can do |
| `LlmTaskRegistry` | Plugin host, the window over the bridge | Stop one generation |
| `runToolLoop` and the dialect adapters | The HTTP providers, Crew's engine, the companion package | Same tool behaviour and wire format in every process |
| `AssistantToolbox` | Plugin host, on a call that asks for external tools | Offer and run web and tool-server tools |
| `runWebSearch` and the web fetch | `AssistantToolbox`, Crew's engine | Search and fetch without depending on Drey |
| `ModelSources` | The plugin host, for `ctx.models` and the list of models | Register the models of a plugin, say what each can do |
| `BudgetService` | Settings, status bar, plugins that report spend | Set a budget, record spend, show the state |

**Uses**

| Neighbour | What for |
|---|---|
| `AppConfigStore`, the settings | The active connection, the tool sources and the budgets |
| Approval dialog of the Shell, through `ToolApprovalBridge` | Ask the owner before a call leaves the machine |
| Read point | A check before each round that the request still goes to the judged connection (handed in by the caller) |
| Operating system | Encryption with the user's key, child processes |
| Model providers, tool servers, the web | The calls themselves |

## Building block view

![The model connection: LlmClient, LlmRouter and LlmTaskRegistry on top, three providers below them, then runToolLoop and the dialect adapters, then AssistantToolbox and the web tools, then key sealing and BudgetService](parts.svg)

*A call enters at the top and passes through one provider; the tool loop and the adapters are shared, and the lower rows serve what a call reaches outside the model.*

### `LlmClient`: the one form of a call

`LlmClient` is the one form of a model call: messages in, text out, with usage, reasoning and the tool trace. Options carry the abort signal, the tools, the streaming callbacks, images and a session of the provider. A provider states what it cannot do (tools, streaming, sessions, model list, images), and callers reduce what they ask for. Failures arrive as `LlmError` with one of a small set of codes; a cancel stays an abort error, also while an answer is being read. An answer that the output limit cut is marked as cut (`truncated`), and one that a full context window cut also says so (`contextFull`). An answer that breaks off is a failure and not an answer: every dialect has a mark for its end, and a provider that reads an error in the stream, or no such mark, says so.

### `LlmRouter`: which provider answers

`LlmRouter` implements the same interface and picks the provider from Settings on every call, so a change applies without a restart. It holds one client per provider and no other state. For the test and the model list in Settings the connection may not be saved yet; then the request names its provider, and that one answers. The clients see the selected connection with the key of its address (`connectionOf`) and never the key of another provider or address. A provider that is listed in Settings but not built yet is rejected with a clear message, and never replaced by another. A new provider is registered beside it, in `buildClients`.

### `LlmTaskRegistry`: stopping a generation

`LlmTaskRegistry` holds one abort controller per generation under an id that the caller chose before the call. So Stop works while the call is still being prepared. It remembers a few Stops that arrived early. It starts no timer.

### `OpenAiCompatProvider`: local servers and OpenRouter

`OpenAiCompatProvider` serves LM Studio (the default), any OpenAI-compatible address and OpenRouter. It streams when the caller listens. In a call with tools it retries a round without streaming when the server refuses a streamed one with HTTP 400; a call without tools fails with that error. If a server refuses the request because of the tools, the call goes on without them and says so. It sends the output limit of the call as `max_tokens`. Some models of this dialect refuse this name or a temperature with HTTP 400. `RefusedParameters` reads this answer and sends the request again: first with `max_completion_tokens`, then without a limit if that is refused as well, and without the temperature or the effort (`reasoning_effort`) if the model refuses that. What worked is remembered for the address and the model until Drey quits, so later calls start with it. This happens before a 400 is read as a refusal of the tools or of streaming. The service's own chat bridge for Pia uses the same class (`shared/llm`), for the output limit alone, because it sends no temperature. `OpenAiCompatProvider` writes each request into `LlmDebugLog`, with the key masked.

### `AnthropicMessagesProvider`: Anthropic and Z.ai

`AnthropicMessagesProvider` serves the Anthropic API and Z.ai, which speak the same dialect. It adds what the dialect needs: an output limit on every request and the system prompt as a separate field. On request it marks the parts of the prompt that the provider may cache (`cachedPayload`). It sends an effort level as `output_config.effort` when the caller names one. It drops the temperature or the effort and tries again when a model refuses that setting, and remembers a refused effort until Drey quits.

### `LoggedHttp`: sending and reading for both

Both providers send through `LoggedHttp`. Every request goes through `modelFetch`, which Crew's engine uses too: a server that redirects to another address gets a plain error with the target in it, because the prompt and the key were meant for the configured address. Only a redirect to the same address (`sameAddress`) is followed. A generation goes out through `untimedFetch`: Node's own `fetch` gives up after 300 seconds of silence, and this one does not. Pia's turns use it too. It writes each request into the debug log and reads the answer: whole, or streamed through `readSse`. `pinnedCall` fixes address, key and model when a call begins, so no later round or retry goes elsewhere. It also fixes the owner's message that the images belong to, so they stay there in every round.

### `ClaudeCodeCliProvider`: a program instead of an address

`ClaudeCodeCliProvider` runs Claude Code as a program, sends the prompt on its input and reads its output line by line. It starts the program with no built-in tools, no tool servers, no settings, no skills, and in an empty folder. So the program answers from the prompt only. Images go in with the prompt, as one message of the program's JSON input. It can continue its own session. Stop ends the program with everything it started: on Windows the process tree, elsewhere the process group that the program leads. A program that is not installed is named as such, on Windows after a look at the search path, because the shell there only reports an exit code. What does not depend on Claude Code, that is starting a program, reading its lines and ending it, stands in the base class `CliProviderBase`; `CliReply` puts the answer together from the lines.

### `PluginModelClient`: a model a plugin brings

`PluginModelClient` answers while the owner has chosen a model that a plugin registered with `ctx.models` ([ADR-0211](../../../09_architecture_decisions/0211-a-plugin-brings-models-and-drey-lends-them-its-tools.md)). `ModelSources` holds the registered models with what each can do. The choice (`llm.pluginModel`) lies over the connection in Settings and leaves it as it is; `activeLlm` says where a request goes now, and everything that decides about a request asks it. Such a model takes nothing over from the provider: no key, no address, and *May read private folders* has a switch of its own for each source.

The program behind it runs its own tool loop, so Drey cannot hand over a result round by round. `PluginAnswer` runs one answer: it starts the program through the plugin with the whole prompt, reads its stream, and does at each tool call what `runToolLoop` does for a provider. It runs one call after the other through the same `runToolCall`, keeps the round budget by the calls it sees itself, ends at a tool that ends the turn, and asks the caller before the start and before each result whether the request may still go there.

`AnswerTools` is the way the program reaches the tools: an MCP server on the loopback address with a random port and a random key, made for one answer and closed with it. Each answer is a stream that opens at once and says every 20 seconds that the call still runs, because programs give up a silent one while the owner has not clicked yet. When a call brings a new tool, as the reading of a guide does, its answer waits until the program has fetched the new list, because Claude Code would otherwise start its next step without the tool. If the program closes the connection of a call or cancels it with `notifications/cancelled`, the call's signal aborts: the question leaves the screen and a late click does nothing. What the owner had agreed to by then is waited for, so the chat records what really happened.

### `toAnthropicMessages` and its neighbours: the dialect adapters

The dialect adapters are pure functions between the common message form, which is shaped like OpenAI's, and each dialect. `toOpenAiTools` and `toAnthropicTools` translate the tools, `toAnthropicMessages` the messages. `createOpenAiChunkSink` and `createAnthropicEventSink` assemble a streamed answer from its pieces, and `StreamUsageReader` reads the token counts. For Anthropic they can send back thinking blocks unchanged within one tool loop. Crew's engine uses this when it asks for thinking; Drey's own provider only shows the thinking. A change to a wire format belongs here, not in a provider.

### `runToolLoop`: the tool calls of an answer

`runToolLoop` asks for one reply at a time through a small port that the provider implements (`ToolLoopPort`). It runs only tools that were offered, and turns wrong names, wrong arguments and failing tools into an error text the model can react to. It cuts a tool result at about a quarter of the model's window, or at 20,000 characters where the window is not known, and tells the model so (`result-cap.ts`). Reading a file, web fetch and tool servers use the same limit, and a block of text from outside keeps its closing mark when it is cut. It does not run calls of a reply that the output limit cut off, and after the round budget asks once for an answer without tools. The budget is set in Settings, 50 by default.

### `AssistantToolbox` and `McpClientManager`: tools outside the machine

`AssistantToolbox` offers everything a model call reaches outside the machine: web search, web fetch and the configured tool servers (MCP servers, programs that offer tools). `McpClientManager` is the client of the tool servers. It keeps one connection per server and prefixes the tool names with the server id. Each source is set to ask or allow; on ask, the owner sees the tool and its arguments, and no answer counts as no. Which call may use external tools at all is the caller's choice, for the Assistant the Web chip of the composer.

### `PageReading`: from a plain fetch to a page in a tab

`PageReading` carries out `web_fetch` for the Assistant. It fetches plainly, and where that brings an error, a refusal or almost no text, it asks the reader that the [Browser](../plugins/browser/README.md#the-assistants-tabs) registered (`WebTabs`) for the page. It turns the page into Markdown and tells the conversation what happened to it. Without a chat in front of the owner there is no tab.

### `runWebSearch` and the web fetch: the package `web-tools`

`runWebSearch` searches through the provider chosen in Settings (`SearchProvider`), and the web fetch reads one page as Markdown, or the text of a PDF where the host hands it a `PdfReader`. The fetch refuses addresses of the machine, of the local network and of other ranges that are not public (`checkAddress`), and checks every redirect again. It then connects to the very address it checked (`fetchBound`), so a name that points elsewhere a moment later leads nowhere; the page still sees the name, and its certificate is checked against it. Behind a proxy, the proxy looks the name up itself, so there only the check before the request holds. Every `fetch` of the main process takes the proxy the system names (`electron/system-fetch/`, [ADR-0199](../../../09_architecture_decisions/0199-drey-reaches-the-web-through-the-proxy-the-system-names.md)); this computer and its network are asked directly, and a key follows no redirect to another address. `SiteGate` is the one place that decides whether a site may be reached, for the fetch and for the Assistant's tabs. The package takes only types from Drey's shared code, so Crew's process uses the same tools. A new search provider is one file here, plus its entry in the provider list and in the settings.

### `sealConfigSecrets` and `openConfigSecrets`: keys on disk

These two functions stand between the settings and their file. They encrypt the secret fields of the settings file with the operating-system user's key: the keys of the model providers, the key of each search provider, the keys of Drey's own MCP server and the secret values of tool servers. In memory the settings hold plain values. A value that cannot be opened, for example on another machine, becomes empty and is named to the owner. The key of a provider stays sealed in the file until the owner enters a new one, so it works again when the operating system can open it. The other secrets are dropped from the file, and a copy of the old file is kept. Where the operating system cannot encrypt, the keys of the MCP server are left out of the file; the other secrets stay in it as plain text.

A key of a model provider belongs to the address it was entered for. `llm.apiKeys` names each key by provider and address in one text (`keyName`), so there can be several per provider and only the one of the configured address is ever used. `keyAddress` decides what is the same address: upper and lower case of the host, a slash at the end and the default port make no difference; http and https, another port and another path do. A search provider has a fixed address, so `tools.webSearch.apiKeys` names a key by provider alone. Code that needs a key takes it from `connectionOf`, `llmKeyOf` or `webSearchTarget` and never picks from the map itself.

A settings file of an older Drey has keys without an address. `withKeysInPlace` gives them one when the file is read, and Drey writes it down at that start: the selected provider's key belongs to the configured address. For a provider that is not selected the file does not say which address its key was for; it gets the usual one of that provider. An OpenAI-compatible server has no usual one. Its key is kept without an address (`UNKNOWN_ADDRESS`) and is sent nowhere until the owner takes it for an address in Settings.

### `BudgetService` and `BudgetLedger`: spend per key

The owner can set a monthly budget per API key. `BudgetService` holds the budgets and shows their state, `BudgetLedger` writes the spend. A key is known by a short fingerprint (`keyFingerprint`), so the Assistant and a Crew account with the same key share one budget, and the key is not stored again. Spend is kept in one file per key from reports of plugins and `ConversationTitleService`; prices come from a fixed table (`MODEL_PRICES`) where a provider reports no cost. A budget only shows a warning and stops nothing.

## Runtime view

### A plugin's call with tools

```mermaid
sequenceDiagram
    participant H as Plugin host
    participant R as LlmRouter
    participant P as HTTP provider
    participant L as runToolLoop
    participant M as Model provider
    H->>H: fix the reader, merge the tools
    H->>R: chat (messages, tools, abort signal)
    R->>P: chat
    P->>L: run with its request function
    loop until the model answers in text
        L->>H: before the round: same connection still?
        L->>P: one round
        P->>M: request in its dialect
        M-->>P: reply or stream
        P-->>L: text and tool calls
        L->>H: run tool
        H-->>L: result or error text
    end
    L-->>H: answer, usage, tool trace
```

The plugin host decides the reader (the connection and model the read point judges) once, when the request starts. The provider reads the model, the address and the key from Settings once as well, when the call starts, and every request of the call goes there (`pinnedCall`). If Settings change the connection during the loop, the next round is refused and no further tool runs, so content that was admitted for one connection does not reach another. A tool that fails does not end the call. Stop ends it with an abort error at any point, including while a tool waits for the owner.

### An external call that needs approval

```mermaid
sequenceDiagram
    participant L as runToolLoop
    participant X as AssistantToolbox
    participant O as ToolApprovalBridge
    participant W as Web tools or tool server
    L->>X: run web_fetch or a server tool
    X->>X: source switched on and set to ask?
    X->>O: source, tool, exact arguments
    alt denied
        O-->>X: no
        X-->>L: "The user declined this call."
    else no window, or it was closed
        O-->>X: error
        X-->>L: why the owner was not asked or did not answer
    else allowed
        O-->>X: yes
        X->>W: call
        W-->>X: text
        X-->>L: result
    end
```

The dialog exists because a search query or an address can carry note text out of the machine. It waits until the owner answers or stops the turn. A refusal is a normal result, so the model can go on. A server that is not connected gets one new attempt, then an error text. Unlike generation, fetches and tool-server calls have time limits.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Connection settings, tool sources, budgets | Settings file, secrets sealed | A sealed value that cannot be opened is empty and must be entered again, unless it is a provider's key and the operating system can open it later |
| Running generations | Memory | Lost on quit |
| Debug log of HTTP exchanges, with request bodies | Memory, the last 50 | Never written to disk |
| Connections to tool servers and their tool lists | Memory | Rebuilt at start and after saving Settings |
| Spend per key | One file per fingerprint in the user data folder | This month and the last one; if lost, the shown spend starts at zero |
| Working folder of the command-line program | User data folder | Emptied before each call |

The settings file itself belongs to the application's settings store, not to this block.

### Rules

| Rule | Why | Held by |
|---|---|---|
| Code outside the folder of the client and providers imports only its index | Providers can change without their users | [eslint.config.mjs](../../../../eslint.config.mjs) |
| No time limit on a generation; the abort signal is the only early end | Slow local models ([ADR-0014](../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md)) | `no-time-limit.spec.ts`, `untimed-fetch.spec.ts` |
| Only an offered tool runs | A model can name any tool | [tool-loop.spec.ts](../../../../electron/llm/tool-loop.spec.ts) |
| An answer without its end mark, or with an error in its stream, fails | Half an answer would look whole, and could be kept or applied as one | [broken-streams.spec.ts](../../../../electron/llm/providers/broken-streams.spec.ts), [claude-code-cli.spec.ts](../../../../electron/llm/providers/claude-code-cli.spec.ts) |
| Images stay with the owner's message in every round of the tool loop | The model would lose them after its first tool call | [pictures-in-a-loop.spec.ts](../../../../electron/llm/providers/pictures-in-a-loop.spec.ts) |
| A key appears masked in the debug log | The log is shown on screen and copied into bug reports `⚠ inferred` | [openai-compat.spec.ts](../../../../electron/llm/providers/openai-compat.spec.ts), [anthropic-messages.spec.ts](../../../../electron/llm/providers/anthropic-messages.spec.ts) |
| The command-line program starts without tools and settings of its own | It would read files past the read point | [claude-code-cli.spec.ts](../../../../electron/llm/providers/claude-code-cli.spec.ts) |
| A key goes only to the provider and the address it was entered for | Another server could read and use it | [key-address.spec.ts](../../../../shared/config/key-address.spec.ts), [llm-router.spec.ts](../../../../electron/llm/llm-router.spec.ts), [settings-llm.spec.ts](../../../../src/app/settings/llm/settings-llm.spec.ts) |
| A model request is not redirected to another address | The prompt and the key would follow to a server the owner never chose | [model-fetch.spec.ts](../../../../shared/llm/model-fetch.spec.ts), [redirects.spec.ts](../../../../electron/llm/providers/redirects.spec.ts) |
| Secrets are sealed on disk where the operating system can | The settings file is readable | [config-secrets.spec.ts](../../../../electron/config-secrets.spec.ts) |
| Web fetch refuses local addresses, also after a redirect, and connects to the address it checked | A model must not probe the owner's network ([INV-SYS-06](../../README.md#inv-sys-06-nothing-leaves-the-machine-unasked)) | [web-fetch-guard.spec.ts](../../../../packages/web-tools/src/web-fetch-guard.spec.ts), [bound-fetch.spec.ts](../../../../packages/web-tools/src/bound-fetch.spec.ts) |
| After one of the owner's own tabs was read, only known addresses open, and a tool server asks at each call | What stood in the tab could leave in an address ([ADR-0183](../../../09_architecture_decisions/0183-the-assistant-reads-the-owners-own-web-tabs.md)) | [own-tabs-rule.spec.ts](../../../../electron/mcp-client/own-tabs-rule.spec.ts), [foreign-text.spec.ts](../../../../electron/plugin-host/foreign-text.spec.ts) |
| A source set to ask runs only after the owner's yes | Arguments can carry note text | [mcp-client.spec.ts](../../../../electron/mcp-client/mcp-client.spec.ts) |

## Architecture decisions

**One narrow interface, and the provider is picked per call.** Features are written once and a switch in Settings applies on the next request. The cost is that there is one active connection for all calls of the application, and a call can only name another model on it ([ADR-0047](../../../09_architecture_decisions/0047-llm-provider-abstraction.md)).

**Two HTTP dialects, with one internal message form.** The interface was proven on both before any command-line provider was added. The message form is OpenAI's, and pure adapters translate it for Anthropic. The cost is a field that exists only to carry Anthropic's thinking blocks through the loop, which today only Crew's engine fills ([ADR-0047](../../../09_architecture_decisions/0047-llm-provider-abstraction.md)).

**One tool loop behind a port.** Both HTTP providers and Crew's engine run the same loop, so a model's mistakes are handled the same way everywhere. The cost is that the loop must fit the weakest server, with fallbacks for calls written into the text and endpoints without tools ([ADR-0071](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)).

**No time limit on a generation.** Any limit would cut off honest work of a slow local model. The cost is that a hung server hangs until the owner stops it ([ADR-0014](../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md)).

**The command-line program gets no tools.** Its own file tools, servers and hooks would read past Drey's access check. The cost is that this provider offers no vault tools ([ADR-0141](../../../09_architecture_decisions/0141-one-read-point.md)).

**Calls that leave the machine are approved per source.** Tool servers, web fetch and web search are off until the owner adds or switches them on, and each asks by default. The cost is a dialog in the middle of an answer ([ADR-0063](../../../09_architecture_decisions/0063-mcp-client-and-assistant-tool-groups.md)).

## Risks and technical debt

- The key of an address that is no longer used stays in the settings file, sealed. Settings shows only the key of the configured address, so to remove another one the owner enters its address again and clears the field.
- There are two implementations of the HTTP transport. Crew's engine builds and reads the requests of both dialects itself for Pia; it shares only adapters, stream assembly and the tool loop. A provider quirk must be fixed in both.
- A model that refuses both names of the output limit answers without one. The limit a caller sets, and the room the prompt budget keeps for the answer, are not enforced there.
- The GitHub Copilot command line is offered in Settings but has no provider.
- Calls a plugin makes from the window use a short path: they are judged as a reader without the flag and are not pinned to one connection during their tool rounds.
- The command-line provider is tested against written-out lines of the program, never against the program itself. That it takes images in its JSON input is taken from its documented format.
- A server that sends neither a finish reason nor the closing `[DONE]` breaks the dialect, and its streamed answers fail.
- Several parts of this block have their own folders and no common index, so the block exists as a cut of this document more than of the code.
