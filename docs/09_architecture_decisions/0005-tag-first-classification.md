# 0005. The owner's tag assigns the topic, and a model is asked only for entries without one

| **Status** | Superseded |
|---|---|
| **Date** | 2026-09-07 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | [ADR-0017](0017-tags-as-labels-and-section-index.md) |

## Context

Every thought the owner wrote down had to end up with a topic, and be marked as
a task or a plain note. The topic could come from a tag, a word such as
`#sailing` that the owner types into the text, or from a language model.

The model was a small one on the owner's computer. It shared the graphics card
with other work. The specification had fixed the answer from the start.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Writing a thought down does not wait for a model.
- The basic flow works with no model loaded.
- A wrong topic is not only noticed afterwards.
- There is one path for every entry.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **A model for every entry:** the model returns topic, kind, due date and priority | B | **Tag first:** a known tag decides, the model only handles entries without one, later |
|---|:-:|---|:-:|---|
| No waiting | 1 | Every entry waits for the model | **★ 5** | A tag needs no model call |
| Works without a model | 1 | The model is required | **★ 5** | Capture, tags and search work |
| Errors are noticed | 1 | A wrong topic shows only later | **★ 5** | The owner names the topic |
| One path | **★ 5** | Everything goes the same way | 2 | Tags, and a second path for the rest |
| **Total** | 8 | | **★ 17** | |

## Decision

A known tag that the owner types assigns the topic, with no model involved
(option B). The model suggests a tag only for entries without one, and it tells
tasks from notes. Both happen in the background.

The common case was tiny, instant and worked offline. A model was touched only
for the exception, and never while the owner was writing.

What followed for everybody who built on it:

- The known tags of the vault were the one list behind the completion while
  typing and behind the choices offered to the model.
- The first tag of a note was its main topic.

## Consequences

- The app was fully usable with no model loaded.
- Completion depended on the documents that described the topics
  ([ADR-0006](0006-master-document-tag-mechanism.md)). A new topic had to be
  typed freely and then created on purpose.
- The typical mistake changed from a wrong guess of the model to a tag that did
  not exist yet. The owner had to confirm such a tag. No structure appeared on
  its own.
- The list of known tags was read when a vault was opened and after a save that
  changed tags. A change made outside Drey was not seen until then.
