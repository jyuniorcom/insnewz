export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-16">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">InsNews</h1>
        <p className="text-neutral-600 dark:text-neutral-400">
          AI agent for Indian stock market news. Phase 0 scaffold.
        </p>
      </header>
      <section className="space-y-2 text-sm">
        <p>Sign in to access your feed.</p>
        <a
          href="/sign-in"
          className="inline-block rounded-md bg-neutral-900 px-3 py-1.5 text-white hover:opacity-90 dark:bg-white dark:text-neutral-900"
        >
          Sign in
        </a>
      </section>
    </main>
  );
}
