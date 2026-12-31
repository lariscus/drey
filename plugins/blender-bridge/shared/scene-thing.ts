/** The scene open in Blender as the thing a chat of Pia's belongs to: `<file>/<scene>`, kept in the chat's note. */
export interface SceneName {
  /** The name of the Blender file; '' for one never saved. */
  readonly file: string;
  readonly scene: string;
}

export const sceneNameOf = ({ file, active }: { readonly file: string; readonly active: string }): SceneName => ({ file: file.split(/[\\/]/).at(-1) ?? '', scene: active });

export const sceneId = ({ file, scene }: SceneName): string => `${file}/${scene}`;

/** A file name holds no `/`, a scene's may. */
export function sceneOfId(id: string): SceneName | null {
  const at = id.indexOf('/');
  return at < 0 || at === id.length - 1 ? null : { file: id.slice(0, at), scene: id.slice(at + 1) };
}

export const sceneTitle = ({ file, scene }: SceneName): string => (file === '' ? scene : `${scene} · ${file}`);
