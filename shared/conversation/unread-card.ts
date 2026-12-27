/**
 * The quiet line in a long chat above the first message its model still reads (`conversation.turn.unread_above`): a
 * card of one line, the same in every conversation that knows where its model stops.
 */
export const unreadCard = (title: string): { readonly id: string; readonly kind: 'card'; readonly text: ''; readonly line: true; readonly icon: 'eye-off'; readonly title: string } => ({
  id: 'unread-above',
  kind: 'card',
  text: '',
  line: true,
  icon: 'eye-off',
  title,
});
