/**
 * The recognizer's own process (ADR-0182), started as an Electron `utilityProcess`: the foreign program is loaded here
 * and nowhere else, so that its crash or its memory ends this process and never the one that saves notes.
 */
import { searchProgramsOnPathOnly } from '../../../../shared/node/program-search';
import { RecognizerCore } from './recognizer-core';
import type { RecognizerCommand } from './recognizer-words';
import { sherpaEngine } from './sherpa-engine';

searchProgramsOnPathOnly();

const port = process.parentPort;
const core = new RecognizerCore(sherpaEngine, (notice) => port.postMessage(notice));

port.on('message', ({ data }) => core.handle(data as RecognizerCommand));
