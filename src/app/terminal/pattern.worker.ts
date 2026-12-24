import { allSpansIn } from '../../../shared/terminal/find-text';
import type { PatternRequest } from './pattern-matcher';

/** Matches the owner's patterns beside the window: some patterns take for ever, and `PatternMatcher` ends this then. */
self.addEventListener('message', ({ data }: MessageEvent<PatternRequest>) => {
  self.postMessage(data.texts.map((text) => allSpansIn(text, data.query, data.most)));
});
self.postMessage('ready');
