import type { StateEffectType } from '@codemirror/state';
import type { CodeMirrorModules } from '../../../shared/plugin-api/renderer';
import { onDayChange } from '../../../shared/day-change.js';

const effects = new WeakMap<CodeMirrorModules, StateEffectType<null>>();

/** What an editor's decorations that depend on "today" rebuild on, besides their document. */
export function dayChanged(cm: CodeMirrorModules): StateEffectType<null> {
  let effect = effects.get(cm);
  if (effect === undefined) {
    effect = cm.state.StateEffect.define<null>();
    effects.set(cm, effect);
  }
  return effect;
}

/** Tells every editor when the day changed, so due marks are drawn for the new one. */
export function dayRedrawExtension(cm: CodeMirrorModules): unknown {
  return cm.view.ViewPlugin.define((view) => {
    const stop = onDayChange(() => view.dispatch({ effects: dayChanged(cm).of(null) }));
    return { destroy: stop };
  });
}
