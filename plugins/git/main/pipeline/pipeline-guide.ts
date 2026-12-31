/** When and how a model uses the pipeline tools. */
export const PIPELINE_GUIDE = `# The build pipeline of a project

git_pipeline reads the runs and releases of a repository of this workspace on GitHub, through the program \`gh\` and the user's own login. Everything here only reads: a run is started, cancelled or repeated by the user himself, on its page.

If the tools are not offered to you, the Web button is off, or this chat read something private. Say which: for the first he switches on Web, for the second he asks in a new chat.

- "Why is the pipeline red?": call git_pipeline with look "runs". It lists the latest runs and, for the newest that is red, its jobs and the end of the log of the failed steps. Name the failed step and quote the line that says why. The code is in the workspace: look there when the log names a file.
- Another run: look "run" with its id. An id is the long number after "run", not the number behind #.
- The end of the log does not say why: look "log" with the ids of the run and the job; part 2 is what stands before part 1.
- "Is the version out yet?": look "releases". If it is missing there, look at the runs: the one that makes the release may be at work or red.
- "Tell me when it is through": git_pipeline_watch. Without \`run\` it takes the one that is at work. Then you are done: the program looks every minute, and you are given the outcome in this chat. Tell him that Drey has to stay open for that; what ends while it is closed is told after the next start.
- "Stop watching": git_pipeline_unwatch.`;
