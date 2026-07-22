import { openSync, closeSync, unlinkSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const RETRY_DELAY_MS = 50;
const MAX_WAIT_MS = 10_000;

/**
 * Cross-process mutex for coordinating Playwright's parallel workers, which
 * are separate OS processes and can't share an in-memory lock. Uses exclusive
 * file creation ('wx' fails atomically with EEXIST if the file already exists)
 * as the lock primitive, so no extra dependency is needed.
 *
 * Used anywhere multiple workers might read-modify-write the same file on
 * disk: the booking ledger and the fallback slot-claim list.
 */
export async function withFileLock<T>(lockPath: string, fn: () => Promise<T> | T): Promise<T> {
  // The lock file lives in the same directory as the data it guards; that
  // directory may not exist yet on the first write of a run, and exclusive
  // creation ('wx') fails with ENOENT rather than creating parents.
  mkdirSync(dirname(lockPath), { recursive: true });

  const start = Date.now();
  for (;;) {
    try {
      const fd = openSync(lockPath, 'wx');
      try {
        return await fn();
      } finally {
        closeSync(fd);
        unlinkSync(lockPath);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (Date.now() - start > MAX_WAIT_MS) {
        throw new Error(`Timed out after ${MAX_WAIT_MS}ms waiting for lock: ${lockPath}`);
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}
