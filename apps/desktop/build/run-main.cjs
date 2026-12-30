// Shared tail for the packaging verification scripts: report failures the AGENTS.md way.
'use strict';

const process = require('node:process');

/**
 * Runs a verification main and reports a failure as `[drone-path] ERROR` with exit code 1.
 * @param {(argument?: string) => Promise<void>} main
 */
function runMain(main) {
  main(process.argv[2]).catch((error) => {
    process.stderr.write(`[drone-path] ERROR: ${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { runMain };
