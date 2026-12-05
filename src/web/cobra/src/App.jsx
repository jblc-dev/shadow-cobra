import { Title } from '@solidjs/meta';
import { Errored, Loading } from 'solid-js';
import { paths, Router } from './router';
import './App.css';

function LoadingScreen() {
  return (
    <main class="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      <div class="animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8">
        <div class="h-3 w-28 rounded bg-zinc-800" />
        <div class="mt-5 h-8 w-2/3 rounded bg-zinc-800" />
        <div class="mt-3 h-4 w-1/2 rounded bg-zinc-800" />
      </div>
    </main>
  );
}

export default function App() {
  return (
    <Router>
      {(props) => (
        <>
          <Title>Cobra — discover new music</Title>
          <div class="min-h-screen bg-zinc-950 text-zinc-100">
            <header class="border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur">
              <div class="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
                <a
                  href={paths()}
                  class="group flex items-center gap-3 text-zinc-100 no-underline"
                >
                  <span class="grid h-9 w-9 place-items-center rounded-xl bg-emerald-400 text-lg font-black text-zinc-950 transition-transform group-hover:-rotate-6">
                    C
                  </span>
                  <span>
                    <span class="block text-sm font-black uppercase tracking-[0.24em]">
                      Cobra
                    </span>
                    <span class="block text-[11px] text-zinc-500">
                      new music, not the same loop
                    </span>
                  </span>
                </a>
                <span class="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-[11px] font-medium uppercase tracking-widest text-zinc-500">
                  local player
                </span>
              </div>
            </header>

            <Errored
              fallback={(err, reset) => (
                <main class="mx-auto max-w-2xl px-4 py-16 sm:px-6">
                  <div class="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6">
                    <h1 class="text-xl font-bold text-rose-200">
                      Can't reach the Cobra backend
                    </h1>
                    <p class="mt-2 text-sm text-rose-100/80">{String(err())}</p>
                    <p class="mt-4 text-sm text-zinc-400">
                      Start it with <code>cobra-gui</code>, or run{' '}
                      <code>.venv/bin/python -m backend.web.server --no-browser</code>{' '}
                      and reload.
                    </p>
                    <button
                      type="button"
                      onClick={reset}
                      class="mt-5 cursor-pointer rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-zinc-950 hover:bg-emerald-300"
                    >
                      Try again
                    </button>
                  </div>
                </main>
              )}
            >
              <Loading fallback={<LoadingScreen />}>{props.children}</Loading>
            </Errored>
          </div>
        </>
      )}
    </Router>
  );
}
