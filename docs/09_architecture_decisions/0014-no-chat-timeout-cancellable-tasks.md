# 0014. A request to a model has no time limit, and the owner can stop it

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-07 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey asks a language model to generate text, often a model on the owner's own
computer. Each such request was cancelled after 120 seconds. On real hardware
this was wrong: a local model on a consumer graphics card often needs longer
for a prompt the size of a document. The request was cut off while the model
was still writing, the work was lost, and the owner was told it had failed.

A higher limit only moves the problem. A limit short enough to detect a hung
server also kills real work. A limit long enough never to kill real work does
not detect a hang, because nobody waits ten minutes to learn that something
is stuck.

Whether a long wait is worth it depends on what the owner asked for and how
urgently they need it. Only the owner knows that.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Real work of a slow model is never thrown away.
- A hung server is noticed.
- The owner decides how long to wait.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Short limit:** cancel after 120 seconds, as before | B | **Long limit:** cancel only after a very long time | C | **No limit:** the owner stops the request and sees how long it runs |
|---|:-:|---|:-:|---|:-:|---|
| Keeps real work | 1 | Kills answers that were still coming | **★ 5** | Long enough for slow models | **★ 5** | Nothing is cut off |
| Notices a hang | **★ 5** | Ends after two minutes | 1 | Useless, nobody waits that long | 3 | Visible on the clock, the owner ends it |
| Owner decides | 1 | The app decides | 1 | The app decides | **★ 5** | Stop at any time |
| **Total** | 7 | | 7 | | **★ 13** | |

## Decision

A request that generates text has no time limit, and the owner can stop it.

*Keeps real work* and *Owner decides* counted. A limit answers a question the
app cannot answer. A short limit notices a hang better, but it destroys real
work without showing why.

What follows for everybody who builds on it:

- No provider puts a time limit on a request for text. This also holds for the
  chat in Mission Control, Drey's web client. A run of a Crew agent, which
  works on a ticket on its own, is something else: it has a longest working
  time and is ended after a long silence.
- A short check whether a server answers at all, such as reading its list of
  models, keeps a short time limit. Failing fast is its purpose.
- A request the owner waits for can be stopped from the moment it is sent,
  not only once a first answer is there.
- A stop is a decision of the owner. Drey does not show it as an error.
- While an answer is being made, the conversation shows how long it has run.
  The finished answer keeps its duration, also after a restart.

## Consequences

- A hung server hangs until the owner stops the request. This is accepted:
  it is visible and one click ends it.
- The clock is what replaces the limit. Without it the owner could not tell
  whether something still happens.
- Stopping ends Drey's request. It does not make sure that a server stops
  computing: the OpenAI-compatible interface has no standard way to ask for
  that.
