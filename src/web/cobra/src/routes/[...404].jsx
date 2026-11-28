import { Title } from '@solidjs/meta';
import { httpStatus } from '@solidjs/web';
import { paths } from '../router';

// The catch-all route. httpStatus() is a no-op in the browser and takes
// effect when SSR is enabled; it runs in preload so the status code is set
// before the response head flushes.
export const route = {
  preload: () => httpStatus(404),
};

export default function NotFound() {
  return (
    <main class="mx-auto max-w-2xl px-4 py-20 sm:px-6">
      <Title>Not found — Cobra</Title>
      <p class="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-400">
        404
      </p>
      <h1 class="mt-2 text-4xl font-black tracking-tight">Page not found</h1>
      <p class="mt-3 text-sm text-zinc-400">
        That route is not part of the Cobra player.
      </p>
      <a
        href={paths()}
        class="mt-6 inline-block rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-zinc-950 no-underline hover:bg-emerald-300"
      >
        Back to discovery
      </a>
    </main>
  );
}
