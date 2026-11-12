/**
 * @class FluxGeminiViewer
 * @description Manages the Gemini AI overlay interface.
 * Features:
 * - Embedded Google Gemini iframe with direct external link
 * - Split-screen integration alongside the whiteboard
 * - State synchronization with top navbar Gemini button (Grey when closed, Blue when minimized/open)
 * - Refresh page capability
 * - Minimized state restores on clicking the navbar Gemini button without showing top floating pills
 */
class FluxGeminiViewer {
    constructor() {
        this.dom = {
            overlay: document.getElementById('gemini-viewer-overlay'),
            header: document.querySelector('.gemini-header'),
            container: document.querySelector('.gemini-container'),
            iframe: document.getElementById('gemini-iframe'),
            fallbackNotice: document.getElementById('gemini-fallback-notice'),
            btnDismissNotice: document.getElementById('btn-dismiss-gemini-notice'),
            btnExternal: document.getElementById('btn-external-gemini'),
            btnSplit: document.getElementById('btn-split-gemini'),
            btnFullscreen: document.getElementById('btn-fullscreen-gemini'),
            btnReload: document.getElementById('btn-reload-gemini'),
            btnMinimize: document.getElementById('btn-minimize-gemini'),
            btnClose: document.getElementById('btn-close-gemini'),
            btnToggle: document.getElementById('btn-gemini-toggle'),
            bottomToolbar: document.getElementById('toolbar'),
            pill: document.getElementById('gemini-minimized-pill')
        };

        this.geminiUrl = 'https://gemini.google.com';
        this.noticeTimer = null;

        this.state = {
            isOpen: false,
            isMinimized: false,
            splitMode: null, // null | 'left' | 'right' | 'top' | 'bottom'
            lastSplitMode: null,
            loadedOnce: false
        };

        this.init();
    }

    init() {
        if (this.dom.btnSplit) this.dom.btnSplit.addEventListener('click', () => this.toggleSplit());
        if (this.dom.btnFullscreen) this.dom.btnFullscreen.addEventListener('click', () => this.setSplitMode(null));
        if (this.dom.btnReload) this.dom.btnReload.addEventListener('click', () => this.reload());
        if (this.dom.btnMinimize) this.dom.btnMinimize.addEventListener('click', () => this.minimize());
        if (this.dom.btnClose) this.dom.btnClose.addEventListener('click', () => this.close());

        if (this.dom.btnDismissNotice) {
            this.dom.btnDismissNotice.addEventListener('click', () => {
                if (this.dom.fallbackNotice) this.dom.fallbackNotice.classList.add('hidden');
                try {
                    sessionStorage.setItem('flux_gemini_notice_dismissed', 'true');
                } catch (_) {}
            });
        }

        // Never display pill
        if (this.dom.pill) {
            this.dom.pill.classList.add('hidden');
            this.dom.pill.style.display = 'none';
        }

        const controls = [
            this.dom.header, 
            this.dom.btnSplit, 
            this.dom.btnFullscreen, 
            this.dom.btnReload, 
            this.dom.btnMinimize, 
            this.dom.btnClose, 
            this.dom.btnExternal
        ];
        controls.forEach(el => {
            if (el) {
                el.addEventListener('pointerdown', (e) => e.stopPropagation());
                el.addEventListener('mousedown', (e) => e.stopPropagation());
            }
        });

        this.updateSplitIcon();
        this.updateNavButtonUI();
        this.setupResizeListener();
    }

    updateNavButtonUI() {
        if (!this.dom.btnToggle) {
            this.dom.btnToggle = document.getElementById('btn-gemini-toggle');
        }
        if (!this.dom.btnToggle) return;

        if (this.state.isOpen) {
            this.dom.btnToggle.classList.add('active');
            this.dom.btnToggle.classList.remove('minimized');
            this.dom.btnToggle.setAttribute('title', 'Minimize Gemini');
            this.dom.btnToggle.setAttribute('aria-label', 'Minimize Gemini');
        } else if (this.state.isMinimized) {
            this.dom.btnToggle.classList.remove('active');
            this.dom.btnToggle.classList.add('minimized');
            this.dom.btnToggle.setAttribute('title', 'Restore Gemini');
            this.dom.btnToggle.setAttribute('aria-label', 'Restore Gemini');
        } else {
            // Closed: grey appearance
            this.dom.btnToggle.classList.remove('active', 'minimized');
            this.dom.btnToggle.setAttribute('title', 'Gemini AI');
            this.dom.btnToggle.setAttribute('aria-label', 'Gemini AI');
        }
    }

    open() {
        this.state.isOpen = true;
        this.state.isMinimized = false;

        // Ensure pill stays hidden
        if (this.dom.pill) {
            this.dom.pill.classList.add('hidden');
            this.dom.pill.style.display = 'none';
        }

        if (this.dom.overlay.parentElement !== document.body) {
            document.body.appendChild(this.dom.overlay);
        }

        this.dom.overlay.classList.remove('hidden');
        this.dom.overlay.style.display = 'flex';
        this.dom.overlay.style.visibility = 'visible';
        this.dom.overlay.style.opacity = '1';
        this.dom.overlay.focus();

        if (this.dom.iframe) {
            if (!this.state.loadedOnce || !this.dom.iframe.src || this.dom.iframe.src === 'about:blank' || this.dom.iframe.src === window.location.href) {
                this.dom.iframe.src = this.geminiUrl;
                this.state.loadedOnce = true;
            }
        }

        this.scheduleFallbackNoticeCheck();

        if (this.state.lastSplitMode) {
            let sm = this.state.lastSplitMode;
            this.state.lastSplitMode = null;
            const isLandscape = window.innerWidth >= window.innerHeight;
            if (isLandscape && (sm === 'top' || sm === 'bottom')) {
                sm = sm === 'top' ? 'left' : 'right';
            } else if (!isLandscape && (sm === 'left' || sm === 'right')) {
                sm = sm === 'left' ? 'top' : 'bottom';
            }
            this.setSplitMode(sm);
        } else if (!this.state.splitMode) {
            if (this.dom.bottomToolbar) {
                this.dom.bottomToolbar.classList.add('hidden');
            }
            if (window.flux && window.flux.dom && window.flux.dom.editBar) {
                window.flux.dom.editBar.classList.add('hidden');
            }
        }

        this.updateNavButtonUI();

        if (window.flux && window.flux.whiteboard) {
            window.flux.whiteboard.render();
        }
    }

    minimize() {
        this.state.isOpen = false;
        this.state.isMinimized = true;

        if (this.state.splitMode) {
            this.state.lastSplitMode = this.state.splitMode;
            this.setSplitMode(null);
        }

        this.dom.overlay.classList.add('hidden');
        this.dom.overlay.style.display = 'none';
        this.dom.overlay.style.visibility = 'hidden';
        this.dom.overlay.style.opacity = '0';

        // Do not show any pill on top
        if (this.dom.pill) {
            this.dom.pill.classList.add('hidden');
            this.dom.pill.style.display = 'none';
        }

        if (window.flux && window.flux.state.boardActive && this.dom.bottomToolbar) {
            this.dom.bottomToolbar.classList.remove('hidden');
            if (window.flux.updateEditBar) window.flux.updateEditBar();
        }

        // Minimized button stays blue
        this.updateNavButtonUI();

        if (window.flux && window.flux.whiteboard) {
            window.flux.whiteboard.resize();
            window.flux.whiteboard.render();
        }
    }

    close() {
        this.state.isOpen = false;
        this.state.isMinimized = false;
        this.state.lastSplitMode = null;

        if (this.state.splitMode) {
            this.setSplitMode(null);
        }

        this.dom.overlay.classList.add('hidden');
        this.dom.overlay.style.display = 'none';
        this.dom.overlay.style.visibility = 'hidden';
        this.dom.overlay.style.opacity = '0';

        if (this.dom.pill) {
            this.dom.pill.classList.add('hidden');
            this.dom.pill.style.display = 'none';
        }

        if (this.noticeTimer) {
            clearTimeout(this.noticeTimer);
            this.noticeTimer = null;
        }

        if (window.flux && window.flux.state.boardActive && this.dom.bottomToolbar) {
            this.dom.bottomToolbar.classList.remove('hidden');
            if (window.flux.updateEditBar) window.flux.updateEditBar();
        }

        // Closed button turns grey
        this.updateNavButtonUI();

        if (window.flux && window.flux.whiteboard) {
            window.flux.whiteboard.resize();
            window.flux.whiteboard.render();
        }
    }

    reload() {
        if (!this.dom.iframe) return;
        if (this.dom.btnReload) {
            this.dom.btnReload.classList.add('rotating');
            setTimeout(() => {
                if (this.dom.btnReload) this.dom.btnReload.classList.remove('rotating');
            }, 600);
        }
        const currentSrc = this.dom.iframe.src || this.geminiUrl;
        this.dom.iframe.src = 'about:blank';
        setTimeout(() => {
            this.dom.iframe.src = currentSrc;
        }, 60);
    }

    scheduleFallbackNoticeCheck() {
        if (this.noticeTimer) clearTimeout(this.noticeTimer);
        try {
            if (sessionStorage.getItem('flux_gemini_notice_dismissed') === 'true') {
                if (this.dom.fallbackNotice) this.dom.fallbackNotice.classList.add('hidden');
                return;
            }
        } catch (_) {}

        this.noticeTimer = setTimeout(() => {
            if (this.state.isOpen && this.dom.fallbackNotice) {
                this.dom.fallbackNotice.classList.remove('hidden');
            }
        }, 2500);
    }

    isSplit() {
        return this.state.splitMode !== null;
    }

    toggleSplit() {
        const isLandscape = window.innerWidth >= window.innerHeight;
        if (!this.state.splitMode) {
            this.setSplitMode(isLandscape ? 'right' : 'bottom');
        } else if (this.state.splitMode === 'right') {
            this.setSplitMode('left');
        } else if (this.state.splitMode === 'left') {
            this.setSplitMode('right');
        } else if (this.state.splitMode === 'bottom') {
            this.setSplitMode('top');
        } else if (this.state.splitMode === 'top') {
            this.setSplitMode('bottom');
        } else {
            this.setSplitMode(null);
        }
    }

    setSplitMode(mode) {
        this.state.splitMode = mode;

        document.body.classList.remove('gemini-split-left', 'gemini-split-right', 'gemini-split-top', 'gemini-split-bottom');
        this.dom.overlay.classList.remove('split-left', 'split-right', 'split-top', 'split-bottom', 'split-mode');

        if (mode) {
            this.dom.overlay.classList.add('split-mode', `split-${mode}`);
            document.body.classList.add(`gemini-split-${mode}`);

            if (this.dom.btnFullscreen) {
                this.dom.btnFullscreen.classList.remove('hidden');
            }

            if (this.dom.btnSplit) {
                this.dom.btnSplit.classList.add('active');
            }

            if (window.flux && window.flux.state.boardActive && this.dom.bottomToolbar) {
                this.dom.bottomToolbar.classList.remove('hidden');
                if (window.flux.updateEditBar) window.flux.updateEditBar();
            }
        } else {
            if (this.dom.btnFullscreen) {
                this.dom.btnFullscreen.classList.add('hidden');
            }

            if (this.dom.btnSplit) {
                this.dom.btnSplit.classList.remove('active');
            }

            if (this.state.isOpen) {
                if (this.dom.bottomToolbar) this.dom.bottomToolbar.classList.add('hidden');
                if (window.flux && window.flux.dom && window.flux.dom.editBar) {
                    window.flux.dom.editBar.classList.add('hidden');
                }
            }
        }

        this.updateSplitIcon();

        if (window.flux && window.flux.whiteboard) {
            requestAnimationFrame(() => {
                window.flux.whiteboard.resize();
                window.flux.whiteboard.render();
            });
        }
    }

    updateSplitIcon() {
        if (!this.dom.btnSplit) return;
        const isLandscape = window.innerWidth >= window.innerHeight;
        const isVertical = this.state.splitMode 
            ? (this.state.splitMode === 'top' || this.state.splitMode === 'bottom')
            : !isLandscape;

        if (isVertical) {
            this.dom.btnSplit.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect width="18" height="18" x="3" y="3" rx="2"/>
                    <path d="M3 12h18"/>
                </svg>`;
        } else {
            this.dom.btnSplit.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect width="18" height="18" x="3" y="3" rx="2"/>
                    <path d="M12 3v18"/>
                </svg>`;
        }
    }

    setupResizeListener() {
        window.addEventListener('resize', () => {
            if (document.hidden || document.visibilityState === 'hidden') return;
            if (this.state.isOpen && this.state.splitMode) {
                const isLandscape = window.innerWidth >= window.innerHeight;
                if (isLandscape && (this.state.splitMode === 'top' || this.state.splitMode === 'bottom')) {
                    this.setSplitMode(this.state.splitMode === 'top' ? 'left' : 'right');
                } else if (!isLandscape && (this.state.splitMode === 'left' || this.state.splitMode === 'right')) {
                    this.setSplitMode(this.state.splitMode === 'left' ? 'top' : 'bottom');
                }
            }
        });
    }
}

window.FluxGeminiViewer = FluxGeminiViewer;
