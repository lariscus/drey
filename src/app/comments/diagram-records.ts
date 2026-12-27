import { drawingFormat, MAX_FILE_CHARS, pngFromText, pngToText } from '../../../shared/drawing/drawing-file';
import { isPlantUmlPath } from '../../../shared/plantuml-source';
// Without the MRSF model (and the yaml library under it): that loads lazily, in its own chunk.
import { canRestore, isDiagramChange } from '../../../shared/review';
import type { MrsfComment } from '../../../shared/review';
import { diagramDiff, type DiagramDiff } from './diagram-diff';

const toLf = (text: string): string => text.replace(/\r\n/g, '\n');

/** A diagram file. */
export interface DiagramTarget {
  readonly vaultId: string;
  readonly path: string;
}

/** One live change of Pia's to the diagram, as its card draws it. */
export interface DiagramChangeCard {
  readonly record: MrsfComment;
  /** The file as it is now: the card's *After*. */
  readonly current: string;
  /** The file still holds what she wrote: reject may restore. */
  readonly restorable: boolean;
  /** A draw.io drawing, drawn; null for PlantUML and for one that cannot be read. */
  readonly diff: DiagramDiff | null;
}

/** A diagram's file as one text (a PNG as a `data:` address), and how to replace just this state of it. */
export interface ReadDiagram {
  readonly content: string;
  replace(content: string): Promise<unknown>;
}

/** Null: the file is gone, too long, or cannot be read now. */
export async function readDiagram({ path, vaultId }: DiagramTarget): Promise<ReadDiagram | null> {
  try {
    if (drawingFormat(path) === 'png') {
      return await readPicture({ path, vaultId });
    }
    const file = await window.dreyApi.readVaultFileIfPresent(path, vaultId);
    return file === null
      ? null
      : { content: toLf(file.content), replace: (content) => window.dreyApi.writeVaultFile(path, content, vaultId, { announce: true, baseModifiedMs: file.modifiedMs }) };
  } catch {
    return null;
  }
}

async function readPicture({ path, vaultId }: DiagramTarget): Promise<ReadDiagram | null> {
  const bytes = await window.dreyApi.readVaultBinary(path, vaultId);
  if (bytes.length > MAX_FILE_CHARS) {
    return null;
  }
  const replace = async (content: string): Promise<unknown> => {
    const picture = pngFromText(content);
    if (picture === null) {
      throw new Error('the version before is no picture'); // i18n-ignore: for the log
    }
    return window.dreyApi.writeVaultBinary(path, picture, vaultId, { announce: true, replaces: bytes });
  };
  return { content: pngToText(bytes), replace };
}

/** The records of changes to this diagram that wait for his decision; null: its comments file cannot be read. */
export async function openRecords({ path, vaultId }: DiagramTarget): Promise<readonly MrsfComment[] | null> {
  try {
    const raw = await window.dreyApi.readReviewSidecar(vaultId, path);
    if (raw === null) {
      return [];
    }
    const { MrsfSidecar } = await import('../../../shared/review');
    const read = MrsfSidecar.parse(raw);
    return read.ok ? read.sidecar.comments().filter((c) => isDiagramChange(c) && !c.resolved) : null;
  } catch {
    return null;
  }
}

export async function loadCards(target: DiagramTarget): Promise<readonly DiagramChangeCard[]> {
  const records = (await openRecords(target)) ?? [];
  if (records.length === 0) {
    return [];
  }
  const current = (await readDiagram(target))?.content ?? '';
  const isDrawing = !isPlantUmlPath(target.path);
  return Promise.all(
    records.map(async (record) => ({
      record,
      current,
      restorable: canRestore(record, current),
      diff: isDrawing ? await diagramDiff(target.path, record.x_drey_previous ?? '', current) : null,
    })),
  );
}
