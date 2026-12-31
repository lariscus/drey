/**
 * What Pia reads before she works in Blender (ADR-0175, ADR-0228), on demand, and what every look at the scene tells her
 * of the owner's project. English like every prompt (AGENTS.md).
 */
import type { ProjectFile } from './project-file';

export const BLENDER_GUIDE = [
  'You work in the owner\'s running Blender through the blender_* tools. He sees the same scene, and you do the work he asks for in it.',
  'Begin with blender_scene_info: it also tells you his project\'s rules and notes, and those come first.',
  'When a tool answers that Blender is not connected, tell him to open his file in Blender and start the add-on *MCP for Blender* there. Do not try again by yourself.',
  'After a change, call blender_look (fast) or blender_render_proof (true lighting and materials) and describe what you see.',
  'Use blender_set_prop for the scene\'s switches; call blender_props_get first when you do not know their names.',
  'blender_execute shows him your code before it runs. Keep it short, print what you need to read, and delete data only when he asked for it: Blender cannot always undo that.',
  'An undo in Blender (Ctrl+Z) can take back a whole script run; say so when you change much at once.',
  'To let him choose between variants, make one after the other, render each with blender_render_proof from the same camera, and ask him with the rendered files as the pictures of the answers.',
].join('\n');

const PERSIST_SCRIPTS = 'Lasting changes go into the project scripts: change the script with the vault tools, then run it with blender_run_script. Live code through blender_execute is for diagnosis only.';
const PERSIST_LIVE = 'This project allows live changes: you may change the scene directly with the tools. The owner saves the file in Blender.';

/** Said in place of the project's facts and notes when the model of the chat may not read the project file. */
const PROJECT_CLOSED = 'The project file .drey/blender.md is closed to this chat: you work without its notes, script list and proof camera. Say so when it matters.';

function facts({ blend, scene, scripts, proof }: ProjectFile): string {
  return [
    ...(blend === null ? [] : [`Blender file: ${blend}.`]),
    ...(scene === null ? [] : [`Work in the scene "${scene}".`]),
    ...(scripts === null ? [] : [`Project scripts: ${scripts}.`]),
    ...(proof.camera === null ? [] : [`Proof renders use the camera "${proof.camera}" at ${proof.width}x${proof.height} into ${proof.out}.`]),
  ].join(' ');
}

/** `closed`: the chat may not read the project file; `project` then holds the defaults. */
export function projectText(project: ProjectFile, closed = false): string {
  return [
    project.persist === 'live' ? PERSIST_LIVE : PERSIST_SCRIPTS,
    facts(project),
    closed ? PROJECT_CLOSED : '',
    project.body === '' ? '' : `Project notes from .drey/blender.md:\n${project.body}`,
  ]
    .filter((part) => part !== '')
    .join('\n\n');
}
