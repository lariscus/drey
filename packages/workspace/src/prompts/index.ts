/**
 * The prompt library (req-842, ADR-0131): the shipped default prompts more than one host uses and
 * the layering resolver — shipped default, then the owner's personal layer, then the workspace's. Host-neutral: the
 * host hands in the files and the folders, so the Assistant, the engine and Electron compose the same bytes.
 */
export { type ShippedPrompt, promptFileName } from './shipped-prompt';
export { OWNER_WRITING } from './owner-writing';
export { PLAIN_WRITING, PLAIN_WRITING_NAME } from './plain-writing';
export { SENIOR_ARCHITECT } from './senior-architect';
export { SHIPPED_PROMPTS, composeShipped, expandShippedPrompts, shippedPlaceholder, withLayeredPrompts } from './shipped-prompts';
export { parseLayerFile, type LayerFile } from './layer-file';
export { lineDifference } from './line-difference';
export {
  PromptLibrary,
  composeLayers,
  layerPath,
  type ComposedPrompt,
  type PromptLayerDirs,
  type PromptLayerFiles,
  type PromptLayerName,
  type PromptNotice,
  type PromptSource,
  type ReadLayer,
} from './prompt-layers';
export { PERSONAL_PROMPTS_KEY, PROMPTS_FOLDER, personalPromptsDir, promptLayerDirs, workspacePromptsDir } from './prompt-dirs';
