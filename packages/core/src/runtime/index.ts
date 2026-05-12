import { BullMqRuntime } from './bullmq.ts';
import { InngestRuntime } from './inngest.ts';
import type { JobRuntime } from './types.ts';

export * from './types.ts';
export { BullMqRuntime, InngestRuntime };

export type Edition = 'community' | 'cloud';

export function createRuntime(edition: Edition = readEdition()): JobRuntime {
  return edition === 'cloud' ? new InngestRuntime() : new BullMqRuntime();
}

function readEdition(): Edition {
  const e = (process.env.EDITION ?? 'community') as Edition;
  return e === 'cloud' ? 'cloud' : 'community';
}
