/** What the hidden window of the diagrams plugin is asked, and what its page answers. */
export type PageJob =
  | { readonly kind: 'mermaid'; readonly source: string; readonly format: 'svg' }
  | { readonly kind: 'render'; readonly xml: string; readonly format: 'svg' | 'png' };

export type PageAnswer =
  /** `data`: the picture as a data URI, the diagram in it; `xml`: the diagram as the editor took it. */
  | { readonly ok: true; readonly data: string; readonly xml: string }
  /** `mermaid`: the text cannot be read, `detail` says where; `no-picture`: the editor drew nothing. */
  | { readonly ok: false; readonly reason: 'mermaid' | 'no-picture'; readonly detail?: string };
