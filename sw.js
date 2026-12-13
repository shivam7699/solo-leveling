/* Solo Leveling service worker
 * - App files: network first (always fresh when online), cached copy when offline.
 * - CDN files (Tailwind, Chart.js, fonts): stale-while-revalidate, so the app also opens offline.
 * Bump VERSION to drop old caches after changing the precache list.
 */
const VERSION = 'v1';
const CORE_CACHE = `sl-core-${VERSION}`;
const CDN_CACHE = `sl-cdn-${VERSION}`;

const CORE_FILES = [
    './',
    './index.html',
    './manifest.webmanifest',
    './icons/icon.svg',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './styles/theme.css',
    './styles/components.css',
    './styles/modals.css',
    './js/main.js',
    './js/core/dates.js',
    './js/core/levels.js',
    './js/core/state.js',
    './js/features/backup.js',
    './js/features/gamification.js',
    './js/features/goals.js',
    './js/features/habits.js',
    './js/features/icons.js',
    './js/features/reminders.js',
    './js/ui/chartsView.js',
    './js/ui/goalsView.js',
    './js/ui/habitsView.js',
    './js/ui/linkPicker.js',
    './js/ui/playerView.js',
    './js/ui/reminderView.js'
];

// Same URLs as index.html, fetched once at install so the first offline start works.
const CDN_FILES = [
    'https://cdn.tailwindcss.com',
    'https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js',
    'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap'
];

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const core = await caches.open(CORE_CACHE);
        await core.addAll(CORE_FILES);

        // Best effort: a failed CDN request must not block installing the app itself.
        const cdn = await caches.open(CDN_CACHE);
        await Promise.allSettled(CDN_FILES.map(async url => {
            const response = await fetch(url, { mode: 'no-cors' });
            await cdn.put(url, response);
        }));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keep = new Set([CORE_CACHE, CDN_CACHE]);
        const names = await caches.keys();
        await Promise.all(names.filter(n => n.startsWith('sl-') && !keep.has(n)).map(n => caches.delete(n)));
        await self.clients.claim();
    })());
});

async function networkFirst(request) {
    const cache = await caches.open(CORE_CACHE);
    try {
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
    } catch (error) {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') {
            const shell = await cache.match('./index.html');
            if (shell) return shell;
        }
        throw error;
    }
}

async function staleWhileRevalidate(request) {
    const cache = await caches.open(CDN_CACHE);
    const cached = await cache.match(request);
    const refresh = fetch(request)
        .then(response => {
            if (response.ok || response.type === 'opaque') cache.put(request, response.clone());
            return response;
        })
        .catch(() => cached);
    return cached || refresh;
}

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (!/^https?:$/.test(url.protocol)) return;

    if (url.origin === self.location.origin) {
        event.respondWith(networkFirst(request));
    } else {
        event.respondWith(staleWhileRevalidate(request));
    }
});

// Tapping a reminder notification brings the app to the front (or opens it).
self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of windows) {
            if ('focus' in client) return client.focus();
        }
        return self.clients.openWindow('./');
    })());
});
