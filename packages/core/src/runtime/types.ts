// Job runtime abstraction. Two impls share this shape so handler bodies are
// identical across editions (PRD §6.3, tech-stack §3 row "Workers").
//
//   community: BullMQ + Redis
//   cloud:     Inngest TS SDK

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | { [k: string]: JsonValue }
  | JsonValue[];

export interface JobStep {
  /**
   * Wraps a unit of work. In Inngest this is a durable step (memoized on
   * retry). In BullMQ this is a plain invocation — failures retry the whole
   * job. Use it anyway so the handler body is portable.
   */
  run<T>(id: string, fn: () => Promise<T>): Promise<T>;
  /**
   * Fan-out: emit an event that other jobs may subscribe to.
   */
  sendEvent<E extends EventBase = EventBase>(event: E): Promise<void>;
}

export interface JobContext<EventData = JsonValue> {
  step: JobStep;
  event: { name: string; data: EventData; ts: number };
  logger: Pick<Console, 'info' | 'warn' | 'error'>;
}

export interface EventBase {
  name: string;
  data: JsonValue;
}

export interface DefineJobOptions {
  id: string;
  // One of `event` or `cron` is required. (`event` for fan-in, `cron` for schedule.)
  event?: string;
  cron?: string;
  concurrency?: number;
}

export type JobHandler<EventData = JsonValue> = (
  ctx: JobContext<EventData>,
) => Promise<void> | void;

export interface RegisteredJob {
  options: DefineJobOptions;
  handler: JobHandler;
}

export interface JobRuntime {
  readonly kind: 'bullmq' | 'inngest';
  defineJob<E = JsonValue>(opts: DefineJobOptions, handler: JobHandler<E>): RegisteredJob;
  /** Send an event from outside any job (e.g., from an HTTP handler). */
  sendEvent<E extends EventBase = EventBase>(event: E): Promise<void>;
  /** Boot workers, register crons, etc. Idempotent. */
  start(): Promise<void>;
  stop(): Promise<void>;
}
