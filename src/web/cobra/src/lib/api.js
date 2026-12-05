const BASE = '/api';

async function request(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    // The API always answers JSON, but don't mask a useful HTTP error.
  }

  if (!response.ok || (data && data.ok === false)) {
    throw new Error(
      (data && data.error) || `Request failed (HTTP ${response.status})`,
    );
  }
  return data;
}

const post = (path, payload = {}) =>
  request(path, { method: 'POST', body: JSON.stringify(payload) });

export const api = {
  genres: () => request('/genres'),
  status: () => request('/status'),
  filter: (payload) => post('/filter', payload),
  random: () => post('/random'),
  queue: (payload) => post('/queue', payload),
  play: (payload = {}) => post('/play', payload),
  pause: () => post('/pause'),
  resume: () => post('/resume'),
  skip: () => post('/skip'),
  stop: () => post('/stop'),
  setVolume: (level) => post('/volume', { level }),
};

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}
