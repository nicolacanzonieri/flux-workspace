/**
 * @class FluxSettingsUI
 * @description Hierarchical stacked-page Settings window controller for Flux Workspace.
 * Implements the navigation stack engine, reusable grouped UI builders,
 * value readers, and shared live previews. Page definitions are attached
 * from FluxSettingsPagesGeneral and FluxSettingsPagesWorkspace mixins.
 */
class FluxSettingsUI {
    constructor(app) {
        this.app = app;
        this.modal = null;
        this.viewport = null;
        this.titleEl = null;
        this.backBtn = null;
        this.backLabelEl = null;

        this.stack = [];
        this.pages = new Map();
        this._cleanupTimers = new Set();
        this._themeUnsub = null;
        this._i18nUnsub = null;
        this._cachedSwVersion = null;
        this._initialized = false;

        this._registerPart1Pages();
        this._registerPart2Pages();
    }

    init() {
        this.modal = document.getElementById('settings-modal');
        this.viewport = document.getElementById('settings-stack-viewport');
        this.titleEl = document.getElementById('settings-modal-title');
        this.backBtn = document.getElementById('btn-settings-back');
        this.backLabelEl = document.getElementById('settings-back-label');
        this._initialized = !!(this.modal && this.viewport);

        if (!this._themeUnsub && window.fluxTheme && typeof window.fluxTheme.onChange === 'function') {
            this._themeUnsub = window.fluxTheme.onChange(() => {
                this.refresh();
            });
        }
        if (!this._i18nUnsub && window.fluxI18n && typeof window.fluxI18n.onChange === 'function') {
            this._i18nUnsub = window.fluxI18n.onChange(() => {
                if (this.stack.length > 0) {
                    this.rebuildCurrentStack();
                } else {
                    this._syncHeader();
                }
            });
        }

        return this._initialized;
    }

    _ensureDOM() {
        if (!this._initialized || !this.viewport) {
            this.init();
        }
        return !!(this.modal && this.viewport);
    }

    _t(key, vars = null) {
        if (typeof window.t === 'function') {
            return window.t(key, vars);
        }
        return key;
    }

    _prefersReducedMotion() {
        return !!(
            window.matchMedia &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );
    }

    _icon(name) {
        const icons = {
            chevronRight: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
            chevronDown: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
            check: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
            palette: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>',
            globe: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
            layout: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>',
            grid: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/></svg>',
            hand: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2"/><path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2"/><path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>',
            stylus: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 21h8"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/></svg>',
            editor: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
            file: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>',
            keyboard: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01"/><path d="M10 8h.01"/><path d="M14 8h.01"/><path d="M18 8h.01"/><path d="M8 12h.01"/><path d="M12 12h.01"/><path d="M16 12h.01"/><path d="M7 16h10"/></svg>',
            download: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>',
            gauge: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>',
            alert: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
            moon: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
            sun: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
            monitor: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>',
            brush: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 17a4 4 0 0 1-8 0V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2Z"/><path d="M16.7 13H19a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H7"/><path d="M7 17h.01"/><path d="m11 8 2.3-2.3a2.4 2.4 0 0 1 3.404.004L18.6 7.6a2.4 2.4 0 0 1 .026 3.434L9.9 19.8"/></svg>',
            spark: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" stroke="none"><path d="M12 24C12 17.373 6.627 12 0 12C6.627 12 12 6.627 12 0C12 6.627 17.373 12 24 12C17.373 12 12 17.373 12 24Z"/></svg>',
            ruler: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/></svg>',
            margin: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 8h18"/><path d="M12 3v5"/></svg>',
            arrowsLR: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18 6-6-6-6"/><path d="m9 6-6 6 6 6"/></svg>',
            toolbar: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 16h10"/></svg>',
            hold: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/></svg>',
            line: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18 20 6"/></svg>'
        };
        return icons[name] || '';
    }

    // --- Page Registry & Stack Engine ---

    registerPage(id, def) {
        if (!id || !def) return;
        this.pages.set(id, def);
    }

    getActivePageId() {
        if (this.stack.length === 0) return 'root';
        return this.stack[this.stack.length - 1].id;
    }

    isOpen() {
        return !!(this.modal && !this.modal.classList.contains('hidden'));
    }

    open(targetPageId = null) {
        if (!this._ensureDOM()) return;
        if (targetPageId && this.pages.has(targetPageId)) {
            this.goTo(targetPageId);
        } else {
            this.resetToRoot();
        }
        this.modal.classList.remove('hidden');
    }

    close() {
        if (!this._ensureDOM()) return;
        this.modal.classList.add('hidden');
    }

    _clearPendingCleanups() {
        this._cleanupTimers.forEach(timerId => clearTimeout(timerId));
        this._cleanupTimers.clear();
    }

    _buildPageEntry(pageId) {
        const def = this.pages.get(pageId) || this.pages.get('root');
        const resolvedId = this.pages.has(pageId) ? pageId : 'root';
        const el = document.createElement('div');
        el.className = 'settings-page';
        el.setAttribute('data-settings-page', resolvedId);

        const refreshers = [];
        const ctx = {
            pageId: resolvedId,
            el,
            registerRefresher: (fn) => {
                if (typeof fn === 'function') refreshers.push(fn);
            }
        };

        if (def && typeof def.build === 'function') {
            def.build(ctx);
        }

        if (resolvedId === 'root') {
            this._appendVersionFooter(ctx);
        }

        const runRefresh = () => {
            refreshers.forEach(fn => {
                try {
                    fn();
                } catch (err) {
                    console.warn('Settings page refresh error:', err);
                }
            });
        };
        runRefresh();

        return {
            id: resolvedId,
            el,
            def,
            refresh: runRefresh
        };
    }

    _syncHeader() {
        if (this.stack.length === 0) return;
        const current = this.stack[this.stack.length - 1];
        const parent = this.stack.length > 1 ? this.stack[this.stack.length - 2] : null;

        if (this.titleEl) {
            const titleText = current.def && typeof current.def.title === 'function'
                ? current.def.title()
                : this._t('settings.title');
            this.titleEl.textContent = titleText;
        }

        if (this.backBtn) {
            if (parent) {
                const parentTitle = parent.def && typeof parent.def.title === 'function'
                    ? parent.def.title()
                    : this._t('settings.title');
                this.backBtn.classList.remove('hidden');
                if (this.backLabelEl) {
                    this.backLabelEl.textContent = parentTitle;
                }
                this.backBtn.setAttribute('aria-label', `${this._t('common.back')}: ${parentTitle}`);
            } else {
                this.backBtn.classList.add('hidden');
                if (this.backLabelEl) {
                    this.backLabelEl.textContent = '';
                }
            }
        }
    }

    resetToRoot() {
        if (!this._ensureDOM()) return;
        this._clearPendingCleanups();
        this.viewport.innerHTML = '';
        this.stack = [];

        const entry = this._buildPageEntry('root');
        entry.el.classList.add('is-current');
        this.viewport.appendChild(entry.el);
        this.stack.push(entry);
        this._syncHeader();
    }

    _resolveChain(pageId) {
        if (!pageId || !this.pages.has(pageId) || pageId === 'root') {
            return ['root'];
        }
        const chain = [];
        const seen = new Set();
        let cursor = pageId;
        while (cursor && this.pages.has(cursor) && !seen.has(cursor)) {
            seen.add(cursor);
            chain.unshift(cursor);
            const def = this.pages.get(cursor);
            cursor = def ? def.parent : null;
        }
        if (chain[0] !== 'root') {
            chain.unshift('root');
        }
        return chain;
    }

    goTo(pageId) {
        if (!this._ensureDOM()) return;
        this._clearPendingCleanups();
        this.viewport.innerHTML = '';
        this.stack = [];

        const chain = this._resolveChain(pageId);
        chain.forEach((id, idx) => {
            const entry = this._buildPageEntry(id);
            const isLast = idx === chain.length - 1;
            entry.el.classList.add(isLast ? 'is-current' : 'is-behind');
            this.viewport.appendChild(entry.el);
            this.stack.push(entry);
        });
        this._syncHeader();
    }

    push(pageId) {
        if (!this._ensureDOM() || !this.pages.has(pageId)) return;
        if (this.stack.length === 0) {
            this.goTo(pageId);
            return;
        }

        const current = this.stack[this.stack.length - 1];
        if (current.id === pageId) {
            current.refresh();
            this._syncHeader();
            return;
        }

        const entry = this._buildPageEntry(pageId);
        const instant = this._prefersReducedMotion();

        if (instant) {
            current.el.classList.remove('is-current');
            current.el.classList.add('is-behind');
            entry.el.classList.add('is-current');
            this.viewport.appendChild(entry.el);
        } else {
            entry.el.classList.add('is-ahead');
            this.viewport.appendChild(entry.el);
            void entry.el.offsetWidth;
            requestAnimationFrame(() => {
                current.el.classList.remove('is-current');
                current.el.classList.add('is-behind');
                entry.el.classList.remove('is-ahead');
                entry.el.classList.add('is-current');
            });
        }

        this.stack.push(entry);
        this._syncHeader();
    }

    pop() {
        if (!this._ensureDOM() || this.stack.length <= 1) {
            return false;
        }

        const popped = this.stack.pop();
        const prev = this.stack[this.stack.length - 1];
        prev.refresh();
        this._syncHeader();

        const instant = this._prefersReducedMotion();
        if (instant) {
            prev.el.classList.remove('is-behind');
            prev.el.classList.add('is-current');
            popped.el.remove();
            return true;
        }

        popped.el.classList.remove('is-current');
        popped.el.classList.add('is-ahead');
        prev.el.classList.remove('is-behind');
        prev.el.classList.add('is-current');

        const timerId = setTimeout(() => {
            this._cleanupTimers.delete(timerId);
            popped.el.remove();
        }, 320);
        this._cleanupTimers.add(timerId);
        return true;
    }

    refresh() {
        if (!this.stack.length) return;
        this.stack.forEach(entry => entry.refresh());
        this._syncHeader();
    }

    rebuildCurrentStack() {
        if (!this._ensureDOM() || this.stack.length === 0) return;
        const activeId = this.getActivePageId();
        const scrollTop = this.stack[this.stack.length - 1].el.scrollTop || 0;
        this.goTo(activeId);
        const nextCurrent = this.stack[this.stack.length - 1];
        if (nextCurrent) {
            nextCurrent.el.scrollTop = scrollTop;
        }
    }

    // --- Reusable UI Builders ---

    createGroup({ title = null, footer = null, rows = [] } = {}) {
        const group = document.createElement('div');
        group.className = 'settings-group';

        if (title) {
            const header = document.createElement('div');
            header.className = 'settings-group-header';
            header.textContent = title;
            group.appendChild(header);
        }

        const card = document.createElement('div');
        card.className = 'settings-group-card';
        rows.forEach(row => {
            if (row) card.appendChild(row);
        });
        group.appendChild(card);

        if (footer) {
            const footerEl = document.createElement('p');
            footerEl.className = 'settings-group-footer';
            footerEl.textContent = footer;
            group.appendChild(footerEl);
        }

        return { el: group, card };
    }

    createNavRow({ icon = null, label = '', sub = null, value = null, danger = false, target = null, onClick = null } = {}) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `settings-row settings-row-btn${danger ? ' danger' : ''}`;

        if (icon) {
            const iconWrap = document.createElement('span');
            iconWrap.className = `settings-row-icon${danger ? ' danger' : ''}`;
            iconWrap.innerHTML = this._icon(icon);
            btn.appendChild(iconWrap);
        }

        const textWrap = document.createElement('span');
        textWrap.className = 'settings-row-text';

        const labelEl = document.createElement('span');
        labelEl.className = 'settings-row-label';
        labelEl.textContent = label;
        textWrap.appendChild(labelEl);

        let subEl = null;
        if (sub) {
            subEl = document.createElement('span');
            subEl.className = 'settings-row-sub';
            subEl.textContent = sub;
            textWrap.appendChild(subEl);
        }
        btn.appendChild(textWrap);

        let valueEl = null;
        if (value !== null) {
            valueEl = document.createElement('span');
            valueEl.className = 'settings-row-value';
            valueEl.textContent = value;
            btn.appendChild(valueEl);
        }

        const chevron = document.createElement('span');
        chevron.className = 'settings-row-chevron';
        chevron.innerHTML = this._icon('chevronRight');
        btn.appendChild(chevron);

        btn.addEventListener('click', () => {
            if (typeof onClick === 'function') {
                onClick();
            } else if (target) {
                this.push(target);
            }
        });

        btn._setValue = (nextVal) => {
            if (!valueEl && nextVal !== null && nextVal !== undefined) {
                valueEl = document.createElement('span');
                valueEl.className = 'settings-row-value';
                btn.insertBefore(valueEl, chevron);
            }
            if (valueEl) {
                valueEl.textContent = nextVal || '';
            }
        };
        btn._setLabel = (nextLabel) => {
            labelEl.textContent = nextLabel;
        };
        btn._setSub = (nextSub) => {
            if (subEl) subEl.textContent = nextSub;
        };

        return btn;
    }

    createToggleRow({ icon = null, label = '', sub = null, checked = false, onChange = null } = {}) {
        const row = document.createElement('label');
        row.className = 'settings-row';
        row.style.cursor = 'pointer';

        if (icon) {
            const iconWrap = document.createElement('span');
            iconWrap.className = 'settings-row-icon';
            iconWrap.innerHTML = this._icon(icon);
            row.appendChild(iconWrap);
        }

        const textWrap = document.createElement('span');
        textWrap.className = 'settings-row-text';

        const labelEl = document.createElement('span');
        labelEl.className = 'settings-row-label';
        labelEl.textContent = label;
        textWrap.appendChild(labelEl);

        if (sub) {
            const subEl = document.createElement('span');
            subEl.className = 'settings-row-sub';
            subEl.textContent = sub;
            textWrap.appendChild(subEl);
        }
        row.appendChild(textWrap);

        const toggle = document.createElement('span');
        toggle.className = 'settings-toggle';

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!checked;

        const track = document.createElement('span');
        track.className = 'settings-toggle-track';

        const knob = document.createElement('span');
        knob.className = 'settings-toggle-knob';
        track.appendChild(knob);

        toggle.appendChild(input);
        toggle.appendChild(track);
        row.appendChild(toggle);

        input.addEventListener('change', () => {
            if (typeof onChange === 'function') {
                onChange(input.checked);
            }
        });

        row._input = input;
        row._setChecked = (val) => {
            input.checked = !!val;
        };

        return row;
    }

    createChoiceList({ items = [], value = null, onSelect = null } = {}) {
        const container = document.createElement('div');
        container.className = 'settings-group-card';
        const rowMap = new Map();

        items.forEach(item => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'settings-row settings-choice-row';
            btn.setAttribute('data-value', item.value);

            if (item.icon) {
                const iconWrap = document.createElement('span');
                iconWrap.className = 'settings-row-icon';
                iconWrap.innerHTML = this._icon(item.icon);
                btn.appendChild(iconWrap);
            }

            const textWrap = document.createElement('span');
            textWrap.className = 'settings-row-text';

            const labelEl = document.createElement('span');
            labelEl.className = 'settings-row-label';
            labelEl.textContent = item.label;
            textWrap.appendChild(labelEl);

            if (item.description) {
                const subEl = document.createElement('span');
                subEl.className = 'settings-row-sub';
                subEl.textContent = item.description;
                textWrap.appendChild(subEl);
            }
            btn.appendChild(textWrap);

            const check = document.createElement('span');
            check.className = 'settings-choice-check';
            check.innerHTML = this._icon('check');
            btn.appendChild(check);

            btn.addEventListener('click', () => {
                setValue(item.value);
                if (typeof onSelect === 'function') {
                    onSelect(item.value);
                }
            });

            rowMap.set(item.value, btn);
            container.appendChild(btn);
        });

        const setValue = (nextVal) => {
            rowMap.forEach((btn, val) => {
                const isActive = val === nextVal;
                btn.classList.toggle('active', isActive);
                btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            });
        };

        setValue(value);
        return { el: container, setValue };
    }

    createSegmented({ items = [], value = null, onChange = null } = {}) {
        const seg = document.createElement('div');
        seg.className = 'settings-segmented';
        const btnMap = new Map();

        items.forEach(item => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'settings-seg-btn';
            btn.setAttribute('data-value', item.value);
            btn.textContent = item.label;

            btn.addEventListener('click', () => {
                setValue(item.value);
                if (typeof onChange === 'function') {
                    onChange(item.value);
                }
            });

            btnMap.set(item.value, btn);
            seg.appendChild(btn);
        });

        const setValue = (nextVal) => {
            btnMap.forEach((btn, val) => {
                const isActive = val === nextVal;
                btn.classList.toggle('active', isActive);
                btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            });
        };

        setValue(value);
        return { el: seg, setValue };
    }

    createStepperSlider({
        label = '',
        value = 0,
        min = 0,
        max = 100,
        step = 1,
        formatValue = (v) => String(v),
        onInput = null,
        onChange = null
    } = {}) {
        const wrap = document.createElement('div');
        wrap.className = 'settings-stepper-row';

        const head = document.createElement('div');
        head.className = 'settings-stepper-head';

        const labelEl = document.createElement('span');
        labelEl.className = 'settings-row-label';
        labelEl.textContent = label;
        head.appendChild(labelEl);

        const valueEl = document.createElement('span');
        valueEl.className = 'settings-stepper-value';
        head.appendChild(valueEl);
        wrap.appendChild(head);

        const controls = document.createElement('div');
        controls.className = 'settings-stepper-controls';

        const minusBtn = document.createElement('button');
        minusBtn.type = 'button';
        minusBtn.className = 'settings-step-btn';
        minusBtn.textContent = '−';

        const numberInput = document.createElement('input');
        numberInput.type = 'number';
        numberInput.className = 'settings-number-input';
        numberInput.min = String(min);
        numberInput.max = String(max);
        numberInput.step = String(step);

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'settings-range';
        slider.min = String(min);
        slider.max = String(max);
        slider.step = String(step);

        const plusBtn = document.createElement('button');
        plusBtn.type = 'button';
        plusBtn.className = 'settings-step-btn';
        plusBtn.textContent = '+';

        controls.appendChild(minusBtn);
        controls.appendChild(numberInput);
        controls.appendChild(slider);
        controls.appendChild(plusBtn);
        wrap.appendChild(controls);

        const clamp = (raw) => {
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) return min;
            const clamped = Math.min(max, Math.max(min, parsed));
            const decimals = step < 1 ? (String(step).split('.')[1] || '').length : 0;
            const snapped = Math.round(clamped / step) * step;
            return Number(Math.min(max, Math.max(min, snapped)).toFixed(decimals));
        };

        const setValue = (nextVal) => {
            const v = clamp(nextVal);
            numberInput.value = String(v);
            slider.value = String(v);
            valueEl.textContent = formatValue(v);
        };

        const emit = (raw, isCommit) => {
            const v = clamp(raw);
            setValue(v);
            if (typeof onInput === 'function') onInput(v);
            if (isCommit && typeof onChange === 'function') onChange(v);
        };

        minusBtn.addEventListener('click', () => emit(Number(numberInput.value) - step, true));
        plusBtn.addEventListener('click', () => emit(Number(numberInput.value) + step, true));
        slider.addEventListener('input', () => emit(slider.value, false));
        slider.addEventListener('change', () => emit(slider.value, true));
        numberInput.addEventListener('change', () => emit(numberInput.value, true));

        setValue(value);
        return { el: wrap, setValue, setLabel: (txt) => { labelEl.textContent = txt; } };
    }

    createAdvancedSection({ title = null, children = [], open = false } = {}) {
        const box = document.createElement('div');
        box.className = `settings-disclosure${open ? ' open' : ''}`;

        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'settings-disclosure-trigger';
        trigger.setAttribute('aria-expanded', open ? 'true' : 'false');

        const titleEl = document.createElement('span');
        titleEl.textContent = title || this._t('settings.advanced');
        trigger.appendChild(titleEl);

        const chev = document.createElement('span');
        chev.className = 'settings-disclosure-chevron';
        chev.innerHTML = this._icon('chevronDown');
        trigger.appendChild(chev);

        const body = document.createElement('div');
        body.className = 'settings-disclosure-body';

        const inner = document.createElement('div');
        inner.className = 'settings-disclosure-inner';
        children.forEach(child => {
            if (child) inner.appendChild(child);
        });
        body.appendChild(inner);

        trigger.addEventListener('click', () => {
            const isOpen = box.classList.toggle('open');
            trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        });

        box.appendChild(trigger);
        box.appendChild(body);
        return { el: box };
    }

    createPreviewCard({ caption = null, content = null, compact = false } = {}) {
        const card = document.createElement('div');
        card.className = `settings-preview-card${compact ? ' compact' : ''}`;
        if (content) card.appendChild(content);
        if (caption) {
            const cap = document.createElement('div');
            cap.className = 'settings-preview-caption';
            cap.textContent = caption;
            card.appendChild(cap);
        }
        return card;
    }

    // --- Value Readers ---

    _getThemeMode() {
        if (window.fluxTheme) return window.fluxTheme.getMode();
        return (this.app && this.app.state && this.app.state.themeMode) || 'dark';
    }

    _getThemeLabel(mode = this._getThemeMode()) {
        if (mode === 'light') return this._t('settings.appearance.themeLight');
        if (mode === 'system') return this._t('settings.appearance.themeSystem');
        return this._t('settings.appearance.themeDark');
    }

    _resolveStyleMeta(style) {
        if (!style) return { label: 'Flux Glass', desc: '' };
        const preset = window.fluxUILoader ? window.fluxUILoader.getPreset(style.id) : null;
        const translateIfFound = (key) => {
            if (!key) return null;
            const res = this._t(key);
            return (res && res !== key) ? res : null;
        };

        const label =
            translateIfFound(preset && preset.labelKey) ||
            translateIfFound(style.labelKey) ||
            translateIfFound(`preset.${style.id}.label`) ||
            (preset && preset.label) ||
            style.label ||
            style.id;

        const desc =
            translateIfFound(preset && preset.descriptionKey) ||
            translateIfFound(preset && preset.descKey) ||
            translateIfFound(style.descriptionKey) ||
            translateIfFound(style.descKey) ||
            translateIfFound(`preset.${style.id}.desc`) ||
            (preset && preset.description) ||
            style.description ||
            '';

        return { label, desc };
    }

    _getActiveStyleLabel() {
        if (!window.fluxTheme) return 'Flux Glass';
        const activeStyle = window.fluxTheme.getActiveStyle();
        if (!activeStyle) return 'Flux Glass';
        return this._resolveStyleMeta(activeStyle).label;
    }

    _getLanguageMode() {
        if (window.fluxI18n) return window.fluxI18n.getMode();
        return (this.app && this.app.state && this.app.state.languageMode) || 'auto';
    }

    _getLanguageLabel(mode = this._getLanguageMode()) {
        if (mode === 'en') return this._t('settings.appearance.langEn');
        if (mode === 'it') return this._t('settings.appearance.langIt');
        return this._t('settings.appearance.langSystem');
    }

    _getTopBarLayout() {
        return (this.app && this.app.state && this.app.state.topBarLayout) || 'default';
    }

    _getTopBarLabel(layout = this._getTopBarLayout()) {
        return layout === 'swapped'
            ? this._t('settings.appearance.libRight')
            : this._t('settings.appearance.libLeft');
    }

    _getTopMarginEnabled() {
        return localStorage.getItem('flux-top-margin-enabled') === 'true';
    }

    _getTopMarginMode() {
        return (this.app && this.app.state && this.app.state.topMarginMode)
            || localStorage.getItem('flux-top-margin-mode')
            || 'portrait';
    }

    _getTopMarginValue() {
        const raw = localStorage.getItem('flux-top-margin-value');
        const parsed = raw !== null ? parseInt(raw, 10) : 0;
        return Number.isFinite(parsed) ? Math.min(250, Math.max(0, parsed)) : 0;
    }

    _getGridSummary() {
        const st = this.app && this.app.state;
        if (!st || st.gridEnabled === false) return this._t('common.off');
        if (st.gridStyle === 'squares') return this._t('settings.board.gridSquares');
        if (st.gridStyle === 'lines') return this._t('settings.board.gridLines');
        return this._t('settings.board.gridDots');
    }

    _getPalmSummary() {
        const mode = (this.app && this.app.state && this.app.state.palmRejectionMode) || 'auto';
        if (mode === 'stylus') return this._t('settings.editor.palmStylus');
        if (mode === 'off') return this._t('common.off');
        return this._t('common.auto');
    }

    _getEditorSummary() {
        return this._t('settings.value.richEditor');
    }

    _getPdfSummary() {
        return (this.app && this.app.state && this.app.state.pdfNavMode === 'edges')
            ? this._t('settings.pdf.navModeEdges')
            : this._t('settings.pdf.navModeArrows');
    }

    // --- Shared Live Previews (Part 1) ---

    _buildBoardPreview(tall = false) {
        const board = document.createElement('div');
        board.className = `st-pv-board${tall ? ' tall' : ''}`;

        const top = document.createElement('div');
        top.className = 'st-pv-board-top';

        const leftPill = document.createElement('div');
        leftPill.className = 'st-pv-pill';
        leftPill.innerHTML = '<span class="st-pv-pill-dot"></span><span class="st-pv-pill-dot muted"></span>';

        const rightPill = document.createElement('div');
        rightPill.className = 'st-pv-pill';
        rightPill.innerHTML = '<span class="st-pv-pill-dot muted"></span><span class="st-pv-pill-dot"></span>';

        top.appendChild(leftPill);
        top.appendChild(rightPill);
        board.appendChild(top);

        const note = document.createElement('div');
        note.className = 'st-pv-board-note';

        const noteTitle = document.createElement('div');
        noteTitle.className = 'st-pv-board-note-title';
        noteTitle.textContent = this._t('settings.preview.boardTitle');

        const noteSub = document.createElement('div');
        noteSub.className = 'st-pv-board-note-sub';
        noteSub.textContent = this._t('settings.preview.boardSubtitle');

        note.appendChild(noteTitle);
        note.appendChild(noteSub);
        board.appendChild(note);

        const dock = document.createElement('div');
        dock.className = 'st-pv-board-dock';
        dock.innerHTML = '<span></span><span class="active"></span><span></span><span></span>';
        board.appendChild(dock);

        return this.createPreviewCard({
            caption: this._t('settings.preview.live'),
            content: board,
            compact: !tall
        });
    }

    _buildTopBarPreview() {
        const frame = document.createElement('div');
        frame.className = 'st-pv-topbar-frame';

        const row = document.createElement('div');
        row.className = 'st-pv-topbar-row';

        const libGroup = document.createElement('div');
        libGroup.className = 'st-pv-topbar-group accent';
        const libDot = document.createElement('span');
        libDot.className = 'st-pv-topbar-dot';
        libDot.textContent = 'L';
        const libText = document.createElement('span');
        libText.textContent = this._t('settings.preview.topbarLibrary');
        libGroup.appendChild(libDot);
        libGroup.appendChild(libText);

        const actGroup = document.createElement('div');
        actGroup.className = 'st-pv-topbar-group';
        const geminiBadge = document.createElement('span');
        geminiBadge.className = 'st-pv-topbar-gemini';
        geminiBadge.innerHTML = this._icon('spark');
        const actText = document.createElement('span');
        actText.textContent = this._t('settings.preview.topbarActions');
        actGroup.appendChild(geminiBadge);
        actGroup.appendChild(actText);

        row.appendChild(libGroup);
        row.appendChild(actGroup);
        frame.appendChild(row);

        const update = () => {
            const swapped = this._getTopBarLayout() === 'swapped';
            libGroup.style.order = swapped ? '2' : '1';
            actGroup.style.order = swapped ? '1' : '2';
            const showGemini = !!(this.app && this.app.state && this.app.state.geminiButtonEnabled);
            geminiBadge.classList.toggle('hidden', !showGemini);
        };
        update();

        return {
            el: this.createPreviewCard({
                caption: this._t('settings.preview.live'),
                content: frame,
                compact: true
            }),
            update
        };
    }

    _applyStylePreviewVars(pvEl, style) {
        const preset = window.fluxUILoader ? window.fluxUILoader.getPreset(style.id) : null;
        const isLight = !!(window.fluxTheme && window.fluxTheme.isLight);
        const rawPreview = (preset && preset.preview) || style.preview || null;
        const pv = rawPreview
            ? (rawPreview[isLight ? 'light' : 'dark'] || rawPreview.dark || rawPreview.light || rawPreview)
            : null;
        if (!pv || typeof pv !== 'object') return;

        const map = {
            bg: '--pv-bg',
            surface: '--pv-surface',
            accent: '--pv-accent',
            border: '--pv-border',
            text: '--pv-text',
            grid: '--pv-grid',
            radius: '--pv-radius',
            pillRadius: '--pv-pill-radius'
        };
        Object.keys(map).forEach(key => {
            if (pv[key]) pvEl.style.setProperty(map[key], pv[key]);
        });
    }

    // --- Shared Helpers & Live Previews (Part 2) ---

    _getGridStyleLabel(style) {
        if (style === 'squares') return this._t('settings.board.gridSquares');
        if (style === 'lines') return this._t('settings.board.gridLines');
        return this._t('settings.board.gridDots');
    }

    _getGridSpacing(style) {
        const st = this.app && this.app.state;
        const fallback = style === 'lines' ? 36 : 40;
        const fromState = st && st.gridSpacings && st.gridSpacings[style];
        if (Number.isFinite(fromState)) return Math.min(150, Math.max(15, fromState));
        const raw = localStorage.getItem(`flux-grid-gap-${style}`);
        const parsed = raw !== null ? parseInt(raw, 10) : fallback;
        return Number.isFinite(parsed) ? Math.min(150, Math.max(15, parsed)) : fallback;
    }

    _getGridOpacity(style) {
        const st = this.app && this.app.state;
        const fromState = st && st.gridOpacities && st.gridOpacities[style];
        if (Number.isFinite(fromState)) return Math.min(100, Math.max(5, fromState));
        const raw = localStorage.getItem(`flux-grid-opacity-${style}`);
        const parsed = raw !== null ? parseInt(raw, 10) : 10;
        return Number.isFinite(parsed) ? Math.min(100, Math.max(5, parsed)) : 10;
    }

    _getUnitKey() {
        return (this.app && this.app.state && this.app.state.measurementUnit)
            || localStorage.getItem('flux-measurement-unit')
            || 'px';
    }

    _getUnitDisplayName(unitKey) {
        const key = `settings.board.unitName.${unitKey}`;
        const translated = this._t(key);
        return (translated && translated !== key) ? translated : unitKey;
    }

    _formatDimensionPair(widthPx, heightPx, unitKey) {
        const unitMap = (typeof FluxWhiteboard !== 'undefined' && FluxWhiteboard.MEASUREMENT_UNITS)
            ? FluxWhiteboard.MEASUREMENT_UNITS
            : null;
        const fallbackFactors = {
            px: 1,
            mm: 25.4 / 96,
            cm: 2.54 / 96,
            m: 0.0254 / 96,
            in: 1 / 96,
            ft: 1 / (96 * 12),
            yd: 1 / (96 * 36),
            pt: 72 / 96
        };
        const def = unitMap && unitMap[unitKey];
        const factor = (def && typeof def.factor === 'number')
            ? def.factor
            : (fallbackFactors[unitKey] || 1);
        const label = (def && def.label) ? def.label : unitKey;

        const fmt = (px) => {
            const val = px * factor;
            if (unitKey === 'px') return String(Math.round(val));
            if (val < 0.2) return val.toFixed(3);
            if (val < 10) return val.toFixed(2);
            return val.toFixed(1);
        };
        return `${fmt(widthPx)} × ${fmt(heightPx)} ${label}`;
    }

    _getLodThreshold() {
        const wb = this.app && this.app.whiteboard;
        if (wb && wb.config && Number.isFinite(wb.config.lodThreshold)) {
            return Math.min(0.60, Math.max(0.05, wb.config.lodThreshold));
        }
        const saved = parseFloat(localStorage.getItem('flux-lod-threshold'));
        return Number.isFinite(saved) ? Math.min(0.60, Math.max(0.05, saved)) : 0.20;
    }

    _getBlockGridEnabled() {
        const wb = this.app && this.app.whiteboard;
        if (wb && wb.config && typeof wb.config.showBlockBorders === 'boolean') {
            return wb.config.showBlockBorders;
        }
        return localStorage.getItem('flux-block-grid') === 'true';
    }

    _buildGridPreview(compact = false) {
        const stage = document.createElement('div');
        stage.className = 'st-pv-grid-stage';
        if (compact) stage.style.height = '104px';

        const pattern = document.createElement('div');
        pattern.className = 'st-pv-grid-pattern';
        stage.appendChild(pattern);

        const badge = document.createElement('div');
        badge.className = 'st-pv-grid-badge';
        stage.appendChild(badge);

        const update = (override = {}) => {
            const st = (this.app && this.app.state) || {};
            const enabled = override.enabled !== undefined ? override.enabled : (st.gridEnabled !== false);
            const style = override.style !== undefined ? override.style : (st.gridStyle || 'dots');
            const spacing = override.spacing !== undefined ? override.spacing : this._getGridSpacing(style);
            const opacity = override.opacity !== undefined ? override.opacity : this._getGridOpacity(style);

            if (!enabled) {
                pattern.style.backgroundImage = 'none';
                pattern.style.opacity = '0';
                badge.textContent = this._t('settings.preview.gridHidden');
                return;
            }

            const cell = Math.max(10, Math.round(spacing * 0.6));
            if (style === 'squares') {
                pattern.style.backgroundImage =
                    'linear-gradient(to right, rgb(var(--canvas-grid-rgb)) 1px, transparent 1px), ' +
                    'linear-gradient(to bottom, rgb(var(--canvas-grid-rgb)) 1px, transparent 1px)';
                pattern.style.backgroundSize = `${cell}px ${cell}px`;
            } else if (style === 'lines') {
                pattern.style.backgroundImage =
                    'linear-gradient(to bottom, rgb(var(--canvas-grid-rgb)) 1px, transparent 1px)';
                pattern.style.backgroundSize = `100% ${cell}px`;
            } else {
                pattern.style.backgroundImage =
                    'radial-gradient(rgb(var(--canvas-grid-rgb)) 1.5px, transparent 1.5px)';
                pattern.style.backgroundSize = `${cell}px ${cell}px`;
            }
            pattern.style.opacity = String(Math.min(1, Math.max(0.05, opacity / 100)));
            badge.textContent = this._t('settings.preview.gridBadge', {
                style: this._getGridStyleLabel(style),
                px: spacing,
                opacity
            });
        };
        update();

        return {
            el: this.createPreviewCard({
                caption: this._t('settings.preview.live'),
                content: stage,
                compact
            }),
            update
        };
    }

    _buildPdfPreview({ showNav = true, showToolbar = true } = {}) {
        const stage = document.createElement('div');
        stage.className = 'st-pv-pdf-stage';

        const page = document.createElement('div');
        page.className = 'st-pv-pdf-page';
        page.innerHTML =
            '<div class="st-pv-pdf-line"></div>' +
            '<div class="st-pv-pdf-line short"></div>' +
            '<div class="st-pv-pdf-line hl"></div>' +
            '<div class="st-pv-pdf-line"></div>' +
            '<div class="st-pv-pdf-line short"></div>';
        stage.appendChild(page);

        const arrowL = document.createElement('div');
        arrowL.className = 'st-pv-pdf-arrow left';
        arrowL.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';

        const arrowR = document.createElement('div');
        arrowR.className = 'st-pv-pdf-arrow right';
        arrowR.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';

        const edgeL = document.createElement('div');
        edgeL.className = 'st-pv-pdf-edge left';

        const edgeR = document.createElement('div');
        edgeR.className = 'st-pv-pdf-edge right';

        if (showNav) {
            stage.appendChild(arrowL);
            stage.appendChild(arrowR);
            stage.appendChild(edgeL);
            stage.appendChild(edgeR);
        }

        const toolbar = document.createElement('div');
        toolbar.className = 'st-pv-pdf-toolbar bottom';
        toolbar.innerHTML = '<span class="muted"></span><span></span><span class="muted"></span><span class="muted"></span>';
        if (showToolbar) {
            stage.appendChild(toolbar);
        }

        const capEl = document.createElement('div');
        capEl.className = 'settings-preview-caption';

        const card = this.createPreviewCard({ content: stage, compact: true });
        card.appendChild(capEl);

        const update = (override = {}) => {
            const st = (this.app && this.app.state) || {};
            const navMode = override.navMode !== undefined ? override.navMode : (st.pdfNavMode || 'arrows');
            const edgeWidth = override.edgeWidth !== undefined ? override.edgeWidth : (st.pdfEdgeZoneWidth || 64);
            const toolbarPos = override.toolbarPos !== undefined ? override.toolbarPos : (st.pdfToolbarPosition || 'bottom');

            if (showNav) {
                const isEdges = navMode === 'edges';
                arrowL.style.display = isEdges ? 'none' : '';
                arrowR.style.display = isEdges ? 'none' : '';
                edgeL.style.display = isEdges ? '' : 'none';
                edgeR.style.display = isEdges ? '' : 'none';
                const pct = Math.min(45, Math.max(5, Number(edgeWidth) || 15));
                edgeL.style.width = `${pct}%`;
                edgeR.style.width = `${pct}%`;
            }

            if (showToolbar) {
                toolbar.classList.toggle('top', toolbarPos === 'top');
                toolbar.classList.toggle('bottom', toolbarPos !== 'top');
            }

            if (showNav && !showToolbar) {
                capEl.textContent = navMode === 'edges'
                    ? this._t('settings.preview.pdfEdges', { pct: Math.min(45, Math.max(5, Number(edgeWidth) || 15)) })
                    : this._t('settings.preview.pdfArrows');
            } else if (showToolbar && !showNav) {
                capEl.textContent = toolbarPos === 'top'
                    ? this._t('settings.preview.pdfToolbarTop')
                    : this._t('settings.preview.pdfToolbarBottom');
            } else {
                capEl.textContent = this._t('settings.preview.live');
            }
        };
        update();

        return { el: card, update };
    }

    _buildShortcutRow(desc, keyParts) {
        const row = document.createElement('div');
        row.className = 'settings-shortcut-row';

        const descEl = document.createElement('span');
        descEl.className = 'settings-shortcut-desc';
        descEl.textContent = desc;
        row.appendChild(descEl);

        const keysEl = document.createElement('span');
        keysEl.className = 'settings-shortcut-keys';
        keyParts.forEach(part => {
            if (part.kbd) {
                const kbd = document.createElement('kbd');
                kbd.textContent = part.kbd;
                keysEl.appendChild(kbd);
            } else if (part.text) {
                keysEl.appendChild(document.createTextNode(part.text));
            }
        });
        row.appendChild(keysEl);

        return row;
    }

    async _resolveServiceWorkerVersion() {
        if ('serviceWorker' in navigator) {
            try {
                let worker = navigator.serviceWorker.controller;
                if (!worker) {
                    const reg = await navigator.serviceWorker.getRegistration('./').catch(() => null)
                        || await navigator.serviceWorker.ready.catch(() => null);
                    worker = reg && reg.active ? reg.active : null;
                }
                if (worker && this.app && typeof this.app.getWorkerVersion === 'function') {
                    const ver = await this.app.getWorkerVersion(worker, 1200);
                    if (ver) return ver;
                }
            } catch (_) {}
        }

        if (window.caches && typeof window.caches.keys === 'function') {
            try {
                const keys = await window.caches.keys();
                const fluxCoreKey = keys.find(k => /^flux-core-/i.test(k));
                if (fluxCoreKey) return fluxCoreKey;
                const fluxKey = keys.find(k => /^flux-/i.test(k));
                if (fluxKey) return fluxKey;
                if (keys.length > 0) return keys[0];
            } catch (_) {}
        }

        return null;
    }

    _appendVersionFooter(ctx) {
        const footer = document.createElement('div');
        footer.className = 'settings-version-footer hidden';
        footer.setAttribute('aria-label', this._t('settings.version.aria'));
        ctx.el.appendChild(footer);

        const updateVersion = () => {
            footer.setAttribute('aria-label', this._t('settings.version.aria'));
            if (this._cachedSwVersion) {
                footer.textContent = this._cachedSwVersion;
                footer.classList.remove('hidden');
            }
            this._resolveServiceWorkerVersion().then((ver) => {
                if (!ver) {
                    if (!this._cachedSwVersion) {
                        footer.classList.add('hidden');
                    }
                    return;
                }
                this._cachedSwVersion = ver;
                footer.textContent = ver;
                footer.classList.remove('hidden');
            }).catch(() => {});
        };

        ctx.registerRefresher(updateVersion);
    }
}

Object.assign(
    FluxSettingsUI.prototype,
    window.FluxSettingsPagesGeneral || {},
    window.FluxSettingsPagesWorkspace || {}
);

window.FluxSettingsUI = FluxSettingsUI;