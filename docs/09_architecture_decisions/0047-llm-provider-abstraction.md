# 0047. Every model connection implements one interface, and a router picks it for each call

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-12 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey had exactly one way to reach a language model: a single client class for
LM Studio, a program that runs a model on the owner's computer. It had no
interface, and the parts of Drey that asked a model used the class directly.
It spoke only the OpenAI dialect (the request format of the OpenAI interface),
never streamed (delivered an answer piece by piece) and ran the tool loop
itself. A tool loop lets the model ask Drey to run a function, such as a
search, and continue with the result.

Several more connections were to be added: OpenRouter (a hosted service that
speaks the same dialect), the Anthropic API and Z.ai GLM (which speak the
Anthropic dialect), the command-line programs Claude Code and GitHub Copilot
CLI, and an unofficial route through the web version of Copilot. Chats stored
as notes and an MCP client for outside tools were also waiting on it.

Until then Drey's rule was "local only": nothing goes to a cloud service. The
interface had to be decided before the first new connection, because adding it
later would change the plugin interface twice. That interface was frozen
([ADR-0044](0044-runtime-plugin-system.md)).

## Decision drivers

**Weighed.** No order of importance was recorded.

- Features are written once, whatever model answers.
- The code that exists for cancelling and for errors keeps working.
- The plugin interface changes once.
- The part that is easy to get wrong can be tested.

## Options considered

No other way to reach several models was recorded. For two details an
alternative was recorded.

How an answer is streamed.

| Driver \ Option | A | **Callback:** the caller passes a function that receives each piece | B | **Async iterator:** the caller reads the pieces in a loop |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: fits the other options of a call, and a call stays one result | – | Not chosen: the receiver never needs to slow the sender down |

Where pictures travel.

| Driver \ Option | A | **Beside the messages:** an option of the call | B | **Inside the messages:** parts of the content |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: the message form stays as it is on both sides of the plugin interface | – | Not chosen: changes that form |

## Decision

Drey's core owns one narrow interface for a model call, every connection
implements it, and a router picks the connection from Settings for each call.
So a change in Settings applies to the next call without a restart.

What follows for everybody who builds on it:

- A call takes messages and returns the text, and where the connection has
  them, a session to continue and the token counts. Streaming is a callback. A
  connection that cannot stream passes the whole text to it once.
- A connection states what it cannot do (tools, streaming, sessions, a list of
  models, pictures). Callers ask for less instead of the interface growing
  switches per connection.
- The message form is OpenAI's. Pure functions translate it and the tool
  descriptions into the other dialects. The interface was proven on the two
  HTTP dialects before a command-line program was added.
- A cancel is not an error code. A cancelled call ends like an aborted network
  request, and a command-line program is ended with the processes it started.
  There is no time limit on an answer
  ([ADR-0014](0014-no-chat-timeout-cancellable-tasks.md)). Other failures are
  one of a small set of error codes.
- Connections are presets in the settings. The default is LM Studio. Hosted
  services and command-line programs are used only when the owner selects them.
  A selected connection that is not built is refused with a message and never
  replaced by another. The list of this decision also names GitHub Copilot
  CLI, which is not built.
- Claude Code is started without its own tools, tool servers and settings, and
  in an empty folder, so it answers from the prompt alone
  ([ADR-0141](0141-one-read-point.md)). Drey's tool loop does not run for it.
- The plugin interface was changed in one place despite the freeze: a chat call
  in a plugin's main part returns a result object instead of a string, and can
  take the streaming callback. The window side of a plugin still gets a string,
  and receives the pieces as events.

## Consequences

- A new connection does not change the features that ask a model.
- Hosted services are a documented exception to "local only". "Local by
  default" describes the default connection only. Whether a model may read a
  folder marked *Private* is the owner's switch on its connection
  ([ADR-0138](0138-private-is-a-connection-flag.md)).
- An API key belongs to the provider and the address it was entered for, and is
  sent only there. A changed address has no key until the owner enters one, and
  the former address finds its key again. A request never follows a redirect to
  another address. Keys are stored encrypted where the operating system offers
  it ([ADR-0010](0010-app-settings-storage.md)).
- The Assistant's tools reach the models behind the two HTTP dialects. With
  Claude Code the owner gets answers without them.
- There is one active connection for Drey and its plugins. A single call can
  name another model on it, not another connection.
- This interface covers the calls of Drey's app and its plugins. Pia's turn
  also runs in Drey's main process and uses the same connection settings, but
  Crew's own code makes the call, or a command-line program does
  (Crew's decision 0128). The coding agents of Crew
  run in processes of their own.
