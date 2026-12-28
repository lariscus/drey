/**
 * jsdom has no layout, so a `Range` has no boxes. CodeMirror measures its text in an animation frame, which may come after
 * the spec that made the editor has ended: without boxes that frame throws and turns the whole suite red.
 */
if (typeof Range !== 'undefined' && !('getClientRects' in Range.prototype)) {
  const box = { x: 0, y: 0, top: 0, left: 0, right: 10, bottom: 16, width: 10, height: 16, toJSON: () => ({}) };
  Object.assign(Range.prototype, { getClientRects: () => [box], getBoundingClientRect: () => box });
}
