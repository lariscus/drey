/**
 * The building block pictures of `docs/architecture/`: every `<name>.blocks` is drawn as `<name>.svg` beside
 * it. The page shows the SVG; the text is what a person edits (format: `arch-blocks-core.mjs`).
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { blocksOf, parseBlocks } from './arch-blocks-core.mjs';
import { drawBlocks } from './arch-blocks-draw.mjs';
import { DOCS } from './arch-docs-tree.mjs';

const sourcesOf = (tree) => tree.filesOf(`${DOCS}/`).filter((file) => file.endsWith('.blocks')).sort();
const svgOf = (source) => source.replace(/\.blocks$/, '.svg');

/** Draws every picture anew; the names of the files that changed. */
export function drawPictures(tree) {
  return sourcesOf(tree).filter((source) => {
    const svg = drawn(tree, source);
    if (tree.isFile(svgOf(source)) && sameText(tree.read(svgOf(source)), svg)) return false;
    writeFileSync(path.join(tree.root, svgOf(source)), svg);
    return true;
  }).map(svgOf);
}

const sameText = (a, b) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

function drawn(tree, source) {
  try {
    return drawBlocks(parseBlocks(tree.read(source)));
  } catch (error) {
    throw new Error(`${source}: ${error.message}`);
  }
}

function pictureFindings(tree, source) {
  let blocks;
  let svg;
  try {
    const picture = parseBlocks(tree.read(source));
    blocks = blocksOf(picture);
    svg = drawBlocks(picture);
  } catch (error) {
    const [, line = '1', text = error.message] = /^line (\d+): (.*)$/s.exec(error.message) ?? [];
    return [{ page: source, line: Number(line), text }];
  }
  const findings = blocks
    .filter((box) => box.page && !tree.isFile(path.posix.join(path.posix.dirname(source), box.page)))
    .map((box) => ({ page: source, line: box.line, text: `"${box.name}" opens no page: ${box.page}` }));
  if (!tree.isFile(svgOf(source)) || !sameText(tree.read(svgOf(source)), svg)) {
    findings.push({ page: source, line: 1, text: `${path.posix.basename(svgOf(source))} is not drawn from this text: run node scripts/arch-docs.mjs draw` });
  }
  return findings;
}

/** What is wrong with the pictures, as the check's `{ page, line, text }`. */
export const blocksFindings = (tree) => sourcesOf(tree).flatMap((source) => pictureFindings(tree, source));
