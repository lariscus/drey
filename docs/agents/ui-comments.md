# UI: comments and changes beside the text

Read [`ui.md`](ui.md) first. Components `src/app/comments/`, `libs/markdown-surface/src/review-*.ts`.

- **Where:** cards in a 288 px lane beside the worked column only, when it leaves the text 560 px (`pager-fit.ts`, `laneFits`); no column is widened for it. Otherwise the cards stand in the text under their paragraph (or list item, heading, table); detached ones at the top. Other columns show marks only.
- **One card open** (the active one or the composer), the others are one-line rows (icon, kind, author, tease; a change shows old struck and new); *Expand all cards* is a session switch. The open card stands exactly at its line, rows move around it; a hairline joins a displaced card. The card under the pointer keeps its place while text is re-marked.
- **Hover** marks a card's places (not in the in-text layout, which would move the lines); nothing follows the caret; no toolbar per change.
- **A change card:** reason, *N places*, Accept / Reject / Reply. A changed or missing place detaches the whole change: one sentence, Accept off (whole or not at all, *Accept all* too). Comment: Reply, Resolve, `⋯` Delete. *Reply* only writes; the send button in the note bar sends all unsent.
- **Review menu** (beside the mode button when the note has a thread): *Simple markup* (default: text as if every change accepted, the new passage atomic), *All markup*, *Hidden*; *Show resolved*, *Expand all cards*, *Accept all*, *Reject all*. Kept per machine. Source shows the file as is; search and copy take the file's text. A warning icon marks an unreadable sidecar or failed write.
- **A diagram change** replaces the diagram tab's content until *Keep* or *Restore*, with a *Before* toggle and coloured changed parts.
- **A plugin's document** (`documents/`, ADR-0163): the same cards through `CARD_COMMENTS`; without a provider that is `CommentsService`. One lane per page, every card in full beside it, rows in the text below 848 px. A place that draws text implements `CommentPlace`: it marks and says where each passage stands. Without the option `comments` nothing may look different.
