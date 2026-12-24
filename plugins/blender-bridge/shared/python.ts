/**
 * The Python the plugin itself sends through the add-on's `execute_code`
 * (req-638). These are fixed programs written here, so they run without
 * the approval that `blender_execute` (the model's own code) always needs.
 * Arguments never become code: they travel as one JSON text that the
 * program parses, and every program prints exactly one line
 * `__DREY__<json>` that the main side reads back. Pure.
 */

import { ADDON_PROPERTY_PREFIX } from './protocol';

export const RESULT_MARK = '__DREY__';

/** A Python string literal holding `args` as JSON — JSON's escapes are valid Python escapes. */
function argsLiteral(args: unknown): string {
  return JSON.stringify(JSON.stringify(args ?? {}));
}

/** One of the plugin's programs: `body` reads `ARGS` and leaves its answer in `RESULT`. */
export function program(args: unknown, body: string): string {
  return ['import bpy, json', `ARGS = json.loads(${argsLiteral(args)})`, 'def _scene():', "    name = ARGS.get('scene')", '    return bpy.data.scenes[name] if name and name in bpy.data.scenes else bpy.context.window.scene', body, `print(${JSON.stringify(RESULT_MARK)} + json.dumps(RESULT))`].join('\n');
}

/** The last result line of a program's output, parsed; null when there is none. */
export function readResult(stdout: string): unknown {
  const line = stdout
    .split(/\r?\n/)
    .reverse()
    .find((l) => l.startsWith(RESULT_MARK));
  if (line === undefined) {
    return null;
  }
  try {
    return JSON.parse(line.slice(RESULT_MARK.length));
  } catch {
    return null;
  }
}

/** Scenes, the active one, cameras, the file — what `blender_scene_info` reports. */
export function sceneInfoProgram(): string {
  return program(
    {},
    [
      'win = bpy.context.window.scene',
      'RESULT = {',
      "  'file': bpy.data.filepath,",
      "  'active': win.name,",
      "  'scenes': [{'name': s.name, 'objects': len(s.objects), 'camera': s.camera.name if s.camera else None, 'engine': s.render.engine} for s in bpy.data.scenes],",
      "  'cameras': [o.name for o in win.objects if o.type == 'CAMERA'],",
      "  'selected': [o.name for o in bpy.context.selected_objects][:20],",
      '}',
    ].join('\n'),
  );
}

/**
 * The scene's simple properties: those registered on `bpy.types.Scene` (bool, int, float, enum;
 * what an N panel's switches are built on) and the scene's own custom properties of a plain type.
 */
export function propsGetProgram(scene: string | null): string {
  return program(
    { scene },
    [
      's = _scene()',
      'props = []',
      'for p in s.bl_rna.properties:',
      "    if not getattr(p, 'is_runtime', False) or p.type not in ('BOOLEAN', 'INT', 'FLOAT', 'ENUM'):",
      "        continue",
      `    if p.identifier.startswith(${JSON.stringify(ADDON_PROPERTY_PREFIX)}):`,
      '        continue',
      "    if getattr(p, 'array_length', 0) not in (0, None) or p.is_readonly:",
      '        continue',
      "    entry = {'name': p.identifier, 'type': {'BOOLEAN': 'bool', 'INT': 'int', 'FLOAT': 'float', 'ENUM': 'enum'}[p.type], 'label': p.name or p.identifier, 'description': p.description, 'source': 'rna'}",
      '    value = getattr(s, p.identifier)',
      "    entry['value'] = value if not isinstance(value, set) else sorted(value)",
      "    if p.type == 'ENUM':",
      "        entry['items'] = [i.identifier for i in p.enum_items]",
      "        entry['item_names'] = [i.name or i.identifier for i in p.enum_items]",
      '    props.append(entry)',
      'for key in s.keys():',
      `    if key.startswith('_') or key.startswith(${JSON.stringify(ADDON_PROPERTY_PREFIX)}) or key in ('cycles',):`,
      '        continue',
      '    value = s[key]',
      '    kind = None',
      "    if isinstance(value, bool): kind = 'bool'",
      "    elif isinstance(value, int): kind = 'int'",
      "    elif isinstance(value, float): kind = 'float'",
      '    if kind:',
      "        props.append({'name': key, 'type': kind, 'label': key, 'description': '', 'value': value, 'source': 'id'})",
      "RESULT = {'scene': s.name, 'scenes': [x.name for x in bpy.data.scenes], 'props': props}",
    ].join('\n'),
  );
}

/** Sets one property and lets drivers follow (they are evaluated for the window's scene only). */
export function propSetProgram(scene: string | null, name: string, value: boolean | number | string): string {
  return program(
    { scene, name, value },
    [
      's = _scene()',
      "name, value = ARGS['name'], ARGS['value']",
      `if name.startswith(${JSON.stringify(ADDON_PROPERTY_PREFIX)}):`,
      "    raise PermissionError('The add-on settings are not changed from Drey')",
      'if name in s.bl_rna.properties.keys():',
      '    setattr(s, name, value)',
      'elif name in s.keys():',
      '    old = s[name]',
      '    s[name] = type(old)(value) if isinstance(old, (bool, int, float)) else value',
      'else:',
      "    raise KeyError('The scene has no property ' + name)",
      'if bpy.context.window.scene != s:',
      '    bpy.context.window.scene = s',
      's.update_tag()',
      'bpy.context.view_layer.update()',
      "RESULT = {'name': name, 'value': getattr(s, name) if name in s.bl_rna.properties.keys() else s[name]}",
    ].join('\n'),
  );
}

export function setActiveSceneProgram(scene: string): string {
  return program({ scene }, ["bpy.context.window.scene = bpy.data.scenes[ARGS['scene']]", "RESULT = {'active': bpy.context.window.scene.name}"].join('\n'));
}

export interface RenderArgs {
  readonly scene: string | null;
  readonly camera: string | null;
  readonly width: number;
  readonly height: number;
  /** Absolute path of the PNG to write. */
  readonly out: string;
}

/** A real render (viewport preview is not render): the camera and size for this render only, restored afterwards. */
export function renderProofProgram(args: RenderArgs): string {
  return program(
    args,
    [
      's = _scene()',
      'bpy.context.window.scene = s',
      'r = s.render',
      'saved = (s.camera, r.resolution_x, r.resolution_y, r.resolution_percentage, r.filepath, r.image_settings.file_format)',
      "if ARGS.get('camera'):",
      "    s.camera = bpy.data.objects[ARGS['camera']]",
      'if s.camera is None:',
      "    raise RuntimeError('The scene has no camera to render from')",
      "r.resolution_x, r.resolution_y, r.resolution_percentage = ARGS['width'], ARGS['height'], 100",
      "r.image_settings.file_format = 'PNG'",
      "r.filepath = ARGS['out']",
      'try:',
      '    bpy.ops.render.render(write_still=True)',
      'finally:',
      '    s.camera, r.resolution_x, r.resolution_y, r.resolution_percentage, r.filepath, r.image_settings.file_format = saved',
      "RESULT = {'out': ARGS['out'], 'camera': (bpy.data.objects[ARGS['camera']].name if ARGS.get('camera') else s.camera.name)}",
    ].join('\n'),
  );
}

/**
 * Renders what the owner sees in the 3D viewport: a temporary camera from the view's matrix and
 * lens (the viewport's lens is on a 72 mm sensor), removed again afterwards.
 */
export function renderUserViewProgram(args: Omit<RenderArgs, 'camera'>): string {
  return program(
    args,
    [
      's = _scene()',
      'bpy.context.window.scene = s',
      'area = next((a for a in bpy.context.screen.areas if a.type == "VIEW_3D"), None)',
      'if area is None:',
      "    raise RuntimeError('No 3D viewport is open')",
      'space = area.spaces.active',
      'rv3d = space.region_3d',
      'region = next(r for r in area.regions if r.type == "WINDOW")',
      'cam_data = bpy.data.cameras.new("drey_user_view")',
      'cam = bpy.data.objects.new("drey_user_view", cam_data)',
      's.collection.objects.link(cam)',
      'cam.matrix_world = rv3d.view_matrix.inverted()',
      "if rv3d.view_perspective == 'ORTHO':",
      "    cam_data.type = 'ORTHO'",
      '    cam_data.ortho_scale = rv3d.view_distance * 2',
      'else:',
      '    cam_data.sensor_width = 72',
      '    cam_data.lens = space.lens',
      'cam_data.clip_start, cam_data.clip_end = space.clip_start, space.clip_end',
      'r = s.render',
      'saved = (s.camera, r.resolution_x, r.resolution_y, r.resolution_percentage, r.filepath, r.image_settings.file_format)',
      'aspect = region.width / max(region.height, 1)',
      "width = ARGS['width']",
      's.camera = cam',
      'r.resolution_x, r.resolution_y, r.resolution_percentage = width, max(1, round(width / aspect)), 100',
      "r.image_settings.file_format = 'PNG'",
      "r.filepath = ARGS['out']",
      'try:',
      '    bpy.ops.render.render(write_still=True)',
      'finally:',
      '    s.camera, r.resolution_x, r.resolution_y, r.resolution_percentage, r.filepath, r.image_settings.file_format = saved',
      '    bpy.data.objects.remove(cam, do_unlink=True)',
      '    bpy.data.cameras.remove(cam_data)',
      "RESULT = {'out': ARGS['out']}",
    ].join('\n'),
  );
}

/** What a new project file is filled from: the open file, the window's scene and its simple properties. */
export function projectSeedProgram(): string {
  return `${propsGetProgram(null).replace(/\nprint\([^\n]*\)$/, '')}\nRESULT['file'] = bpy.data.filepath\nprint(${JSON.stringify(RESULT_MARK)} + json.dumps(RESULT))`;
}
