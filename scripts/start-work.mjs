#!/usr/bin/env node
// start_work <branch>: start work on the issue a branch name points at.
// Branch names follow <type>/<issue-number>-<slug>, e.g. fix/42-truth-aint-it.
// Assigns the issue to you ("Assigned issue 42"), and creates and switches to
// the branch ("Creating branch `fix/42-truth-aint-it`").
// One parameter: the branch name.
// Part of the agent tooling in scripts/; not shipped in the app or bundle.
import { pathToFileURL } from 'node:url';
import { execOrThrow } from './lib/exec.mjs';
import { ERROR_PREFIX, errorMessage } from '../packages/core/src/errors.ts';

export function runStartWork(argv) {
  const branch = argv[0];
  const issue = branch ? /^[\w.-]+\/(\d+)-/.exec(branch)?.[1] : undefined;
  if (!issue) {
    console.error(`${ERROR_PREFIX}usage: node scripts/start-work.mjs <branch> with branch <type>/<issue-number>-<slug>`);
    return 1;
  }
  try {
    execOrThrow('gh', ['issue', 'edit', issue, '--add-assignee', '@me']);
    console.log(`Assigned issue ${issue}`);
    console.log(`Creating branch \`${branch}\``);
    execOrThrow('git', ['switch', '-c', branch]);
    return 0;
  } catch (error) {
    console.error(`${ERROR_PREFIX}${errorMessage(error)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runStartWork(process.argv.slice(2));
}
