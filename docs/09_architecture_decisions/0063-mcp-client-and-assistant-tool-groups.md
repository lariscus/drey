# 0063. The Assistant reaches outside tools through an MCP client, and the owner switches on each source

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-10 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The Assistant answers in a chat and can use tools: functions that the model
asks Drey to run. MCP, the Model Context Protocol, is a standard way for
programs to offer tools.

The Assistant could not look anything up outside the notes. Searching the web
was the concrete wish, and a ticket system such as Jira was the next candidate
of the same kind.

Which tools it had was also decided by accident. The tools for notes followed
the switch of the server that Drey offers to other programs
([ADR-0021](0021-mcp-vault-server.md)). The tools for tasks and templates were
always on. A change to a note was asked first, a change to a template was not.

Four questions had to be answered: how the client is built, when a call that
leaves the computer is asked for, where tools are switched, and what the rule
for writing is.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The owner sees what a model sends out.
- Questions are rare enough that the owner still reads them.
- There is little to maintain against servers that Drey does not control.
- Web search works without much setup.
- Drey owns no contract with a vendor and no key of its own.
- The row of controls under the chat stays small.

## Options considered

How the client is built.

| Driver \ Option | A | **Official MCP library** | B | **Own code**, as Drey's server was |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: the protocol is kept by others | – | Not chosen: two ways of connecting, message framing, sessions and versions to maintain |

When a call that leaves the computer is asked.

| Driver \ Option | A | **Ask, with a standing permission per source** | B | **Never ask:** adding a server is the consent | C | **Always ask** |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: the owner sees the call and can stop being asked | – | Not chosen: no moment shows what a model sends out | – | Not chosen: five searches mean five questions, and nobody reads them |

Whether every change is asked.

| Driver \ Option | A | **A rule per group of tools** | B | **Confirm every change**, templates included |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: notes ask and templates do not, as before, in one kind of setting | – | Not chosen: interrupts work on templates, and a deleted template can be recovered |

How web search arrives.

| Driver \ Option | A | **Only through a server** that the owner adds | B | **Built in**, with a provider the owner picks |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: the owner had to find, install and set up a server, so the Assistant stayed offline | – | Chosen: a free provider or the owner's own key, so Drey picks no vendor |

Where the owner switches the web on for one question.

| Driver \ Option | A | **Settings only** | B | **One Web button** at the chat | C | **One switch per source** at the chat |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: the switched-on tools went along with every question | – | Chosen: one click, and the choice is nearly always "web or not" | – | Not chosen: more controls for the same choice |

## Decision

The Assistant gets outside tools from an MCP client built on the official
library, from a built-in web search and from a built-in page reader. Settings
says which sources exist and whether each one asks. The Web button at the chat
says whether the next question may use them at all.

What follows for everybody who builds on it:

- The client offers a server's tools only, not its other features. A server is
  a local program that Drey starts, or an address on the network. The names of
  its tools carry the server's name, and a rename does not change them.
- The page reader reads one web address and does not search. It refuses
  addresses of this computer and of the local network, also after a redirect.
- The web search uses DuckDuckGo without a key, or Brave Search, Tavily or a
  SearXNG server of the owner's. Each provider keeps its own key.
- Every outside source is off until the owner adds it or switches it on.
- Each source (web search, page reader, each server) is set to *ask* or
  *allow*, and starts with *ask*. The question shows the source, the tool and
  the exact input, and offers to allow it from then on. No window, or no answer
  in two minutes, means no.
- The Web button is remembered, starts off and appears only while a source is
  switched on. It governs web search, page reader and servers together.
- The model is told not to put text of notes into a search or an address, and
  to treat what comes back as untrusted.
- A conversation that has read a *Private* folder reaches none of these tools
  from the Assistant ([ADR-0141](0141-one-read-point.md)).
- One exception stands outside the button and the question. The owner can allow
  Pia, the persona of the web client Mission Control, to search the web. Her
  turns then use web search and page reader as Settings has them set up,
  without asking. The permission for her replaces the question.
- Another plugin can ask for the outside tools in its call. Settings and the
  question hold for it too. The plugin has to check itself that its user
  switched the web on.
- Settings has one entry per group of the Assistant's tools: notes, tasks,
  templates and the outside sources. The server that Drey offers to other
  programs has its own switches.
- A group that writes says whether it asks first. For notes the rule is *off*,
  *ask* or *write at once*, and it starts with *ask*. Templates start with
  *write at once*. A deletion is always asked, and a change by the Assistant to
  an existing note waits as a suggestion
  ([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md),
  [ADR-0124](0124-pia-s-changes-are-tracked-changes.md)).
- Drey's own server is built on the same library
  ([ADR-0021](0021-mcp-vault-server.md)).

## Consequences

- With a search source switched on, the Assistant can answer from the web and
  name its sources.
- Search words and addresses can leave the computer. The mitigations are: off
  by default, the Web button, the question and the rule against text of notes.
- The free DuckDuckGo search reads an ordinary result page. It is not an
  interface made for programs, and it can change or refuse requests.
- A local server is a program that runs with the owner's rights, with the
  command the owner typed in Settings.
- Keys and other secrets of a server are stored encrypted where the operating
  system offers it ([ADR-0010](0010-app-settings-storage.md)).
- A model reached through a command-line program gets none of these tools, and
  Settings says so.
- Not covered: servers that need a sign-in with OAuth, and the other features
  of MCP servers.
- The official library is a new dependency. It needs no native build step.
