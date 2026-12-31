/**
 * @class FluxThemeManager
 * @description Centralized Theme & Design-Token Bridge for Flux Workspace.
 * Manages:
 * - Registered UI Styles / Skins (each can provide a custom token/override stylesheet)
 * - Polarity modes ('dark' | 'light' | 'system')
 * - Live CSS variable resolution & caching for Canvas 2D / SVG / JS components
 */
class FluxThemeManager {
    constructor() {
        this.THEME_MODE_KEY = 'flux-theme';
        this.UI_STYLE_KEY = 'flux-ui-style';

        this.styles = new Map();
        this.listeners = new Set();
        this.mode = 'dark';
        this.activeStyleId = 'default';
        this.isLight = false;
        this.tokens = {};
        this._systemMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
        this._initialized = false;
        this._styleRequestId = 0;

        this.registerStyle({
            id: 'default',
            label: 'Flux Glass',
            description: 'Default translucent glassmorphic interface',
            cssHref: null,
            preview: {
                dark: { bg: '#0f0f11', surface: '#1a1a1d', accent: '#00d2ff', text: '#ffffff', border: 'rgba(255,255,255,0.14)', grid: 'rgba(255,255,255,0.22)', radius: '12px', pillRadius: '99px' },
                light: { bg: '#f0f2f5', surface: '#ffffff', accent: '#007aff', text: '#1a1a1d', border: 'rgba(0,0,0,0.12)', grid: 'rgba(0,0,0,0.18)', radius: '12px', pillRadius: '99px' }
            }
        });

        this.bindSystemListeners();
    }

    registerStyle(styleDef) {
        if (!styleDef || !styleDef.id) return;
        this.styles.set(styleDef.id, {
            id: styleDef.id,
            label: styleDef.label || styleDef.id,
            description: styleDef.description || '',
            cssHref: styleDef.cssHref || null,
            className: styleDef.className || null,
            preview: styleDef.preview || null
        });
    }

    getRegisteredStyles() {
        return Array.from(this.styles.values());
    }

    getActiveStyle() {
        return this.styles.get(this.activeStyleId) || this.styles.get('default');
    }

    getMode() {
        return this.mode;
    }

    resolveIsLight(mode = this.mode) {
        if (mode === 'light') return true;
        if (mode === 'system') {
            return !!(this._systemMedia && this._systemMedia.matches);
        }
        return false;
    }

    init() {
        if (this._initialized) return this.tokens;
        this._initialized = true;

        let savedStyle = localStorage.getItem(this.UI_STYLE_KEY) || 'default';
        if (savedStyle === 'orange') {
            savedStyle = 'analog';
            localStorage.setItem(this.UI_STYLE_KEY, 'analog');
        }
        this.activeStyleId = this.styles.has(savedStyle) ? savedStyle : 'default';

        const savedMode = localStorage.getItem(this.THEME_MODE_KEY) || 'dark';
        this.mode = (savedMode === 'light' || savedMode === 'system') ? savedMode : 'dark';

        this.applyThemeDOM(this.resolveIsLight(this.mode));
        if (this.activeStyleId !== 'default') {
            this.setStyle(this.activeStyleId, false, true, true);
        } else {
            this.applyStyleAttributes();
        }
        return this.tokens;
    }

    bindSystemListeners() {
        const onSystemChange = () => {
            if (this.mode === 'system') {
                this.applyThemeDOM(this.resolveIsLight('system'));
                this.emitChange({ reason: 'system' });
            }
        };

        if (this._systemMedia) {
            if (typeof this._systemMedia.addEventListener === 'function') {
                this._systemMedia.addEventListener('change', onSystemChange);
            } else if (typeof this._systemMedia.addListener === 'function') {
                this._systemMedia.addListener(onSystemChange);
            }
        }

        window.addEventListener('focus', onSystemChange);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                onSystemChange();
            }
        });
    }

    setMode(mode, persist = true, silent = false) {
        const validMode = (mode === 'light' || mode === 'system') ? mode : 'dark';
        this.mode = validMode;
        if (persist) {
            localStorage.setItem(this.THEME_MODE_KEY, validMode);
        }
        const nextIsLight = this.resolveIsLight(validMode);
        this.applyThemeDOM(nextIsLight);
        if (!silent) {
            this.emitChange({ reason: 'mode', persist });
        }
        return nextIsLight;
    }

    setStyle(styleId, persist = true, silent = false, isInitial = false) {
        const targetId = this.styles.has(styleId) ? styleId : 'default';
        this.activeStyleId = targetId;
        if (persist) {
            localStorage.setItem(this.UI_STYLE_KEY, targetId);
        }

        const styleDef = this.getActiveStyle();
        this.applyStyleAttributes();

        const notify = () => {
            this.refreshTokens();
            this.updateMetaThemeColor();
            if (!silent || isInitial) {
                this.emitChange({ reason: 'style', persist, isInitial });
            }
        };

        const reqId = ++this._styleRequestId;
        const staleNext = document.getElementById('flux-custom-style-link-next');
        if (staleNext) staleNext.remove();

        const existingLink = document.getElementById('flux-custom-style-link');
        if (styleDef && styleDef.cssHref) {
            const resolvedHref = new URL(styleDef.cssHref, window.location.href).href;
            const existingRawHref = existingLink ? existingLink.getAttribute('href') : null;
            const existingResolvedHref = existingRawHref
                ? new URL(existingRawHref, window.location.href).href
                : null;

            if (existingLink && existingResolvedHref === resolvedHref && existingLink.sheet) {
                notify();
                return;
            }

            const nextLink = document.createElement('link');
            nextLink.id = 'flux-custom-style-link-next';
            nextLink.rel = 'stylesheet';

            let done = false;
            let sheetTimer = null;
            let fallbackTimer = null;

            const finalize = () => {
                if (done) return;
                done = true;
                if (sheetTimer) {
                    clearTimeout(sheetTimer);
                    sheetTimer = null;
                }
                if (fallbackTimer) {
                    clearTimeout(fallbackTimer);
                    fallbackTimer = null;
                }
                nextLink.onload = null;
                nextLink.onerror = null;

                if (reqId !== this._styleRequestId) {
                    if (nextLink.parentNode) nextLink.remove();
                    return;
                }

                const oldLink = document.getElementById('flux-custom-style-link');
                if (oldLink && oldLink !== nextLink) {
                    oldLink.remove();
                }
                nextLink.id = 'flux-custom-style-link';
                notify();
            };

            nextLink.onload = finalize;
            nextLink.onerror = finalize;

            const lightLink = document.head.querySelector('link[href*="css/themes/light.css"]');
            if (existingLink && existingLink.parentNode === document.head) {
                existingLink.insertAdjacentElement('afterend', nextLink);
            } else if (lightLink && lightLink.parentNode === document.head) {
                lightLink.insertAdjacentElement('afterend', nextLink);
            } else {
                document.head.appendChild(nextLink);
            }

            nextLink.href = resolvedHref;

            sheetTimer = setTimeout(() => {
                if (nextLink.sheet) finalize();
            }, 50);
            fallbackTimer = setTimeout(finalize, 1000);
        } else {
            if (existingLink) existingLink.remove();
            notify();
        }
    }

    applyStyleAttributes() {
        const styleDef = this.getActiveStyle();
        const styleId = styleDef ? styleDef.id : 'default';
        document.documentElement.setAttribute('data-flux-style', styleId);
        if (document.body) {
            document.body.setAttribute('data-flux-style', styleId);

            for (const s of this.styles.values()) {
                if (s.className) {
                    document.body.classList.toggle(s.className, s.id === styleId);
                }
            }
        }
    }

    applyRootBackground() {
        const bg = (this.tokens && this.tokens.bg) || (this.isLight ? '#f0f2f5' : '#0f0f11');
        if (document.documentElement) {
            document.documentElement.style.backgroundColor = bg;
        }
        if (document.body) {
            document.body.style.backgroundColor = bg;
        }
    }

    applyThemeDOM(isLight) {
        this.isLight = !!isLight;
        document.body.classList.toggle('light-mode', this.isLight);
        document.documentElement.setAttribute('data-flux-polarity', this.isLight ? 'light' : 'dark');
        this.refreshTokens();
        this.updateMetaThemeColor();
    }

    updateMetaThemeColor() {
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) {
            const color = (this.tokens && (this.tokens.metaThemeColor || this.tokens.bg)) || (this.isLight ? '#f0f2f5' : '#0f0f11');
            metaTheme.setAttribute('content', color);
        }
    }

    refreshTokens() {
        const styles = getComputedStyle(document.body);
        const read = (name, fallback) => {
            const val = styles.getPropertyValue(name);
            return val ? val.trim() || fallback : fallback;
        };
        const isLight = document.body.classList.contains('light-mode');
        this.isLight = isLight;

        const bg = read('--bg-color', isLight ? '#f0f2f5' : '#0f0f11');
        const accent = read('--accent-color', isLight ? '#007aff' : '#00d2ff');
        const surface = read('--surface-color', isLight ? '#ffffff' : '#1a1a1d');
        const textPrimary = read('--text-primary', isLight ? '#1a1a1d' : '#ffffff');
        const textSecondary = read('--text-secondary', isLight ? '#666666' : '#b1b1b1');
        const radiusNum = parseFloat(read('--canvas-pdf-card-radius', '18'));

        this.tokens = {
            isLight,
            styleId: this.activeStyleId,
            mode: this.mode,
            bg,
            surface,
            modalBg: read('--modal-bg', isLight ? 'rgba(255, 255, 255, 0.95)' : 'rgba(30, 30, 35, 0.95)'),
            textPrimary,
            textSecondary,
            accent,
            accentGlow: read('--accent-glow', isLight ? 'rgba(0, 122, 255, 0.2)' : 'rgba(0, 210, 255, 0.4)'),
            danger: read('--danger-color', '#ff4757'),
            gridDot: read('--grid-dot-color', isLight ? 'rgba(0, 0, 0, 0.24)' : 'rgba(255, 255, 255, 0.30)'),
            gridLine: read('--grid-line-color', isLight ? 'rgba(0, 0, 0, 0.12)' : 'rgba(255, 255, 255, 0.14)'),
            gridRgb: read('--canvas-grid-rgb', isLight ? '0, 0, 0' : '255, 255, 255'),
            autoColor: read('--canvas-auto-color', isLight ? '#1a1a1d' : '#ffffff'),
            selectionColor: read('--canvas-selection-color', accent),
            selectionGlow: read('--canvas-selection-glow', isLight ? 'rgba(0, 122, 255, 0.45)' : 'rgba(0, 210, 255, 0.55)'),
            lockedColor: read('--canvas-locked-color', isLight ? '#e67e00' : '#ffa502'),
            lockedGlow: read('--canvas-locked-glow', isLight ? 'rgba(230, 126, 0, 0.5)' : 'rgba(255, 165, 2, 0.55)'),
            linkColor: read('--canvas-link-color', isLight ? '#0284c7' : '#38bdf8'),
            snapFill: read('--canvas-snap-fill', isLight ? 'rgba(0, 122, 255, 0.22)' : 'rgba(0, 210, 255, 0.25)'),
            snapStroke: read('--canvas-snap-stroke', accent),
            eraserFill: read('--canvas-eraser-fill', 'rgba(255, 71, 87, 0.14)'),
            eraserStroke: read('--canvas-eraser-stroke', 'rgba(255, 71, 87, 0.8)'),
            lpTrack: read('--canvas-lp-track', isLight ? 'rgba(0, 0, 0, 0.14)' : 'rgba(255, 255, 255, 0.16)'),
            hudBg: read('--canvas-hud-bg', isLight ? 'rgba(255, 255, 255, 0.88)' : 'rgba(22, 22, 26, 0.88)'),
            hudBorder: read('--canvas-hud-border', isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.1)'),
            hudText: read('--canvas-hud-text', isLight ? '#1f2328' : '#f0f3f6'),
            hudMuted: read('--canvas-hud-muted', isLight ? '#656d76' : '#8b949e'),
            hudAccent: read('--canvas-hud-accent', isLight ? '#0969da' : '#58a6ff'),
            hudDotActive: read('--canvas-hud-dot-active', '#2da44e'),
            hudDotIdle: read('--canvas-hud-dot-idle', '#6e7781'),
            badgeBg: read('--canvas-badge-bg', isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(22, 22, 26, 0.92)'),
            blockFill: read('--canvas-block-fill', isLight ? 'rgba(0, 122, 255, 0.03)' : 'rgba(0, 210, 255, 0.04)'),
            blockBorder: read('--canvas-block-border', isLight ? 'rgba(0, 122, 255, 0.4)' : 'rgba(0, 210, 255, 0.4)'),
            blockEmptyBorder: read('--canvas-block-empty-border', isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.04)'),
            pdfCardBorder: read('--canvas-pdf-card-border', isLight ? 'rgba(0, 0, 0, 0.16)' : 'rgba(255, 255, 255, 0.18)'),
            pdfCardBtnBorder: read('--canvas-pdf-card-btn-border', isLight ? 'rgba(0, 0, 0, 0.3)' : 'rgba(255, 255, 255, 0.3)'),
            pdfCardRadius: Number.isFinite(radiusNum) ? radiusNum : 18,
            noteFont: read('--canvas-note-font', '"Helvetica Neue", Helvetica, Arial, sans-serif'),
            noteMonoFont: read('--canvas-note-mono-font', '"Courier New", Courier, monospace'),
            metaThemeColor: read('--meta-theme-color', bg)
        };

        this.applyRootBackground();
        return this.tokens;
    }

    getTokens() {
        if (!this._initialized) this.init();
        return this.tokens;
    }

    getAutoColor() {
        return this.getTokens().autoColor;
    }

    onChange(cb) {
        if (typeof cb === 'function') {
            this.listeners.add(cb);
        }
        return () => this.listeners.delete(cb);
    }

    emitChange(meta = {}) {
        const payload = {
            mode: this.mode,
            styleId: this.activeStyleId,
            isLight: this.isLight,
            tokens: this.tokens,
            ...meta
        };
        for (const cb of this.listeners) {
            try {
                cb(payload);
            } catch (err) {
                console.warn('Theme listener error:', err);
            }
        }
    }
}

window.fluxTheme = new FluxThemeManager();