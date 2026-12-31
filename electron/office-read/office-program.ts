/** The program that reads one Word or Excel file (`electron/file-program/`). */
import type { OfficeWindow } from '../../shared/office-files';
import { answerWith } from '../file-program/file-program';
import { readOffice } from './read-office';

void answerWith<OfficeWindow>(readOffice);
