# 0204. Pia is part of Drey, and anything else gives her abilities: a folder in the open standard, or a registration over the SDK

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-28 |
| **Decided by** | Owner: Pia belongs to Drey and can be switched off, plugins add abilities, any plugin that keeps to the interface can, and further ones use the open standard. The rules and the form were worked out on that |
| **Supersedes** | none. Changes parts of [ADR-0118](0118-pia-lives-in-drey-a-thin-companion-core.md), [ADR-0133](0133-one-conversation-core-in-the-base.md) and [ADR-0152](0152-a-change-is-asked-after-text-from-others.md), named at the end of the decision |
| **Superseded by** | none |

## Context

Drey has two conversation partners: the Assistant, which writes notes and uses the web, and Pia, whom the plugin Crew brings along. The owner decided that they become one. She comes with Drey, and a plugin only adds what she can do. [ADR-0147](0147-pia-is-core-crew-is-a-capability-of-hers.md) proposed the same border and was rejected on 2026-12-24; its question is the basis here: *would Pia need it if the plugin did not exist?* Then it is Drey's.

Three ways to add something exist, and none is enough:

- **A tool group of a plugin** (`ctx.tools`) has one mark for the whole group, *it changes something*. The owner is not asked about its calls, so with the usual setting such a group is not offered at all. Cards, a line of state, chats about a thing of the plugin and a reason to speak are missing.
- **A tool server the owner connects** ([ADR-0063](0063-mcp-client-and-assistant-tool-groups.md)) works, but he types in each one by hand.
- **A skill** ([ADR-0181](0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md)) is a text of his own in a prompts folder.

Since August 2026 there is an open format for the last two together, Agent Plugins 1.0: a folder with `plugin.json`, `skills/<name>/SKILL.md` and `mcp.json`. It says nothing about rights, consent, events or an interface, and it is young.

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
2. What he agreed to is kept as a copy in Drey's own data. This is the press of [ADR-0181](0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md) for several texts at once. If a skill or a server entry in the folder differs later, the agreed one stays in force and Drey shows the change until he agrees again. The program a command starts is not copied: he trusts it as he does with a server he types in.
3. Its servers are servers the owner connected, through the same client and under the same rules: only with the Web button, each starts with *ask*, every answer is text from others, closed in a private chat. Its skills are in the list of skills in use, with the same limits, and the folder is named as the source: reading one counts as reading text from others.
4. It can be switched off and removed as a whole; then its servers end and its texts go.
5. One reader knows the format. It hands on skills and server entries in Drey's own form. A broken entry is named and left out, the rest works. Folders for other programs, scripts beside a skill and `allowed-tools` are not used.
6. `$schema` tells such a `plugin.json` from the manifest of a plugin of Drey's, which has the same file name.

**Layer 2: a registration over the SDK**, `ctx.abilities.register`. The types stand in `shared/plugin-api/abilities.ts`. An ability may have tools, a guide, a line of state, things, and what waits for the owner.

7. A tool says what a call leaves behind. Drey derives the least rule, and a plugin can only ask more often:

| A call that | in a chat | after text from others | after something *Private* | from a program over MCP |
|---|---|---|---|---|
| reads | runs | runs | runs | runs |
| prepares | runs | runs, and gets the sources | card | runs |
| changes, or starts something | card | card, which names the sources | card | runs; asked if programs read text from others through Drey |
| deletes | card | card, which names the sources | card | asked |
| reaches outside, whatever else it does | as above | as above | closed | as above |

8. The click runs the tool, with the input the card showed whole. A card has no action of its own, so nothing else can happen than what stands there. It is taken once, also after a restart. Where the owner is not there to click, the call is refused with the reason.
9. An answer names the files it holds something of. Drey asks the read point before the model gets it, marks the chat first, and keeps the names with the chat, so that they are judged again when it is sent again. The answer of a tool that reaches outside counts as text from others, unless the plugin says that the words are its own.
10. *Things* are what the plugin is about, each with an id. One reading serves the row in a chat, the mark above the message field, and the chat that belongs to a thing.
11. She speaks by herself only about what waits for the owner, with one of three reasons. The plugin hands over the whole list, not single events. So nothing is lost while Drey is closed, nothing is told twice, and what was settled meanwhile is not told.
12. The program picks the tools of a call. Those of an ability without a guide, and those marked `first`, are always there. The others come when the model reads the guide, when a thing of the ability goes along, or when the model names one. They stay for that chat and are only ever added, because each change of the list makes the provider read the beginning again.
13. State and things have no fixed size. The record of a turn holds what each ability took. When the window is full they go before the conversation does.

**When something fails**

14. A tool that throws answers the model with an error. A reading for a message that throws is left out, and the model is told. A tool has no time limit: Stop ends the wait whether the plugin listens or not. A reading for a message has the five seconds of a guide ([ADR-0175](0175-guides-a-model-reads-when-it-needs-them.md)), because otherwise a plugin that hangs would hold back every message.
15. A taken name is refused and logged, the earlier one stays. When a plugin is switched off, running calls are aborted, nothing more is called, also in the answer being written, and open cards become text.
16. With Pia switched off, abilities stay registered and nothing calls them. The tools for connected programs go on working.

**Compatibility**

17. `ctx.tools` and `ctx.guides` stay as they are and share their registries with this one. A plugin moves when it wants to. The member comes with minor 267 of the SDK; an older Drey does not load a plugin that asks for it.
18. Descriptions and guides are understood without Pia. So the folder of layer 1 can be generated from a registration later. Rules, cards, state, things and what waits have no place there, which is why no rule may stand only in a text.
19. The registration names no provider and no way to the model. Drey checks and runs every call itself, so a turn through an agent program gets the same tools and rules.

**What this changes in earlier records**

- [ADR-0118](0118-pia-lives-in-drey-a-thin-companion-core.md): she no longer needs a plugin to be there, and an ability takes the place of the *module*. Where her memory lies is decided separately.
- [ADR-0133](0133-one-conversation-core-in-the-base.md): a plugin with work of its own no longer brings a conversation partner or a store for her chats. Chat notes keep them. The older conversation target stays until nobody uses it.
- [ADR-0152](0152-a-change-is-asked-after-text-from-others.md): an order is no longer shown before it is handed on if it only *prepares*. Its sources go with it.

**Thought through for other plugins.** One that only looks something up needs a tool and nothing else. One that changes a calendar has `changes` with `outside`: a card each time, closed after something private, and invitations count as text from others. Neither needs a word of the largest user, a plugin that has work built.

**Not built, because nobody needs it yet:** a change that can be taken back and therefore runs at once with *Undo*, a question that waits inside the answer, several buttons on a card, generating the folder, and tools of a folder that come with its skill.

## Consequences

- A folder made for another program gives Pia an ability, and a plugin adds one in a dozen lines.
- What a plugin says of its tools is believed. Plugins are trusted code ([ADR-0044](0044-runtime-plugin-system.md)); the rule protects from a misled model, not from a plugin that lies.
- A plugin's tool that only reads runs without a question even if it reaches outside: installing the plugin is the owner's yes. A misled model could put words of the chat into such a call.
- A skill of a folder brings the questions of a chat that read text from others.
- A program over MCP can start work without a question of Drey's. It has to ask by itself, and Drey tells it which tools change something.
- Drey follows a young format. Its exact fields are open: the text of `$schema`, what `plugin.json` must hold, the names in `mcp.json` and of its transports, and how an entry names the package's folder and a secret.
