# MCP server

The MCP server has one responsibility: it lets other programs on the same computer use the vault through the Model Context Protocol (MCP), a standard way for AI programs to call tools. It is a block of its own because it is an entry into Drey from outside, with its own transport, its own risks and its own switch. The tools themselves are not here: without that split, the protocol and the vault operations would be mixed.

This page opens the block *MCP server* of [Drey](../../README.md#5-building-block-view).

## Context and scope

### Responsibility

**It is responsible for**

- the protocol: listing tools and running a call;
- two ways to connect: HTTP on this computer, and a small program for clients that only start processes;
- treating each caller as a reader that is not trusted;
- holding the tools that plugins add for these callers;
- starting and stopping with the settings.

**It is not responsible for**

- what the vault tools do (the [vault toolset](../vault-toolset/README.md));
- who may read a folder (the [read point](../read-point/README.md));
- drawing the confirmation question (the Shell);
- MCP servers that Drey uses as a client, which belong to the model side.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| HTTP endpoint `POST /mcp` on the loopback address | Other programs | List and call tools. |
| Stdio bridge, a script the client starts | Programs that speak MCP over standard input and output | The same, through the endpoint. |
| `PluginMcpTools`, the registry for plugin tools | Plugin host | Add or remove tools of a plugin. |

**Uses**

| Neighbour | What for |
|---|---|
| [Vault toolset](../vault-toolset/README.md) | Run every vault call. |
| [Read point](../read-point/README.md) | Build the rights of an untrusted caller for each call. |
| Plugin host | Receive the tool groups of plugins that are marked for MCP. |
| Shell | Ask the owner before a change. |
| Settings | Switches, port, the keys and the choice to write without asking. |

## Building block view

![The MCP server: stdio bridge and HTTP endpoint lead to a protocol server, which uses plugin tools and a write confirmation](parts.svg)

*A request enters at the top, is answered by the middle row, and may stop at a question to the owner.*

### `McpHttpTransport`: the HTTP endpoint

`McpHttpTransport` listens only on the loopback address, so only programs on this computer reach it. It refuses a request whose Host header is not this endpoint, or that comes from a web page of another origin (`isLocalHost`, `isLocalOrigin`). Each request gets a new protocol server and keeps no session.

The owner can ask for a key. Each program has its own, under a name the owner gave it. Then every request without one of these keys, whatever its path or method, gets a bare 401 before anything else about it is looked at. A key is sent as `Authorization: Bearer` and compared with every entry in constant time (`keySent`), so the time does not tell which one matched. The list is read anew for every request. Removing or replacing a key ends the connections that used it and no others. An entry whose key cannot be read lets nobody in; with an empty list nobody gets in.

### `McpCaller`: who is calling

The name of the key goes with the call (`runAsCaller`), so a question to the owner and a comment, in a note or on a [plugin's document](../../capabilities/comments.md#documents-that-are-no-notes), name the program. It never comes from what the program says about itself. A program that sends no key has no name. With the name go the folder and the Git branch the program says it works in (`placeSaid`), and a plugin's tool gets all three (`McpToolCaller`). The place is a claim of the caller: it is shown, and nothing is allowed or refused by it. If its key is removed while a question is open, a yes no longer counts (`askForCaller`). `noteMcpKeyUse` keeps the day a key was last used, with one write of the settings per key and day at most.

### `stdio-bridge.ts`: the way for clients that start a process

The stdio bridge is a small script that a client starts itself. It passes each line of input to the HTTP endpoint and returns the answer. It decides nothing about content. It takes the key from its environment (`DREY_MCP_KEY`), where the client's configuration puts it, never from the command line. With each message it sends the folder it was started in and the branch checked out there. It needs a running Drey with the endpoint switched on, and `node` on the client's side. If Drey cannot be reached, it answers a request with an error. A message that expects no answer gets none.

### `createVaultMcpServer`: the protocol

`createVaultMcpServer` creates the protocol server for one request. It builds the list of tools and routes each call. It offers only tools, no resources or prompts. It takes the rights of the caller anew for every call, so a change of a mark takes effect at once. A call to a plugin tool goes to the plugin, everything else to the vault toolset.

### `PluginMcpTools`: tools of plugins

`PluginMcpTools` keeps the tools of each tool group that a plugin registered with the mark `mcp`. A second group under a taken name does not get here: `ConversationTools` refuses and logs it. If two groups offer a tool of the same name, the first one keeps it. A failure of a tool becomes an error answer. The names of the vault tools belong to the core: a plugin tool with such a name is neither listed nor called, and the log says so once. When a plugin fails at its start or is switched off, its tools leave the server. Today Crew adds its fleet tools here, and the core itself `guide_read` (`guideMcpTools`), which reads the [guides](../plugins/assistant/capabilities/tools.md#guides). No prompt of Drey's reaches these programs, so the list of the guides stands in the description of that tool. The server does not ask the owner for these tools and does not give them the read point's rights. The tools of an [ability](../plugins/assistant/capabilities/tools.md#abilities) with the mark `mcp` come this way too. The core holds them to their rule: a deletion, and a tool whose plugin wants it, is asked, and an answer that holds something closed is kept back.

### `McpWriteBridge` and `ToolApprovalBridge`: asking the owner

`McpWriteBridge` asks the owner before a change, with the text before and after and the name of the program's key. If no window is open, or a program gets no answer within two minutes from the moment its question is shown, the change is not made, and the program is told why. A question of the Assistant waits until it is answered or stopped. *Declined* is said only after a no (`OwnerQuestions`). A deletion and a move that needs an answer go through `ToolApprovalBridge`, which shows the tool and its arguments; the [model connection](../model-connection/README.md) uses the same bridge for its external tools. The setting "write without asking" skips the question for changes until a program has read [text from others](../../capabilities/text-from-others.md) through Drey (`ForeignReads`, for all programs until Drey ends), but not for deletions, nor for a move whose target cannot be told.

### `syncMcpHttpTransport`: on or off

`syncMcpHttpTransport` decides whether the endpoint runs: the MCP switch and the HTTP switch must both be on. Both are off at the start. It applies a change of the settings at once and stops the endpoint when Drey quits. The settings page (`SettingsMcp`) shows the configuration that the owner copies into the client.

## Runtime view

A change by another program passes three blocks and may end in four ways.

```mermaid
sequenceDiagram
    participant P as Other program
    participant H as McpHttpTransport
    participant S as Protocol server
    participant T as VaultTools
    participant C as McpWriteBridge
    participant O as Owner
    P->>H: vault_write
    H->>S: request from a local host
    S->>T: call, with untrusted rights
    T-->>S: refusal, if the path is closed
    T->>C: ask, unless writing without asking
    C->>O: before and after
    O-->>C: accept, decline or no answer
    C-->>T: decision
    T-->>P: result text
```

A closed path is refused before anyone is asked. No window and no answer count as a decline. After the owner has accepted, the toolset reads the file again and writes only if it is unchanged. A deletion reads the file again too, and asks anew if the text has changed. With "write without asking" there is no second read. A change goes into the open tab of the file, if there is one, and is saved.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Switches, port, write without asking | Settings | Missing values mean off. |
| Keys, each with its name and the day of its last use | Settings, the key encrypted by the operating system; readable in the configuration of its client | Never written in plain text by Drey: where a key cannot be encrypted, it is not made. A lost key refuses its program until the owner makes a new one. |
| Registered plugin tools | Memory | Gone at quit, plugins register again. |
| Open questions to the owner | Memory | Ended without an answer when the turn stops or the window goes, and for a program two minutes after it is shown. |

The server keeps no sessions and no log of calls.

### Rules

| Rule | Why | Held by |
|---|---|---|
| A caller reads no Private or Deny folder and no secret file. | [INV-SYS-05](../../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection) | `electron/mcp/server-access.spec.ts` |
| Only a local Host and a local or absent Origin are accepted. | A web page must not reach the vault. | `electron/mcp/vault-tools.spec.ts` (the check itself), `electron/mcp/http-transport.spec.ts` (the endpoint applies it to Origin) |
| While a key is asked for, a request without a key of the list is refused before a protocol server is made. | It keeps out programs that were not given a key. | `electron/mcp/http-transport.spec.ts` |
| Removing or replacing a key ends the access of its program alone. | Programs share no secret. | `electron/mcp/http-transport.spec.ts` |
| The server offers tools only. | Fewer ways in. | `electron/mcp/vault-tools.spec.ts` |

## Architecture decisions

**The server runs inside Drey's main process and calls the same toolset as the Assistant.** There is then no second write logic. The cost: a client needs a running Drey ([ADR-0021](../../../09_architecture_decisions/0021-mcp-vault-server.md)).

**The transport is loopback HTTP, and the stdio way is only a proxy to it.** One place holds the vault and the confirmation. The cost: a listening port on the computer, which any local program can call unless the owner asks for a key ([ADR-0021](../../../09_architecture_decisions/0021-mcp-vault-server.md)).

**A change is shown to the owner before it is written, unless the owner switched that off.** A remote program should not overwrite notes unseen. The cost: an unattended client waits and then fails ([ADR-0021](../../../09_architecture_decisions/0021-mcp-vault-server.md)).

**The protocol comes from the official SDK.** The cost: a dependency, in return for negotiation of protocol versions ([ADR-0063](../../../09_architecture_decisions/0063-mcp-client-and-assistant-tool-groups.md)).

**The guides are offered here too.** A program that writes notes should follow the owner's conventions as well. The cost: a caller learns the names of the running plugins, the prefixes of meetings, people and topics, and the further prefixes and most used tags of the folders it may read, with the descriptions of the prefixes ([ADR-0175](../../../09_architecture_decisions/0175-guides-a-model-reads-when-it-needs-them.md)).

**Callers are never trusted with Private folders.** Drey cannot know which model stands behind a program `⚠ inferred`. The cost: no program can work on Private notes through Drey ([ADR-0141](../../../09_architecture_decisions/0141-one-read-point.md)).

## Risks and technical debt

- No key is asked for at first. Then any program of any user on this computer that reaches the port can read open folders and ask to write.
- A key does not keep out a program that runs under the owner's account or as administrator: it can read a key in a client's configuration. A program that takes the port while Drey does not listen on it is sent the keys by the clients.
- Comment tools write to comment files, and hand comments to a plugin's document, without a question, also when changes are asked. Only after text from others are they asked.
- What a program reads outside Drey, for example on the web, is unknown here, so no change is asked for it. A tool that a plugin registered is not asked either.
- Plugin tools are not judged by the read point and not confirmed by the server ([chapter 11](../../README.md#11-risks-and-technical-debt), row 5).
- A port that is already in use is only written to the console. The owner sees no message.
