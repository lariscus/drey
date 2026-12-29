# 0219. Pia is switched off and on by the switch of her plugin, and it holds at once

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-29 |
| **Decided by** | Owner: one switch turns Pia off completely, and everything that is not hers stays. How it is built was worked out on that |
| **Supersedes** | none. For this one plugin it departs from the restart in [ADR-0044](0044-runtime-plugin-system.md) |
| **Superseded by** | none |

## Context

The owner wants one switch with which no part of Pia is left: no panel, no command, no reading aloud, no news, no schedule, no request to a model. Notes, search, git, the MCP server and the plugins stay.

Pia is the plugin `assistant`. A plugin could already be switched off, but its main part ran on until the next start. For a panel that costs nothing. For Pia it would mean that she is off in the settings and still answers a schedule.

## Decision drivers

**Must**

- After the click nothing of hers calls a model.
- Chats and memory stay as files.

**Weighed**, most important first

- One truth about whether she is on.
- The switch holds without a restart.
- Little to build and to keep.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A setting of her own**, asked at each place | B | **The switch of the plugin**, after a restart | C | **The switch of the plugin**, live for her |
|---|:-:|---|:-:|---|:-:|---|
| One truth | 2 | Two switches that can disagree | **★ 5** | One | **★ 5** | One |
| Holds at once | 4 | Where the question was not forgotten | 1 | No | **★ 5** | Her registrations are gone |
| Little to build | 2 | A question at each place, for ever | **★ 5** | Nothing | 3 | Her start and end during a session |
| **Total** | 8 | | 11 | | **★ 13** | |

## Decision

Option C.

1. **`plugins.disabled` with `assistant` in it is the whole truth.** *Settings > Pia* shows it as her switch, and `piaOn` (`shared/pia-switch.ts`) reads it.
2. **Main ends and starts her part when the settings are saved** (`LiveSwitch`), one switch after the other. The end of her part stops her running turns and takes back all her registrations. Each window does the same with its part.
3. **Only she is switched this way.** For every other plugin the restart stays: nobody has checked that its main part can start twice in one session.
4. **What belongs to her in another plugin asks for her state**: `api.conversations.piaOn()` and `onPiaChange` in the window (SDK 1.280), `ctx.chats.state()` in main. Voice hides its buttons in the chat by it, a plugin its ways to her.
5. **The switch for language models is another one.** It closes every model, also those of plugins, and lies on *Settings > AI model*.

## Consequences

- Whoever adds something to the Assistant's main part must end it in `deactivate`: it is started again in the same process.
- A plugin that leads to Pia without asking for her state leads nowhere while she is off.
- What a model did before the click stays done.
