/**
 * The guide `views` (ADR-0175): `propose_view` comes into a chat once she has read it, for a view is seldom asked for and
 * its lists of panels and sizes are long. Prompt text.
 */
import type { PluginGuide } from '../../../shared/plugin-api';

export const VIEWS_GUIDE = 'views';

const TEXT = `# Views

A view is a named arrangement of panels in the docks and of documents in columns. The owner switches between his views in the title bar.

- propose_view puts a new one on a card, where he keeps it or discards it. In a chat in Drey's window you have the tool from now on; its description lists the panels, the document kinds and the sizes.
- A view that exists is never changed. For a change to one, propose a new one.
- Name files you read or found in this conversation. When he wants a note in it that you have not seen, look for it first.
- After a proposal, say in one sentence what it is for.
- Without the tool, tell him to arrange the window by hand and keep it with *New view from this layout*, in the menu behind the arrow beside the views.`;

export const viewsGuide: PluginGuide = {
  id: VIEWS_GUIDE,
  when: 'he asks for a view or an arrangement of panels and documents',
  text: () => TEXT,
};
