# 0204. Pia is part of Drey, and anything else gives her abilities: a folder in the open standard, or a registration over the SDK

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-28 |
| **Decided by** | Owner: Pia belongs to Drey and can be switched off, plugins add abilities, any plugin that keeps to the interface can, and further ones use the open standard. The rules and the form were worked out on that |
| **Supersedes** | none. Departs from point 9 of [ADR-0181](0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md) for the skills of such a folder, and changes parts of [ADR-0118](0118-pia-lives-in-drey-a-thin-companion-core.md), [ADR-0133](0133-one-conversation-core-in-the-base.md) and [ADR-0152](0152-a-change-is-asked-after-text-from-others.md), named at the end of the decision |
| **Superseded by** | none |

## Context

Drey has two conversation partners: the Assistant, which writes notes and uses the web, and Pia, whom the plugin Crew brings along. The owner decided that they become one. She comes with Drey, and a plugin only adds what she can do. [ADR-0147](0147-pia-is-core-crew-is-a-capability-of-hers.md) proposed the same border and was rejected on 2026-12-24; its question is the basis here: *would Pia need it if the plugin did not exist?* Then it is Drey's.

Three ways to add something exist, and none is enough:

- **A tool group of a plugin** (`ctx.tools`) has one mark for the whole group, *it changes something*. The owner is not asked about its calls, so with the usual setting such a group is not offered at all. Cards, a line of state, chats about a thing of the plugin and a reason to speak are missing.
- **A tool server the owner connects** ([ADR-0063](0063-mcp-client-and-assistant-tool-groups.md)) works, but he types in each one by hand.
- **A skill** ([ADR-0181](0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md)) is a text of his own in a prompts folder.

Since August 2026 there is an open format for the last two together, Agent Plugins, versions 1.0.0 and 1.1.0: a folder with `plugin.json`, `skills/<name>/SKILL.md` and `mcp.json`. It says nothing about rights, consent, events or an interface, and it is young.

## Decision drivers

**Must**

- The rules for *Private*, for text from others and for deletions hold whatever a plugin or a folder says of itself ([ADR-0141](0141-one-read-point.md)).
- A plugin built for the SDK as it is keeps working without a change.
- No text steers later answers unless the owner looked at it and said so.

**Weighed**, most important first

- The owner can connect further abilities without anybody writing code for Drey.
- He decides by a click, and code sees to it.
- A change of the young format stays at the edge.
- Little to build and to keep.

## Options considered

5 meets the driver fully, 1 hardly.

What an ability comes as:

| Driver \ Option | A | **The standard alone** | B | **The SDK alone** | C | **Two layers:** the folder as it is, and the SDK for what it leaves out |
|---|:-:|---|:-:|---|:-:|---|
| Others can connect | **★ 5** | Any folder made for another program | 2 | Only code written for Drey | **★ 5** | Both |
| A click, held by code | 1 | A skill is text, and a model can skip it | **★ 5** | A rule for each tool | **★ 5** | The SDK's rule; a folder's server is asked as a whole |
| Changes stay at the edge | 2 | Pia would be built on it | **★ 5** | Not touched | 4 | One reader changes |
| Little to build | **★ 5** | A join of what is there | 3 | One registration | 2 | Both |
| **Total** | 13 | | 15 | | **★ 16** | |

How the SDK takes it:

| Driver \ Option | A | **A field here and there:** tool groups, guides, cards and chats each grow | B | **One registration** that feeds the registries there are |
|---|:-:|---|:-:|---|
| Others can connect | 3 | An author has to find and match five places | **★ 5** | One place, every part optional |
| A click, held by code | 2 | The rule stands beside the tool, the card elsewhere | **★ 5** | Tool, rule and card are one thing |
| Little to build | **★ 4** | No new member, more joints | **★ 4** | One new member over old registries |
| **Total** | 9 | | **★ 14** | |

**Ruled out:** a plugin that sets its own rule, because then the rules hold only for honest ones; a model that judges whether a call is harmful; Drey's inside in the form of the standard.

## Decision

Option C with option B. Pia is Drey's: the conversation, her name, notes, web and voice. Without any ability she lacks only what that ability gave.

**Layer 1: a folder in the standard form**

1. The owner adds a folder in the settings. Drey shows its name, each skill with its whole text, and each server with the command it starts or the address it reaches. He agrees once to all of it. Nothing starts and no text reaches a model before.
2. What he agreed to is kept as an exact copy in Drey's own data. This is the press of [ADR-0181](0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md) for several texts at once, and signs nobody sees are shown to him here too. If a skill or a server entry in the folder differs later, the agreed one stays in force and Drey shows the change until he agrees again; it also stays when the folder is gone. A server whose entry changed starts with *ask* again. A folder that holds a package of another name by now is one package still: once he agreed to it, it takes the place of the old one, with its data, and all its servers start with *ask*. The program a command starts is not copied: he trusts it as he does with a server he types in.
3. Its servers are servers the owner connected, through the same client and under the same rules: only with the Web button, each starts with *ask*, every answer is text from others, closed in a private chat.
4. Its skills are offered to a model like the skills in use, with the same limits. They stand in the list of skills and in the `/` menu behind his own, with the name of the plugin, and are switched with it. **Reading one does not count as reading text from others.** [ADR-0181](0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md) says so of a skill whose source is foreign, because there the mark comes from where the file was found. Here he saw the whole text and agreed to it for this use, and the names and descriptions of the tools of a connected server are treated alike ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)). The mark stays where the folder itself lies in a folder of text from others.
5. It can be switched off and removed as a whole; then its servers end and its texts go. The data its servers kept goes to the recycle bin.
6. One reader knows the format. It hands on skills and server entries in Drey's own form. A broken entry is named and left out, the rest works. `hooks.json`, scripts beside a skill and `allowed-tools` are not used, and a link that leads out of the folder is not followed.
7. `$schema` in `plugin.json` names the version. It is compared and never fetched. It also tells such a file from the manifest of a plugin of Drey's, which has the same name. Servers are started over `stdio` or reached over `streamable-http`; `sse` is not spoken. `PLUGIN_ROOT` and `PLUGIN_DATA` in an entry stand for the folder and for the place of its data. The format has no field for a secret, so the owner sees every variable and header as it is.

**Layer 2: a registration over the SDK**, `ctx.abilities.register`. The types stand in `shared/plugin-api/abilities.ts`. An ability may have tools, a guide, a line of state and things.

8. A tool says what a call leaves behind. Drey derives the least rule, and a plugin can only ask more often. A word Drey does not know, and a function that throws, count as the strictest.

| A call that | in a chat | after something *Private* | after he pointed at an element of a web page | from a program over MCP |
|---|---|---|---|---|
| reads | runs | runs | runs | runs |
| prepares | runs, and gets the sources of text from others | card | card | runs |
| changes, or starts something | card | card | card | runs |
| deletes, or wants every call asked | card | card | card | asked |

9. It also says what leaves the computer. Both kinds are closed in a chat that read something private.
   - `model`: the words go to another model, or are kept where other models read them later.
   - `world`: they reach the internet or a service outside. Such a call needs the Web button, whatever else it does. One that runs without a card gets the entry of a source under [ADR-0063](0063-mcp-client-and-assistant-tool-groups.md): *ask* until he chose *Always allow*, and asked in any case after his own tabs were read ([ADR-0183](0183-the-assistant-reads-the-owners-own-web-tabs.md)). Its answer counts as text from others, unless the plugin says that the words are its own.
10. The card names the sources of text from others and says the whole input: what its title does not name stands below it. It says when something leaves the computer; for another model only if the title does not name all that goes there. It keeps the workspace, and the click runs in that one. It has no action of its own, so nothing else can happen than what stands there.
11. At the click Drey asks the plugin again what the call does, what leaves the computer and what the card says. If anything differs, the input as it would be read now included, it shows the new card and runs nothing. The window sends along what its card showed, so a click on a card that was renewed meanwhile runs nothing either. The card is taken once, also after a restart.
12. After Stop, a plugin that was switched off, or a crash while the call ran, the card says that it may have been done. Drey never runs it again by itself. If that came before the call began, the card waits as before.
13. These tools have a way of their own through a chat. They never come with the tool groups, which know only *it changes something*.
14. An answer names the files it holds something of; without such a word there are none. Drey asks the read point before the model gets it, marks the chat first, and keeps the names with the chat, so that they are judged again when it is sent again. An error and the words of a card come without names, so Drey judges the paths it finds in them.
15. *Things* are what the plugin is about, each with an id. A thing stands as a row under an answer, with its state as it is now, and a chat can belong to one:
    - The plugin says which thing a tab of its shows, or a file open as text. Such a page counts as the thing and not as a note. While the owner looks at it, the thing goes along with his message, as a mark above the message field that he can take off. Nothing goes along without a mark.
    - A new chat belongs to the thing its first message carried, or the one it was opened for. The chat note keeps the ability and the id (`about`). It is a chat like any other, with the same memory and in the same list, and it does not change when he looks at something else.
    - What the plugin says about a thing is read anew for every message that carries it, with the limit and the judgment of an answer of a tool (14). It stands with that message only. Where it is held back from the model, the id of the thing is held back too, and also where it could not be read and the model may not read private. The chat keeps the marks of what was read, never the text, so an old state never speaks for the present one.
    - The plugin can open the chat of a thing, the newest one or a new one, and it is told the whole list of things in whose chats something waits for the owner: a card, a report without a place, a question nothing followed. The list comes at the start and at each change, not as single events, so nothing is lost while Drey is closed. That way its own list can lead there without knowing the chats.
16. The program picks the tools of a call. Those of an ability without a guide, and those marked `first`, are always there. The others come when the model reads the guide. They stay for that chat and are only ever added, because each change of the list makes the provider read the beginning again.
17. The lasting key of a right is the id of the ability with the name of the tool. The names the owner read are kept beside it, for the settings while the plugin is off. For several profiles of Pia with rights of their own, `profile` is reserved as an optional field of `AbilityRequest`.

**When something fails**

18. A tool that throws answers the model with an error. A line of state that throws is left out, and the model is told. A tool has no time limit: Stop ends the wait whether the plugin listens or not. A line of state, and what a plugin says or shows of a thing, has the five seconds of a guide ([ADR-0175](0175-guides-a-model-reads-when-it-needs-them.md)), because otherwise a plugin that hangs would hold back every message.
19. A taken name is refused and logged, the earlier one stays. When a plugin is switched off, running calls are aborted, nothing more is called, also in the answer being written, and its cards can no longer be pressed.
20. With Pia switched off, abilities stay registered and nothing calls them. The tools for connected programs go on working.

**Compatibility**

21. `ctx.tools` and `ctx.guides` stay as they are. A guide of an ability is a guide like the others, and a name is given once over all tools. A plugin moves when it wants to. The member comes with minor 267 of the SDK, the chats of things with 268, the thing of a text file and the row's words for one call with 272; an older Drey does not load a plugin that asks for it.
22. Descriptions and guides are understood without Pia. So the folder of layer 1 can be generated from a registration later. Rules, cards, state and things have no place there, which is why no rule may stand only in a text.
23. The registration names no provider and no way to the model. Drey checks and runs every call itself, so a turn through an agent program gets the same tools and rules.

**What this changes in earlier records**

- [ADR-0118](0118-pia-lives-in-drey-a-thin-companion-core.md): she no longer needs a plugin to be there, and an ability takes the place of the *module*. Where her memory lies is decided separately.
- [ADR-0133](0133-one-conversation-core-in-the-base.md): a plugin with work of its own needs no conversation partner and no store for her chats. Chat notes keep them. The older conversation target stays until nobody uses it.
- [ADR-0152](0152-a-change-is-asked-after-text-from-others.md): an order is no longer shown before it is handed on if it only *prepares*. Its sources go with it.

**Thought through for other plugins.** One that only looks something up needs a tool and nothing else. One that changes a calendar has `changes` with `world`: the Web button, a card each time, closed after something private, and invitations count as text from others. Neither needs a word of the largest user, a plugin that has work built.

**She speaks by herself** about what waits with a plugin or is broken. The plugin hands over the whole list, not single events, so nothing is lost while Drey is closed and nothing is told twice ([ADR-0214](0214-pia-speaks-by-herself-only-of-what-a-plugin-lists.md)).

**Not built, because nobody needs it yet:** a change that can be taken back and therefore runs at once with *Undo*, a question that waits inside the answer, several buttons on a card, generating the folder, and tools of a folder that come with its skill.

## Consequences

- A folder made for another program gives Pia an ability, and a plugin adds one in a dozen lines.
- What a plugin says of its tools is believed. Plugins are trusted code ([ADR-0044](0044-runtime-plugin-system.md)); the rule protects from a misled model, not from a plugin that lies.
- A tool that reads from outside is asked about like a server of the owner's. A plugin that marks it wrongly gets round that.
- A skill of an agreed folder brings no further question. A folder that turns out to be harmful had its text shown before; the servers' answers are still text from others.
- A program over MCP can start work without a question of Drey's. It has to ask by itself, by what the description of the tool says.
- Whether he pointed at an element is read off the chat: the element is an attachment of his message, and Drey keeps no other record of it.
- Drey follows a young format. A new version of it needs a change of the one reader.
