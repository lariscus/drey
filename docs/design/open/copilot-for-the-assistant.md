# GitHub Copilot as the Assistant's model

| | |
|---|---|
| **For** | the owner, and whoever builds it |
| **State** | a concept for the backlog; nothing of it is built, and nothing was tried against a real Copilot CLI |
| **Known about his work computer** | GitHub Copilot is there, and he may use its command line (his word, 2026-12-24) |
| **Decision it needs** | an ADR, see [What has to be decided](#what-has-to-be-decided) |

## What he wants

At work he asks in Drey and the result lies in his notes. He opens no Copilot chat and no Edge, and copies nothing
back and forth.

An example: he writes "Summarise these three meetings and put the result into the project folder". The Assistant reads
the notes, proposes the new note as a diff, he confirms, and the note is there. Copilot is only the model behind it.

Drey stays a knowledge vault that needs no AI. The connection serves the Assistant, which is a plugin he can switch
off, and it is off until he chooses it.

**Not part of it:** his mails, Teams chats and SharePoint files. GitHub Copilot does not know them. Reaching them would
need Microsoft's own interface for M365 Copilot and the approval of his company's IT.

## What exists

| Piece | State |
|---|---|
| Tools to search, read, write and move notes, with the access check and the confirmation | built, used by the Assistant with HTTP models |
| Drey as an MCP server | built, off by default; its HTTP endpoint checks no token |
| Model connection *GitHub Copilot CLI* | listed in the settings, greyed, no code behind it (`shared/config/providers.ts`) |
| Model connection *Claude Code (CLI, no tools)* | built, the nearest relative; it answers from the prompt alone and gets no tools |
| Crew's Copilot adapter | built from the documentation, never tried; it stays in Crew, and Drey must not depend on it |

## Two ways to build it

**A. Copilot works with Drey's tools (recommended, if the trial succeeds).** Drey starts Copilot for the
conversation and offers it the Assistant's tools through MCP. Copilot decides what to read next; every call still runs
in Drey, through the same access check and the same confirmation. This gives him the example above.

**B. Copilot only answers.** Drey puts the attached notes into the prompt, and the answer becomes a note with one
click. This is small and nearly certain to work, but Copilot cannot search, and he has to attach what it should know.

B is the fallback, and also the first half of A: starting the program, the login, the model, streaming, stopping.

## What the documentation says, and where it is silent

Read on 2026-12-24. The command reference was read only in part.

| Question | Answer |
|---|---|
| Ask without a window | yes: `-p`, with `--output-format json` for output line by line. The form of the lines is not described |
| Pictures | yes: `--attachment`, without a window only |
| Leave the model only certain tools | yes: `--available-tools`. How a tool of an MCP server is named there is not stated |
| Hand over Drey's MCP server for one session | uncertain. Over ACP it was reported as accepted but never connected (issue 3889, up to version 1.0.81-11). Users report that `--additional-mcp-config` works |
| Switch off its own instructions, hooks, plugins and other MCP servers | not found |
| List the models | only inside its own window, so the model's name is typed by hand |
| Whether the company's rules limit MCP servers in the command line | sources disagree |

Sources: [programmatic reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-programmatic-reference),
[ACP server](https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server),
[command reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference),
[issue 3889](https://github.com/github/copilot-cli/issues/3889).

## Rules it must keep

1. **Every note goes through Drey.** Copilot's own file, shell and web tools are off. If the trial shows that they
   cannot be switched off for certain, A is not built: Copilot could read past *Private* and *Deny*.
2. **Private stays private.** The connection may not read *Private* folders unless he allows it, as for every model.
3. **Nothing is written unasked.** The confirmation is Drey's, never Copilot's. A deletion always asks.
4. **Only this conversation reaches the tools.** The MCP address it gets carries a secret of its own and ends with the
   conversation. Today's open HTTP endpoint is not used for it.
5. **Login and models are Copilot's.** Drey stores no GitHub key.
6. **It says what leaves the computer.** Note text goes to GitHub. The settings say so where he switches it on.
   Whether his company allows it for these notes is for him to settle.

## Stages

| Stage | Size | What it brings |
|---|---|---|
| `copilot-trial` | S | a script for his work computer, with an invented vault: does Copilot reach Drey's tools, can its own be switched off, what does the output look like, do company rules stand in the way. It decides between A and B |
| `copilot-answers` | M | way B: connection, model, streaming, stopping, pictures, a clear message for a missing login |
| `copilot-uses-the-vault` | M to L | way A: the conversation's own MCP address, tools with access check and confirmation, the steps shown as with other models |

The trial comes first because everything uncertain can be answered there, and only there. It needs his yes: it is a real
model run and uses his company's Copilot allowance.

## What has to be decided

- **A second place that decides which tool comes next.** [ADR-0071](../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)
  wants one tool loop, Drey's. In way A Copilot runs the loop, and Drey keeps the tools, the check and the confirmation.
  That needs a new ADR, written after the trial. The same way could later give Claude Code its tools.
- **Where the connection lives** follows from whether Pia and the Assistant become a plugin of their own (open). The
  concept fits either answer.

## Until then

With *Settings > MCP* switched on, the Copilot command line or VS Code should be able to read and write the vault
directly, so nothing has to be copied. He then types in Copilot, not in Drey. This has not been tried with Copilot, and
the endpoint checks no token: any program on the computer can use it while it is on.
