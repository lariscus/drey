/**
 * The Blender layer of Pia's turns in the Blender conversation (req-638,
 * brief §5): how to use the tools, the persistence rule the project file
 * sets, and the project's own context. It stands after Pia's identity and
 * what she knows (ADR-0118), built through the one assembler. English
 * like every prompt (CLAUDE.md).
 */
import type { ProjectFile } from './project-file';

export const BLENDER_RULES = [
  'You are working in the owner\'s running Blender through the blender_* tools. The owner sees the same scene.',
  'Here you do the work the owner asks for in the scene.',
  'Look before you claim: after a change, call blender_look (fast) or blender_render_proof (true lighting and materials) and describe what you see. The picture arrives with the next message.',
  'Use blender_set_prop for the scene\'s switches; call blender_props_get first when you do not know their names.',
  'blender_execute asks the owner every time and shows them your code. Keep it short, print what you need to read, and never use it to delete data unasked.',
  'An undo in Blender (Ctrl+Z) can take back a whole script run; say so when you change much at once.',
].join('\n');

const PERSIST_SCRIPTS = 'Lasting changes go into the project scripts: change the script with the vault tools (the owner confirms the diff), then run it with blender_run_script. Live code through blender_execute is for diagnosis only.';
const PERSIST_LIVE = 'This project allows live changes: you may change the scene directly with the tools. The owner saves the file in Blender.';

/** Said in place of the project's facts and notes when the turn's connection may not read the project file. */
const PROJECT_CLOSED = 'The project file .drey/blender.md is closed to this connection: you work without its notes, script list and proof camera. Say so when it matters, and do not guess what it holds.';

/** `closed`: the turn's connection may not read the project file; `project` then holds the defaults. */
export function blenderLayerText(project: ProjectFile, closed = false): string {
  const facts: string[] = [];
  if (project.blend !== null) {
    facts.push(`Blender file: ${project.blend}.`);
  }
  if (project.scene !== null) {
    facts.push(`Work in the scene "${project.scene}".`);
  }
  if (project.scripts !== null) {
    facts.push(`Project scripts: ${project.scripts}.`);
  }
  if (project.proof.camera !== null) {
    facts.push(`Proof renders use the camera "${project.proof.camera}" at ${project.proof.width}x${project.proof.height} into ${project.proof.out}.`);
  }
  const parts = [BLENDER_RULES, project.persist === 'live' ? PERSIST_LIVE : PERSIST_SCRIPTS];
  if (facts.length > 0) {
    parts.push(facts.join(' '));
  }
  if (closed) {
    parts.push(PROJECT_CLOSED);
  }
  if (project.body !== '') {
    parts.push(`Project notes from .drey/blender.md:\n${project.body}`);
  }
  return parts.join('\n\n');
}

/** The user turn that carries a picture back to the model (the outer loop). */
export function pictureTurnText(source: string): string {
  return `[The ${source} picture from your last tool call is attached. Describe what you see and continue.]`;
}

/** When the owner dropped a screenshot on the strip. */
export const DROPPED_PICTURE_NOTE = '[The owner attached a screenshot to this message.]';
