/**
 * @object FluxUIRegistry
 * @description Declarative DOM Contract, Icon Accessor, and Template Registry.
 * Allows alternative UI skins or HTML layouts to override item templates,
 * icons, and role-based DOM bindings without changing core logic.
 */
const FluxUIRegistry = {
    escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    },

    icon(name, ...args) {
        return window.FluxIcons ? window.FluxIcons.get(name, ...args) : '';
    },

    byRole(role, fallbackSelector = null, root = document) {
        if (role) {
            const byAttr = root.querySelector(`[data-flux-role="${role}"]`);
            if (byAttr) return byAttr;
        }
        if (fallbackSelector) {
            return root.querySelector(fallbackSelector);
        }
        return null;
    },

    allByRole(role, fallbackSelector = null, root = document) {
        if (role) {
            const list = root.querySelectorAll(`[data-flux-role="${role}"]`);
            if (list && list.length > 0) return list;
        }
        if (fallbackSelector) {
            return root.querySelectorAll(fallbackSelector);
        }
        return [];
    },

    _templates: {
        emptyState({ message = 'Empty', className = 'empty-state' }) {
            const div = document.createElement('div');
            div.className = className;
            div.textContent = message;
            return div;
        },

        libraryBoardItem({ board, isActive, ui }) {
            const item = document.createElement('div');
            item.className = `library-item ${isActive ? 'active' : ''}`;
            item.setAttribute('data-flux-item', 'board');
            item.innerHTML = `
                <div class="lib-item-info" data-flux-action="open">
                    ${ui.icon('board')}
                    <span>${ui.escapeHtml(board.name)}</span>
                </div>
                <div class="lib-actions">
                    <button class="lib-mini-btn rename" data-flux-action="rename" title="Rename">
                        ${ui.icon('rename')}
                    </button>
                    <button class="lib-mini-btn delete danger" data-flux-action="delete" title="Delete">
                        ${ui.icon('trash')}
                    </button>
                </div>
            `;
            return item;
        },

        librarySceneItem({ scene, isActive, scalePct, ui }) {
            const item = document.createElement('div');
            item.className = `library-item ${isActive ? 'active' : ''}`;
            item.setAttribute('data-flux-item', 'scene');
            const safeName = ui.escapeHtml(scene.name);
            item.innerHTML = `
                <div class="lib-item-info" data-flux-action="open" title="${safeName} (${scalePct}%)">
                    ${ui.icon('scene')}
                    <span>${safeName}</span>
                </div>
                <div class="lib-actions">
                    <button class="lib-mini-btn update-scene" data-flux-action="update" title="Update to current view">
                        ${ui.icon('target')}
                    </button>
                    <button class="lib-mini-btn rename" data-flux-action="rename" title="Rename">
                        ${ui.icon('rename')}
                    </button>
                    <button class="lib-mini-btn delete danger" data-flux-action="delete" title="Delete">
                        ${ui.icon('trash')}
                    </button>
                </div>
            `;
            return item;
        },

        libraryPdfItem({ pdf, ui }) {
            const item = document.createElement('div');
            item.className = 'library-item';
            item.draggable = true;
            item.setAttribute('data-flux-item', 'pdf');
            item.innerHTML = `
                <div class="lib-item-info" data-flux-action="open">
                    ${ui.icon('document')}
                    <span>${ui.escapeHtml(pdf.name)}</span>
                </div>
            `;
            return item;
        },

        timerItem({ timer, formattedRemaining, pct, ui }) {
            const item = document.createElement('div');
            item.className = `library-item timer-item status-${timer.status}`;
            item.setAttribute('data-timer-id', timer.id);
            item.setAttribute('data-flux-item', 'timer');

            const isRunning = timer.status === 'running';
            const isRinging = timer.status === 'ringing';
            const primaryBtnIcon = isRinging
                ? ui.icon('stop')
                : (isRunning ? ui.icon('pause') : ui.icon('play'));

            item.innerHTML = `
                <div class="timer-item-top">
                    <div class="timer-item-meta">
                        <span class="timer-name">${ui.escapeHtml(timer.name)}</span>
                        <span class="timer-countdown">${formattedRemaining}</span>
                    </div>
                    <div class="lib-actions timer-actions">
                        <button type="button" data-flux-action="toggle" class="lib-mini-btn timer-play-btn ${isRinging ? 'stop-ring' : (isRunning ? 'pause' : 'play')}" title="${isRinging ? 'Stop Alarm' : (isRunning ? 'Pause' : 'Start')}">
                            ${primaryBtnIcon}
                        </button>
                        <button type="button" data-flux-action="reset" class="lib-mini-btn timer-reset-btn" title="Reset">
                            ${ui.icon('reset')}
                        </button>
                        <button type="button" data-flux-action="rename" class="lib-mini-btn rename" title="Rename">
                            ${ui.icon('rename')}
                        </button>
                        <button type="button" data-flux-action="delete" class="lib-mini-btn delete danger" title="Delete">
                            ${ui.icon('trash')}
                        </button>
                    </div>
                </div>
                <div class="timer-progress-track">
                    <div class="timer-progress-fill" style="width: ${pct}%"></div>
                </div>
            `;
            return item;
        },

        editorHeadingItem({ heading, isActive, ui }) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `editor-heading-item level-${heading.level}${isActive ? ' active' : ''}`;
            btn.title = heading.title;
            btn.innerHTML = `<span class="editor-heading-badge">H${heading.level}</span><span class="editor-heading-text">${ui.escapeHtml(heading.title)}</span>`;
            return btn;
        },

        pdfCommentMarker({ annot, size, ui }) {
            const marker = document.createElement('div');
            marker.className = 'annotation-comment-marker';
            marker.style.width = `${size}px`;
            marker.style.height = `${size}px`;
            marker.style.borderRadius = `${size / 2}px`;
            marker.title = annot.text || 'Comment';
            marker.dataset.id = annot.id;

            const iconSize = Math.max(3, Math.round(size * 0.58));
            marker.innerHTML = ui.icon('commentMarker', iconSize);
            return marker;
        },

        uiStyleButton({ style, isActive }) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `margin-mode-btn ui-style-btn${isActive ? ' active' : ''}`;
            btn.setAttribute('data-ui-style', style.id);
            btn.textContent = style.label;
            if (style.description) btn.title = style.description;
            return btn;
        }
    },

    registerTemplate(name, fn) {
        if (!name || typeof fn !== 'function') return;
        this._templates[name] = fn;
    },

    registerTemplates(map) {
        if (!map || typeof map !== 'object') return;
        Object.keys(map).forEach(key => {
            this.registerTemplate(key, map[key]);
        });
    },

    createTemplate(name, context = {}) {
        const fn = this._templates[name];
        if (!fn) return null;
        return fn({ ...context, ui: this });
    }
};

window.fluxUI = FluxUIRegistry;