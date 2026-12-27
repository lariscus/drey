import type { DocKindRegistry } from '../plugin-host';
import type { IconName } from '../icons/icon';
import type { EditorService, OpenDoc } from '../services/editor.service';

/** A tab's favicon slot: the kind's favicon URL and its fallback glyph; `null` for the base kinds. */
export interface TabIcon {
  readonly url: string | null;
  readonly glyph: IconName;
  /** What a program does in the tab (SDK 1.246): the colour of the glyph, and its tooltip. */
  readonly tone?: 'working' | 'needs-you' | 'quiet';
  readonly label?: string;
}

/** The favicon slot of `doc` (ADR-0044): none for the base kinds, Settings (board 7g) and a topic page, whose name is its sign. */
export function tabIconOf(doc: OpenDoc, docKinds: DocKindRegistry): TabIcon | null {
  if (doc.kind === 'text' || doc.kind === 'image' || doc.kind === 'pdf' || doc.kind === 'settings' || doc.kind === 'topic') {
    return null;
  }
  const sign = docKinds.signFor(doc.kind, doc.path);
  if (sign !== null) {
    return { url: null, glyph: sign.icon as IconName, tone: sign.tone, label: sign.label };
  }
  return {
    url: docKinds.faviconFor(doc.kind, doc.path),
    glyph: (docKinds.glyphFor(doc.kind, doc.path) ?? 'square') as IconName,
  };
}

/**
 * Only file-view tabs get replaced by the next open, so only they can be pinned. An external (out-of-vault)
 * tab is permanently pinned (ADR-0054), so it offers no toggle.
 */
export function pinnableTab(editor: EditorService, path: string): boolean {
  if (editor.isExternal(path)) {
    return false;
  }
  const kind = editor.docFor(path)?.kind;
  return kind === 'text' || kind === 'image' || kind === 'pdf';
}
