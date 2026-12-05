import { Title } from '@solidjs/meta';
import {
  For,
  Show,
  createMemo,
  createSignal,
  createStore,
  onSettled,
} from 'solid-js';
import { api, formatDuration } from '../lib/api';

const FILTERS = {
  popularity: {
    label: 'Popularity',
    min: 0,
    max: 100,
    step: 1,
    format: (low, high) => `${Math.round(low)}–${Math.round(high)}`,
  },
  danceability: {
    label: 'Danceability',
    min: 0,
    max: 1,
    step: 0.01,
    format: (low, high) =>
      `${Math.round(low * 100)}–${Math.round(high * 100)}%`,
  },
  energy: {
    label: 'Energy',
    min: 0,
    max: 1,
    step: 0.01,
    format: (low, high) =>
      `${Math.round(low * 100)}–${Math.round(high * 100)}%`,
  },
  tempo: {
    label: 'Tempo',
    min: 0,
    max: 300,
    step: 1,
    format: (low, high) => `${Math.round(low)}–${Math.round(high)} BPM`,
  },
  year: {
    label: 'Year',
    min: 1900,
    max: 2024,
    step: 1,
    format: (low, high) => `${Math.round(low)}–${Math.round(high)}`,
  },
};

function RangeField(props) {
  return (
    <div>
      <div class="flex items-baseline justify-between gap-2">
        <span class="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          {props.label}
        </span>
        <span class="font-mono text-xs text-zinc-300">
          {props.format(props.low, props.high)}
        </span>
      </div>
      <div class="mt-2 flex items-center gap-2">
        <input
          type="range"
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.low}
          aria-label={`${props.label} minimum`}
          onInput={(event) =>
            props.onChange(0, Number(event.currentTarget.value))
          }
          class="min-w-0 flex-1 accent-emerald-400"
        />
        <input
          type="range"
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.high}
          aria-label={`${props.label} maximum`}
          onInput={(event) =>
            props.onChange(1, Number(event.currentTarget.value))
          }
          class="min-w-0 flex-1 accent-emerald-400"
        />
      </div>
    </div>
  );
}

function Stat(props) {
  return (
    <div class="rounded-lg bg-zinc-950/60 px-3 py-2">
      <p class="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
        {props.label}
      </p>
      <p class="mt-1 text-sm font-bold text-zinc-200">{props.value}</p>
    </div>
  );
}

export default function Home() {
  const genreData = createMemo(() => api.genres());
  const genreGroups = createMemo(() => {
    const groups = new Map();
    for (const genre of genreData().genres) {
      let group = groups.get(genre.supergenre);
      if (!group) {
        group = {
          id: genre.supergenre,
          label: genre.supergenre_label,
          genres: [],
        };
        groups.set(genre.supergenre, group);
      }
      group.genres.push(genre);
    }
    return [...groups.values()];
  });
  const defaultGenreId = createMemo(() => genreData().default_genre_id);

  const [filters, setFilters] = createStore({
    genre: '',
    popularity: [0, 100],
    danceability: [0, 1],
    energy: [0, 1],
    tempo: [0, 300],
    year: [1999, 2020],
  });

  const [status, setStatus] = createSignal(null);
  const [offline, setOffline] = createSignal(false);
  const [track, setTrack] = createSignal(null);
  const [result, setResult] = createSignal(null);
  const [busy, setBusy] = createSignal('');
  const [error, setError] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [search, setSearch] = createSignal('');

  const current = createMemo(() => status()?.current ?? null);
  const playerState = createMemo(() => {
    if (offline()) return 'Offline';
    const state = status();
    if (!state) return 'Connecting';
    if (state.playing) return 'Playing';
    if (state.paused) return 'Paused';
    return 'Idle';
  });
  const stateDot = createMemo(() => {
    if (offline()) return 'bg-rose-400';
    const state = status();
    if (!state) return 'bg-zinc-500';
    if (state.playing) return 'bg-emerald-400';
    if (state.paused) return 'bg-amber-400';
    return 'bg-zinc-500';
  });

  async function refreshStatus() {
    try {
      setStatus(await api.status());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }

  onSettled(() => {
    let stopped = false;
    refreshStatus();
    const timer = setInterval(() => {
      if (!stopped) refreshStatus();
    }, 2500);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  });

  async function perform(label, task) {
    if (busy()) return;
    setBusy(label);
    setError('');
    setNotice('');
    try {
      const message = await task();
      if (message) setNotice(message);
      await refreshStatus();
    } catch (caught) {
      setError(caught?.message || String(caught));
    } finally {
      setBusy('');
    }
  }

  function setRange(key, index, value) {
    const meta = FILTERS[key];
    const clamped = Math.max(meta.min, Math.min(meta.max, value));
    setFilters((draft) => {
      const pair = draft[key];
      if (index === 0) pair[0] = Math.min(clamped, pair[1]);
      else pair[1] = Math.max(clamped, pair[0]);
    });
  }

  function buildPayload() {
    return {
      genre: filters.genre || defaultGenreId(),
      popularity: [filters.popularity[0], filters.popularity[1]],
      danceability: [filters.danceability[0], filters.danceability[1]],
      energy: [filters.energy[0], filters.energy[1]],
      tempo: [filters.tempo[0], filters.tempo[1]],
      year: [filters.year[0], filters.year[1]],
    };
  }

  function applyFilters() {
    return perform('filter', async () => {
      const summary = await api.filter(buildPayload());
      setResult(summary);
      return `${summary.count.toLocaleString()} tracks match these filters.`;
    });
  }

  function discover() {
    return perform('discover', async () => {
      const summary = await api.filter(buildPayload());
      setResult(summary);
      if (summary.count === 0) {
        setTrack(null);
        throw new Error(
          'No tracks match these filters. Widen the ranges or pick another genre.',
        );
      }
      const picked = await api.random();
      setTrack(picked.track);
      return `Found ${summary.count.toLocaleString()} matches — here's one.`;
    });
  }

  function queueTrack(item) {
    return perform('queue', async () => {
      const next = await api.queue({ track_id: item.track_id });
      setStatus(next);
      return `Queued “${item.track_name}”.`;
    });
  }

  function playTrack(item) {
    return perform('play', async () => {
      const next = await api.play({ track_id: item.track_id });
      setStatus(next);
      const playingNow = next.current?.track?.track_id === item.track_id;
      return playingNow
        ? `Playing “${item.track_name}”.`
        : `Queued “${item.track_name}” to play next.`;
    });
  }

  function playerAction(label, action, message) {
    return perform(label, async () => {
      const next = await action();
      if (next && 'playing' in next) setStatus(next);
      return message;
    });
  }

  function queueSearch(playNow = false) {
    const value = search().trim();
    if (!value) return;
    return perform(playNow ? 'search-play' : 'search-queue', async () => {
      const next = playNow
        ? await api.play({ query: value })
        : await api.queue({ query: value });
      setStatus(next);
      setSearch('');
      if (!playNow) return `Queued “${value}”.`;
      return next.current?.query === value
        ? `Playing “${value}”.`
        : `Queued “${value}” to play next.`;
    });
  }

  function changeVolume(level) {
    return perform('volume', async () => {
      const next = await api.setVolume(level);
      setStatus(next);
    });
  }

  return (
    <main class="mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6">
      <Title>Discover — Cobra</Title>

      <section class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-400">
            Music discovery
          </p>
          <h1 class="mt-2 max-w-2xl text-4xl font-black tracking-tight sm:text-5xl">
            Find your next favorite.
          </h1>
          <p class="mt-3 max-w-2xl text-sm leading-6 text-zinc-400">
            Filter a Musicmap genre by era and feel, then let the graph pick
            something you have not heard yet. Tracks stream through the local
            player.
          </p>
        </div>
        <div class="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300">
          <span class={['h-2 w-2 rounded-full', stateDot()]} />
          {playerState()}
          <span class="text-zinc-600">·</span>
          <span class="text-zinc-500">{status()?.queued ?? 0} queued</span>
        </div>
      </section>

      <Show when={offline()}>
        <div class="mt-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
          Lost contact with the backend. Is <code>cobra-gui</code> still running?
        </div>
      </Show>

      <Show when={error()}>
        <div class="mt-6 flex items-start justify-between gap-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          <span>{error()}</span>
          <button
            type="button"
            onClick={() => setError('')}
            class="cursor-pointer text-xs font-bold uppercase tracking-wider text-rose-300 hover:text-rose-100"
          >
            Dismiss
          </button>
        </div>
      </Show>

      <Show when={notice()}>
        <div class="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
          {notice()}
        </div>
      </Show>

      <div class="mt-8 grid gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)]">
        <section class="space-y-6">
          <div class="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div class="flex items-center justify-between gap-3">
              <h2 class="text-xs font-bold uppercase tracking-[0.2em] text-zinc-500">
                Now playing
              </h2>
              <Show when={(status()?.buffered ?? 0) > 0}>
                <span class="text-[11px] text-zinc-500">
                  {status()?.buffered} buffered
                </span>
              </Show>
            </div>

            <Show
              when={current()}
              fallback={
                <div class="mt-4 rounded-xl border border-dashed border-zinc-800 p-5 text-sm text-zinc-500">
                  Nothing is playing. Find a track and hit play.
                </div>
              }
            >
              {(item) => (
                <div class="mt-4">
                  <p class="text-2xl font-black tracking-tight">
                    {item().track?.track_name ?? item().query}
                  </p>
                  <p class="mt-1 text-sm text-zinc-400">
                    {item().track
                      ? `${item().track.artist_name} · ${item().track.year} · ${item().track.genre}`
                      : 'Queued search'}
                  </p>
                </div>
              )}
            </Show>

            <div class="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!!busy()}
                onClick={() =>
                  playerAction(
                    'play',
                    () => api.play(),
                    status()?.paused ? 'Resumed.' : 'Playback started.',
                  )
                }
                class="cursor-pointer rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-zinc-950 transition-colors hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {status()?.paused ? 'Resume' : 'Play'}
              </button>
              <button
                type="button"
                disabled={!!busy() || !status()?.playing}
                onClick={() =>
                  playerAction('pause', () => api.pause(), 'Paused.')
                }
                class="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Pause
              </button>
              <button
                type="button"
                disabled={!!busy()}
                onClick={() =>
                  playerAction('skip', () => api.skip(), 'Skipped.')
                }
                class="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Skip
              </button>
              <button
                type="button"
                disabled={!!busy()}
                onClick={() =>
                  playerAction('stop', () => api.stop(), 'Stopped.')
                }
                class="cursor-pointer rounded-lg border border-zinc-800 bg-transparent px-4 py-2 text-sm font-semibold text-zinc-400 transition-colors hover:border-rose-500/50 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Stop
              </button>
            </div>

            <Show when={status() && !status().mpv_available}>
              <p class="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                mpv was not found on PATH. Install mpv to hear playback.
              </p>
            </Show>

            <label class="mt-5 block">
              <span class="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-500">
                <span>Volume</span>
                <span class="font-mono text-zinc-300">
                  {status()?.volume ?? 100}%
                </span>
              </span>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={status()?.volume ?? 100}
                onChange={(event) =>
                  changeVolume(Number(event.currentTarget.value))
                }
                class="mt-2 w-full accent-emerald-400"
              />
            </label>
          </div>

          <div class="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <h2 class="text-xs font-bold uppercase tracking-[0.2em] text-zinc-500">
              Queue something else
            </h2>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                queueSearch(false);
              }}
              class="mt-4 flex gap-2"
            >
              <input
                type="text"
                value={search()}
                onInput={(event) => setSearch(event.currentTarget.value)}
                placeholder="Artist or track name"
                class="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={!!busy() || !search().trim()}
                class="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Queue
              </button>
              <button
                type="button"
                disabled={!!busy() || !search().trim()}
                onClick={() => queueSearch(true)}
                class="cursor-pointer rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-zinc-950 transition-colors hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Play
              </button>
            </form>
            <p class="mt-3 text-xs leading-5 text-zinc-500">
              Anything you type is searched on YouTube with yt-dlp and played
              through mpv on this machine.
            </p>
          </div>
        </section>

        <section class="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="text-xs font-bold uppercase tracking-[0.2em] text-zinc-500">
              Discover
            </h2>
            <span class="text-[11px] text-zinc-500">
              {genreData().genres.length} genres in the graph
            </span>
          </div>

          <div class="mt-5 space-y-5">
            <label class="block">
              <span class="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Musicmap genre
              </span>
              <select
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setFilters((draft) => {
                    draft.genre = value;
                  });
                }}
                class="mt-2 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 outline-none focus:border-emerald-400"
              >
                <For each={genreGroups()}>
                  {(group) => (
                    <optgroup label={group.label}>
                      <For each={group.genres}>
                        {(genre) => (
                          <option
                            value={genre.id}
                            selected={
                              genre.id === (filters.genre || defaultGenreId())
                            }
                          >
                            {genre.label}
                          </option>
                        )}
                      </For>
                    </optgroup>
                  )}
                </For>
              </select>
            </label>

            <div class="grid gap-5 sm:grid-cols-2">
              <RangeField
                label={FILTERS.year.label}
                min={FILTERS.year.min}
                max={FILTERS.year.max}
                step={FILTERS.year.step}
                low={filters.year[0]}
                high={filters.year[1]}
                format={FILTERS.year.format}
                onChange={(index, value) => setRange('year', index, value)}
              />
              <RangeField
                label={FILTERS.popularity.label}
                min={FILTERS.popularity.min}
                max={FILTERS.popularity.max}
                step={FILTERS.popularity.step}
                low={filters.popularity[0]}
                high={filters.popularity[1]}
                format={FILTERS.popularity.format}
                onChange={(index, value) =>
                  setRange('popularity', index, value)
                }
              />
              <RangeField
                label={FILTERS.danceability.label}
                min={FILTERS.danceability.min}
                max={FILTERS.danceability.max}
                step={FILTERS.danceability.step}
                low={filters.danceability[0]}
                high={filters.danceability[1]}
                format={FILTERS.danceability.format}
                onChange={(index, value) =>
                  setRange('danceability', index, value)
                }
              />
              <RangeField
                label={FILTERS.energy.label}
                min={FILTERS.energy.min}
                max={FILTERS.energy.max}
                step={FILTERS.energy.step}
                low={filters.energy[0]}
                high={filters.energy[1]}
                format={FILTERS.energy.format}
                onChange={(index, value) => setRange('energy', index, value)}
              />
              <RangeField
                label={FILTERS.tempo.label}
                min={FILTERS.tempo.min}
                max={FILTERS.tempo.max}
                step={FILTERS.tempo.step}
                low={filters.tempo[0]}
                high={filters.tempo[1]}
                format={FILTERS.tempo.format}
                onChange={(index, value) => setRange('tempo', index, value)}
              />
            </div>
          </div>

          <div class="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!!busy()}
              onClick={discover}
              class="cursor-pointer rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-zinc-950 transition-colors hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy() === 'discover' ? 'Searching…' : 'Surprise me'}
            </button>
            <button
              type="button"
              disabled={!!busy()}
              onClick={applyFilters}
              class="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy() === 'filter' ? 'Filtering…' : 'Count matches'}
            </button>
          </div>

          <Show when={result()}>
            {(summary) => (
              <div class="mt-5">
                <p class="text-sm text-zinc-300">
                  <span class="font-bold text-zinc-100">
                    {summary().count.toLocaleString()}
                  </span>{' '}
                  tracks match
                </p>
                <div class="mt-2 flex flex-wrap gap-1.5">
                  <For each={summary().genres.slice(0, 8)}>
                    {(genre) => (
                      <span class="rounded-full border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-400">
                        {genre}
                      </span>
                    )}
                  </For>
                  <Show when={summary().genres.length > 8}>
                    <span class="rounded-full border border-zinc-800 px-2.5 py-1 text-[11px] text-zinc-500">
                      +{summary().genres.length - 8} more
                    </span>
                  </Show>
                </div>
              </div>
            )}
          </Show>

          <Show
            when={track()}
            fallback={
              <div class="mt-6 rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
                Pick a genre and hit{' '}
                <span class="font-semibold text-zinc-300">Surprise me</span> to
                roll a track.
              </div>
            }
          >
            {(picked) => (
              <article class="mt-6 rounded-xl border border-emerald-400/30 bg-zinc-950/40 p-5">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p class="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-300">
                      {picked().genre}
                    </p>
                    <h3 class="mt-2 text-2xl font-black tracking-tight">
                      {picked().track_name}
                    </h3>
                    <p class="mt-1 text-sm text-zinc-400">
                      {picked().artist_name} · {picked().year}
                    </p>
                  </div>
                  <span class="rounded-full bg-zinc-900 px-3 py-1 text-xs font-semibold text-zinc-300">
                    {formatDuration(picked().duration_ms)}
                  </span>
                </div>

                <div class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat label="Popularity" value={`${picked().popularity}%`} />
                  <Stat
                    label="Dance"
                    value={`${Math.round(picked().danceability * 100)}%`}
                  />
                  <Stat
                    label="Energy"
                    value={`${Math.round(picked().energy * 100)}%`}
                  />
                  <Stat
                    label="Tempo"
                    value={`${Math.round(picked().tempo)} BPM`}
                  />
                </div>

                <div class="mt-5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!!busy()}
                    onClick={() => playTrack(picked())}
                    class="cursor-pointer rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-zinc-950 transition-colors hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Play now
                  </button>
                  <button
                    type="button"
                    disabled={!!busy()}
                    onClick={() => queueTrack(picked())}
                    class="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Queue
                  </button>
                </div>
              </article>
            )}
          </Show>
        </section>
      </div>
    </main>
  );
}
