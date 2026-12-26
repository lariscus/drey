# 0175. What a model should know of Drey and its plugins stands in guides it reads when it needs them

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-26 |
| **Decided by** | Owner: a list the model always sees, texts it reads when needed, plugins add their own; the interface and the limits were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The user has conventions, and Drey has settings for them. Tags are the clearest case: `#m/…`
is a meeting, `#p/company/name` a person from outside, and the user can choose other letters.
The model of the Assistant knows none of this. Asked to tag a note, it invents tags. Asked how
something is done in Drey, it guesses.

What it should know is spread over the core and the plugins, and a plugin can be switched
off. The core does not know the plugins
([ADR-0044](0044-runtime-plugin-system.md)), and there is one place that builds the prompt
([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)).

A *guide* is a text with instructions for a model, from the core or from a plugin.

## Decision drivers

**Must**

- What the model reads is true now: a changed prefix, a plugin that was switched off.
- Nothing from a closed folder reaches a model through it
  ([ADR-0141](0141-one-read-point.md)).

**Weighed**, most important first

- A question costs little more than without it, because the prompt is sent each time.
- The model finds what it needs, also a small one.
- A plugin adds its part without a change of the core.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Guides:** a line each in the prompt, the text through one tool | B | **All in the prompt:** each plugin adds a layer | C | **Files to read:** Drey writes the texts into the vault, and the model finds them |
|---|:-:|---|:-:|---|:-:|---|
| Little cost | 4 | A few hundred tokens, and a text when it is read | 1 | Every text with every question | **★ 5** | Nothing |
| The model finds it | 4 | The line says when to read; it has to follow it | **★ 5** | It has it already | 2 | Only if it searches for it |
| Plugins add their part | **★ 5** | One registration | **★ 5** | One registration | 3 | Each writes and renews files in the user's folders |
| **Total** | **★ 13** | | 11 | | 10 | |

## Decision

Recommended: A. The prompt holds a list of the guides with one line for each, and a tool
reads one.

*Little cost* decided against B, *the model finds it* against C.

1. A plugin registers a guide in the main process with `ctx.guides`: an id, a line that says
   for which task to read it, and a function that makes the text. It is a registry of its own,
   because a guide belongs to no single model call and to no conversation, and programs over
   MCP read it too.
2. The text is made at each reading. Nothing is kept.
3. The guide goes with the plugin. The core has guides of its own, about Drey and with the
   user manual.
4. The tool is `guide_read`. A call offers it when its caller asks for it, and the prompt
   holds the list only then. It changes nothing and is not asked.
5. The program holds the limits: 120 characters for a line, 1,200 for the list, 12,000 for a
   text, five seconds to make it. The order of the list is always the same, so that a provider
   can reuse the beginning of the prompt.
6. A guide reaches every model, trusted or not. It names nothing from a folder that is
   private, denied or marked as text from others, and it is made for the vaults of the call.
   So reading one marks no conversation. A further tag prefix the user set is named only when a
   note that every model may read bears it: a prefix can be the name of a private matter. The
   prefixes of meetings, people and topics are always named.
7. What the user typed and names from his notes stand in a block marked as data.
8. Drey's MCP server offers the same tool. The list stands in the description of the tool.

## Consequences

- A model that does not follow the line still guesses. The prompt tells it when to read, and
  nothing forces it.
- Reading a guide costs a round, in which the whole prompt is sent again.
- A tag that stands only in closed folders is missing from the list of the tags in use, and so
  is a prefix that no open note bears yet. The model may then make a second one for the same
  thing.
- Looking for the tags takes three seconds at most. When the time runs out, the guide says that
  tags may be missing, and leaves out a prefix it has not checked.
- A program over MCP learns the names of the running plugins, the tag prefixes with their
  descriptions as far as rule 6 names them, and the most used tags of the folders it may read.
- The interface only grows: a plugin that needs it asks for SDK 1.243.
