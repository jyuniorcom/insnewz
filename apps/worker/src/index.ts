import { createRuntime, registerHeartbeat } from '@insnews/core';

const edition = (process.env.EDITION ?? 'community') as 'community' | 'cloud';
const runtime = createRuntime(edition);

// Phase 0: single wiring-test job.
registerHeartbeat(runtime);

// Phase 1 jobs will be registered here:
//   registerPollSources(runtime);
//   registerFilterAndRoute(runtime);
//   registerAnalyzeAndPush(runtime);
//   registerSendDigests(runtime);

await runtime.start();
console.info(`[worker] started runtime=${runtime.kind} edition=${edition}`);

const shutdown = async (sig: string) => {
  console.info(`[worker] ${sig} — stopping`);
  await runtime.stop();
  process.exit(0);
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
