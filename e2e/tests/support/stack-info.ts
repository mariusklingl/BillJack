// What a journey needs to reach behind the stack: the worker's clock and the job queue. The stack
// (stack/start-api.mjs) writes its connection data to e2e/.cache/ and removes it when it stops.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E_API_PORT } from '../../ports.ts';

const e2eRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export type StackInfo = {
  databaseUrl: string;
  fileStorageDir: string;
  masterKey: string;
  publicUrl: string;
  fakeAiUrl: string;
  clockFile: string;
};

export function stackInfo(): StackInfo {
  return JSON.parse(
    readFileSync(resolve(e2eRoot, `.cache/stack-${String(E2E_API_PORT)}.json`), 'utf8'),
  ) as StackInfo;
}

/** The worker's clock runs this many days ahead of the real time (0 = real time). */
export function setWorkerClockDays(days: number): void {
  writeFileSync(stackInfo().clockFile, String(days * 86_400_000));
}

/** Puts a job on the queue, as the cron would; the worker (with its clock) runs it. */
export function enqueueJob(name: string, data: object = {}): void {
  execFileSync(
    'node',
    [resolve(e2eRoot, 'stack/run-job.mjs'), stackInfo().databaseUrl, name, JSON.stringify(data)],
    { stdio: 'pipe' },
  );
}
