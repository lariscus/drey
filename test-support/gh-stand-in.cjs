/**
 * Stands in for GitHub's program `gh`: the JSON, the log lines, the messages and the exit codes of the real one (2.106),
 * from the file `GH_STAND_IN` names, `{ runs, releases, logs, fails }`. It knows the calls Drey makes and refuses every other
 * one, and a field the real program does not have. Each call is a line of `<file>.calls`. `logs` holds by the id of a job
 * what its runner wrote, from its first step to the cleanup: gh prints all of it, names no step and writes ESC as `^[`.
 */
const fs = require('node:fs');
const path = require('node:path');

const RUN_FIELDS = ['attempt', 'conclusion', 'createdAt', 'databaseId', 'displayTitle', 'event', 'headBranch', 'headSha', 'name', 'number', 'startedAt', 'status', 'updatedAt', 'url', 'workflowDatabaseId', 'workflowName'];
const RELEASE_FIELDS = ['createdAt', 'isDraft', 'isImmutable', 'isLatest', 'isPrerelease', 'name', 'publishedAt', 'tagName'];

const file = process.env.GH_STAND_IN;
// As `gh run ...`, started by a node that is called gh, the first word is this script's own name.
const [, script, ...rest] = process.argv;
const own = path.basename(script, '.js');
const args = own === 'run' || own === 'release' ? [own, ...rest] : rest;
fs.appendFileSync(`${file}.calls`, `${JSON.stringify(args)}\n`);

const { runs = [], releases = [], logs = {}, fails } = JSON.parse(fs.readFileSync(file, 'utf8'));

function end(code, message) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

/** Every line of the job behind its name; a line without a time of its own has none here either. */
function logOf(id) {
  const { name } = runs.flatMap(({ jobs = [] }) => jobs).find(({ databaseId }) => String(databaseId) === id) ?? {};
  return name === undefined || logs[id] === undefined ? end(1, `log not found: ${id}`) : logs[id].trimEnd().split('\n').map((line) => `${name}\tUNKNOWN STEP\t${line.replaceAll('\u001b', '^[')}\n`).join('');
}

function picked(one, fields, known) {
  const unknown = fields.find((field) => !known.includes(field));
  return unknown === undefined ? Object.fromEntries(fields.map((field) => [field, one[field]])) : end(1, `Unknown JSON field: "${unknown}"`);
}

if (fails !== undefined) {
  end(fails.code, fails.message);
}
const flag = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const fields = flag('json')?.split(',') ?? [];
const [area, verb, id] = args;
if (area === 'run' && verb === 'list' && fields.length > 0) {
  const branch = flag('branch');
  process.stdout.write(JSON.stringify(runs.filter((run) => branch === undefined || run.headBranch === branch).slice(0, Number(flag('limit'))).map((run) => picked(run, fields, RUN_FIELDS))));
} else if (area === 'run' && verb === 'view' && fields.length > 0) {
  const run = runs.find(({ databaseId }) => String(databaseId) === id);
  process.stdout.write(run === undefined ? end(1, `failed to get run: HTTP 404: Not Found (https://api.github.com/repos/alder/garden-app/actions/runs/${id}?exclude_pull_requests=true)`) : JSON.stringify(picked(run, fields, [...RUN_FIELDS, 'jobs'])));
} else if (area === 'run' && verb === 'view' && args.length === 4 && args[3] === '--log-failed') {
  process.stdout.write(logOf(flag('job')));
} else if (area === 'release' && verb === 'list' && fields.length > 0) {
  process.stdout.write(JSON.stringify(releases.slice(0, Number(flag('limit'))).map((release) => picked(release, fields, RELEASE_FIELDS))));
} else {
  end(1, `not a call of Drey's: gh ${args.join(' ')}`);
}
