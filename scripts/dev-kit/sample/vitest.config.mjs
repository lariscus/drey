import path from 'node:path';

const reports = process.env.TEST_REPORT_DIR;
// A list of reporters replaces Vitest's own choice, so the console ones are named beside the JSON one.
const onConsole = process.env.GITHUB_ACTIONS === 'true' ? ['default', 'github-actions'] : ['default'];

export default {
  test: {
    include: ['plugin/**/*.spec.ts'],
    ...(reports ? { reporters: [...onConsole, ['json', { outputFile: path.resolve(reports, 'vitest.json') }]] } : {}),
  },
};
