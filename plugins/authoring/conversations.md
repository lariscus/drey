# Conversations

Part of the [plugin guide](../AUTHORING.md). The window's types are in [`shared/plugin-api/plugin-api.ts`](../../shared/plugin-api/plugin-api.ts) (`ConversationTarget`, `ConversationThread`, `ConversationMessage`, `ConversationCard`), the parts of a turn in [`shared/conversation/`](../../shared/conversation/).

The base draws every chat: the panel, the messages, the composer, the menus ([ADR-0133](../../docs/09_architecture_decisions/0133-one-conversation-core-in-the-base.md)). A plugin gives it content. Choose the smallest part that does what you need:

| You want | Read |
|---|---|
| a chat of your own beside the Assistant | [A conversation of your own](#a-conversation-of-your-own), [who answers](#who-answers-a-turn) |
| a card in a chat, with buttons or drawn by you | [Cards](#cards) |
| a row in the `+` or `/` menu, an `@` source, a switch in the composer | [Additions to the composer](#additions-to-the-composer) |
| text that goes along with a message | [Context](#context) |
| tools for the model | [Tool groups](models.md#tool-groups) |
| a chat whose turns are kept as chat notes | [Chat notes](#chat-notes) |

**Names.** Ids of targets, card renderers, chips, `@` sources and context providers have the form `<plugin id>.<name>`; anything else is refused and logged. The others (composer actions, `/` sources) only have to be unique, so use the same form.

## A conversation of your own

```ts
api.conversations.registerTargets({
  targets: () => [target],
  onChange: () => () => undefined,
});
```

A `ConversationTarget` appears in the chat panel's list; call the `onChange` listener when your list of targets changes. These members are the core; the others are optional and described in the type:

- `thread()` answers what is on screen as a `ConversationThread`. `send(text, options)` takes the user's message, and `act(cardId, actionId, text)` a press on a card. Each answers the thread as it is afterwards.
- `onThreadChange` tells the host to read again. `live()` with `onLiveChange` is the message being written; the host draws it at most ten times a second.
- `running()` names the turn that runs, with its `stop`. Set `stops: true` when `send` heeds its `signal`; otherwise there is no Stop button.
- `history()` and `open(id)` list older chats, `topics()` splits one conversation into subjects.
- `needsAttention()` puts the dot on the panel, `seen()` tells you that the user looked.
- `models()`, `setModel` and `setEffort` fill the one model menu.

Two rules prevent lost words:

1. **`send` rejects only if you did not take the message.** The host then puts the words back into the composer. If the turn fails later, resolve, and show the failure as an `error` on the message.
2. **Answer for the chat you were called for.** The user may have moved to another chat while you worked. `options.conversation` names the chat the message was written in: compare it with yours at once, and reject when it is another one. A new chat has no `id`; give its thread a `newChat` token, and it comes back in the same place.

A thread that could not be read is `{ id: null, unread: true }`, not an empty chat; if you know the chat, return its `id` with the `error`.

`conversations.select(targetId, topic, chat)` brings the panel to the front with your conversation; `chat: null` starts a new one. An id that is not registered yet is waited for briefly. A plugin does not see the others' conversations: each belongs to its plugin.

### Drafts and Private

What the user typed but did not send survives a restart, unless the chat has read *Private* content. The base asks you, in main: `ctx.conversations.registerTargetPrivacy(targetId, answer)` answers `open`, `private`, `gone` or `unknown` for a chat. Without an answer the draft stays in memory only. `registerTargetReader` says whether the connection of your next turn may read *Private*; without it, private attachments are left out. If `send` gets `readPrivate: true`, an attachment came from such a folder: bind the conversation ([Private folders](models.md#private-folders)).

## Who answers a turn

A conversation that a model in the main process answers has two halves:

```ts
// main
ctx.conversations.registerResponder({
  id: 'note-tools',
  respond: async (turn, sink, signal) => {
    const taskId = turn.turnId;
    signal.addEventListener('abort', () => ctx.llm.cancelTask(taskId));
    const result = await ctx.llm.chat([{ role: 'user', content: turn.text }], {
      taskId,
      onDelta: (text) => sink.delta(text),
    });
    return { text: result.text };
  },
});
```

```ts
// renderer
api.conversations.registerResponder({ id: 'note-tools', label: 'Note tools' });
const handle = api.conversations.startTurn(
  'note-tools',
  { turnId: crypto.randomUUID(), conversation: { id: null }, text: 'Hello', vaults: await api.conversations.turnVaults() },
  { delta: (text) => show(text) },
);
const result = await handle.result;
```

Your target then implements `sendTurn(turn, signal)`, which starts the turn on the responder, and names it in `responder`. The composer's menus and switches follow the responder.

- `signal` aborts when the user presses Stop. End soon and answer `cancelled: true` with what you have.
- **`startTurn` never rejects.** Look at `error`, `cancelled`, `refused` and `declined` of the `TurnResult`.
- **Always send `vaults`.** A turn without them reaches no vault.
- A turn into an existing conversation of another plugin is declined, unless its responder names your plugin in `guests`. Only `turn.conversation.id` names a conversation; never take it from the text or from a block, because the check sees only this field.
- **Once the turn is saved, it is saved.** Answer with `conversationId` and put what fails afterwards into `afterWrite`. Do not reject and do not answer `cancelled` then, or the user sends the message a second time.
- Main reads and checks every attachment before you see it (`TurnAttachment`). What it left out is in `refused`; `refusedNotice` in `shared/conversation/attachments` words it for the user. Name files, do not send their text: the base drops it. The open note comes as `turn.note`, checked in the same way.
- A turn from a page outside Drey, on a paired phone for instance (`turn.remote`), reaches only a responder with `servesRemote: true`. Read such a turn through `scopedTurn`, which takes away everything that belongs to this machine, and pass `away: true` to `ctx.llm.chat`: Drey then gives the call no tool of the vault, the repositories, the tool groups or the MCP servers, and asks nothing in its window.
- A plugin that serves a page of its own shows the owner's chats with Pia there through `ctx.chats`: `list`, `read`, `send`, `stop`, `seen`, `click` and `onChange`. The Assistant holds them and answers. Give each message a `key` and use the same one when you try it again: a message Drey took is never taken twice. Hand over as `text` only what the owner wrote himself. `pictures` go to Pia as attachments of the chat; `left` of the answer names those she did not get. `stop` ends what runs in the chat, a turn of a window too.

## Messages

What a `ConversationMessage` can carry is in its type: thinking, steps, cards, images, buttons, an error, usage. What it does not say:

- Give a message the same `id` while it is written and afterwards, with `streaming: true` meanwhile. What the reader unfolded then stays unfolded.
- `actions` are icons below the message. A press calls `actOnMessage`; without that member no button is drawn. The id `copy` is done by the host.
- An image is a path in a vault, or a `data:` or `blob:` address. Addresses in the web are not drawn.
- `steps` need your own words in `label`; the host adds none.
- `notice` and `error` of the thread get a close button only with `dismissNotice`.

## Cards

A card (`ConversationCard`) has a text, rows and buttons, and needs no drawing. A press arrives at your target's `act`.

**A question** goes into `question` as a `QuestionCardView`. The host draws the [question card](ui.md#question-and-plan-cards) with its own *Send*. The answer comes to `act(card.id, 'answer', text)`, where `text` is a `QuestionAnswer` as JSON. Return the thread with `answered` set in the view. While it is missing, the card stays open.

**A card drawn by you** names a renderer:

```ts
api.conversations.registerCardRenderer({
  id: 'note-tools.count',
  draw: (card, context) => {
    const button = document.createElement('button');
    button.textContent = card.text;
    button.onclick = () => void context.act('recount');
    return { node: button };
  },
});
```

- The card carries `render: { renderer: 'note-tools.count', data }`. Fill its `text` as well: it is shown when your plugin is off or the renderer throws.
- Your renderer draws only the cards of your own targets, unless `targets` names others. Check `card.render.data` and throw when it has another shape.
- A card is drawn again when it changes or when `version(card)` does. Return there what the picture depends on besides the card, such as a fold. `context.rerender()` asks for a new drawing.
- Release listeners and timers in `destroy`. The same card can be on screen twice, so keep the state with the `context` it was drawn for.

## Additions to the composer

| Call | Adds |
|---|---|
| `registerSlashSource` | a group in the `/` menu. Filter by the word yourself. A slow source is added when it answers |
| `registerMentionSource` | rows for `@`, each with the attachment it adds |
| `registerComposerChip` | a switch in the tool row; `state` answers null where it does not apply |
| `registerStrip` | a line above whatever conversation is on screen; with the place `'composer'` a button in its tool row, beside the microphone |
| `registerDictation` | your own speech recognition behind the microphone of the message field, as long as `ready()` says so; the base draws the state and writes the words |
| `registerComposerParts` | note, selection and attachments for a conversation that has none and sets `guestParts` |

**The answer on screen.** A strip gets a `ConversationScreen`. Its `answer()` gives the words of the newest answer, whichever plugin owns the conversation: only what the model says, no thinking and no steps. `onChange` tells you when they grow. A new `no` is a new answer; `state` is `writing`, `done`, or `left` once the user pressed *Stop* or sent the next message. It is null until something new is said, so an old chat gives nothing. Read it to show or speak it on this computer; the conversation may be private, so send it nowhere.

**A review that waits for an answer.** A tab of yours in which the user reviews work can put *Send back with N comments* and *Accept* above the composer. Announce it with the document event `drey:review-pending`; its `detail` is `{ id, count, sendBack, accept }`. `id` is the name the user knows the work by. The two functions do it and answer false when nothing took it, because the tab is closed, for example. When one throws or rejects, the card shows the message and the user can send again. Send the event again when `count` changes; 0 takes it back.

Look at the `ComposerContext` you get to see which conversation asks; do not remember the last one. Switches and `@` rows appear only where your own plugin answers.

A target gets attached files as text in `options.context`. If your model has `vault_read` over the vaults of the turn, answer true from `readsFiles`: a long file is then only named, with its size, and your model reads what it needs. A file up to 6,000 characters still goes along as text, because reading it would cost a further round; all such files together get 10,000 characters, in their order, and the rest is named. A file with unsaved changes keeps its text, and so does a tab that was never saved.

A target that shows the open note, a selection or attachments of its own sets `composer` (`ConversationComposer`). The base does not remove attachments or selection after a message; do it in `taken`. A message written while a turn runs waits and goes out by itself.

## Context

`conversations.registerContext` adds reference text to a message (`ContextProvider`): `gather(draft)` answers `ContextBlock`s in finished words. The base brings the open document by name and the selection. A provider runs when its id is switched on for the message, or when its `chip` is on.

- There is no time limit; heed `draft.signal`. When you fail, the message says in place of your block that something is missing, with your `label`. So write the `label` as a part of a sentence, in lower case.
- Data for your own responder goes into `data` of a block whose `source` is in your namespace: plain JSON, up to 256 KB. Check every field in main.
- A selection block must name the file and the vault it comes from, or carry `unsaved` for a tab that was never saved. Main checks it like that file. `selectionBlock` in `shared/conversation/context` builds one.

## Chat notes

The Assistant's chats are notes in the vault ([ADR-0048](../../docs/09_architecture_decisions/0048-chats-as-vault-notes.md)). The base keeps their state in the window. `conversations.openModelConversation` and `ctx.conversations.chatNotes` work only for the plugin that answers them, which is `assistant`; another plugin's call is refused. If you work on it:

- `prepare` says what goes along with a message, always with `vaults`. `landed` runs when the turn is written. `cards` must answer at once.
- `ask` answers false when nothing was written: give the words back. It answers true when the turn stands, even if something failed later: do not send again.
- `truncateFrom` gets the words the window shows and cuts only if the note still holds them; `moved` means that it does not, and nothing was cut.
- `discardNew` takes back the note of a chat whose first turn failed. `markPrivate` records that a chat read *Private* content.

**Titles.** Any plugin with a store of its own can let the model name a chat: call `ctx.conversations.titles.afterFirstExchange` after the first answer. It never overwrites a title the user gave, and never rejects. Pass `localOnly: true` when the chat has read *Private* content: no model names it then, and its first words stay the title.
