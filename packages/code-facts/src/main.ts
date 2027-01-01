/** The program itself (`run-code-facts.ts`): it is bundled into one file and started by `CodeFactsProgram`. */
import { runCodeFacts } from './run-code-facts';

void runCodeFacts(process.argv.slice(2));
