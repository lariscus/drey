# Models and tools

Part of the [plugin guide](../AUTHORING.md). `MainChatOptions` is in [`shared/plugin-api/main-plugin-api.ts`](../../shared/plugin-api/main-plugin-api.ts), the messages and results in [`shared/llm/llm.ts`](../../shared/llm/llm.ts).

- [Calling the model](#calling-the-model)
- [Abilities](#abilities): what the Assistant can do with your plugin
- [Models for Pia](#models-for-pia): a program or service of yours that answers in the chat
- [Pia's memory](#pias-memory): what she remembers about the user and the project
- [Tools of your own](#tools-of-your-own) for one call, [tool groups](#tool-groups) for every chat and for the MCP server
- [Guides](#guides): what a model should know of your plugin
- [Skills](#skills): how the user wants a kind of request answered
- [Vault tools](#vault-tools), [external tools](#external-tools), [repository tools](#repository-tools)
- [Private folders](#private-folders)
- [The companion](#the-companion), [what a call costs](#what-a-call-costs)

Drey has one tool loop, one prompt builder and one set of vault tools ([ADR-0071](../../docs/09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)). Use them; do not build a loop or a vault tool of your own. If a tool for the vault is missing, it belongs into `shared/vault-tools/`.

## Calling the model

```ts
const result = await ctx.llm.chat(
  [
    { role: 'system', content: 'You summarize notes in one sentence.' },
    { role: 'user', content: text },
  ],
  { taskId, onDelta: (part) => ctx.ipc.emit('part', part) },
);
if (result.truncated === true) {
  ctx.log('the answer was cut');
}
```

- The user picks provider and model. Never name a model in the code. `llm.enabled()` is false while models are off, and `chat` then rejects; `llm.capabilities()` says what the provider can do.
- There is no timeout, because a local model may take minutes. Give a `taskId` and a Stop that calls `llm.cancelTask(taskId)`.
- `truncated: true` means that the model's output limit cut the answer. Say so next to it, and never take the text for a whole file or a whole list.
- `onDelta`, `onReasoning` and `onToolEvent` work only in the main process. Send on to your renderer what it should show.
- `promptCache` pays off only when several calls share a long beginning, such as the turns of a chat. A single call only pays more for it.
- Compose a longer prompt with `assemble` from `shared/llm`. It keeps the parts in order and within the budget. `llm.toolSpecs(options)` answers which tools a call with the same options would offer, without calling anything.

## Tools of your own

For one call, pass `tools` and `onToolCall`:

- Arguments are checked against your `parameters` before `onToolCall` runs, and small errors are repaired (`"5"` for a number). So declare `type`, `required` and `enum` honestly.
- **A failure is a text that starts with `Error:`** and says how to correct the call: `Error: no note at "x.md". List the folder first.` The model, the loop and the screen recognise a failure by this prefix. A throw becomes such a text.
- A result is cut after 20,000 characters. Return less yourself: a range or a limit, and a line on how to get the rest.
- `guidedTools` holds tools for something seldom asked for, by the id of a [guide](#guides): they come once the model has read it in this call, and `onToolCall` runs them. If it was read in an earlier answer, put them into `tools`.
- `maxToolRounds` limits the rounds; without it the user's setting counts. When they are used up, the model answers once more without tools, and the result has `toolBudgetExhausted`. `toolsDropped` means that the model does not take tools and answered without them.
- A tool that waits for the user listens to the `signal` and rejects when it aborts.

If a name appears twice, your tools win over the vault tools, those over the repository tools, then come groups and external tools.

## Tool groups

A tool that should be there in **every** chat is registered once, in main:

```ts
ctx.tools.register({
  group: 'note-tools.count',
  writes: false,
  mcp: true,
  specs: () => [
    {
      name: 'note_words',
      description: 'Counts the words of a note.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  ],
  call: async (_name, argsJson) => {
    const { path } = JSON.parse(argsJson) as { path: string };
    return String((await ctx.vault.read(path)).split(/\s+/).length);
  },
});
```

- A call takes a group only if it names it in `toolGroups`, or `'all'`, as the Assistant does. `mcp: true` also offers it on Drey's MCP server, `chat: false` only there.
- **`writes: true` is honest and strict.** The user is asked about a group's call only after the conversation has read [text from others](#text-from-others). So such a group is offered only when the user lets the vault tools write without asking, when the call names at least one vault in `vaultToolsScope`, and when the conversation has not read *Private* content.
- **`foreign: true` says that the answers come from outside**: a web page, a mail, another person's document. The conversation then counts as one that read text from others, under the name of the group.
- Name group and tools after your plugin. A second registration of a group is refused and logged. The user has no switch for a group; it goes with your plugin.
- On the MCP server a plain text is a plain result, also with `Error:` in front. Answer `{ text, isError: true }` for a failure; it works for both.
- The example reads a note without a check. A real tool asks [`judgeRead`](#private-folders) first.

## Abilities

An ability gives the Assistant something your plugin can do, with cards, a line on how things stand and rows in the chat ([ADR-0204](../../docs/09_architecture_decisions/0204-pia-is-dreys-and-gets-abilities-over-two-layers.md)). Take it when the user works with your plugin by talking; take a [tool group](#tool-groups) for tools that only look something up.

```ts
ctx.abilities.register({
  id: 'garden',
  name: ctx.i18n.t('garden.name'),
  state: async () => `${beds.length} beds, ${dry()} need water.`,
  tools: [
    {
      name: 'garden_water',
      title: ctx.i18n.t('garden.water'),
      description: 'Waters a bed. Answers with the litres used.',
      parameters: { type: 'object', properties: { bed: { type: 'string' } }, required: ['bed'] },
      does: 'changes',
      run: async ({ bed }, { signal }) => water(String(bed), signal),
    },
  ],
});
```

You say what a call does, and Drey decides what follows from it. In a chat:

| The call | What happens |
|---|---|
| `reads` | It runs. |
| `prepares`: nothing has an effect before the user confirms it | It runs. After the user pointed at an element of a web page in the chat it waits on a card. |
| `changes`, `deletes`, or `asks: true` | It waits on a card, and the user's click runs it once. |
| `outside: 'world'`: it reaches the internet or an outside service | Only with the Web button. The user is asked as before a call of a connected server, and the answer counts as text from others. |
| `outside: 'model'`: its words go to another model, or are kept where one reads them later | Not in a chat that read something *Private*. The same holds for `world`. |

- **Say it honestly.** Drey cannot see what your code does. If one tool does several kinds of work, `does` and `outside` are functions of the arguments.
- **`run` may come days after the call**, with `from: 'click'`. Check that it still fits, and work in the workspace `workspaceId` names. Drey makes the card again first: if it would say something else, the user sees the new one and nothing runs.
- **After Stop, or when your plugin goes while a call runs, nobody knows whether it was done.** Drey says so and never repeats a call, so stop at `signal` and leave nothing half done.
- **Name the files your answer holds something of** in `files`, with `of: 'name'` for a name alone. Drey judges them for the reader of the chat and marks the chat. A plain string says that the answer holds nothing of any file.
- **`picture`** in an answer shows the model a picture, and the user sees it under the step (SDK 1.286). Give the bytes and a name, and `file` where it lies in a vault. It is judged with the text of its answer; a model that sees no pictures is told so.
- **`asksItself: true`** is for a tool that shows its own question while it runs, so the model can go on after the click (SDK 1.286). A `changes` call then gets no card, except when the message came from a page outside Drey. Drey cannot see whether you ask: without your question the change runs unasked. `call.private` and `call.foreign` say when no lasting yes may count.
- **`guide`** says when to use the tools. They come into the chat once the model has read it; `first: true` is there before. A rule that must hold belongs into the code, for a model can skip the guide.
- **`things`** are what your ability is about. Name their ids in `shows`, and each stands as a row under the answer, read anew when `onChange` tells so. A chat can belong to a thing:

  | Member | What it is for |
  |---|---|
  | `ofTab(key)` | Which thing a tab you opened shows. It then stands as a mark above the message field, goes along with the message, and a chat begun there belongs to it. |
  | `tell(id, request)` | What the model should know of it. Read anew for each message that carries the thing, judged like an answer (`files`), and never kept in the chat. |
  | `waiting(ids)` | The things in whose chats something waits for the user. Always the whole list. |
  | `news(request)` | What the Assistant should say without being asked. See [below](#news). |
  | `ctx.abilities.openChat(ability, id, windowId)` | Shows the chat of a thing, for example from your own list. False: no assistant is switched on. |
  | `ctx.abilities.openDay(windowId)` | Shows the general chat of today, for what is about no thing (SDK 1.277). |

- **`opens`** is what the user can ask to see: "show me bed 4" (SDK 1.282). Each entry has a `kind` (one word), `names` (what the model gives as its name) and `open(name, windowId, request)`, which shows it in that window and answers what the grey line names after *Opened*. It runs without a card, and only in answer to a message the user wrote in that window, so it must change nothing. If there is no such thing, throw an `Error` that says why.
- `mcp: true` offers a tool on Drey's MCP server as well. A program gets no card: a deletion, and a tool with `asks`, are asked in Drey.

### News

The Assistant speaks by itself only of what waits for the user, is broken or is the answer the user asked for, and only if you list it ([ADR-0214](../../docs/09_architecture_decisions/0214-pia-speaks-by-herself-only-of-what-a-plugin-lists.md)):

```ts
things: {
  read: async (id) => bedOf(id),
  news: async () =>
    beds === null
      ? null // not read yet
      : beds.filter((bed) => bed.dry).map((bed) => ({
          id: bed.id,
          why: 'waits',
          key: `dry-${bed.drySince}`,
          text: ctx.i18n.t('garden.news.dry'),
        })),
},
onChange: (changed) => onBedsChanged(changed),
```

1. **Answer with all that waits now**, not with what happened last. Drey asks at the start and after each `changed()`, and says only what is new. Leave out what is settled. An entry without id, key, why or text is left out and logged; the others are said.
2. **Answer `null` until you know.** `[]` means that nothing waits, and what comes after it is said again. If only one thing is not known yet, put `{ id, unknown: true }` in the list for it: what was said of it stays said, and nothing new is said of it until you know (SDK 1.276).
3. **`key` is the occasion.** With the same key nothing is said twice, also when the text is another one. A second plan for the same thing needs another key.
4. **`text` is one or two sentences for the user**, true by themselves. No model touches them, and they are shown as plain text: Markdown stays the characters it is, line breaks become spaces. A long text stands in the chat as one long paragraph, cut where an answer of a tool is cut, so keep it short. The title and the state of the thing stand above, so do not repeat them. Name the files it holds something of, as in an answer.
5. **`why: 'done'` is the answer the user asked for**, for example what an agent found out (SDK 1.277). Name the thing in `reports` of the call that ordered it, and list it as `done` once the answer is there. It is said in the chat of that call. A thing no call named is not said, so you may list all that is finished.

All else goes into the newest chat of the thing, else into the chat of the day. Drey waits while the user writes there or an answer is being written, and puts what comes together into one message. With language models or the Assistant off nothing is said, so keep the notices you have. Do not say the same in a chat of your own.

## Models for Pia

A plugin can bring models that answer in Pia's chat ([ADR-0211](../../docs/09_architecture_decisions/0211-a-plugin-brings-models-and-drey-lends-them-its-tools.md)). It starts a program that has a tool loop of its own, or asks a service, and hands back a stream. The user picks such a model in the composer:

```ts
ctx.models.register({
  id: 'my-plugin',
  name: 'My program',
  leavesComputer: true,
  models: () => [
    { id: 'large', name: 'Large 2', account: 'Work', tools: true, pictures: true, pdfs: ctx.i18n.t('my.no_pdf'), efforts: ['low', 'high'], contextTokens: 200_000 },
  ],
  answer: async function* (request) {
    for await (const line of startProgram(request)) {
      yield* eventsOf(line);
    }
  },
});
```

The types with all they ask of you are in [`shared/plugin-api/models.ts`](../../shared/plugin-api/models.ts), a whole example is [`test-support/scripted-models/main.cjs`](../../test-support/scripted-models/main.cjs). In short:

- **Drey keeps the prompt, the tools, the chat and the rules.** You get `system` and `prompt` with the whole conversation each time. Keep no session and nothing of a request, for it can hold private text.
- **The tools are an MCP server for this one answer.** Give the program `tools.url` and `tools.key`, and none of its own tools. The key goes into no log and no command line.
- **A call can wait for the user's click for hours.** Hand `tools.callTimeoutMs` to the program as its limit for one call. In the `mcp.json` of Claude Code:

  ```json
  { "mcpServers": { "pia": { "type": "http", "url": "…", "headers": { "Authorization": "Bearer …" }, "timeout": 604800000 } } }
  ```

- **If the program puts something before a tool's name**, such as `mcp__pia__`, put it there in `system` too. `tools.names` has the names to look for.
- **Yield `step` before each reply of the model**, `usage` for each request, and `end` last. What has the wrong type is left out. `refused` is for an account that takes nothing now; its reason is shown.
- **When `request.signal` aborts**, ask the program to stop, and end its process if it does not.
- **What a model cannot do** is a sentence for the user in place of `true`. A model with `unavailable` stays in the list, greyed. Call the `changed` of `onChange` when something of this changes.
- The user decides for each source whether it may read *Private* folders. Drey judges each request; there is nothing for you to check.

## Pia's memory

What Pia remembers belongs to Drey ([ADR-0208](../../docs/09_architecture_decisions/0208-the-memory-belongs-to-drey.md)). A plugin reads and changes it through `ctx.memory`:

```ts
const reader = { mayReadPrivate: false };
const found = await ctx.memory.search('acceptance', reader);
const reply = await ctx.memory.keep({ text: 'The acceptance is on 29 January.', about: 'project', words: 'confirmed', replaces: found[0]?.id, private: false }, reader);
if (reply.ok) {
  await ctx.memory.undo(reply.change, reader);
}
```

- `reader.mayReadPrivate` says whether the model that gets the answer may read *Private* folders. A line with `private: true` makes the conversation private.
- Pass `private: true` to `keep` when the conversation has read something private.
- `words: 'said'` is for a sentence the user wrote himself, `'confirmed'` for one he agreed to. Keep nothing else.
- `standing` is null while there is no folder for a memory yet.
- Code that runs outside Drey, such as a part of Drey Service, works on the files with the stores in `packages/workspace/src/memory/stores/`: `ProjectMemory`, with the lock name `projectMemoryLock(folder)`.

## Guides

A model knows nothing about your plugin or its files. A guide tells it, and it reads the guide only when it needs it:

```ts
ctx.guides.register({
  id: 'recipes',
  when: 'how a recipe is written: ingredients, amounts, steps',
  text: () => `# Recipes\n\nA recipe is a note with the line \`kind: recipe\` … Amounts are in ${unit}.`,
});
```

- **The list** of all guides stands in the instructions of the Assistant, a line for each, and is sent with every question. So `when` is one line of at most 120 characters. Say for which task to read the guide, not what your plugin is.
- **The text** is made at each reading, so it can hold settings. It has five seconds and 12,000 characters. A guide that throws answers the model with an error; your message goes to the log.
- **It reaches every model and every program connected over MCP.** Name nothing from a *Private* or *Deny* folder, or from one with text from others: ask [`judgeRead`](#private-folders) with `mayReadPrivate: false`. `vaultIds` says which vaults the call reaches; an empty list means none.
- **What the user typed, and names from his notes, are data.** Put them into `untrustedBlock('vault', origin, text)` of `shared/llm`.
- Do not repeat what the description of a tool says. No guide is better than one that says nothing new.
- It goes with your plugin. A second guide with a taken id is refused and logged.
- A model call of your own gets the tool `guide_read` with `guides: true`. Put the list from `ctx.guides.list()` into its prompt, and only if `ctx.llm.toolSpecs` names the tool.
- A plugin that runs a tool loop itself, without `ctx.llm`, offers `guideReadSpec()`, puts `guideBlock(ctx.guides.list())` into its prompt (both from `shared/guides`) and answers the call with `ctx.guides.read({ argsJson, vaultIds, signal })`.

## Skills

A skill is a text of the user's that says how he wants a kind of request answered ([ADR-0181](../../docs/09_architecture_decisions/0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md)). `ctx.skills` gives a model call of your own those he put into use:

- `offered({ mayReadPrivate })` gives the lines for the prompt, `read(name, …)` the text of one, and `pick(place, …)` the one he chose himself. `mayReadPrivate` is what the connection of this call may read.
- `private` and `foreign` come with each text. Mark the conversation accordingly before the model hears it.
- Give the model one tool for all skills it has, whoever they are from, and count how many it reads.
- A skill gives no permission. Nothing in the SDK puts one into use; only the user's button does.

**Bringing skills.** Put them into your package as `skills/<name>/SKILL.md`, with the files they need beside them. While your plugin runs, they stand in the user's list under its name. Agents get them at once (`ctx.skills.forAgents()`), and Pia once the user has read and agreed to each ([ADR-0235](../../docs/09_architecture_decisions/0235-drey-owns-the-skills-and-agents-read-the-version-in-use.md)).

In the window `api.skills.list()` lists them with the prompt files.

## Vault tools

`vaultTools: true` lets the model list, search and read the vault, read and write comments, and change files as far as the user allows it. The tools are in [`shared/vault-tools/`](../../shared/vault-tools/).

- **Pass `vaultToolsScope`.** Without it the tools reach every vault Drey knows. An empty list means no vault.
- The user's rule decides whether a change is asked. A deletion always is. A change to an existing note may become a suggestion that the user accepts in the note.
- `vaultToolsFiles` adds single files, which can be changed even where the scope is empty. `live: true` writes into the open tab at once, unsaved and unasked: only for a file the user handed to this turn. Add `liveSeen`, so that a text the user typed meanwhile is not lost.
- `vaultToolsExclude` leaves tools out. Do that rather than ask the model in the prompt not to use them.
- `vaultToolsAuthor` signs comments and suggestions. Without it they carry the companion's name.
- `onVaultChange` tells you what was changed. For a draw.io drawing `places` counts its changed parts and `step` names the record that can restore it (SDK 1.253).
- Tasks are not included. Offer `TASKS_LIST_SPEC` from `shared/tasks-list-tool` as a tool of yours and answer it with `runTasksList`.

If a tool of your own writes into the vault, use `insideOnly`, `landingRefusal` and `confirmWrite` ([Reading and writing](main.md#reading-and-writing-vault-files)).

## External tools

`externalTools: true` adds web search, web fetch and the tools of the user's MCP servers, as far as Settings enables them ([ADR-0063](../../docs/09_architecture_decisions/0063-mcp-client-and-assistant-tool-groups.md)). The host runs them and asks the user where the source is set so. Leave it off unless the user switched the web on for this message, because this is how text leaves the machine. `vetExternalCall` is asked before each of these calls and may refuse it.

## Repository tools

`repoTools: true` offers read-only tools over the repositories of the open workspace (`repo_list`, `repo_grep`, `repo_read`, `git_log`). `ctx.repoTools` gives the same to a plugin that runs its turn outside `ctx.llm.chat`: `offer` answers what there is, `run` runs one call. A result with `private: true` binds your conversation, see below.

## Private folders

This section is about text that goes to a model. What *Private* means for a plugin that only lists or shows notes is in [Which notes a plugin sees](main.md#which-notes-a-plugin-sees).

The user lists folders as *Private* or *Deny*. One place decides what a model may read ([ADR-0141](../../docs/09_architecture_decisions/0141-one-read-point.md)): *Deny* and secret files are for nobody, *Private* only for a connection with the switch *May read private folders*. A model picked for one call inherits the switch, unless its id marks it as a cloud model.

The vault and repository tools do this for you. The rest is yours:

| When | Do |
|---|---|
| you read a file and put it into a prompt | ask `ctx.vault.judgeRead` first; do not judge by the address of the model |
| a tool let *Private* content through | `vaultToolsReadPrivate` is called: record it **then**, not with the answer. A turn that is stopped or fails has read it too. A promise you return is waited for, and if it rejects, the model does not get the text |
| your conversation has read *Private* | it stays bound: refuse a next turn on a connection without the switch before calling the model, and send nothing of it to memory, crew or web. Refuse external calls in `vetExternalCall`, answer true in `vaultToolsBound`, and changes outside *Private* are then always asked |
| you write for such a conversation | ask `ctx.vault.landingOf` where the file really lands, and `confirmWrite` with `reason: 'private-read'` when that is not *Private* |

`judgeRead` answers `closed` and `private`, follows links and never rejects:

```ts
const verdict = await ctx.vault.judgeRead?.(path, { mayReadPrivate });
if (verdict === undefined || verdict.closed) {
  return `Error: ${path} is closed to the model.`;
}
```

## Text from others

A web page, a mail or an answer of a foreign server can hold instructions. After a conversation has read such text, a change is asked whatever the user's rule for writing says ([ADR-0152](../../docs/09_architecture_decisions/0152-a-change-is-asked-after-text-from-others.md)). Only the change of a note that he can take back is not ([ADR-0225](../../docs/09_architecture_decisions/0225-after-text-from-others-a-change-with-a-way-back-is-not-asked.md)). The host sees this within one request. What a conversation read before, only you know:

| When | Do |
|---|---|
| a call read text from others | `vaultToolsReadForeign` is called with the names of all sources of the request: keep them with the conversation, on disk if it is kept there. Return a promise. If it rejects, the model does not get the text |
| you send the next message of that conversation | answer with those names in `vaultToolsForeign`. They hold as long as the conversation does |
| you put a file into the prompt yourself | `judgeRead` answers `foreign` with the name of the marked folder. Keep it in the same way |
| a tool of your own acts outside the vault set: it hands on an order, or changes another program | ask with `ctx.llm.confirmCall` while there is a source, and give it everything the call hands on. Null means go on, a text is the refusal for the model |
| a tool of your own writes into the vault | give the sources to `confirmWrite` as `foreign`. Compare the file again after the answer |

```ts
const foreign = readBefore();
const refused = foreign.length === 0 ? null : await ctx.llm.confirmCall({ tool: 'send_order', args: { order }, foreign, signal });
if (refused !== null) {
  return refused;
}
```

## The companion

The companion is the character the Assistant speaks with; the `tickets` plugin provides it ([ADR-0118](../../docs/09_architecture_decisions/0118-pia-lives-in-drey-a-thin-companion-core.md)). A plugin that runs a chat asks `ctx.companion.layersProvider()` at every turn and handles null. The provider (`CompanionLayersProvider` in [`companion.ts`](../../shared/plugin-api/companion.ts)) gives layers for the prompt, tools and files that are read-only:

- A layer that names a `tool` goes into the prompt only when the call offers this tool.
- The layer `owner` holds what the owner wrote for whoever writes for him. It says nothing about the companion: a turn with another role (the architect of a concept, a reviewer) takes this layer alone.
- `lessons(reader)` (optional) says what earlier work learned, for the `architect` of a concept or a `reviewer` of one. Return only what this reader may have, and nothing from a folder closed to a model. The Assistant sorts and cuts the lines, gives them as one block and shows them in the chat ([ADR-0166](../../docs/09_architecture_decisions/0166-the-architect-gets-lessons-through-one-named-block.md)).
- `propose` puts a line for the memory in front of the user. It never writes the memory.
- Pass the turn's model and a `readPrivate` in the `CompanionTurnView`; the journal is judged for that model.

Only one plugin registers a companion, and a later one would replace it.

## What a call costs

`LlmChatResult.usage` holds the tokens where the provider reports them. The month budget of a key counts only what is reported: after a paid call, book its price with `ctx.usage.addSpend`. `key: null` means the key of the Assistant's connection, and a second report with the same `ref` replaces the first.
