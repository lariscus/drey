/** The program that reads one PDF (`electron/file-program/`). */
import type { PdfWindow } from '../../shared/pdf-text';
import { answerWith } from '../file-program/file-program';
import { readPdf } from './read-pdf';

void answerWith<PdfWindow>(readPdf);
