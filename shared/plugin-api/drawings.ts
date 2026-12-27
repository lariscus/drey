/** SDK 1.253: who turns Mermaid text into a draw.io drawing and draws the picture of a changed one. */

/** A drawing made from Mermaid text, or what is wrong with the text (Mermaid's own words). */
export type MadeDrawing = { readonly svg: string } | { readonly mistake: string };

export interface DrawingEngine {
  /**
   * The drawing as a `.drawio.svg`: a picture that carries its boxes and arrows. Rejects when it cannot be made: the
   * editor is not part of this build, it took too long, or `signal` ended the wait.
   */
  fromMermaid(source: string, signal?: AbortSignal): Promise<MadeDrawing>;
  /**
   * The picture of a drawing (`<mxfile>` XML), drawn anew: an SVG's text, or a PNG as a `data:` address. Rejects as
   * {@link fromMermaid} does.
   */
  picture(xml: string, format: 'svg' | 'png', signal?: AbortSignal): Promise<string>;
}

/** `ctx.drawings` (SDK 1.253). */
export interface DrawingsApi {
  /**
   * The plugin that holds the draw.io editor registers here. While one is registered, the vault tools offer to read,
   * make and change drawings. One at a time: a second is refused and logged. Unregistered with the plugin.
   */
  registerEngine(engine: DrawingEngine): () => void;
}
