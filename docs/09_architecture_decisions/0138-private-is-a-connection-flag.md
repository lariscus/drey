# 0138. Whether a model may read Private folders is a switch the owner sets on the connection

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-17 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner can mark a folder *Private*
([ADR-0130](0130-the-gate-of-pias-access.md)). At first such a folder was open to
"a model on this computer" and closed to every other. Drey could only guess what
runs on this computer, from the kind of server and its address. Later a model
whose id ends in `:cloud` or `-cloud` was counted as not local.

The guess was wrong both ways. A program on this computer can forward to a hosted
service. And a hosted service the owner trusts, for example one of his company
with a contract that keeps nothing, could never read the folder.

A connection is one configured way to a model: provider, address and key. The
owner's rule is that private content may go to what he has attached as private,
and only there.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The owner decides what is trusted. Drey does not guess.
- Few places where the rule can be wrong.
- It covers every way a model is chosen.
- How finely trust can be set.

## Options considered

The scores were added later from the recorded arguments. 5 meets the driver
fully, 1 hardly.

| Driver \ Option | A | **Address rule with exceptions:** keep the guess and add a list of trusted hosts or providers | B | **Switch on the connection:** *May read private folders*, checked by one function | C | **Switch on each model:** one per model record in the settings |
|---|:-:|---|:-:|---|:-:|---|
| Owner decides, no guess | 1 | Still a guess about where a model runs | **★ 5** | The owner sets it | **★ 5** | The owner sets it |
| Few places to be wrong | 1 | Every exception is a new one | **★ 5** | One function everywhere | – | not recorded |
| Covers every choice of model | – | not recorded | **★ 5** | The connection carries it | 2 | The Assistant's connection is no model record |
| How fine | – | not recorded | 3 | All models of a connection | **★ 5** | Each model by itself |
| **Total** | 2 | | **★ 18** | | 12 | |

The totals of A and C leave out what was not recorded. It does not turn the order
round.

## Decision

Whether a model may read *Private* folders is a switch the owner sets on the
connection, not something Drey derives from where the model runs.

It takes the guess out, and it also works for a model picked for a single turn.
A switch per model is finer, but it would have to be set before a picked model
could be used at all.

- One function answers the question for every way to a model: the switch is on,
  and the model id does not end in `:cloud` or `-cloud`. Such a model is hosted,
  even behind a server on this computer. If Pia reaches her model through the
  Assistant's connection, the switch of that connection counts.
- A model picked for one turn inherits the switch of its connection.
- The switch is bound to what the owner trusted. A change of the provider, the
  address or the key turns it off, unless the same change sets it.
- Pia can run her turn through a command-line agent program such as Claude Code.
  Such a turn has a switch of its own, for exactly one combination of model,
  account and program. It is off by default, and it is cleared when her model or
  the way she reaches it changes. If the turn runs on another combination, it
  reads nothing private. The switch of the Assistant's connection does not count
  for such a turn.
- Agents of Crew and programs connected to Drey's MCP server, the way other AI
  programs use Drey's note tools, are not trusted. A switch for the accounts of
  Crew is planned and not built yet.
- A connection stored before the switch existed got it on if it was a local kind
  of server at an address of this computer, and off otherwise.

Being on this computer still says what a call costs. It no longer opens anything.
The local provider stays the default
([ADR-0047](0047-llm-provider-abstraction.md)).

## Consequences

- Drey no longer claims to know where a model runs.
- A connection to this computer reads *Private* folders only while its switch
  is on. A program that forwards to a hosted service is covered by the owner's
  word, not by a guess.
- A trusted hosted connection receives private content. What such a turn read
  is then kept from connections that are not trusted
  ([ADR-0141](0141-one-read-point.md)).
- A model on a new computer or a new connection reads nothing private until the
  owner switches it on.
