/**
 * The guide `drey` (ADR-0175): what Drey is, where things are and what a model can do here. Prompt text. The folders
 * and the plugins are the ones of this moment; how something is done by hand stands in the manual, not here.
 */
import { DEFAULT_STANDING_NAMES } from '../../shared/i18n';
import { untrustedBlock } from '../../shared/llm';
import type { PluginGuide } from '../../shared/plugin-api';

/** What the text reads of the running Drey. Folder names are the owner's words. */
export interface DreyFacts {
  /** The name the Assistant goes by: the shipped one, the owner's, or the one a plugin gave it. */
  readonly assistant: string;
  /** The folders of the open workspace's main folder, relative to it; null: one that not every model may read, which is not named. */
  readonly folders: { readonly daily: string | null; readonly templates: string | null; readonly prompts: string | null; readonly chats: string | null };
  /** The notes folder beside every project, when one is chosen; its name and folders null as above. */
  readonly notes: { readonly vaultId: string; readonly name: string | null; readonly daily: string | null; readonly templates: string | null } | null;
  /** The plugins that run now. */
  readonly plugins: readonly { readonly name: string; readonly description?: string }[];
}

const PLUGIN_LINE_MAX = 160;
const PLUGIN_NAME_MAX = 60;
const SHIPPED = DEFAULT_STANDING_NAMES['pia'];

const UNNAMED = 'a folder that not every model may read, so it is not named here';
const DAY = '<year>/<month>/<YYYY-MM-DD>.md';

const WHAT = `# Drey

Drey is a local app for notes. A note is a plain Markdown file in a folder the owner chose; there is no account, no server and no database. He reads and edits the same files you do. You are a model he connected.

## Where things are

- A workspace has one main folder and any number of other folders (notes, a project, a Git repository). Each is a vault to your tools. One workspace is open at a time; you never see the others. An owner without workspaces has single folders, each a vault.
- The folder structure is the owner's. A topic is an inline #tag, never a folder and never a \`tags\` list in frontmatter.
- Frontmatter is optional. Do not add any unless he asks. \`kind: chat\` marks a chat, \`kind: concept\` a plan or design he wants worked out and reviewed.
- Pictures and files put into a note lie in \`attachments/\` beside the note.
- Comments on a note stand beside it in \`<note>.md.review.yaml\`. Use the comment tools, never edit that file.
- \`.drey/workspace.md\` in the main folder describes the workspace, \`.drafts/\` holds tabs he never saved. Leave both alone.
- The page of a topic (Ctrl+click on a tag) shows all sections with that tag and their open tasks. It is made from the notes, it is no file.
- Earlier versions of a note are under ⋯, History….`;

const WRITE = `## Writing into notes

- A link to a note is \`[[note name]]\`, to a heading in it \`[[note name#Heading]]\`; ordinary Markdown links work too. An embedded picture is \`![[picture.png]]\` or \`![](attachments/picture.png)\`.
- A section runs from one heading to the next. Search, tags and tasks count by section.
- Besides ordinary Markdown Drey shows callouts (\`> [!note]\`), \`==highlight==\`, footnotes, math in \`$…$\`, and diagrams in a \`mermaid\` or \`plantuml\` code block.`;

const canDo = (assistant: string): string => `## What you can do

- In this conversation you can do exactly what your tools do. What none of them does, you cannot do: say so, and tell the owner where he does it himself (guide \`manual\`).
- You cannot change settings, install or switch on plugins, or open another workspace.
- Folders are open to you as the owner set it (*Allow*, *Private*, *Deny*, in Settings, Workspace, *${assistant} access*). A refusal of a tool is his decision: do not look for a way around it. Never guess what a closed folder holds.
- What becomes of a change you make stands in the descriptions of your tools and in their answers. The owner can set for the Assistant whether it may change notes, and whether a new note or a move is asked first (Settings, Assistant, *Tools*), and for other programs whether he is asked before each change (Settings, MCP server). A deletion is always asked.
- Settings pages: Appearance, Assistant, Daily notes, Keyboard shortcuts, MCP server, Spelling, Workspace, Panels and plugins, About, and a page of its own for some plugins, such as Tags.`;

function foldersBlock({ assistant, folders, notes }: DreyFacts, vaultIds: readonly string[]): string {
  const at = (folder: string | null, below = ''): string => (folder === null ? UNNAMED : `${folder}/${below}`);
  const lines = [
    `daily notes: ${at(folders.daily, DAY)}`,
    `templates: ${at(folders.templates)}`,
    `saved prompts: ${at(folders.prompts)}`,
    `chats with ${assistant}: ${at(folders.chats)}`,
  ];
  const reached = notes !== null && vaultIds.includes(notes.vaultId);
  // Its name is one of the owner's vaults: only for a call that reaches it, and when every model may read there.
  if (reached && notes.name !== null) {
    lines.push(`new daily notes go to the notes folder "${notes.name}" (vault \`${notes.vaultId}\`) instead: ${at(notes.daily, DAY)}`, `templates of the notes folder: ${at(notes.templates)}`);
  }
  const block = `The folders Drey itself uses, in the main folder:\n${untrustedBlock('vault', 'folder names', lines.join('\n'))}`;
  if (notes === null || (reached && notes.name !== null)) {
    return block;
  }
  return `${block}\n\nNew daily notes do not go to the main folder but to ${reached ? UNNAMED : 'a folder that this conversation does not reach'}.`;
}

/** Said only where the Assistant has a name of its own. */
const namedAs = (assistant: string): string[] => (assistant === SHIPPED ? [] : [`Drey's Assistant, the one the owner talks to in Drey's chat, goes by the name ${assistant} here. In the settings and the manual it is "the Assistant".`]);

/** Words of a manifest as a part of one line. */
function short(text: string, max: number): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max);
}

function pluginLines(plugins: DreyFacts['plugins']): string {
  const lines = plugins.map(({ name, description }) => `- ${short(name, PLUGIN_NAME_MAX)}${description === undefined ? '' : `: ${short(description, PLUGIN_LINE_MAX)}`}`);
  return `## Plugins that are on\n\nWhat a plugin does is for the owner; you use one only through a tool. A plugin that is not listed is off or not installed.\n\n${lines.length === 0 ? 'None.' : lines.join('\n')}`;
}

export function dreyGuide(facts: () => DreyFacts): PluginGuide {
  return {
    id: 'drey',
    when: 'what Drey is, where things are, what you can and cannot do here, which plugins are on',
    text: ({ vaultIds }) => {
      const read = facts();
      const now = { ...read, assistant: short(read.assistant, PLUGIN_NAME_MAX) };
      return [WHAT, ...namedAs(now.assistant), foldersBlock(now, vaultIds), WRITE, canDo(now.assistant), pluginLines(now.plugins)].join('\n\n');
    },
  };
}
