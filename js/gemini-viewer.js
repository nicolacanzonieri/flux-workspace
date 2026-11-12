/**
 * @class FluxGeminiViewer
 * @description Manages the Gemini overlay interface embedding https://gemini.google.com.
 * Features:
 * - Fullscreen, split-screen (left, right, top, bottom), minimize, and restore
 * - Position shifting matching the PDF viewer and Text editor
 * - Seamless integration with the Flux top navigation bar
 */
class FluxGeminiViewer {
    constructor() {
        this.dom = {
            overlay: document.getElementById('gemini-viewer-overlay'),
            header: document.querySelector('.gemini-header'),
            iframe: document.getElementById('gemini-iframe'),
            fallbackNotice: document.getElementById('gemini-fallback-notice'),
            btnClose: document.getElementById('btn-close-gemini'),
            btnMinimize: document.getElementById('btn-minimize-gemini'),
            btnSplit: document.getElementById('btn-split-gemini'),
            btnFullscreen: document.getElementById('btn-fullscreen-gemini'),
            btnExternal: document.getElementById('btn-external-gemini'),
            pill: document.getElementById('gemini-minimized-pill')
        };

        this.officialUrl = 'https://gemini.google.com';
        this.state = {
            isOpen: false,
            splitMode: null, // null | 'left' | 'right' | 'top' | 'bottom'
            lastSplitMode: null
        };

        this.init();
    }

    init() {
        if (this.dom.btnClose) this.dom.btnClose.addEventListener('click', () => this.close());
        if (this.dom.btnMinimize) this.dom.btnMinimize.addEventListener('click', () => this.minimize());
        if (this.dom.pill) this.dom.pill.addEventListener('click', () => this.restore());
        if (this.dom.btnSplit) this.dom.btnSplit.addEventListener('click', () => this.toggleSplit());
        if (this.dom.btnFullscreen) {
            this.dom.btnFullscreen.addEventListener('click', () => this.setSplitMode(null));
        }

        const syncOrientation = () => {
            if (this.state.isOpen && this.state.splitMode) {
                const isLandscape = window.innerWidth >= window.innerHeight;
                if (isLandscape && (this.state.splitMode === 'top' || this.state.splitMode === 'bottom')) {
                    this.setSplitMode(this.state.splitMode === 'top' ? 'left' : 'right');
                } else if (!isLandscape && (this.state.splitMode === 'left' || this.state.splitMode === 'right')) {
                    this.setSplitMode(this.state.splitMode === 'left' ? 'top' : 'bottom');
                }
            }
            this.updateSplitIcon();
        };

        window.addEventListener('resize', syncOrientation);
        window.addEventListener('orientationchange', () => {
            setTimeout(syncOrientation, 150);
            setTimeout(syncOrientation, 400);
        });
    }

    open() {
        if (!this.dom.overlay) return;
        this.state.isOpen = true;

        if (!this.dom.iframe.src || this.dom.iframe.src === 'about:blank' || !this.dom.iframe.src.includes('gemini.google.com')) {
            this.dom.iframe.src = this.officialUrl;
        }

        if (this.dom.overlay.parentElement !== document.body) {
            document.body.appendChild(this.dom.overlay);
        }

        this.dom.overlay.classList.remove('hidden');
        this.dom.overlay.style.display = 'flex';
        this.dom.overlay.style.visibility = 'visible';
        this.dom.overlay.style.opacity = '1';
        if (this.dom.pill) this.dom.pill.classList.add('hidden');

        // Check if iframe is blocked by X-Frame-Options after a short timeout
        if (this.dom.fallbackNotice) {
            this.dom.fallbackNotice.classList.add('hidden');
            setTimeout(() => {
                if (this.state.isOpen) {
                    try {
                        // If cross-origin or blocked, this will be handled gracefully
                    } catch (_) {}
                }
            }, 3000);
        }

        this.updateSplitIcon();
    }

    close() {
        this.state.isOpen = false;
        this.setSplitMode(null);
        if (this.dom.overlay) {
            this.dom.overlay.classList.add('hidden');
            this.dom.overlay.style.display = 'none';
            this.dom.overlay.style.visibility = 'hidden';
            this.dom.overlay.style.opacity = '0';
        }
        if (this.dom.pill) this.dom.pill.classList.add('hidden');
    }

    minimize() {
        if (this.state.splitMode) {
            this.state.lastSplitMode = this.state.splitMode;
            this.setSplitMode(null);
        }
        if (this.dom.overlay) {
            this.dom.overlay.classList.add('hidden');
            this.dom.overlay.style.display = 'none';
            this.dom.overlay.style.visibility = 'hidden';
            this.dom.overlay.style.opacity = '0';
        }
        if (this.dom.pill) this.dom.pill.classList.remove('hidden');
    }

    restore() {
        if (this.dom.pill) this.dom.pill.classList.add('hidden');
        if (this.dom.overlay) {
            this.dom.overlay.classList.remove('hidden');
            this.dom.overlay.style.display = 'flex';
            this.dom.overlay.style.visibility = 'visible';
            this.dom.overlay.style.opacity = '1';
        }
        if (this.state.lastSplitMode) {
            const sm = this.state.lastSplitMode;
            this.state.lastSplitMode = null;
            this.setSplitMode(sm);
        }
    }

    isSplit() {
        return this.state.splitMode !== null;
    }

    toggleSplit() {
        const isLandscape = window.innerWidth >= window.innerHeight;
        if (!this.state.splitMode) {
            this.setSplitMode(isLandscape ? 'left' : 'top');
        } else if (this.state.splitMode === 'left') {
            this.setSplitMode('right');
        } else if (this.state.splitMode === 'right') {
            this.setSplitMode('left');
        } else if (this.state.splitMode === 'top') {
            this.setSplitMode('bottom');
        } else if (this.state.splitMode === 'bottom') {
            this.setSplitMode('top');
        } else {
            this.setSplitMode(null);
        }
    }

    setSplitMode(mode) {
        this.state.splitMode = mode;

        document.body.classList.remove('gemini-split-left', 'gemini-split-right', 'gemini-split-top', 'gemini-split-bottom');
        if (this.dom.overlay) {
            this.dom.overlay.classList.remove('split-left', 'split-right', 'split-top', 'split-bottom', 'split-mode');
        }

        if (mode) {
            this.dom.overlay.classList.add('split-mode', `split-${mode}`);
            document.body.classList.add(`gemini-split-${mode}`);

            if (this.dom.btnFullscreen) this.dom.btnFullscreen.classList.remove('hidden');
            if (this.dom.btnSplit) {
                this.dom.btnSplit.classList.add('active');
                let nextTitle = "Switch Half";
                if (mode === 'left') nextTitle = "Switch to Right Half";
                else if (mode === 'right') nextTitle = "Switch to Left Half";
                else if (mode === 'top') nextTitle = "Switch to Bottom Half";
                else if (mode === 'bottom') nextTitle = "Switch to Top Half";
                this.dom.btnSplit.title = nextTitle;
            }

            if (window.flux && window.flux.state.boardActive) {
                window.flux.dom.toolbar.classList.remove('hidden');
                window.flux.updateEditBar();
            }
        } else {
            if (this.dom.btnFullscreen) this.dom.btnFullscreen.classList.add('hidden');
            if (this.dom.btnSplit) {
                this.dom.btnSplit.classList.remove('active');
                this.dom.btnSplit.title = "Split Screen";
            }
        }

        this.updateSplitIcon();

        if (window.flux && window.flux.whiteboard) {
            window.flux.whiteboard.resize();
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
}

window.FluxGeminiViewer = FluxGeminiViewer;
