/**
 * @file sw.js
 * @description Service Worker for Flux Workspace.
 * Handles offline caching of core assets and libraries (KaTeX, PDF.js).
 * Uses a pure "Cache-First" strategy for static assets; updates are delivered via CACHE_NAME versioning.
 */

const CACHE_NAME = 'flux-core-v123';
const ASSETS = [
    './', 
    './index.html', 
    './offline.html',
    './app.js', 
    './manifest.json',
    './style.css',
    './js/whiteboard.js',
    './js/pdf-viewer.js',
    './js/gemini-viewer.js',
    './js/shortcuts.js',
    './js/timers.js',
    
    // External Libraries (Local)
    './lib/katex/katex.min.css',
    './lib/katex/katex.min.js',
    './lib/marked/marked.min.js',
    './lib/pdfjs/pdf.min.js',
    './lib/pdfjs/pdf.worker.min.js',
    './lib/jszip/jszip.min.js',
    './lib/pdf-lib/pdf-lib.min.js',
    
    // KaTeX Fonts (Essential for math rendering)
    './lib/katex/fonts/KaTeX_AMS-Regular.ttf',
    './lib/katex/fonts/KaTeX_AMS-Regular.woff',
    './lib/katex/fonts/KaTeX_AMS-Regular.woff2',
    './lib/katex/fonts/KaTeX_Caligraphic-Bold.ttf',
    './lib/katex/fonts/KaTeX_Caligraphic-Bold.woff',
    './lib/katex/fonts/KaTeX_Caligraphic-Bold.woff2',
    './lib/katex/fonts/KaTeX_Caligraphic-Regular.ttf',
    './lib/katex/fonts/KaTeX_Caligraphic-Regular.woff',
    './lib/katex/fonts/KaTeX_Caligraphic-Regular.woff2',
    './lib/katex/fonts/KaTeX_Fraktur-Bold.ttf',
    './lib/katex/fonts/KaTeX_Fraktur-Bold.woff',
    './lib/katex/fonts/KaTeX_Fraktur-Bold.woff2',
    './lib/katex/fonts/KaTeX_Fraktur-Regular.ttf',
    './lib/katex/fonts/KaTeX_Fraktur-Regular.woff',
    './lib/katex/fonts/KaTeX_Fraktur-Regular.woff2',
    './lib/katex/fonts/KaTeX_Main-Bold.ttf',
    './lib/katex/fonts/KaTeX_Main-Bold.woff',
    './lib/katex/fonts/KaTeX_Main-Bold.woff2',
    './lib/katex/fonts/KaTeX_Main-BoldItalic.ttf',
    './lib/katex/fonts/KaTeX_Main-BoldItalic.woff',
    './lib/katex/fonts/KaTeX_Main-BoldItalic.woff2',
    './lib/katex/fonts/KaTeX_Main-Italic.ttf',
    './lib/katex/fonts/KaTeX_Main-Italic.woff',
    './lib/katex/fonts/KaTeX_Main-Italic.woff2',
    './lib/katex/fonts/KaTeX_Main-Regular.ttf',
    './lib/katex/fonts/KaTeX_Main-Regular.woff',
    './lib/katex/fonts/KaTeX_Main-Regular.woff2',
    './lib/katex/fonts/KaTeX_Math-BoldItalic.ttf',
    './lib/katex/fonts/KaTeX_Math-BoldItalic.woff',
    './lib/katex/fonts/KaTeX_Math-BoldItalic.woff2',
    './lib/katex/fonts/KaTeX_Math-Italic.ttf',
    './lib/katex/fonts/KaTeX_Math-Italic.woff',
    './lib/katex/fonts/KaTeX_Math-Italic.woff2',
    './lib/katex/fonts/KaTeX_SansSerif-Bold.ttf',
    './lib/katex/fonts/KaTeX_SansSerif-Bold.woff',
    './lib/katex/fonts/KaTeX_SansSerif-Bold.woff2',
    './lib/katex/fonts/KaTeX_SansSerif-Italic.ttf',
    './lib/katex/fonts/KaTeX_SansSerif-Italic.woff',
    './lib/katex/fonts/KaTeX_SansSerif-Italic.woff2',
    './lib/katex/fonts/KaTeX_SansSerif-Regular.ttf',
    './lib/katex/fonts/KaTeX_SansSerif-Regular.woff',
    './lib/katex/fonts/KaTeX_SansSerif-Regular.woff2',
    './lib/katex/fonts/KaTeX_Script-Regular.ttf',
    './lib/katex/fonts/KaTeX_Script-Regular.woff',
    './lib/katex/fonts/KaTeX_Script-Regular.woff2',
    './lib/katex/fonts/KaTeX_Size1-Regular.ttf',
    './lib/katex/fonts/KaTeX_Size1-Regular.woff',
    './lib/katex/fonts/KaTeX_Size1-Regular.woff2',
    './lib/katex/fonts/KaTeX_Size2-Regular.ttf',
    './lib/katex/fonts/KaTeX_Size2-Regular.woff',
    './lib/katex/fonts/KaTeX_Size2-Regular.woff2',
    './lib/katex/fonts/KaTeX_Size3-Regular.ttf',
    './lib/katex/fonts/KaTeX_Size3-Regular.woff',
    './lib/katex/fonts/KaTeX_Size3-Regular.woff2',
    './lib/katex/fonts/KaTeX_Size4-Regular.ttf',
    './lib/katex/fonts/KaTeX_Size4-Regular.woff',
    './lib/katex/fonts/KaTeX_Size4-Regular.woff2',
    './lib/katex/fonts/KaTeX_Typewriter-Regular.ttf',
    './lib/katex/fonts/KaTeX_Typewriter-Regular.woff',
    './lib/katex/fonts/KaTeX_Typewriter-Regular.woff2'
];

// --- INSTALL EVENT ---
self.addEventListener('install', evt => {
    self.skipWaiting();
    evt.waitUntil(
        caches.open(CACHE_NAME)
        .then(cache => {
            console.log('Flux SW: Caching assets');
            return cache.addAll(ASSETS);
        })
    );
});

// Listen for message from main thread to activate pending update
self.addEventListener('message', evt => {
    if (evt.data && (evt.data.action === 'skipWaiting' || evt.data.type === 'SKIP_WAITING')) {
        self.skipWaiting();
    }
});

// --- ACTIVATE EVENT ---
self.addEventListener('activate', evt => {
    evt.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys.filter(k => k !== CACHE_NAME)
                .map(k => caches.delete(k))
            )
        )
    );
    self.clients.claim();
});

// --- NOTIFICATION CLICK ---
self.addEventListener('notificationclick', evt => {
    evt.notification.close();
    evt.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
            for (const client of clientList) {
                if ('focus' in client) return client.focus();
            }
            if (self.clients.openWindow) return self.clients.openWindow('./index.html');
        })
    );
});

// --- FETCH EVENT ---
self.addEventListener('fetch', evt => {
    // Only handle GET requests and http/https schemes (bypass data: and blob: URLs)
    if (evt.request.method !== 'GET' || !evt.request.url.startsWith('http')) return;

    evt.respondWith(
        caches.match(evt.request).then(cachedResponse => {
            // Pure Cache-First: return cached response immediately without triggering background network fetches
            if (cachedResponse) {
                return cachedResponse;
            }

            return fetch(evt.request).then(networkResponse => {
                if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
                    return networkResponse;
                }

                const responseToCache = networkResponse.clone();
                caches.open(CACHE_NAME).then(cache => {
                    cache.put(evt.request, responseToCache);
                });

                return networkResponse;
            }).catch(() => {
                // Fallback for uncached navigation requests while offline
                if (evt.request.mode === 'navigate') {
                    return caches.match('./offline.html');
                }
            });
        })
    );
});
