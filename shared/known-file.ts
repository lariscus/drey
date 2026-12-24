import { imageExtension, pdfExtension } from './asset-name';
import { externalDocumentExtension } from './external-document';

/** Sound, video, archives and data files: never a note's name. */
const OTHER_FILE = /\.(mp3|wav|m4a|ogg|flac|mp4|mov|mkv|avi|webm|zip|7z|rar|tar|gz|csv|tsv|json|ya?ml|xml|html?|txt|drawio)$/i;

/**
 * Whether a link target names a file that is no note (`paper.pdf`). A click
 * on such a link never creates a file. Extensions that are common in note
 * names (`Node.js`) are not on the list.
 */
export function namesKnownFile(target: string): boolean {
  return (
    imageExtension(target) !== null ||
    pdfExtension(target) !== null ||
    externalDocumentExtension(target) !== null ||
    OTHER_FILE.test(target)
  );
}
