import { Queue, QueueEvents, Worker } from 'bullmq';
import IORedis, { type Redis } from 'ioredis';
import type {
  DefineJobOptions,
  EventBase,
  JobContext,
  JobHandler,
  JobRuntime,
  RegisteredJob,
} from './types.ts';

const EVENT_QUEUE = 'events';

export class BullMqRuntime implements JobRuntime {
  readonly kind = 'bullmq' as const;
  private readonly redis: Redis;
  private readonly jobs: RegisteredJob[] = [];
  private readonly workers: Worker[] = [];
  private readonly queues = new Map<string, Queue>();
  private eventsWorker: Worker | undefined;
  private started = false;

  constructor(redisUrl: string = requireEnv('REDIS_URL')) {
    this.redis = new IORedis(redisUrl, { maxRetriesPerRequest: null });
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
    const q = this.getQueue(EVENT_QUEUE);
    await q.add(event.name, event, { removeOnComplete: 1000, removeOnFail: 5000 });
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    // Schedule crons as repeatable jobs on per-job queues.
    for (const job of this.jobs) {
      if (job.options.cron) {
        const q = this.getQueue(`cron-${job.options.id}`);
        await q.add(
          job.options.id,
          { kind: 'cron', id: job.options.id },
          { repeat: { pattern: job.options.cron }, removeOnComplete: 100, removeOnFail: 100 },
        );
        const worker = new Worker(
          q.name,
          async (bjob) => {
            await runHandler(job, {
              event: { name: `cron:${job.options.id}`, data: bjob.data, ts: Date.now() },
              step: makeStep(this),
            });
          },
          { connection: this.redis, concurrency: job.options.concurrency ?? 1 },
        );
        this.workers.push(worker);
      }
    }

    // Single worker drains the shared event queue and dispatches to subscribers.
    const eventQueue = this.getQueue(EVENT_QUEUE);
    new QueueEvents(eventQueue.name, { connection: this.redis });
    this.eventsWorker = new Worker(
      eventQueue.name,
      async (bjob) => {
        const event = bjob.data as EventBase;
        const subs = this.jobs.filter((j) => j.options.event === event.name);
        for (const sub of subs) {
          await runHandler(sub, {
            event: { name: event.name, data: event.data, ts: Date.now() },
            step: makeStep(this),
          });
        }
      },
      { connection: this.redis, concurrency: 4 },
    );
  }

  async stop(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.close()));
    if (this.eventsWorker) await this.eventsWorker.close();
    await Promise.all([...this.queues.values()].map((q) => q.close()));
    await this.redis.quit();
  }

  private getQueue(name: string): Queue {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, { connection: this.redis });
      this.queues.set(name, q);
    }
    return q;
  }
}

function makeStep(runtime: BullMqRuntime): JobContext['step'] {
  return {
    async run<T>(_id: string, fn: () => Promise<T>): Promise<T> {
      return fn();
    },
    async sendEvent<E extends EventBase>(event: E): Promise<void> {
      await runtime.sendEvent(event);
    },
  };
}

async function runHandler(
  job: RegisteredJob,
  partial: Pick<JobContext, 'event' | 'step'>,
): Promise<void> {
  const ctx: JobContext = {
    ...partial,
    logger: {
      info: (...a) => console.info(`[${job.options.id}]`, ...a),
      warn: (...a) => console.warn(`[${job.options.id}]`, ...a),
      error: (...a) => console.error(`[${job.options.id}]`, ...a),
    },
  };
  await job.handler(ctx);
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}
