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
        emptyState({ message, className = 'empty-state' }) {
            const div = document.createElement('div');
            div.className = className;
            div.textContent = message !== undefined ? message : t('common.empty');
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
                    <button class="lib-mini-btn rename" data-flux-action="rename" title="${ui.escapeHtml(t('common.rename'))}">
                        ${ui.icon('rename')}
                    </button>
                    <button class="lib-mini-btn delete danger" data-flux-action="delete" title="${ui.escapeHtml(t('common.delete'))}">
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
                    <button class="lib-mini-btn update-scene" data-flux-action="update" title="${ui.escapeHtml(t('library.updateSceneTitle'))}">
                        ${ui.icon('target')}
                    </button>
                    <button class="lib-mini-btn rename" data-flux-action="rename" title="${ui.escapeHtml(t('common.rename'))}">
                        ${ui.icon('rename')}
                    </button>
                    <button class="lib-mini-btn delete danger" data-flux-action="delete" title="${ui.escapeHtml(t('common.delete'))}">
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

            const primaryTitle = isRinging
                ? t('timers.stopAlarm')
                : (isRunning ? t('timers.pause') : t('timers.start'));

            item.innerHTML = `
                <div class="timer-item-top">
                    <div class="timer-item-meta">
                        <span class="timer-name">${ui.escapeHtml(timer.name)}</span>
                        <span class="timer-countdown">${formattedRemaining}</span>
                    </div>
                    <div class="lib-actions timer-actions">
                        <button type="button" data-flux-action="toggle" class="lib-mini-btn timer-play-btn ${isRinging ? 'stop-ring' : (isRunning ? 'pause' : 'play')}" title="${ui.escapeHtml(primaryTitle)}">
                            ${primaryBtnIcon}
                        </button>
                        <button type="button" data-flux-action="reset" class="lib-mini-btn timer-reset-btn" title="${ui.escapeHtml(t('timers.reset'))}">
                            ${ui.icon('reset')}
                        </button>
                        <button type="button" data-flux-action="rename" class="lib-mini-btn rename" title="${ui.escapeHtml(t('common.rename'))}">
                            ${ui.icon('rename')}
                        </button>
                        <button type="button" data-flux-action="delete" class="lib-mini-btn delete danger" title="${ui.escapeHtml(t('common.delete'))}">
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
            marker.title = annot.text || t('pdf.comment.defaultTitle');
            marker.dataset.id = annot.id;

            const iconSize = Math.max(3, Math.round(size * 0.58));
            marker.innerHTML = ui.icon('commentMarker', iconSize);
            return marker;
        },

        uiStyleButton({ style, isActive, isLight, ui }) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `ui-style-card${isActive ? ' active' : ''}`;
            btn.setAttribute('data-ui-style', style.id);

            const preset = window.fluxUILoader ? window.fluxUILoader.getPreset(style.id) : null;
            const labelText = (preset && preset.labelKey) ? t(preset.labelKey) : style.label;
            const descText = (preset && preset.descriptionKey) ? t(preset.descriptionKey) : style.description;
            if (descText) btn.title = descText;

            const polarityKey = isLight ? 'light' : 'dark';
            const fallbackPv = isLight
                ? { bg: '#f0f2f5', surface: '#ffffff', accent: '#007aff', text: '#1a1a1d', border: 'rgba(0,0,0,0.12)', grid: 'rgba(0,0,0,0.18)', radius: '10px', pillRadius: '99px' }
                : { bg: '#0f0f11', surface: '#1a1a1d', accent: '#00d2ff', text: '#ffffff', border: 'rgba(255,255,255,0.14)', grid: 'rgba(255,255,255,0.22)', radius: '10px', pillRadius: '99px' };
            const pv = (style.preview && style.preview[polarityKey]) ? style.preview[polarityKey] : fallbackPv;

            const pvVars = `--pv-bg:${pv.bg};--pv-surface:${pv.surface};--pv-accent:${pv.accent};--pv-text:${pv.text};--pv-border:${pv.border};--pv-grid:${pv.grid};--pv-radius:${pv.radius};--pv-pill-radius:${pv.pillRadius};`;

            btn.innerHTML = `
                <div class="ui-style-card-preview" style="${pvVars}">
                    <div class="ui-style-pv-top">
                        <span class="ui-style-pv-pill"></span>
                        <span class="ui-style-pv-pill accent"></span>
                    </div>
                    <div class="ui-style-pv-card">
                        <span class="ui-style-pv-dot"></span>
                        <span class="ui-style-pv-line"></span>
                    </div>
                    <div class="ui-style-pv-dock">
                        <span></span>
                        <span class="active"></span>
                        <span></span>
                    </div>
                </div>
                <div class="ui-style-card-info">
                    <div class="ui-style-card-header">
                        <span class="ui-style-card-title">${ui.escapeHtml(labelText)}</span>
                        <span class="ui-style-card-check" aria-hidden="true">
                            <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                        </span>
                    </div>
                    ${descText ? `<span class="ui-style-card-desc">${ui.escapeHtml(descText)}</span>` : ''}
                </div>
            `;
            return btn;
        },

        fsFolderItem({ node, subtitle, pathHint, ui }) {
            const card = document.createElement('div');
            card.className = 'fs-item-card is-folder';
            card.setAttribute('data-node-id', node.id);
            card.setAttribute('data-node-type', 'folder');
            const safeName = ui.escapeHtml(node.name);
            const safeSub = ui.escapeHtml(subtitle || '');
            const safePath = pathHint ? `<span class="fs-item-path">${ui.escapeHtml(pathHint)}</span>` : '';
            const folderOptsLabel = ui.escapeHtml(t('fs.folderOptions'));

            card.innerHTML = `
                <button type="button" class="fs-item-main" data-fs-action="open" title="${safeName}">
                    <span class="fs-item-icon folder">${ui.icon('folder')}</span>
                    <span class="fs-item-text">
                        <span class="fs-item-name">${safeName}</span>
                        <span class="fs-item-meta">${safeSub}${safePath}</span>
                    </span>
                </button>
                <div class="fs-item-actions">
                    <button type="button" class="fs-item-action-btn" data-fs-action="menu" title="${folderOptsLabel}" aria-label="${folderOptsLabel}">
                        ${ui.icon('moreVertical')}
                    </button>
                </div>
            `;
            return card;
        },

        fsWorkspaceItem({ node, subtitle, pathHint, isLastActive, ui }) {
            const card = document.createElement('div');
            card.className = `fs-item-card is-workspace${isLastActive ? ' is-last-active' : ''}`;
            card.setAttribute('data-node-id', node.id);
            card.setAttribute('data-node-type', 'workspace');
            const safeName = ui.escapeHtml(node.name);
            const safeSub = ui.escapeHtml(subtitle || '');
            const safePath = pathHint ? `<span class="fs-item-path">${ui.escapeHtml(pathHint)}</span>` : '';
            const recentBadge = isLastActive ? `<span class="fs-item-badge">${ui.escapeHtml(t('fs.recentBadge'))}</span>` : '';
            const exportLabel = ui.escapeHtml(t('fs.menu.exportFlux'));
            const wsOptsLabel = ui.escapeHtml(t('fs.workspaceOptions'));

            card.innerHTML = `
                <button type="button" class="fs-item-main" data-fs-action="open" title="${safeName}">
                    <span class="fs-item-icon workspace">${ui.icon('workspace')}</span>
                    <span class="fs-item-text">
                        <span class="fs-item-title-row">
                            <span class="fs-item-name">${safeName}</span>
                            ${recentBadge}
                        </span>
                        <span class="fs-item-meta">${safeSub}${safePath}</span>
                    </span>
                </button>
                <div class="fs-item-actions">
                    <button type="button" class="fs-item-action-btn" data-fs-action="export" title="${exportLabel}" aria-label="${exportLabel}">
                        ${ui.icon('exportFlux')}
                    </button>
                    <button type="button" class="fs-item-action-btn" data-fs-action="menu" title="${wsOptsLabel}" aria-label="${wsOptsLabel}">
                        ${ui.icon('moreVertical')}
                    </button>
                </div>
            `;
            return card;
        },

        fsBreadcrumbItem({ crumb, isLast }) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `fs-breadcrumb-btn${isLast ? ' active' : ''}`;
            btn.setAttribute('data-folder-id', crumb.id === null ? '' : crumb.id);
            btn.textContent = crumb.name;
            if (isLast) {
                btn.setAttribute('aria-current', 'page');
            }
            return btn;
        },

        fsPickerFolderItem({ id, name, depth, isSelected, isDisabled, ui }) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `fs-picker-item${isSelected ? ' selected' : ''}${isDisabled ? ' disabled' : ''}`;
            btn.setAttribute('data-folder-id', id === null ? '' : id);
            btn.disabled = !!isDisabled;
            btn.style.paddingLeft = `${14 + depth * 18}px`;
            btn.innerHTML = `
                <span class="fs-picker-icon">${ui.icon('folder')}</span>
                <span class="fs-picker-name">${ui.escapeHtml(name)}</span>
            `;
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