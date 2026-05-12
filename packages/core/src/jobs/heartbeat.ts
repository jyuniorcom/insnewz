import type { JobRuntime } from '../runtime/index.ts';

// Phase 0 wiring test. Logs every 60s. Replaced by real jobs in Phase 1
// (pollSources, filterAndRoute, analyzeAndPush, sendDigests).
export function registerHeartbeat(runtime: JobRuntime): void {
  runtime.defineJob({ id: 'heartbeat', cron: '* * * * *' }, async (ctx) => {
    ctx.logger.info('heartbeat', { runtime: runtime.kind, ts: ctx.event.ts });
  });
}
