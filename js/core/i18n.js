/**
 * @class FluxI18n
 * @description Lightweight, extensible internationalization (i18n) engine for Flux Workspace.
 * Supports automatic browser language detection ('auto'), registered locales,
 * and runtime locale registration via registerLocale().
 */
class FluxI18n {
    constructor() {
        this.storageKey = 'flux-language';
        this.mode = 'auto';
        this.resolvedLang = 'en';
        this.listeners = new Set();
        this.localeLabels = {};
        this.locales = {};
        this._initialized = false;
    }

    init() {
        let saved = 'auto';
        try {
            const raw = localStorage.getItem(this.storageKey);
            if (raw === 'auto' || (raw && Object.prototype.hasOwnProperty.call(this.locales, raw))) {
                saved = raw;
            }
        } catch (_) {}

        this.mode = saved;
        this.resolvedLang = this.resolveLanguage(saved);
        this._initialized = true;

        if (typeof document !== 'undefined') {
            if (document.documentElement) {
                document.documentElement.lang = this.resolvedLang;
            }
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => {
                    this.applyTranslations(document);
                }, { once: true });
            } else {
                this.applyTranslations(document);
            }
        }

        return this.resolvedLang;
    }

    resolveLanguage(mode = this.mode) {
        if (mode && mode !== 'auto' && Object.prototype.hasOwnProperty.call(this.locales, mode)) {
            return mode;
        }
        const candidates = (typeof navigator !== 'undefined')
            ? (Array.isArray(navigator.languages) && navigator.languages.length > 0
                ? navigator.languages
                : [navigator.language || navigator.userLanguage || 'en'])
            : ['en'];

        const primary = String(candidates[0] || '').toLowerCase();
        if (primary.startsWith('it') && Object.prototype.hasOwnProperty.call(this.locales, 'it')) {
            return 'it';
        }
        const base = primary.split('-')[0];
        if (base && Object.prototype.hasOwnProperty.call(this.locales, base)) {
            return base;
        }
        if (Object.prototype.hasOwnProperty.call(this.locales, 'en')) {
            return 'en';
        }
        const registered = Object.keys(this.locales);
        return registered.length > 0 ? registered[0] : 'en';
    }

    getMode() {
        return this.mode;
    }

    getResolvedLanguage() {
        return this.resolvedLang;
    }

    registerLocale(code, label, dictionary) {
        if (!code || !dictionary || typeof dictionary !== 'object') return;
        const normalizedCode = String(code).trim().toLowerCase();
        if (!normalizedCode) return;

        this.localeLabels[normalizedCode] = label || normalizedCode.toUpperCase();
        this.locales[normalizedCode] = {
            ...(this.locales[normalizedCode] || {}),
            ...dictionary
        };

        if (this._initialized && (this.mode === 'auto' || this.mode === normalizedCode)) {
            this.resolvedLang = this.resolveLanguage(this.mode);
            if (typeof document !== 'undefined' && document.documentElement) {
                document.documentElement.lang = this.resolvedLang;
            }
            this.applyTranslations(document);
        }
    }

    getRegisteredLocales() {
        return Object.keys(this.locales).map(code => ({
            code,
            label: this.localeLabels[code] || code.toUpperCase()
        }));
    }

    setLanguage(mode, persist = true) {
        const validMode = (mode === 'auto' || (mode && Object.prototype.hasOwnProperty.call(this.locales, mode)))
            ? mode
            : 'auto';

        this.mode = validMode;
        this.resolvedLang = this.resolveLanguage(validMode);

        if (persist) {
            try {
                localStorage.setItem(this.storageKey, validMode);
            } catch (_) {}
        }

        if (typeof document !== 'undefined') {
            if (document.documentElement) {
                document.documentElement.lang = this.resolvedLang;
            }
            this.applyTranslations(document);
        }

        const payload = { mode: this.mode, lang: this.resolvedLang };
        this.listeners.forEach(cb => {
            try {
                cb(payload);
            } catch (err) {
                console.warn('FluxI18n listener error:', err);
            }
        });

        return this.resolvedLang;
    }

    t(key, vars = null) {
        if (!key) return '';
        const activeDict = this.locales[this.resolvedLang];
        const fallbackDict = this.locales.en;

        let text;
        if (activeDict && Object.prototype.hasOwnProperty.call(activeDict, key)) {
            text = activeDict[key];
        } else if (fallbackDict && Object.prototype.hasOwnProperty.call(fallbackDict, key)) {
            text = fallbackDict[key];
        } else {
            text = key;
        }

        if (vars && typeof vars === 'object') {
            text = String(text).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => {
                if (Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null) {
                    return String(vars[name]);
                }
                return match;
            });
        }

        return text;
    }

    applyTranslations(root = document) {
        if (!root || typeof root.querySelectorAll !== 'function') return;

        const translateEl = (el) => {
            if (!el || el.nodeType !== 1) return;
            const textKey = el.getAttribute('data-i18n');
            if (textKey) {
                el.textContent = this.t(textKey);
            }
            const placeholderKey = el.getAttribute('data-i18n-placeholder');
            if (placeholderKey) {
                el.placeholder = this.t(placeholderKey);
            }
            const titleKey = el.getAttribute('data-i18n-title');
            if (titleKey) {
                el.title = this.t(titleKey);
            }
            const ariaKey = el.getAttribute('data-i18n-aria');
            if (ariaKey) {
                el.setAttribute('aria-label', this.t(ariaKey));
            }
        };

        if (root.nodeType === 1) {
            translateEl(root);
        }

        root.querySelectorAll('[data-i18n]').forEach(el => {
            el.textContent = this.t(el.getAttribute('data-i18n'));
        });
        root.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            el.placeholder = this.t(el.getAttribute('data-i18n-placeholder'));
        });
        root.querySelectorAll('[data-i18n-title]').forEach(el => {
            el.title = this.t(el.getAttribute('data-i18n-title'));
        });
        root.querySelectorAll('[data-i18n-aria]').forEach(el => {
            el.setAttribute('aria-label', this.t(el.getAttribute('data-i18n-aria')));
        });
    }

    onChange(cb) {
        if (typeof cb !== 'function') return () => {};
        this.listeners.add(cb);
        return () => this.listeners.delete(cb);
    }
}

window.FluxI18n = FluxI18n;
window.fluxI18n = new FluxI18n();
window.t = (key, vars) => window.fluxI18n.t(key, vars);