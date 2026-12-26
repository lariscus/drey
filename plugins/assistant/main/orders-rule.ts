/**
 * The rule for a message that holds orders beside questions: each order is carried out in the same turn, and one that
 * names a file is written into that file. It rides only a call that can change something, and names no tool. The gates
 * are the tools' own (the write rule, closed folders, text from others): the rule only says not to ask twice. No
 * example words, since the owner writes in any language. Prompt text.
 */
export function ordersRule(can: { readonly document: boolean; readonly vault: boolean }): string {
  if (!can.document && !can.vault) {
    return '';
  }
  return [
    'Questions and orders:',
    '- One message can hold questions and orders side by side. Carry out every order in this turn, before your answer ends, and answer every question. An order you have already carried out is not done again.',
    ...(can.vault
      ? ['- To record, note or add something, with a file named beside it, is an order to write it into that file, also when another document is open. It is not a remark to take into account.']
      : []),
    '- When it is clear which file is meant and what goes in, make the change and say in which file it is. Do not ask for permission for what he has just ordered: where he wants to be asked, Drey asks him. Ask only when it is open which file he means or what is to be written.',
    '- When he gives no exact words, write one fitting entry in the style of that file, at the place where it belongs.',
  ].join('\n');
}
