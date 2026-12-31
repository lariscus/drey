# 0227. Pia answers by herself once all he ordered with one message is back

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-31 |
| **Decided by** | Owner: one answer over all the agents he sent out, as from a coordinator. The rule against a chain, and what holds in special cases, was worked out on that |
| **Supersedes** | none. Of [ADR-0214](0214-pia-speaks-by-herself-only-of-what-a-plugin-lists.md) two sentences no longer hold for what he ordered: that no model runs without a message of his (3), and that she cannot sum up by herself. All else there stands |
| **Superseded by** | none |

## Context

He asks something, and Pia sends out three agents. Each comes back minutes later with a line in the chat, and no model reads what they found until he writes again. He wants what a coordinator gives him: one answer to his question, from all three.

For that a model has to run without a message of his. That costs money, it can come at a bad moment, and what it starts could call it again without end.

## Decision drivers

**Must**

- It happens only for what he ordered in that chat.
- It can never set off itself.
- What is *Private* reaches only a model that may have it ([ADR-0141](0141-one-read-point.md)).

**Weighed**, most important first

- He gets the answer he asked for, from the whole reports.
- He need not come back to each chat to get it, for he works with several at once.
- Nothing is lost, and nothing is answered twice.
- It costs what he expects.
- Little for a plugin to build.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **An answer for each** agent that is back | B | **A button** under the last line that asks for the answer | C | **One answer** when all of one message are back |
|---|:-:|---|:-:|---|:-:|---|
| The answer he asked for | 2 | The first ones know nothing of the rest | **★ 5** | Complete | **★ 5** | Complete |
| No coming back | **★ 5** | They are there when he looks | 1 | Nothing happens until he presses in each chat | **★ 5** | It is there when he looks |
| Nothing lost or twice | 3 | Every answer repeats part of the one before | **★ 5** | He presses once | 4 | Drey has to keep what is open over a restart |
| Costs what he expects | 2 | As many calls as agents | **★ 5** | One, by his hand | 4 | One for each message with which he ordered something |
| Little to build | 4 | One function | **★ 5** | One function | 4 | One function |
| **Total** | 16 | | 21 | | **★ 22** | |

B is close, cheaper and simpler. It leaves him with the work this is to take from him.

**Ruled out:** a number of answers after which she stops. Any number is wrong for somebody, and the rule below needs none.

## Decision

Option C.

1. **An order is what his own hand set to work**: a call of an ability in the answer to a message he wrote or a button he pressed, or his click on a card, where the plugin names the things that will bring something (`AbilityAnswer.reports`). All that belongs to one message is one order. A card he presses later, after that answer, is an order of its own.
2. **She answers when each thing of the order has an outcome**: it is done, failed, was stopped or waits for him. The plugin says so and hands over the whole report (`AbilityThings.outcome`, SDK 1.284). *Still at work* and *I do not know* are the same answer, and she waits.
3. **What she starts in such an answer is no order.** Its line comes into the chat when it is back ([ADR-0214](0214-pia-speaks-by-herself-only-of-what-a-plugin-lists.md)), and no model runs for it. So one message of his leads to one answer of this kind at most, and no chain can begin.
4. **It is an ordinary turn of that chat**, with its profile and model, that no message of his stands before. She can look things up and ask agents. She changes no note, has no web, and what needs a card anywhere needs it here. A turn for a message from a page outside Drey reaches what that message did ([ADR-0215](0215-a-page-outside-drey-shows-the-same-chats-with-pia.md)).
5. **The reports stand in the turn like the results of tools.** They are judged, marked and cut like those, and again whenever the chat is sent. All together may take a quarter of the model's window. One the model may not read is left out, and she says that it is there. If it may read none, no model runs.
6. **It waits while he writes there or she answers**, by the rule of [ADR-0214](0214-pia-speaks-by-herself-only-of-what-a-plugin-lists.md). The orders of a chat are answered one after the other.
7. **An order is kept in a file until the answer stands in the chat, and the answer names it** (`back` in the comment of the turn). So it is answered after a restart, and not again if Drey ended between the two. If Drey ends in the middle of the answer, nothing of it was written, and it begins anew.
8. **It is over without an answer** when he stops it, when he takes the message out of the chat, or when the chat is gone. If the model fails, the turn stands there with the reports and the reason, and *Continue* goes on from it. She does not try again by herself.
9. **Every window and every page shows that it runs**, with a Stop, and the chat counts as unread afterwards.
10. ***Speaks by herself* does not turn it off**, for he ordered it. With language models or Pia off nothing runs; it comes once they are on again.

## Consequences

- He finds one answer to his question, and can go on from there.
- Each message with which he sends out agents costs one more answer.
- One agent that hangs holds back the answer over the others. Their lines stand in the chat, and he can ask at any time.
- What she starts in her own answer he has to ask about himself.
- A plugin without `outcome` gives her nothing to read. Its things count as back and are not waited for.
- What ran for her in an answer that Drey's end cut off may run a second time after the start: a question to an agent, never something that needs a card.
