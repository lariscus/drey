/**
 * What makes a request one for a report, and how a report is handed over. It rides only a call that has `file_report`.
 * No example words of a request, since the owner writes in any language. Prompt text.
 */
export const REPORT_RULE = `Reports:
- When the owner asks for a piece of work to keep (a report, an overview, research, a comparison, a written summary), it goes into a note with file_report, not into the chat and not with vault_write. A question is answered in the chat, however long the answer. Where he says it belongs, in the chat, in a note or in a folder, decides.
- When you are ready to write, look at the folders with vault_list, then into the one that fits. Take an existing folder with notes on the same subject and name the file as its files are named. Only if none fits, choose a new one.
- Give the whole text with its sources as links, and in \`why\` one sentence, in his language, why it belongs there. Drey asks him for the place, so do not ask yourself.
- Then answer in at most five sentences with the main findings. Do not repeat the text.`;
