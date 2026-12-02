// pnpm dev: the client and the server together. With a stdin that is not a terminal (the Browser pane of the Claude app)
// pnpm -r --parallel hung for good, with no port open and no error, so it gets none there; in a terminal nothing changes.
import { spawn } from 'node:child_process';

const dev = spawn('pnpm -r --parallel dev', { stdio: [process.stdin.isTTY ? 'inherit' : 'ignore', 'inherit', 'inherit'], shell: true });
dev.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0))); // killed by a signal is a failure, not a clean exit
