// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { PictureView } from '../shared/ipc';
import type { StringKey, Translate } from './i18n';

const KEYS: Readonly<Record<PictureView['source'], StringKey>> = {
  viewport: 'blender_bridge.picture.viewport',
  render: 'blender_bridge.picture.render',
  'user-view': 'blender_bridge.picture.user_view',
  dropped: 'blender_bridge.picture.dropped',
};

/** "Viewport · 20:41": where the picture came from and when. */
export function pictureLine(api: DreyPluginApi, t: Translate, picture: PictureView): string {
  return t(KEYS[picture.source], { time: api.i18n.formatTime(new Date(picture.at)) });
}
