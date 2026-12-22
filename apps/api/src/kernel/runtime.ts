// The infrastructure one kernel instance works with. API, worker and every test build their own
// runtime; nothing in the kernel is a global singleton.
import type { Database } from '@billjack/db';
import type { Now } from './clock.ts';
import type { StorageAdapter } from './contract.ts';
import type { SecretKeyring } from './crypto/keyring.ts';
import type { JobSender } from './jobs/queue.ts';
import type { Logger } from './logger.ts';
import type { Mailer } from './mailer/mailer.ts';

/** The instance's own mail: what a process can do with system mail, and the address of the app. */
export interface SystemMailRuntime {
  /** Sends at once (worker); the API holds the enqueue-only mailer and enqueues instead. */
  readonly mailer: Mailer;
  /** `false`: no mail server is set up on this instance. */
  readonly configured: boolean;
  /** `PUBLIC_URL`: the base of every link in a mail. */
  readonly publicUrl: string;
}

export interface KernelRuntime {
  /** Pool of the `app` role: data access only, row-level security applies. */
  readonly db: Database;
  readonly jobs: JobSender;
  readonly storage: StorageAdapter;
  readonly keyring: SecretKeyring;
  readonly logger: Logger;
  readonly now: Now;
  readonly systemMail: SystemMailRuntime;
}
