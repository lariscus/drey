/**
 * The one Blender tool set (req-638, brief §5): the chat's turns offer it, the
 * panels call the same operations. Descriptions are English prompt text
 * (AGENTS.md, Language Convention) and say how to call each tool well.
 */
import type { ToolSpec } from '../../../shared/llm';

export const TOOL = {
  sceneInfo: 'blender_scene_info',
  look: 'blender_look',
  renderProof: 'blender_render_proof',
  renderUserView: 'blender_render_user_view',
  propsGet: 'blender_props_get',
  setProp: 'blender_set_prop',
  runScript: 'blender_run_script',
  import: 'blender_import',
  execute: 'blender_execute',
  makeTicket: 'blender_make_ticket',
} as const;

const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec['parameters'] => ({ type: 'object', properties, ...(required.length > 0 ? { required } : {}) });

export const BLENDER_TOOLS: readonly ToolSpec[] = [
  {
    name: TOOL.sceneInfo,
    description: 'The open Blender file: its scenes (objects, camera, render engine), the active scene, its cameras and the selected objects. Call it first when you do not know the scene.',
    again: true,
    parameters: obj({}),
  },
  {
    name: TOOL.look,
    description: 'A picture of the 3D viewport as the owner sees it (a fast preview, not a render). The picture is attached to the next message, so you see it after this tool returns. Use it after every change you want to check.',
    parameters: obj({ max_size: { type: 'integer', description: 'Longest side in pixels, 256 to 2048 (default 1024). Smaller keeps long conversations cheap.' } }),
  },
  {
    name: TOOL.renderProof,
    description: "A real render from the project's proof camera (or the scene camera), saved as PNG into the project's proof folder and attached to the next message. Slow (seconds to minutes); use it to check lighting and materials, which the viewport does not show truly.",
    parameters: obj({
      camera: { type: 'string', description: 'Camera object name; default the project file\'s proof camera, else the scene camera.' },
      scene: { type: 'string', description: 'Scene name; default the active scene.' },
      res: { type: 'string', description: 'Width x height, e.g. 1280x720; default the project file\'s.' },
    }),
  },
  {
    name: TOOL.renderUserView,
    description: 'A real render from exactly where the owner looks in the 3D viewport (a temporary camera from the view, removed afterwards), attached to the next message.',
    parameters: obj({ width: { type: 'integer', description: 'Width in pixels (default 1280); the height follows the viewport.' } }),
  },
  {
    name: TOOL.propsGet,
    description: "The scene's switches: properties of type bool, int, float and enum, with their current values, labels and enum choices (the project file adds labels).",
    again: true,
    parameters: obj({ scene: { type: 'string', description: 'Scene name; default the active scene.' } }),
  },
  {
    name: TOOL.setProp,
    description: 'Sets one scene property (see blender_props_get for names, types and enum choices) and updates the scene. Then look at the result.',
    parameters: obj({ name: { type: 'string' }, value: { type: 'string', description: 'true or false, a number, or one enum choice.' }, scene: { type: 'string' } }, ['name', 'value']),
  },
  {
    name: TOOL.runScript,
    description: "Runs a project script (a .py in the vault) in Blender as its main module. The owner is asked once per script, and again when the script changed. Prefer this over blender_execute for lasting changes: edit the script with the vault tools, then run it.",
    parameters: obj({ path: { type: 'string', description: 'Vault path of the .py file.' } }, ['path']),
  },
  {
    name: TOOL.import,
    description: 'Imports a glTF, GLB, FBX or OBJ file from the vault into the open scene, optionally into a named collection.',
    parameters: obj({ path: { type: 'string', description: 'Vault path of the model file.' }, collection: { type: 'string' } }, ['path']),
  },
  {
    name: TOOL.execute,
    description: 'Runs any Python in Blender. The owner sees the code and is asked every time. Use it for diagnosis and one-off reads; print what you want to read back. Prefer blender_set_prop and blender_run_script for changes.',
    parameters: obj({ code: { type: 'string' } }, ['code']),
  },
  {
    name: TOOL.makeTicket,
    description: "Hands a larger piece of Blender work to a worker: creates a ticket with your title, plan and deliverables, the newest picture attached. Workers render headless; say which script and camera they should use.",
    parameters: obj({ title: { type: 'string' }, plan: { type: 'string' }, deliverables: { type: 'string' } }, ['title', 'plan']),
  },
];

/** The tools of a turn: handing work over as a ticket only where Crew is there to take it. */
export const blenderTools = (takesTickets: boolean): readonly ToolSpec[] => (takesTickets ? BLENDER_TOOLS : BLENDER_TOOLS.filter((tool) => tool.name !== TOOL.makeTicket));

/** `"1280x720"` → width and height; null for anything else. */
export function parseResolution(text: unknown): { width: number; height: number } | null {
  const match = typeof text === 'string' ? /^\s*(\d{2,5})\s*[x×]\s*(\d{2,5})\s*$/.exec(text) : null;
  return match === null ? null : { width: Number(match[1]), height: Number(match[2]) };
}

/** The value `blender_set_prop` was given, typed by the property it sets; an error text when it does not fit. */
export function coerceValue(type: string, raw: unknown, items: readonly string[] = []): { ok: true; value: boolean | number | string } | { ok: false; error: string } {
  const text = typeof raw === 'string' ? raw.trim() : String(raw);
  switch (type) {
    case 'bool': {
      const lower = text.toLowerCase();
      if (['true', 'on', '1', 'yes'].includes(lower)) {
        return { ok: true, value: true };
      }
      if (['false', 'off', '0', 'no'].includes(lower)) {
        return { ok: true, value: false };
      }
      return { ok: false, error: `Error: "${text}" is not true or false.` };
    }
    case 'int':
      return /^-?\d+$/.test(text) ? { ok: true, value: Number(text) } : { ok: false, error: `Error: "${text}" is not a whole number.` };
    case 'float':
      return Number.isFinite(Number(text)) && text !== '' ? { ok: true, value: Number(text) } : { ok: false, error: `Error: "${text}" is not a number.` };
    case 'enum':
      return items.length === 0 || items.includes(text) ? { ok: true, value: text } : { ok: false, error: `Error: "${text}" is not one of ${items.join(', ')}.` };
    default:
      return { ok: false, error: `Error: properties of type ${type} cannot be set.` };
  }
}
