/**
 * @file sw.js
 * @description Service Worker for Flux Workspace.
 * Handles complete offline caching of core assets, libraries (KaTeX, PDF.js, PDF-Lib),
 * and all PDF.js CMap character maps so PDFs never require network access after installation.
 * Uses a pure "Cache-First" strategy; updates are delivered via CACHE_NAME versioning.
 */

const CACHE_NAME = 'flux-core-v171';

const CORE_ASSETS = [
    './',
    './index.html',
    './offline.html',
    './app.js',
    './manifest.json',
    './css/tokens.css',
    './css/themes/light.css',
    './css/themes/minimal-crisp.css',
    './css/themes/compact-pro.css',
    './css/themes/analog.css',
    './css/base.css',
    './css/layout.css',
    './css/components/library.css',
    './css/components/toolbars.css',
    './css/components/modals.css',
    './css/components/settings.css',
    './css/components/editors.css',
    './css/components/pdf-viewer.css',
    './css/components/filesystem.css',
    './css/components/onboarding.css',
    './css/animations.css',
    './icon.png',
    './js/ui/theme-manager.js',
    './js/core/i18n.js',
    './js/locales/en.js',
    './js/locales/it.js',
    './js/core/color-utils.js',
    './js/core/geometry.js',
    './js/core/markdown-parser.js',
    './js/core/rich-editor-codec.js',
    './js/storage/flux-db.js',
    './js/storage/katex-service.js',
    './js/ui/icons.js',
    './js/ui/ui-registry.js',
    './js/ui/ui-loader.js',
    './js/ui/app-ui.js',
    './js/ui/settings-pages-general.js',
    './js/ui/settings-pages-workspace.js',
    './js/ui/settings-ui.js',
    './js/ui/editor-ui.js',
    './js/ui/pdf-ui.js',
    './js/ui/timers-ui.js',
    './js/ui/filesystem-ui.js',
    './js/filesystem.js',
    './js/engine/whiteboard/spatial-index.js',
    './js/engine/whiteboard/bitmap-cache.js',
    './js/engine/whiteboard/history.js',
    './js/engine/whiteboard/text-renderer.js',
    './js/engine/whiteboard/renderer.js',
    './js/engine/whiteboard/elements.js',
    './js/engine/whiteboard/interaction.js',
    './js/engine/whiteboard/whiteboard.js',
    './js/engine/pdf/pdf-exporter.js',
    './js/engine/pdf/pdf-search.js',
    './js/engine/pdf/pdf-annotations.js',
    './js/engine/pdf/pdf-viewer.js',
    './js/gemini-viewer.js',
    './js/shortcuts.js',
    './js/timers.js',
    './js/onboarding.js',
    './js/storage/project-io.js',
    './js/app/clipboard-service.js',
    './js/app/runtime-snapshot.js',
    './js/app/settings-controller.js',
    './js/app/editor-commands.js',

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

// All PDF.js binary CMap files (needed offline for PDFs using non-standard/CJK/CID encodings)
const CMAP_FILES = [
    '78-EUC-H.bcmap',
    '78-EUC-V.bcmap',
    '78-H.bcmap',
    '78-RKSJ-H.bcmap',
    '78-RKSJ-V.bcmap',
    '78-V.bcmap',
    '78ms-RKSJ-H.bcmap',
    '78ms-RKSJ-V.bcmap',
    '83pv-RKSJ-H.bcmap',
    '90ms-RKSJ-H.bcmap',
    '90ms-RKSJ-V.bcmap',
    '90msp-RKSJ-H.bcmap',
    '90msp-RKSJ-V.bcmap',
    '90pv-RKSJ-H.bcmap',
    '90pv-RKSJ-V.bcmap',
    'Add-H.bcmap',
    'Add-RKSJ-H.bcmap',
    'Add-RKSJ-V.bcmap',
    'Add-V.bcmap',
    'Adobe-CNS1-0.bcmap',
    'Adobe-CNS1-1.bcmap',
    'Adobe-CNS1-2.bcmap',
    'Adobe-CNS1-3.bcmap',
    'Adobe-CNS1-4.bcmap',
    'Adobe-CNS1-5.bcmap',
    'Adobe-CNS1-6.bcmap',
    'Adobe-CNS1-UCS2.bcmap',
    'Adobe-GB1-0.bcmap',
    'Adobe-GB1-1.bcmap',
    'Adobe-GB1-2.bcmap',
    'Adobe-GB1-3.bcmap',
    'Adobe-GB1-4.bcmap',
    'Adobe-GB1-5.bcmap',
    'Adobe-GB1-UCS2.bcmap',
    'Adobe-Japan1-0.bcmap',
    'Adobe-Japan1-1.bcmap',
    'Adobe-Japan1-2.bcmap',
    'Adobe-Japan1-3.bcmap',
    'Adobe-Japan1-4.bcmap',
    'Adobe-Japan1-5.bcmap',
    'Adobe-Japan1-6.bcmap',
    'Adobe-Japan1-UCS2.bcmap',
    'Adobe-Korea1-0.bcmap',
    'Adobe-Korea1-1.bcmap',
    'Adobe-Korea1-2.bcmap',
    'Adobe-Korea1-UCS2.bcmap',
    'B5-H.bcmap',
    'B5-V.bcmap',
    'B5pc-H.bcmap',
    'B5pc-V.bcmap',
    'CNS-EUC-H.bcmap',
    'CNS-EUC-V.bcmap',
    'CNS1-H.bcmap',
    'CNS1-V.bcmap',
    'CNS2-H.bcmap',
    'CNS2-V.bcmap',
    'ETen-B5-H.bcmap',
    'ETen-B5-V.bcmap',
    'ETenms-B5-H.bcmap',
    'ETenms-B5-V.bcmap',
    'ETHK-B5-H.bcmap',
    'ETHK-B5-V.bcmap',
    'EUC-H.bcmap',
    'EUC-V.bcmap',
    'Ext-H.bcmap',
    'Ext-RKSJ-H.bcmap',
    'Ext-RKSJ-V.bcmap',
    'Ext-V.bcmap',
    'GB-EUC-H.bcmap',
    'GB-EUC-V.bcmap',
    'GB-H.bcmap',
    'GB-V.bcmap',
    'GBK-EUC-H.bcmap',
    'GBK-EUC-V.bcmap',
    'GBK2K-H.bcmap',
    'GBK2K-V.bcmap',
    'GBKp-EUC-H.bcmap',
    'GBKp-EUC-V.bcmap',
    'GBpc-EUC-H.bcmap',
    'GBpc-EUC-V.bcmap',
    'GBT-EUC-H.bcmap',
    'GBT-EUC-V.bcmap',
    'GBT-H.bcmap',
    'GBT-V.bcmap',
    'GBTpc-EUC-H.bcmap',
    'GBTpc-EUC-V.bcmap',
    'H.bcmap',
    'Hankaku.bcmap',
    'Hiragana.bcmap',
    'HKdla-B5-H.bcmap',
    'HKdla-B5-V.bcmap',
    'HKdlb-B5-H.bcmap',
    'HKdlb-B5-V.bcmap',
    'HKgccs-B5-H.bcmap',
    'HKgccs-B5-V.bcmap',
    'HKm314-B5-H.bcmap',
    'HKm314-B5-V.bcmap',
    'HKm471-B5-H.bcmap',
    'HKm471-B5-V.bcmap',
    'HKscs-B5-H.bcmap',
    'HKscs-B5-V.bcmap',
    'Katakana.bcmap',
    'KSC-EUC-H.bcmap',
    'KSC-EUC-V.bcmap',
    'KSC-H.bcmap',
    'KSC-Johab-H.bcmap',
    'KSC-Johab-V.bcmap',
    'KSC-V.bcmap',
    'KSCms-UHC-H.bcmap',
    'KSCms-UHC-HW-H.bcmap',
    'KSCms-UHC-HW-V.bcmap',
    'KSCms-UHC-V.bcmap',
    'KSCpc-EUC-H.bcmap',
    'KSCpc-EUC-V.bcmap',
    'NWP-H.bcmap',
    'NWP-V.bcmap',
    'RKSJ-H.bcmap',
    'RKSJ-V.bcmap',
    'Roman.bcmap',
    'UniCNS-UCS2-H.bcmap',
    'UniCNS-UCS2-V.bcmap',
    'UniCNS-UTF16-H.bcmap',
    'UniCNS-UTF16-V.bcmap',
    'UniCNS-UTF32-H.bcmap',
    'UniCNS-UTF32-V.bcmap',
    'UniCNS-UTF8-H.bcmap',
    'UniCNS-UTF8-V.bcmap',
    'UniGB-UCS2-H.bcmap',
    'UniGB-UCS2-V.bcmap',
    'UniGB-UTF16-H.bcmap',
    'UniGB-UTF16-V.bcmap',
    'UniGB-UTF32-H.bcmap',
    'UniGB-UTF32-V.bcmap',
    'UniGB-UTF8-H.bcmap',
    'UniGB-UTF8-V.bcmap',
    'UniJIS-UCS2-H.bcmap',
    'UniJIS-UCS2-HW-H.bcmap',
    'UniJIS-UCS2-HW-V.bcmap',
    'UniJIS-UCS2-V.bcmap',
    'UniJIS-UTF16-H.bcmap',
    'UniJIS-UTF16-V.bcmap',
    'UniJIS-UTF32-H.bcmap',
    'UniJIS-UTF32-V.bcmap',
    'UniJIS-UTF8-H.bcmap',
    'UniJIS-UTF8-V.bcmap',
    'UniJIS2004-UTF16-H.bcmap',
    'UniJIS2004-UTF16-V.bcmap',
    'UniJIS2004-UTF32-H.bcmap',
    'UniJIS2004-UTF32-V.bcmap',
    'UniJIS2004-UTF8-H.bcmap',
    'UniJIS2004-UTF8-V.bcmap',
    'UniJISPro-UCS2-HW-V.bcmap',
    'UniJISPro-UCS2-V.bcmap',
    'UniJISPro-UTF8-V.bcmap',
    'UniJISX0213-UTF32-H.bcmap',
    'UniJISX0213-UTF32-V.bcmap',
    'UniJISX02132004-UTF32-H.bcmap',
    'UniJISX02132004-UTF32-V.bcmap',
    'UniKS-UCS2-H.bcmap',
    'UniKS-UCS2-V.bcmap',
    'UniKS-UTF16-H.bcmap',
    'UniKS-UTF16-V.bcmap',
    'UniKS-UTF32-H.bcmap',
    'UniKS-UTF32-V.bcmap',
    'UniKS-UTF8-H.bcmap',
    'UniKS-UTF8-V.bcmap',
    'V.bcmap',
    'WP-Symbol.bcmap'
];

const ASSETS = [
    ...CORE_ASSETS,
    ...CMAP_FILES.map(name => `./lib/pdfjs/cmaps/${name}`)
];

/**
 * Fetches and stores assets in controlled batches with retries so browsers and hosts
 * do not drop requests under high concurrency during initial offline installation.
 */
async function ensureAssetsCached(cache, urls, forceReload = true) {
    const BATCH_SIZE = 16;
    for (let i = 0; i < urls.length; i += BATCH_SIZE) {
        const batch = urls.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (url) => {
            const existing = await cache.match(url, { ignoreVary: true });
            if (existing) return;

            let lastErr = null;
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    const req = new Request(url, { cache: forceReload ? 'reload' : 'default' });
                    const res = await fetch(req);
                    if (!res || !res.ok) {
                        throw new Error(`HTTP ${res ? res.status : 'unknown'} caching ${url}`);
                    }
                    await cache.put(url, res);
                    return;
                } catch (err) {
                    lastErr = err;
                    if (attempt < 2) {
                        await new Promise(r => setTimeout(r, 150 * (attempt + 1)));
                    }
                }
            }
            throw lastErr;
        }));
    }
}

// --- INSTALL EVENT ---
self.addEventListener('install', evt => {
    evt.waitUntil(
        caches.open(CACHE_NAME).then(cache => {
            console.log(`Flux SW (${CACHE_NAME}): Caching all core & PDF assets`);
            return ensureAssetsCached(cache, ASSETS, true);
        })
    );
});

// Listen for messages from main thread (version query, update activation, or cache integrity verification)
self.addEventListener('message', evt => {
    if (!evt.data) return;
    if (evt.data.action === 'getVersion' || evt.data.type === 'GET_VERSION') {
        const reply = { version: CACHE_NAME };
        if (evt.ports && evt.ports[0]) {
            evt.ports[0].postMessage(reply);
        } else if (evt.source && typeof evt.source.postMessage === 'function') {
            evt.source.postMessage({ type: 'VERSION', version: CACHE_NAME });
        }
        return;
    }
    if (evt.data.action === 'skipWaiting' || evt.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
        return;
    }
    if (evt.data.action === 'verifyCache') {
        evt.waitUntil(
            caches.open(CACHE_NAME)
                .then(cache => ensureAssetsCached(cache, ASSETS, false))
                .catch(() => {})
        );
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
        ).then(() => self.clients.claim())
    );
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
    if (evt.request.cache === 'only-if-cached' && evt.request.mode !== 'same-origin') return;

    evt.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        let cachedResponse = await cache.match(evt.request, { ignoreVary: true });

        if (!cachedResponse) {
            const url = new URL(evt.request.url);
            if (url.origin === self.location.origin) {
                if (evt.request.mode === 'navigate' && (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html'))) {
                    cachedResponse = await cache.match('./index.html', { ignoreVary: true }) ||
                                     await cache.match('./', { ignoreVary: true });
                } else {
                    cachedResponse = await cache.match(evt.request, { ignoreSearch: true, ignoreVary: true });
                }
            }
        }

        // Pure Cache-First: return cached response immediately without network access
        if (cachedResponse) {
            return cachedResponse;
        }

        try {
            const networkResponse = await fetch(evt.request);
            if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
                cache.put(evt.request, networkResponse.clone());
            }
            return networkResponse;
        } catch (err) {
            if (evt.request.mode === 'navigate') {
                const offlinePage = await cache.match('./offline.html', { ignoreVary: true });
                if (offlinePage) return offlinePage;
            }
            throw err;
        }
    })());
});
