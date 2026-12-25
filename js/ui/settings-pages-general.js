/**
 * @object FluxSettingsPagesGeneral
 * @description Mixin providing general Settings page definitions
 * (root, appearance, appearance/theme, appearance/style, language,
 * interface, interface/topbar, interface/top-margin).
 */
window.FluxSettingsPagesGeneral = {
    _registerPart1Pages() {
        // ROOT
        this.registerPage('root', {
            title: () => this._t('settings.title'),
            parent: null,
            build: (ctx) => {
                const rowAppearance = this.createNavRow({
                    icon: 'palette',
                    label: this._t('settings.page.appearance'),
                    target: 'appearance'
                });
                const rowLanguage = this.createNavRow({
                    icon: 'globe',
                    label: this._t('settings.page.language'),
                    target: 'language'
                });
                const rowInterface = this.createNavRow({
                    icon: 'layout',
                    label: this._t('settings.page.interface'),
                    target: 'interface'
                });
                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.personalization'),
                    rows: [rowAppearance, rowLanguage, rowInterface]
                }).el);

                const rowBoard = this.createNavRow({
                    icon: 'grid',
                    label: this._t('settings.page.board'),
                    target: 'board'
                });
                const rowInput = this.createNavRow({
                    icon: 'stylus',
                    label: this._t('settings.page.input'),
                    target: 'input'
                });
                const rowEditor = this.createNavRow({
                    icon: 'editor',
                    label: this._t('settings.page.editor'),
                    target: 'editor'
                });
                const rowPdf = this.createNavRow({
                    icon: 'file',
                    label: this._t('settings.page.pdf'),
                    target: 'pdf'
                });
                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.workspace'),
                    rows: [rowBoard, rowInput, rowEditor, rowPdf]
                }).el);

                const rowShortcuts = this.createNavRow({
                    icon: 'keyboard',
                    label: this._t('settings.page.shortcuts'),
                    target: 'shortcuts'
                });
                const rowUpdates = this.createNavRow({
                    icon: 'download',
                    label: this._t('settings.page.updates'),
                    target: 'updates'
                });
                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.support'),
                    rows: [rowShortcuts, rowUpdates]
                }).el);

                const rowPerf = this.createNavRow({
                    icon: 'gauge',
                    label: this._t('settings.page.performance'),
                    target: 'performance'
                });
                const rowReset = this.createNavRow({
                    icon: 'alert',
                    label: this._t('settings.page.reset'),
                    danger: true,
                    target: 'reset'
                });
                ctx.el.appendChild(this.createAdvancedSection({
                    title: this._t('settings.advanced'),
                    children: [rowPerf, rowReset],
                    open: false
                }).el);

                ctx.registerRefresher(() => {
                    rowAppearance._setValue(`${this._getThemeLabel()} · ${this._getActiveStyleLabel()}`);
                    rowLanguage._setValue(this._getLanguageLabel());
                    rowInterface._setValue(this._getTopBarLabel());
                    rowBoard._setValue(this._getGridSummary());
                    rowInput._setValue(this._getPalmSummary());
                    rowEditor._setValue(this._getEditorSummary());
                    rowPdf._setValue(this._getPdfSummary());
                });
            }
        });

        // APPEARANCE
        this.registerPage('appearance', {
            title: () => this._t('settings.page.appearance'),
            parent: 'root',
            build: (ctx) => {
                ctx.el.appendChild(this._buildBoardPreview(false));

                const rowTheme = this.createNavRow({
                    icon: 'moon',
                    label: this._t('settings.page.theme'),
                    target: 'appearance/theme'
                });
                const rows = [rowTheme];

                let rowStyle = null;
                const styles = window.fluxTheme ? window.fluxTheme.getRegisteredStyles() : [];
                if (styles.length > 1) {
                    rowStyle = this.createNavRow({
                        icon: 'brush',
                        label: this._t('settings.page.style'),
                        target: 'appearance/style'
                    });
                    rows.push(rowStyle);
                }

                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.display'),
                    rows
                }).el);

                ctx.registerRefresher(() => {
                    rowTheme._setValue(this._getThemeLabel());
                    if (rowStyle) rowStyle._setValue(this._getActiveStyleLabel());
                });
            }
        });

        // APPEARANCE / THEME
        this.registerPage('appearance/theme', {
            title: () => this._t('settings.page.theme'),
            parent: 'appearance',
            build: (ctx) => {
                ctx.el.appendChild(this._buildBoardPreview(true));

                const list = this.createChoiceList({
                    value: this._getThemeMode(),
                    items: [
                        {
                            value: 'dark',
                            icon: 'moon',
                            label: this._t('settings.appearance.themeDark'),
                            description: this._t('settings.value.themeDarkDesc')
                        },
                        {
                            value: 'light',
                            icon: 'sun',
                            label: this._t('settings.appearance.themeLight'),
                            description: this._t('settings.value.themeLightDesc')
                        },
                        {
                            value: 'system',
                            icon: 'monitor',
                            label: this._t('settings.appearance.themeSystem'),
                            description: this._t('settings.value.themeSystemDesc')
                        }
                    ],
                    onSelect: (mode) => {
                        if (this.app && typeof this.app.setThemeMode === 'function') {
                            this.app.setThemeMode(mode, true, false);
                        }
                    }
                });

                ctx.el.appendChild(list.el);
                ctx.registerRefresher(() => list.setValue(this._getThemeMode()));
            }
        });

        // APPEARANCE / STYLE
        this.registerPage('appearance/style', {
            title: () => this._t('settings.page.style'),
            parent: 'appearance',
            build: (ctx) => {
                ctx.el.appendChild(this._buildBoardPreview(true));

                const grid = document.createElement('div');
                grid.className = 'settings-style-grid';

                const cardMap = new Map();
                const styles = window.fluxTheme ? window.fluxTheme.getRegisteredStyles() : [];

                styles.forEach(style => {
                    const { label, desc } = this._resolveStyleMeta(style);

                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = 'settings-style-card';
                    card.setAttribute('data-style-id', style.id);

                    const pv = document.createElement('div');
                    pv.className = 'settings-style-card-preview';
                    pv.innerHTML =
                        '<div class="settings-style-pv-top">' +
                            '<span class="settings-style-pv-pill"></span>' +
                            '<span class="settings-style-pv-pill accent"></span>' +
                        '</div>' +
                        '<div class="settings-style-pv-card">' +
                            '<span class="settings-style-pv-dot"></span>' +
                            '<span class="settings-style-pv-line"></span>' +
                        '</div>' +
                        '<div class="settings-style-pv-dock">' +
                            '<span></span><span class="active"></span><span></span>' +
                        '</div>';
                    this._applyStylePreviewVars(pv, style);
                    card.appendChild(pv);

                    const info = document.createElement('div');
                    info.className = 'settings-style-card-info';

                    const head = document.createElement('div');
                    head.className = 'settings-style-card-header';

                    const titleEl = document.createElement('span');
                    titleEl.className = 'settings-style-card-title';
                    titleEl.textContent = label;
                    head.appendChild(titleEl);

                    const check = document.createElement('span');
                    check.className = 'settings-style-card-check';
                    check.innerHTML = this._icon('check');
                    head.appendChild(check);
                    info.appendChild(head);

                    if (desc) {
                        const descEl = document.createElement('span');
                        descEl.className = 'settings-style-card-desc';
                        descEl.textContent = desc;
                        info.appendChild(descEl);
                    }

                    card.appendChild(info);
                    card.addEventListener('click', () => {
                        if (window.fluxTheme) {
                            window.fluxTheme.setStyle(style.id, true);
                        }
                        syncActive();
                    });

                    cardMap.set(style.id, { card, pv, style });
                    grid.appendChild(card);
                });

                const descFooter = document.createElement('p');
                descFooter.className = 'settings-group-footer';
                descFooter.textContent = this._t('settings.appearance.uiStyleDesc');

                ctx.el.appendChild(grid);
                ctx.el.appendChild(descFooter);

                const syncActive = () => {
                    const active = window.fluxTheme ? window.fluxTheme.getActiveStyle() : null;
                    const activeId = active ? active.id : 'default';
                    cardMap.forEach(({ card, pv, style }, id) => {
                        const isActive = id === activeId;
                        card.classList.toggle('active', isActive);
                        card.setAttribute('aria-pressed', isActive ? 'true' : 'false');
                        this._applyStylePreviewVars(pv, style);
                    });
                };

                ctx.registerRefresher(syncActive);
            }
        });

        // LANGUAGE
        this.registerPage('language', {
            title: () => this._t('settings.page.language'),
            parent: 'root',
            build: (ctx) => {
                const card = document.createElement('div');
                card.className = 'st-pv-lang-card';

                const greeting = document.createElement('div');
                greeting.className = 'st-pv-lang-greeting';
                const note = document.createElement('div');
                note.className = 'st-pv-lang-note';
                const action = document.createElement('div');
                action.className = 'st-pv-lang-btn';

                card.appendChild(greeting);
                card.appendChild(note);
                card.appendChild(action);

                ctx.el.appendChild(this.createPreviewCard({
                    caption: this._t('settings.preview.live'),
                    content: card
                }));

                const list = this.createChoiceList({
                    value: this._getLanguageMode(),
                    items: [
                        {
                            value: 'auto',
                            icon: 'monitor',
                            label: this._t('settings.appearance.langSystem'),
                            description: this._t('settings.value.langAutoDesc')
                        },
                        {
                            value: 'en',
                            icon: 'globe',
                            label: this._t('settings.appearance.langEn'),
                            description: this._t('settings.value.langEnDesc')
                        },
                        {
                            value: 'it',
                            icon: 'globe',
                            label: this._t('settings.appearance.langIt'),
                            description: this._t('settings.value.langItDesc')
                        }
                    ],
                    onSelect: (mode) => {
                        if (window.fluxI18n) {
                            window.fluxI18n.setLanguage(mode, true);
                        }
                    }
                });

                ctx.el.appendChild(list.el);

                ctx.registerRefresher(() => {
                    greeting.textContent = this._t('settings.preview.langGreeting');
                    note.textContent = this._t('settings.preview.langNote');
                    action.textContent = this._t('settings.preview.langAction');
                    list.setValue(this._getLanguageMode());
                });
            }
        });

        // NAVIGATION & BARS
        this.registerPage('interface', {
            title: () => this._t('settings.page.interface'),
            parent: 'root',
            build: (ctx) => {
                const preview = this._buildTopBarPreview();
                ctx.el.appendChild(preview.el);

                const rowTopbar = this.createNavRow({
                    icon: 'arrowsLR',
                    label: this._t('settings.page.topbar'),
                    target: 'interface/topbar'
                });

                const toggleGemini = this.createToggleRow({
                    icon: 'spark',
                    label: this._t('settings.appearance.showGemini'),
                    sub: this._t('settings.row.geminiShort'),
                    checked: !!(this.app && this.app.state && this.app.state.geminiButtonEnabled),
                    onChange: (checked) => {
                        if (this.app && typeof this.app.setGeminiButtonEnabled === 'function') {
                            this.app.setGeminiButtonEnabled(checked);
                        }
                        preview.update();
                    }
                });

                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.navigation'),
                    rows: [rowTopbar, toggleGemini]
                }).el);

                const rowTopMargin = this.createNavRow({
                    icon: 'margin',
                    label: this._t('settings.page.topMargin'),
                    target: 'interface/top-margin'
                });
                ctx.el.appendChild(this.createAdvancedSection({
                    title: this._t('settings.advanced'),
                    children: [rowTopMargin],
                    open: false
                }).el);

                ctx.registerRefresher(() => {
                    preview.update();
                    rowTopbar._setValue(this._getTopBarLabel());
                    toggleGemini._setChecked(!!(this.app && this.app.state && this.app.state.geminiButtonEnabled));
                    rowTopMargin._setValue(
                        this._getTopMarginEnabled()
                            ? `${this._getTopMarginValue()}px`
                            : this._t('common.off')
                    );
                });
            }
        });

        // NAVIGATION & BARS / TOP BAR LAYOUT
        this.registerPage('interface/topbar', {
            title: () => this._t('settings.page.topbar'),
            parent: 'interface',
            build: (ctx) => {
                const preview = this._buildTopBarPreview();
                ctx.el.appendChild(preview.el);

                const list = this.createChoiceList({
                    value: this._getTopBarLayout(),
                    items: [
                        {
                            value: 'default',
                            label: this._t('settings.appearance.libLeft'),
                            description: this._t('settings.value.libLeftDesc')
                        },
                        {
                            value: 'swapped',
                            label: this._t('settings.appearance.libRight'),
                            description: this._t('settings.value.libRightDesc')
                        }
                    ],
                    onSelect: (layout) => {
                        if (this.app && typeof this.app.setTopBarLayout === 'function') {
                            this.app.setTopBarLayout(layout, true);
                        }
                        preview.update();
                    }
                });

                ctx.el.appendChild(list.el);
                ctx.registerRefresher(() => {
                    preview.update();
                    list.setValue(this._getTopBarLayout());
                });
            }
        });

        // NAVIGATION & BARS / INTERFACE TOP MARGIN
        this.registerPage('interface/top-margin', {
            title: () => this._t('settings.page.topMargin'),
            parent: 'interface',
            build: (ctx) => {
                const frame = document.createElement('div');
                frame.className = 'st-pv-device-frame';

                const notch = document.createElement('div');
                notch.className = 'st-pv-device-notch';
                frame.appendChild(notch);

                const bar = document.createElement('div');
                bar.className = 'st-pv-device-bar';
                bar.innerHTML = '<span>‹</span><span>Flux</span><span>⋯</span>';
                frame.appendChild(bar);

                const status = document.createElement('div');
                status.className = 'st-pv-device-status';
                frame.appendChild(status);

                ctx.el.appendChild(this.createPreviewCard({
                    caption: this._t('settings.preview.live'),
                    content: frame,
                    compact: true
                }));

                const controlsCard = document.createElement('div');
                controlsCard.className = 'settings-group-card';

                const modeRow = document.createElement('div');
                modeRow.className = 'settings-row settings-row-stack';
                const modeLabel = document.createElement('span');
                modeLabel.className = 'settings-row-label';
                modeLabel.textContent = this._t('settings.appearance.activeWhen');
                const modeSeg = this.createSegmented({
                    value: this._getTopMarginMode(),
                    items: [
                        { value: 'portrait', label: this._t('settings.appearance.portrait') },
                        { value: 'landscape', label: this._t('settings.appearance.landscape') },
                        { value: 'both', label: this._t('settings.appearance.both') }
                    ],
                    onChange: (mode) => {
                        if (this.app && typeof this.app.setTopMarginMode === 'function') {
                            this.app.setTopMarginMode(mode);
                        }
                        updatePreview();
                    }
                });
                modeRow.appendChild(modeLabel);
                modeRow.appendChild(modeSeg.el);

                const sliderRow = document.createElement('div');
                sliderRow.className = 'settings-row';
                const stepper = this.createStepperSlider({
                    label: this._t('settings.appearance.marginHeight'),
                    value: this._getTopMarginValue(),
                    min: 0,
                    max: 250,
                    step: 1,
                    formatValue: (v) => `${v}px`,
                    onInput: (v) => {
                        if (this.app && typeof this.app.setTopMarginValue === 'function') {
                            this.app.setTopMarginValue(v);
                        }
                        updatePreview(v);
                    }
                });
                sliderRow.appendChild(stepper.el);

                controlsCard.appendChild(modeRow);
                controlsCard.appendChild(sliderRow);

                const controlsGroup = document.createElement('div');
                controlsGroup.className = 'settings-group';
                controlsGroup.appendChild(controlsCard);
                const footer = document.createElement('p');
                footer.className = 'settings-group-footer';
                footer.textContent = this._t('settings.row.topMarginDesc');
                controlsGroup.appendChild(footer);

                const enableToggle = this.createToggleRow({
                    icon: 'margin',
                    label: this._t('settings.row.enableTopMargin'),
                    checked: this._getTopMarginEnabled(),
                    onChange: (checked) => {
                        if (this.app && typeof this.app.setTopMarginEnabled === 'function') {
                            this.app.setTopMarginEnabled(checked);
                        }
                        updateVisibility();
                        updatePreview();
                    }
                });

                ctx.el.appendChild(this.createGroup({ rows: [enableToggle] }).el);
                ctx.el.appendChild(controlsGroup);

                const updateVisibility = () => {
                    controlsGroup.style.display = this._getTopMarginEnabled() ? '' : 'none';
                };

                const updatePreview = (overrideVal = null) => {
                    const enabled = this._getTopMarginEnabled();
                    const px = overrideVal !== null ? overrideVal : this._getTopMarginValue();
                    const applied = enabled ? px : 0;
                    const scaledOffset = Math.round(12 + (applied / 250) * 44);
                    bar.style.marginTop = `${scaledOffset}px`;
                    status.textContent = this._t('settings.preview.topOffset', { px: applied });
                };

                ctx.registerRefresher(() => {
                    enableToggle._setChecked(this._getTopMarginEnabled());
                    modeSeg.setValue(this._getTopMarginMode());
                    stepper.setValue(this._getTopMarginValue());
                    updateVisibility();
                    updatePreview();
                });
            }
        });
    }
};