import { Inngest } from 'inngest';
import type {
  DefineJobOptions,
  EventBase,
  JobContext,
  JobHandler,
  JobRuntime,
  RegisteredJob,
} from './types.ts';

// Inngest backend (cloud edition). The handler body uses the same JobContext;
// we map step.run → inngest step.run (durable, memoized on retry) and
// step.sendEvent → inngest step.sendEvent. Cron crons mount via { cron } trigger.
//
// To serve these to Inngest in /apps/api, call `serve({ client, functions })`
// from "inngest/bun" with `getInngestFunctions(runtime)`.

export class InngestRuntime implements JobRuntime {
  readonly kind = 'inngest' as const;
  readonly client: Inngest;
  private readonly jobs: RegisteredJob[] = [];
  private builtFunctions: ReturnType<Inngest['createFunction']>[] = [];

  constructor(opts: { appId?: string; eventKey?: string; signingKey?: string } = {}) {
    this.client = new Inngest({
      id: opts.appId ?? 'insnews',
      eventKey: opts.eventKey ?? process.env.INNGEST_EVENT_KEY,
    });
  }

  defineJob<E>(opts: DefineJobOptions, handler: JobHandler<E>): RegisteredJob {
    if (!opts.event && !opts.cron) {
      throw new Error(`Job "${opts.id}" must specify event or cron`);
    }
    const job: RegisteredJob = { options: opts, handler: handler as JobHandler };
    this.jobs.push(job);
    return job;
  }

  async sendEvent<E extends EventBase>(event: E): Promise<void> {
    await this.client.send({ name: event.name, data: event.data as Record<string, unknown> });
  }

  async start(): Promise<void> {
    // Inngest is "serverful via HTTP" — the runtime is the /api/inngest endpoint.
    // We pre-build the functions list; the api app mounts them via `serve()`.
    this.builtFunctions = this.jobs.map((job) => this.buildFunction(job));
  }

  async stop(): Promise<void> {
    // Inngest has no long-lived workers to close.
  }

  functions(): ReturnType<Inngest['createFunction']>[] {
    if (this.builtFunctions.length === 0) {
      this.builtFunctions = this.jobs.map((job) => this.buildFunction(job));
    }
    return this.builtFunctions;
  }

  private buildFunction(job: RegisteredJob) {
    const trigger = job.options.cron
      ? { cron: job.options.cron }
      : { event: job.options.event as string };

    return this.client.createFunction(
      {
        id: job.options.id,
        concurrency: job.options.concurrency,
        triggers: [trigger],
      },
      async ({ event, step }: { event: unknown; step: unknown }) => {
        const evt = event as { name?: string; data?: unknown } | undefined;
        const s = step as {
          run: <T>(id: string, fn: () => Promise<T>) => Promise<T>;
          sendEvent: (
            id: string,
            payload: { name: string; data: Record<string, unknown> },
          ) => Promise<unknown>;
        };
        const ctx: JobContext = {
          event: {
            name: evt?.name ?? `cron:${job.options.id}`,
            data: (evt?.data as never) ?? null,
            ts: Date.now(),
          },
          step: {
            run: (id, fn) => s.run(id, fn),
            sendEvent: async <E extends EventBase>(e: E) => {
              await s.sendEvent(`emit:${e.name}`, {
                name: e.name,
                data: e.data as Record<string, unknown>,
              });
            },
          },
          logger: {
            info: (...a) => console.info(`[${job.options.id}]`, ...a),
            warn: (...a) => console.warn(`[${job.options.id}]`, ...a),
            error: (...a) => console.error(`[${job.options.id}]`, ...a),
          },
        };
        await job.handler(ctx);
      },
    );
  }
}
