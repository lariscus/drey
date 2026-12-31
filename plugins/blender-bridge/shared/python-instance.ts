/**
 * The programs that depend on which running Blender answers. Two marks live on Python's `sys`, so exactly as long as
 * the Blender process: a random id, and whether something of a *Private* folder went in (never what). The programs
 * that run the owner's code or bring in a file set the second one themselves, before they do it. Pure.
 */
import { program } from './python';

const ID = '_drey_instance';
const PRIVATE = '_drey_private';

const MARK_PRIVATE = ["if ARGS['private']:", '    import sys', `    sys.${PRIVATE} = True`].join('\n');

/**
 * Which running Blender answers: an id this program leaves in the process the first time it runs there, so a Blender
 * started again has another one; its version for the question the owner is asked; the file open in it; and whether it
 * holds something of a *Private* folder.
 */
export function instanceProgram(): string {
  return program(
    {},
    [
      'import sys, uuid',
      `if not hasattr(sys, '${ID}'):`,
      `    sys.${ID} = uuid.uuid4().hex`,
      `RESULT = {'id': sys.${ID}, 'version': bpy.app.version_string, 'file': bpy.data.filepath, 'private': getattr(sys, '${PRIVATE}', False)}`,
    ].join('\n'),
  );
}

/** Code the owner approved: the model's own (`file` null) or a project script, for the Blender `instance` only. */
export interface ApprovedCode {
  readonly instance: string;
  readonly source: string;
  /** The script's absolute path: it runs as the main module with its folder on the path. */
  readonly file: string | null;
  /** It lies in a *Private* folder, or a conversation that read one wrote it: this Blender is marked. */
  readonly private: boolean;
}

/** What {@link approvedCodeProgram} answers. `exit`: the code ended itself with `sys.exit`, and whether that says success. */
export interface ApprovedResult {
  readonly other: boolean;
  readonly output: string;
  readonly exit: { readonly ok: boolean; readonly code: string } | null;
}

/**
 * Runs approved code when the Blender that received it is the one the approval was given for; another one runs nothing
 * and answers `other`. The check rides with the code, so no restart can come between the two. A `sys.exit` in the code
 * ends the code, not Blender.
 */
export function approvedCodeProgram(code: ApprovedCode): string {
  return program(
    code,
    [
      'import sys, os, io, contextlib',
      "path = ARGS['file']",
      `if getattr(sys, '${ID}', None) != ARGS['instance']:`,
      "    RESULT = {'other': True, 'output': '', 'exit': None}",
      'else:',
      ...MARK_PRIVATE.split('\n').map((line) => `    ${line}`),
      '    if path and os.path.dirname(path) not in sys.path:',
      '        sys.path.insert(0, os.path.dirname(path))',
      "    space = {'__name__': '__main__', '__file__': path} if path else {'bpy': bpy}",
      '    out = io.StringIO()',
      '    ended = None',
      '    with contextlib.redirect_stdout(out):',
      '        try:',
      "            exec(compile(ARGS['source'], path or '<blender_execute>', 'exec'), space)",
      '        except SystemExit as request:',
      "            ended = {'ok': request.code is None or request.code == 0, 'code': str(request.code)[:2000]}",
      "    RESULT = {'other': False, 'output': out.getvalue()[-8000:], 'exit': ended}",
    ].join('\n'),
  );
}

/** Imports a glTF, FBX or OBJ, into a named collection when one is given (created when missing). `isPrivate`: the file lies in a *Private* folder. */
export function importProgram(path: string, collection: string | null, isPrivate: boolean): string {
  return program(
    { path, collection, private: isPrivate },
    [
      MARK_PRIVATE,
      's = bpy.context.window.scene',
      "path, coll_name = ARGS['path'], ARGS.get('collection')",
      'ext = path.lower().rsplit(".", 1)[-1]',
      'before = set(bpy.data.objects)',
      'if coll_name:',
      '    coll = bpy.data.collections.get(coll_name) or bpy.data.collections.new(coll_name)',
      '    if coll.name not in s.collection.children:',
      '        s.collection.children.link(coll)',
      '    layer = next(l for l in bpy.context.view_layer.layer_collection.children if l.collection == coll)',
      '    bpy.context.view_layer.active_layer_collection = layer',
      'if ext in ("gltf", "glb"):',
      '    bpy.ops.import_scene.gltf(filepath=path)',
      'elif ext == "fbx":',
      '    bpy.ops.import_scene.fbx(filepath=path)',
      'elif ext == "obj":',
      '    bpy.ops.wm.obj_import(filepath=path)',
      'else:',
      "    raise ValueError('Blender cannot import this file type: ' + ext)",
      "RESULT = {'objects': sorted(o.name for o in set(bpy.data.objects) - before)}",
    ].join('\n'),
  );
}
