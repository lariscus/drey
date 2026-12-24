/**
 * Whether a diagram shows a picture by its web address: a shape's `image=http…`, or an `<img>` in a label, whose quotes
 * are escaped in the diagram's XML. The editor's page reaches no server, so it draws none of them, and a picture file
 * saved from it is without them. A compressed diagram is only seen once the editor reports it, on the first change.
 */
export function hasWebPicture(xml: string): boolean {
  return /\bimage=https?:|\bsrc=(?:["']|&(?:amp;)*(?:quot|#39|apos);)https?:/i.test(xml);
}
