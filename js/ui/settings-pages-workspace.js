/**
 * @object FluxSettingsPagesWorkspace
 * @description Mixin providing workspace Settings page definitions
 * (board, board/grid, board/units, input, input/palm, input/hold-select,
 * input/hold-straighten, editor, pdf, pdf/navigation, pdf/toolbar,
 * shortcuts, updates, performance, reset).
 */
window.FluxSettingsPagesWorkspace = {
    _registerPart2Pages() {
        // BOARD (Canvas & Grid)
        this.registerPage('board', {
            title: () => this._t('settings.page.board'),
            parent: 'root',
            build: (ctx) => {
                const preview = this._buildGridPreview(true);
                ctx.el.appendChild(preview.el);

                const rowGrid = this.createNavRow({
                    icon: 'grid',
                    label: this._t('settings.page.grid'),
                    target: 'board/grid'
                });
                const toggleRemember = this.createToggleRow({
                    icon: 'palette',
                    label: this._t('settings.board.rememberColors'),
                    sub: this._t('settings.row.rememberColorsShort'),
                    checked: !!(this.app && this.app.state && this.app.state.rememberElementColors),
                    onChange: (checked) => {
                        if (this.app && typeof this.app.setRememberElementColors === 'function') {
                            this.app.setRememberElementColors(checked, true);
                        }
                    }
                });
                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.grid'),
                    rows: [rowGrid, toggleRemember]
                }).el);

                const rowUnits = this.createNavRow({
                    icon: 'ruler',
                    label: this._t('settings.page.units'),
                    target: 'board/units'
                });
                ctx.el.appendChild(this.createAdvancedSection({
                    title: this._t('settings.advanced'),
                    children: [rowUnits],
                    open: false
                }).el);

                ctx.registerRefresher(() => {
                    preview.update();
                    rowGrid._setValue(this._getGridSummary());
                    toggleRemember._setChecked(!!(this.app && this.app.state && this.app.state.rememberElementColors));
                    rowUnits._setValue(this._getUnitKey());
                });
            }
        });

        // BOARD / GRID
        this.registerPage('board/grid', {
            title: () => this._t('settings.page.grid'),
            parent: 'board',
            build: (ctx) => {
                const preview = this._buildGridPreview(false);
                ctx.el.appendChild(preview.el);

                const enableToggle = this.createToggleRow({
                    icon: 'grid',
                    label: this._t('settings.board.showGrid'),
                    checked: !(this.app && this.app.state && this.app.state.gridEnabled === false),
                    onChange: (checked) => {
                        if (this.app && typeof this.app.setGridEnabled === 'function') {
                            this.app.setGridEnabled(checked);
                        }
                        syncVisibility();
                        preview.update();
                    }
                });
                ctx.el.appendChild(this.createGroup({ rows: [enableToggle] }).el);

                const styleCard = document.createElement('div');
                styleCard.className = 'settings-group-card';

                const styleRow = document.createElement('div');
                styleRow.className = 'settings-row settings-row-stack';
                const styleLabel = document.createElement('span');
                styleLabel.className = 'settings-row-label';
                styleLabel.textContent = this._t('settings.board.gridType');
                const styleSeg = this.createSegmented({
                    value: (this.app && this.app.state && this.app.state.gridStyle) || 'dots',
                    items: [
                        { value: 'dots', label: this._t('settings.board.gridDots') },
                        { value: 'squares', label: this._t('settings.board.gridSquares') },
                        { value: 'lines', label: this._t('settings.board.gridLines') }
                    ],
                    onChange: (style) => {
                        if (this.app && typeof this.app.setGridStyle === 'function') {
                            this.app.setGridStyle(style);
                        }
                        syncSliders(style);
                        preview.update({ style });
                    }
                });
                styleRow.appendChild(styleLabel);
                styleRow.appendChild(styleSeg.el);

                const spacingRow = document.createElement('div');
                spacingRow.className = 'settings-row';
                const spacingStepper = this.createStepperSlider({
                    label: this._t('settings.row.spacing'),
                    value: this._getGridSpacing((this.app && this.app.state && this.app.state.gridStyle) || 'dots'),
                    min: 15,
                    max: 150,
                    step: 1,
                    formatValue: (v) => `${v}px`,
                    onInput: (v) => {
                        if (this.app && typeof this.app.setGridSpacing === 'function') {
                            this.app.setGridSpacing(v);
                        }
                        preview.update({ spacing: v });
                    }
                });
                spacingRow.appendChild(spacingStepper.el);

                styleCard.appendChild(styleRow);
                styleCard.appendChild(spacingRow);

                const mainGroup = document.createElement('div');
                mainGroup.className = 'settings-group';
                mainGroup.appendChild(styleCard);

                const opacityRow = document.createElement('div');
                opacityRow.className = 'settings-row';
                const opacityStepper = this.createStepperSlider({
                    label: this._t('settings.row.opacity'),
                    value: this._getGridOpacity((this.app && this.app.state && this.app.state.gridStyle) || 'dots'),
                    min: 5,
                    max: 100,
                    step: 1,
                    formatValue: (v) => `${v}%`,
                    onInput: (v) => {
                        if (this.app && typeof this.app.setGridOpacity === 'function') {
                            this.app.setGridOpacity(v);
                        }
                        preview.update({ opacity: v });
                    }
                });
                opacityRow.appendChild(opacityStepper.el);

                const advancedOpacity = this.createAdvancedSection({
                    title: this._t('settings.advanced'),
                    children: [opacityRow],
                    open: false
                });

                ctx.el.appendChild(mainGroup);
                ctx.el.appendChild(advancedOpacity.el);

                const syncSliders = (style = (this.app && this.app.state && this.app.state.gridStyle) || 'dots') => {
                    spacingStepper.setValue(this._getGridSpacing(style));
                    opacityStepper.setValue(this._getGridOpacity(style));
                };

                const syncVisibility = () => {
                    const enabled = !(this.app && this.app.state && this.app.state.gridEnabled === false);
                    mainGroup.style.display = enabled ? '' : 'none';
                    advancedOpacity.el.style.display = enabled ? '' : 'none';
                };

                ctx.registerRefresher(() => {
                    const enabled = !(this.app && this.app.state && this.app.state.gridEnabled === false);
                    const style = (this.app && this.app.state && this.app.state.gridStyle) || 'dots';
                    enableToggle._setChecked(enabled);
                    styleSeg.setValue(style);
                    syncSliders(style);
                    syncVisibility();
                    preview.update({ enabled, style });
                });
            }
        });

        // BOARD / UNITS
        this.registerPage('board/units', {
            title: () => this._t('settings.page.units'),
            parent: 'board',
            build: (ctx) => {
                const stage = document.createElement('div');
                stage.className = 'st-pv-unit-stage';

                const box = document.createElement('div');
                box.className = 'st-pv-unit-box';
                box.innerHTML =
                    '<span class="st-pv-unit-handle nw"></span>' +
                    '<span class="st-pv-unit-handle ne"></span>' +
                    '<span class="st-pv-unit-handle sw"></span>' +
                    '<span class="st-pv-unit-handle se"></span>';

                const badge = document.createElement('span');
                badge.className = 'st-pv-unit-badge';
                box.appendChild(badge);
                stage.appendChild(box);

                ctx.el.appendChild(this.createPreviewCard({
                    caption: this._t('settings.preview.live'),
                    content: stage,
                    compact: true
                }));

                const units = ['px', 'mm', 'cm', 'm', 'in', 'ft', 'yd', 'pt'];
                const grid = document.createElement('div');
                grid.className = 'settings-unit-grid';

                const btnMap = new Map();
                units.forEach(u => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'settings-unit-btn';
                    btn.setAttribute('data-unit', u);
                    btn.textContent = u;
                    btn.title = `${this._getUnitDisplayName(u)} (${u})`;
                    btn.addEventListener('click', () => {
                        if (this.app && typeof this.app.setMeasurementUnit === 'function') {
                            this.app.setMeasurementUnit(u);
                        }
                        syncUnit(u);
                    });
                    btnMap.set(u, btn);
                    grid.appendChild(btn);
                });

                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.units'),
                    footer: this._t('settings.board.unitDesc'),
                    rows: [grid]
                }).el);

                const syncUnit = (u = this._getUnitKey()) => {
                    btnMap.forEach((btn, key) => {
                        const active = key === u;
                        btn.classList.toggle('active', active);
                        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
                    });
                    badge.textContent = this._formatDimensionPair(120, 80, u);
                };

                ctx.registerRefresher(() => syncUnit());
            }
        });

        // INPUT (Touch & Stylus)
        this.registerPage('input', {
            title: () => this._t('settings.page.input'),
            parent: 'root',
            build: (ctx) => {
                const rowPalm = this.createNavRow({
                    icon: 'hand',
                    label: this._t('settings.page.palm'),
                    target: 'input/palm'
                });
                const rowHoldSelect = this.createNavRow({
                    icon: 'hold',
                    label: this._t('settings.page.holdSelect'),
                    target: 'input/hold-select'
                });
                const rowStraighten = this.createNavRow({
                    icon: 'line',
                    label: this._t('settings.page.holdStraighten'),
                    target: 'input/hold-straighten'
                });

                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.drawing'),
                    rows: [rowPalm, rowHoldSelect, rowStraighten]
                }).el);

                ctx.registerRefresher(() => {
                    const st = (this.app && this.app.state) || {};
                    rowPalm._setValue(this._getPalmSummary());
                    rowHoldSelect._setValue(st.longPressSelectEnabled ? this._t('common.on') : this._t('common.off'));
                    rowStraighten._setValue(st.holdStraightenEnabled ? this._t('common.on') : this._t('common.off'));
                });
            }
        });

        // INPUT / PALM REJECTION
        this.registerPage('input/palm', {
            title: () => this._t('settings.page.palm'),
            parent: 'input',
            build: (ctx) => {
                const stage = document.createElement('div');
                stage.className = 'st-pv-palm-stage';

                const stylusTile = document.createElement('div');
                stylusTile.className = 'st-pv-palm-tile';
                const stylusIcon = document.createElement('div');
                stylusIcon.className = 'st-pv-palm-icon';
                stylusIcon.innerHTML = this._icon('stylus');
                const stylusLabel = document.createElement('div');
                stylusLabel.className = 'st-pv-palm-title';
                stylusLabel.textContent = this._t('settings.preview.stylusWrites');
                stylusTile.appendChild(stylusIcon);
                stylusTile.appendChild(stylusLabel);

                const fingerTile = document.createElement('div');
                fingerTile.className = 'st-pv-palm-tile';
                const fingerIcon = document.createElement('div');
                fingerIcon.className = 'st-pv-palm-icon';
                fingerIcon.innerHTML = this._icon('hand');
                const fingerLabel = document.createElement('div');
                fingerLabel.className = 'st-pv-palm-title';
                fingerTile.appendChild(fingerIcon);
                fingerTile.appendChild(fingerLabel);

                stage.appendChild(stylusTile);
                stage.appendChild(fingerTile);

                ctx.el.appendChild(this.createPreviewCard({
                    caption: this._t('settings.preview.live'),
                    content: stage,
                    compact: true
                }));

                const list = this.createChoiceList({
                    value: (this.app && this.app.state && this.app.state.palmRejectionMode) || 'auto',
                    items: [
                        {
                            value: 'auto',
                            label: this._t('common.auto'),
                            description: this._t('settings.value.palmAutoDesc')
                        },
                        {
                            value: 'stylus',
                            label: this._t('settings.editor.palmStylus'),
                            description: this._t('settings.value.palmStylusDesc')
                        },
                        {
                            value: 'off',
                            label: this._t('common.off'),
                            description: this._t('settings.value.palmOffDesc')
                        }
                    ],
                    onSelect: (mode) => {
                        if (this.app && typeof this.app.setPalmRejectionMode === 'function') {
                            this.app.setPalmRejectionMode(mode);
                        }
                        updatePreview(mode);
                    }
                });
                ctx.el.appendChild(list.el);

                const updatePreview = (mode = (this.app && this.app.state && this.app.state.palmRejectionMode) || 'auto') => {
                    if (mode === 'off') {
                        fingerIcon.classList.remove('muted');
                        fingerLabel.textContent = this._t('settings.preview.fingerDraws');
                    } else {
                        fingerIcon.classList.add('muted');
                        fingerLabel.textContent = this._t('settings.preview.fingerPans');
                    }
                };

                ctx.registerRefresher(() => {
                    const mode = (this.app && this.app.state && this.app.state.palmRejectionMode) || 'auto';
                    list.setValue(mode);
                    updatePreview(mode);
                });
            }
        });

        // INPUT / HOLD TO SELECT
        this.registerPage('input/hold-select', {
            title: () => this._t('settings.page.holdSelect'),
            parent: 'input',
            build: (ctx) => {
                const stage = document.createElement('div');
                stage.className = 'st-pv-sel-stage mode-tool';

                const scene = document.createElement('div');
                scene.className = 'st-pv-sel-scene';

                const note = document.createElement('div');
                note.className = 'st-pv-sel-note';
                note.innerHTML =
                    '<span class="st-pv-sel-note-line title"></span>' +
                    '<span class="st-pv-sel-note-line body"></span>' +
                    '<div class="st-pv-sel-outline">' +
                        '<span class="st-pv-sel-handle nw"></span>' +
                        '<span class="st-pv-sel-handle ne"></span>' +
                        '<span class="st-pv-sel-handle sw"></span>' +
                        '<span class="st-pv-sel-handle se"></span>' +
                    '</div>';

                const shape = document.createElement('div');
                shape.className = 'st-pv-sel-shape';

                const toolbar = document.createElement('div');
                toolbar.className = 'st-pv-sel-toolbar';
                toolbar.innerHTML =
                    '<span class="st-pv-sel-tool is-select" aria-hidden="true">' +
                        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"/></svg>' +
                    '</span>' +
                    '<span class="st-pv-sel-tool is-pan" aria-hidden="true">' +
                        this._icon('hand') +
                    '</span>' +
                    '<span class="st-pv-sel-tool" aria-hidden="true">' +
                        this._icon('stylus') +
                    '</span>' +
                    '<span class="st-pv-sel-tool" aria-hidden="true">' +
                        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/></svg>' +
                    '</span>';

                const holdRing = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                holdRing.setAttribute('class', 'st-pv-hold-ring');
                holdRing.setAttribute('viewBox', '0 0 42 42');
                holdRing.setAttribute('aria-hidden', 'true');
                holdRing.innerHTML =
                    '<circle class="st-pv-hold-ring-track" cx="21" cy="21" r="17"/>' +
                    '<circle class="st-pv-hold-ring-arc" cx="21" cy="21" r="17"/>';

                const rippleTool = document.createElement('span');
                rippleTool.className = 'st-pv-sel-ripple on-tool';

                const rippleNote = document.createElement('span');
                rippleNote.className = 'st-pv-sel-ripple on-note';

                const pointer = document.createElement('span');
                pointer.className = 'st-pv-sel-pointer';

                scene.appendChild(note);
                scene.appendChild(shape);
                scene.appendChild(toolbar);
                scene.appendChild(holdRing);
                scene.appendChild(rippleTool);
                scene.appendChild(rippleNote);
                scene.appendChild(pointer);
                stage.appendChild(scene);

                const caption = document.createElement('div');
                caption.className = 'settings-preview-caption';
                const pvCard = this.createPreviewCard({ content: stage, compact: true });
                pvCard.appendChild(caption);
                ctx.el.appendChild(pvCard);

                const enableToggle = this.createToggleRow({
                    icon: 'hold',
                    label: this._t('settings.board.holdSelect'),
                    sub: this._t('settings.board.holdSelectDesc'),
                    checked: !!(this.app && this.app.state && this.app.state.longPressSelectEnabled),
                    onChange: (checked) => {
                        if (this.app && typeof this.app.setLongPressSelectEnabled === 'function') {
                            this.app.setLongPressSelectEnabled(checked, true);
                        }
                        syncState();
                    }
                });
                ctx.el.appendChild(this.createGroup({ rows: [enableToggle] }).el);

                const durationRow = document.createElement('div');
                durationRow.className = 'settings-row';
                const delayStepper = this.createStepperSlider({
                    label: this._t('settings.board.holdDuration'),
                    value: (this.app && this.app.state && this.app.state.longPressDelay) || 450,
                    min: 150,
                    max: 1200,
                    step: 50,
                    formatValue: (v) => `${v}ms`,
                    onInput: (v) => {
                        if (this.app && typeof this.app.setLongPressDelay === 'function') {
                            this.app.setLongPressDelay(v);
                        }
                        syncPreview();
                    }
                });
                durationRow.appendChild(delayStepper.el);

                const indicatorRow = document.createElement('div');
                indicatorRow.className = 'settings-row settings-row-stack';
                const indicatorLabel = document.createElement('span');
                indicatorLabel.className = 'settings-row-label';
                indicatorLabel.textContent = this._t('settings.board.progressRing');
                const indicatorSeg = this.createSegmented({
                    value: (this.app && this.app.state && this.app.state.longPressIndicatorMode) || 'fade',
                    items: [
                        { value: 'none', label: this._t('common.off') },
                        { value: 'fade', label: this._t('settings.board.lpFade') },
                        { value: 'instant', label: this._t('settings.board.lpInstant') }
                    ],
                    onChange: (mode) => {
                        if (this.app && typeof this.app.setLongPressIndicatorMode === 'function') {
                            this.app.setLongPressIndicatorMode(mode, true);
                        }
                        syncPreview();
                    }
                });
                indicatorRow.appendChild(indicatorLabel);
                indicatorRow.appendChild(indicatorSeg.el);

                const multiSelectDelayRow = document.createElement('div');
                multiSelectDelayRow.className = 'settings-row';
                const multiSelectDelayStepper = this.createStepperSlider({
                    label: this._t('settings.board.multiSelectHoldDuration'),
                    value: (this.app && this.app.state && this.app.state.multiSelectHoldDelay) || 2000,
                    min: 500,
                    max: 5000,
                    step: 100,
                    formatValue: (v) => `${(v / 1000).toFixed(1)}s`,
                    onInput: (v) => {
                        if (this.app && typeof this.app.setMultiSelectHoldDelay === 'function') {
                            this.app.setMultiSelectHoldDelay(v);
                        }
                    }
                });
                multiSelectDelayRow.appendChild(multiSelectDelayStepper.el);

                const adv = this.createAdvancedSection({
                    title: this._t('settings.advanced'),
                    children: [durationRow, indicatorRow, multiSelectDelayRow],
                    open: false
                });
                ctx.el.appendChild(adv.el);

                let lastPreviewSig = '';
                const syncPreview = () => {
                    const st = (this.app && this.app.state) || {};
                    const enabled = !!st.longPressSelectEnabled;
                    const delay = st.longPressDelay || 450;
                    const indicator = st.longPressIndicatorMode || 'fade';

                    const nextSig = `${enabled ? 'hold' : 'tool'}:${indicator}`;
                    if (nextSig !== lastPreviewSig) {
                        stage.className = 'st-pv-sel-stage';
                        void stage.offsetWidth;
                        stage.classList.add(enabled ? 'mode-hold' : 'mode-tool');
                        stage.classList.add(`ind-${indicator}`);
                        lastPreviewSig = nextSig;
                    }

                    caption.textContent = enabled
                        ? this._t('settings.preview.holdOn', { ms: delay })
                        : this._t('settings.preview.holdOff');
                };

                const syncState = () => {
                    const st = (this.app && this.app.state) || {};
                    const enabled = !!st.longPressSelectEnabled;
                    enableToggle._setChecked(enabled);
                    delayStepper.setValue(st.longPressDelay || 450);
                    indicatorSeg.setValue(st.longPressIndicatorMode || 'fade');
                    multiSelectDelayStepper.setValue(st.multiSelectHoldDelay || 2000);
                    durationRow.style.display = enabled ? '' : 'none';
                    indicatorRow.style.display = enabled ? '' : 'none';
                    syncPreview();
                };

                ctx.registerRefresher(syncState);
            }
        });

        // INPUT / HOLD TO STRAIGHTEN
        this.registerPage('input/hold-straighten', {
            title: () => this._t('settings.page.holdStraighten'),
            parent: 'input',
            build: (ctx) => {
                const stage = document.createElement('div');
                stage.className = 'st-pv-straighten-stage';
                stage.innerHTML =
                    '<svg viewBox="0 0 260 60" preserveAspectRatio="xMidYMid meet">' +
                        '<path class="st-pv-straighten-curve" d="M 16 42 Q 72 8, 128 34 T 244 22"/>' +
                        '<line class="st-pv-straighten-line" x1="16" y1="36" x2="244" y2="24"/>' +
                    '</svg>';

                const caption = document.createElement('div');
                caption.className = 'settings-preview-caption';
                const pvCard = this.createPreviewCard({ content: stage, compact: true });
                pvCard.appendChild(caption);
                ctx.el.appendChild(pvCard);

                const enableToggle = this.createToggleRow({
                    icon: 'line',
                    label: this._t('settings.board.holdStraighten'),
                    sub: this._t('settings.board.holdStraightenDesc'),
                    checked: !!(this.app && this.app.state && this.app.state.holdStraightenEnabled),
                    onChange: (checked) => {
                        if (this.app && typeof this.app.setHoldStraightenEnabled === 'function') {
                            this.app.setHoldStraightenEnabled(checked, true);
                        }
                        syncState();
                    }
                });
                ctx.el.appendChild(this.createGroup({ rows: [enableToggle] }).el);

                const durationRow = document.createElement('div');
                durationRow.className = 'settings-row';
                const delayStepper = this.createStepperSlider({
                    label: this._t('settings.board.holdDuration'),
                    value: (this.app && this.app.state && this.app.state.holdStraightenDelay) || 500,
                    min: 200,
                    max: 1200,
                    step: 50,
                    formatValue: (v) => `${v}ms`,
                    onInput: (v) => {
                        if (this.app && typeof this.app.setHoldStraightenDelay === 'function') {
                            this.app.setHoldStraightenDelay(v);
                        }
                        syncPreview();
                    }
                });
                durationRow.appendChild(delayStepper.el);

                const adv = this.createAdvancedSection({
                    title: this._t('settings.advanced'),
                    children: [durationRow],
                    open: false
                });
                ctx.el.appendChild(adv.el);

                const syncPreview = () => {
                    const st = (this.app && this.app.state) || {};
                    const enabled = !!st.holdStraightenEnabled;
                    const delay = st.holdStraightenDelay || 500;
                    stage.classList.toggle('active', enabled);
                    caption.textContent = enabled
                        ? this._t('settings.preview.straightenOn', { ms: delay })
                        : this._t('settings.preview.straightenOff');
                };

                const syncState = () => {
                    const st = (this.app && this.app.state) || {};
                    const enabled = !!st.holdStraightenEnabled;
                    enableToggle._setChecked(enabled);
                    delayStepper.setValue(st.holdStraightenDelay || 500);
                    adv.el.style.display = enabled ? '' : 'none';
                    syncPreview();
                };

                ctx.registerRefresher(syncState);
            }
        });

        // EDITOR (Unified Rich Text Editor)
        this.registerPage('editor', {
            title: () => this._t('settings.page.editor'),
            parent: 'root',
            build: (ctx) => {
                const docPreview = document.createElement('div');
                docPreview.className = 'st-pv-editor-doc';

                const h = document.createElement('div');
                h.className = 'st-pv-editor-h';
                h.textContent = this._t('settings.preview.editorHeading');

                const p = document.createElement('div');
                p.className = 'st-pv-editor-p';
                p.innerHTML = this._t('settings.preview.editorBodyHtml');

                const checkRow = document.createElement('div');
                checkRow.className = 'st-pv-editor-check';
                checkRow.textContent = `☑ ${this._t('settings.preview.editorTask')}`;

                docPreview.appendChild(h);
                docPreview.appendChild(p);
                docPreview.appendChild(checkRow);

                ctx.el.appendChild(this.createPreviewCard({
                    caption: this._t('settings.preview.live'),
                    content: docPreview,
                    compact: true
                }));

                const coverToggle = this.createToggleRow({
                    icon: 'layout',
                    label: this._t('settings.row.coverTopbar'),
                    sub: this._t('settings.row.coverTopbarDesc'),
                    checked: !!(this.app && this.app.state && this.app.state.editorCoverTopbar),
                    onChange: (checked) => {
                        if (this.app && typeof this.app.setEditorCoverTopbar === 'function') {
                            this.app.setEditorCoverTopbar(checked, true);
                        }
                    }
                });
                ctx.el.appendChild(this.createGroup({ rows: [coverToggle] }).el);

                const syncState = () => {
                    const st = (this.app && this.app.state) || {};
                    coverToggle._setChecked(!!st.editorCoverTopbar);
                };

                ctx.registerRefresher(syncState);
            }
        });

        // PDF VIEWER
        this.registerPage('pdf', {
            title: () => this._t('settings.page.pdf'),
            parent: 'root',
            build: (ctx) => {
                const preview = this._buildPdfPreview({ showNav: true, showToolbar: true });
                ctx.el.appendChild(preview.el);

                const rowNav = this.createNavRow({
                    icon: 'arrowsLR',
                    label: this._t('settings.page.pdfNavigation'),
                    target: 'pdf/navigation'
                });
                const rowToolbar = this.createNavRow({
                    icon: 'toolbar',
                    label: this._t('settings.page.pdfToolbar'),
                    target: 'pdf/toolbar'
                });
                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.viewer'),
                    rows: [rowNav, rowToolbar]
                }).el);

                ctx.registerRefresher(() => {
                    const st = (this.app && this.app.state) || {};
                    preview.update();
                    rowNav._setValue(this._getPdfSummary());
                    rowToolbar._setValue(
                        st.pdfToolbarPosition === 'top'
                            ? this._t('modal.toolbarPos.top')
                            : this._t('modal.toolbarPos.bottom')
                    );
                });
            }
        });

        // PDF / PAGE NAVIGATION
        this.registerPage('pdf/navigation', {
            title: () => this._t('settings.page.pdfNavigation'),
            parent: 'pdf',
            build: (ctx) => {
                const preview = this._buildPdfPreview({ showNav: true, showToolbar: false });
                ctx.el.appendChild(preview.el);

                const list = this.createChoiceList({
                    value: (this.app && this.app.state && this.app.state.pdfNavMode) || 'arrows',
                    items: [
                        {
                            value: 'arrows',
                            label: this._t('settings.pdf.navModeArrows'),
                            description: this._t('settings.value.pdfArrowsDesc')
                        },
                        {
                            value: 'edges',
                            label: this._t('settings.pdf.navModeEdges'),
                            description: this._t('settings.value.pdfEdgesDesc')
                        }
                    ],
                    onSelect: (mode) => {
                        if (this.app && typeof this.app.setPdfNavMode === 'function') {
                            this.app.setPdfNavMode(mode, true);
                        }
                        syncState();
                    }
                });
                ctx.el.appendChild(list.el);

                const timeoutRow = document.createElement('div');
                timeoutRow.className = 'settings-row';
                const timeoutStepper = this.createStepperSlider({
                    label: this._t('settings.row.arrowsTimeout'),
                    value: (this.app && this.app.state && Number.isFinite(this.app.state.pdfNavDelaySec))
                        ? this.app.state.pdfNavDelaySec
                        : 3,
                    min: 0,
                    max: 15,
                    step: 1,
                    formatValue: (v) => v === 0 ? this._t('settings.pdf.alwaysVisible') : `${v}s`,
                    onInput: (v) => {
                        if (this.app && typeof this.app.setPdfNavDelay === 'function') {
                            this.app.setPdfNavDelay(v);
                        }
                    }
                });
                timeoutRow.appendChild(timeoutStepper.el);

                const edgeRow = document.createElement('div');
                edgeRow.className = 'settings-row';
                const edgeStepper = this.createStepperSlider({
                    label: this._t('settings.row.edgeZoneWidth'),
                    value: (this.app && this.app.state && Number.isFinite(this.app.state.pdfEdgeZoneWidth))
                        ? this.app.state.pdfEdgeZoneWidth
                        : 15,
                    min: 5,
                    max: 45,
                    step: 1,
                    formatValue: (v) => `${v}%`,
                    onInput: (v) => {
                        if (this.app && typeof this.app.setPdfEdgeZoneWidth === 'function') {
                            this.app.setPdfEdgeZoneWidth(v, true);
                        }
                        preview.update({ edgeWidth: v });
                    }
                });
                edgeRow.appendChild(edgeStepper.el);

                const adv = this.createAdvancedSection({
                    title: this._t('settings.advanced'),
                    children: [timeoutRow, edgeRow],
                    open: false
                });
                ctx.el.appendChild(adv.el);

                const syncState = () => {
                    const st = (this.app && this.app.state) || {};
                    const mode = st.pdfNavMode || 'arrows';
                    list.setValue(mode);
                    timeoutRow.style.display = mode === 'edges' ? 'none' : '';
                    edgeRow.style.display = mode === 'edges' ? '' : 'none';
                    timeoutStepper.setValue(Number.isFinite(st.pdfNavDelaySec) ? st.pdfNavDelaySec : 3);
                    const edgePct = Number.isFinite(st.pdfEdgeZoneWidth) ? st.pdfEdgeZoneWidth : 15;
                    edgeStepper.setValue(edgePct);
                    preview.update({ navMode: mode, edgeWidth: edgePct });
                };

                ctx.registerRefresher(syncState);
            }
        });

        // PDF / TOOLBAR POSITION
        this.registerPage('pdf/toolbar', {
            title: () => this._t('settings.page.pdfToolbar'),
            parent: 'pdf',
            build: (ctx) => {
                const preview = this._buildPdfPreview({ showNav: false, showToolbar: true });
                ctx.el.appendChild(preview.el);

                const list = this.createChoiceList({
                    value: (this.app && this.app.state && this.app.state.pdfToolbarPosition) || 'bottom',
                    items: [
                        {
                            value: 'bottom',
                            label: this._t('modal.toolbarPos.bottom'),
                            description: this._t('settings.value.pdfToolbarBottomDesc')
                        },
                        {
                            value: 'top',
                            label: this._t('modal.toolbarPos.top'),
                            description: this._t('settings.value.pdfToolbarTopDesc')
                        }
                    ],
                    onSelect: (pos) => {
                        if (this.app && typeof this.app.setPdfToolbarPosition === 'function') {
                            this.app.setPdfToolbarPosition(pos);
                        }
                        preview.update({ toolbarPos: pos });
                    }
                });
                ctx.el.appendChild(list.el);

                ctx.registerRefresher(() => {
                    const pos = (this.app && this.app.state && this.app.state.pdfToolbarPosition) || 'bottom';
                    list.setValue(pos);
                    preview.update({ toolbarPos: pos });
                });
            }
        });

        // KEYBOARD SHORTCUTS (Hub)
        this.registerPage('shortcuts', {
            title: () => this._t('settings.page.shortcuts'),
            parent: 'root',
            build: (ctx) => {
                ctx.el.appendChild(this.createGroup({
                    rows: [
                        this.createNavRow({
                            icon: 'keyboard',
                            label: this._t('settings.shortcuts.general'),
                            sub: this._t('settings.shortcuts.generalDesc'),
                            target: 'shortcuts/general'
                        }),
                        this.createNavRow({
                            icon: 'brush',
                            label: this._t('settings.shortcuts.tools'),
                            sub: this._t('settings.shortcuts.toolsDesc'),
                            target: 'shortcuts/tools'
                        }),
                        this.createNavRow({
                            icon: 'grid',
                            label: this._t('settings.shortcuts.canvasSelection'),
                            sub: this._t('settings.shortcuts.canvasDesc'),
                            target: 'shortcuts/canvas'
                        }),
                        this.createNavRow({
                            icon: 'editor',
                            label: this._t('settings.page.editor'),
                            sub: this._t('settings.shortcuts.editorDesc'),
                            target: 'shortcuts/editor'
                        }),
                        this.createNavRow({
                            icon: 'file',
                            label: this._t('settings.shortcuts.pdfViewer'),
                            sub: this._t('settings.shortcuts.pdfDesc'),
                            target: 'shortcuts/pdf'
                        })
                    ]
                }).el);
            }
        });

        // SHORTCUTS / GENERAL
        this.registerPage('shortcuts/general', {
            title: () => this._t('settings.shortcuts.general'),
            parent: 'shortcuts',
            build: (ctx) => {
                ctx.el.appendChild(this.createGroup({
                    rows: [
                        this._buildShortcutRow(this._t('settings.shortcuts.saveProject'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'S' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.toggleLibrary'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'L' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.undo'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'Z' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.redo'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: this._t('settings.shortcuts.keyShift') }, { text: ' + ' }, { kbd: 'Z' }, { text: ' · ' }, { kbd: 'Y' }])
                    ]
                }).el);
            }
        });

        // SHORTCUTS / TOOLS
        this.registerPage('shortcuts/tools', {
            title: () => this._t('settings.shortcuts.tools'),
            parent: 'shortcuts',
            build: (ctx) => {
                ctx.el.appendChild(this.createGroup({
                    rows: [
                        this._buildShortcutRow(this._t('settings.shortcuts.selectTool'), [{ kbd: '1' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.panTool'), [{ kbd: '2' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.penTool'), [{ kbd: '3' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.lineTool'), [{ kbd: 'L' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.shapesWhenEmpty'), [{ kbd: 'S' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.textNote'), [{ kbd: 'T' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.insertImage'), [{ kbd: 'I' }])
                    ]
                }).el);
            }
        });

        // SHORTCUTS / CANVAS & SELECTION
        this.registerPage('shortcuts/canvas', {
            title: () => this._t('settings.shortcuts.canvasSelection'),
            parent: 'shortcuts',
            build: (ctx) => {
                ctx.el.appendChild(this.createGroup({
                    rows: [
                        this._buildShortcutRow(this._t('settings.shortcuts.multiSelect'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { text: this._t('settings.shortcuts.keyClick') }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.copySelected'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'C' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.paste'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'V' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.duplicateSelected'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'D' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.lockUnlock'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'K' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.changeColor'), [{ kbd: 'C' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.changeSizeThickness'), [{ kbd: 'S' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.deleteSelected'), [{ kbd: 'Del' }, { text: ' / ' }, { kbd: 'Backspace' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.panCanvas'), [{ kbd: this._t('settings.shortcuts.keyShift') }, { text: ' + ' }, { text: this._t('settings.shortcuts.keyDrag') }, { text: ' / ' }, { kbd: this._t('settings.shortcuts.keyMiddleClick') }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.zoomCanvas'), [{ kbd: 'Ctrl' }, { text: ' + ' }, { text: this._t('settings.shortcuts.keyScroll') }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.editTextFormula'), [{ text: this._t('settings.shortcuts.keyDoubleClick') }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.deselectCancel'), [{ kbd: 'Esc' }])
                    ]
                }).el);
            }
        });

        // SHORTCUTS / EDITOR
        this.registerPage('shortcuts/editor', {
            title: () => this._t('settings.page.editor'),
            parent: 'shortcuts',
            build: (ctx) => {
                const enter = this._t('settings.shortcuts.keyEnter');
                const space = this._t('settings.shortcuts.keySpace');
                const shift = this._t('settings.shortcuts.keyShift');

                const groups = [
                    {
                        title: this._t('settings.shortcuts.editorGroupActions'),
                        rows: [
                            this._buildShortcutRow(this._t('settings.shortcuts.saveCloseEditor'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: enter }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.bold'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'B' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.italic'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'I' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.underline'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'U' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.insertEditLink'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'K' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.undoInEditor'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'Z' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.redoInEditor'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: shift }, { text: ' + ' }, { kbd: 'Z' }, { text: ' · ' }, { kbd: 'Y' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.indentNextCell'), [{ kbd: 'Tab' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.outdentPrevCell'), [{ kbd: shift }, { text: ' + ' }, { kbd: 'Tab' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.closePopover'), [{ kbd: 'Esc' }])
                        ]
                    },
                    {
                        title: this._t('settings.shortcuts.editorGroupLive'),
                        rows: [
                            this._buildShortcutRow(this._t('settings.shortcuts.liveHeadings'), [{ kbd: '#' }, { text: ' / ' }, { kbd: '##' }, { text: ' / ' }, { kbd: '###' }, { text: ' + ' }, { kbd: space }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveBulletList'), [{ kbd: '-' }, { text: ' / ' }, { kbd: '*' }, { text: ' + ' }, { kbd: space }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveOrderedList'), [{ kbd: '1.' }, { text: ' + ' }, { kbd: space }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveTaskList'), [{ kbd: '[]' }, { text: ' / ' }, { kbd: '[x]' }, { text: ' + ' }, { kbd: space }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveQuote'), [{ kbd: '>' }, { text: ' + ' }, { kbd: space }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveDivider'), [{ kbd: '---' }, { text: ' + ' }, { kbd: enter }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveCodeBlock'), [{ kbd: '```' }, { text: ' + ' }, { kbd: enter }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveMathBlock'), [{ kbd: '$$' }, { text: ' + ' }, { kbd: enter }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveBold'), [{ kbd: '**text**' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveStrike'), [{ kbd: '~~text~~' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveInlineCode'), [{ kbd: '`code`' }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.liveMathInline'), [{ kbd: '$formula$' }])
                        ]
                    },
                    {
                        title: this._t('settings.shortcuts.editorGroupPopovers'),
                        rows: [
                            this._buildShortcutRow(this._t('settings.shortcuts.applyInlineFormula'), [{ kbd: enter }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.applyBlockFormula'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: enter }]),
                            this._buildShortcutRow(this._t('settings.shortcuts.savePdfComment'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: enter }])
                        ]
                    }
                ];

                groups.forEach(g => ctx.el.appendChild(this.createGroup(g).el));
            }
        });

        // SHORTCUTS / PDF VIEWER
        this.registerPage('shortcuts/pdf', {
            title: () => this._t('settings.shortcuts.pdfViewer'),
            parent: 'shortcuts',
            build: (ctx) => {
                const enter = this._t('settings.shortcuts.keyEnter');
                const shift = this._t('settings.shortcuts.keyShift');

                ctx.el.appendChild(this.createGroup({
                    rows: [
                        this._buildShortcutRow(this._t('settings.shortcuts.findInPdf'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'F' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.searchNav'), [{ kbd: enter }, { text: ' / ' }, { kbd: shift }, { text: ' + ' }, { kbd: enter }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.minimizeRestore'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'M' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.nextPrevPage'), [{ kbd: '→' }, { text: ' / ' }, { kbd: '←' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.undoAnnotation'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: 'Z' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.redoAnnotation'), [{ kbd: 'Ctrl' }, { text: ' / ' }, { kbd: '⌘' }, { text: ' + ' }, { kbd: shift }, { text: ' + ' }, { kbd: 'Z' }, { text: ' · ' }, { kbd: 'Y' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.deleteAnnotation'), [{ kbd: 'Del' }, { text: ' / ' }, { kbd: 'Backspace' }]),
                        this._buildShortcutRow(this._t('settings.shortcuts.closePopoverTool'), [{ kbd: 'Esc' }])
                    ]
                }).el);
            }
        });

        // UPDATES
        this.registerPage('updates', {
            title: () => this._t('settings.page.updates'),
            parent: 'root',
            build: (ctx) => {
                const card = document.createElement('div');
                card.className = 'settings-info-card';

                const heading = document.createElement('div');
                heading.className = 'settings-row-label';
                heading.textContent = this._t('settings.updates.title');
                card.appendChild(heading);

                const desc = document.createElement('p');
                desc.textContent = this._t('settings.updates.desc');
                card.appendChild(desc);

                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'settings-action-btn primary';
                btn.innerHTML = `${this._icon('download')}<span>${this._t('settings.updates.btn')}</span>`;
                btn.addEventListener('click', () => {
                    if (this.app && typeof this.app.checkForUpdatesAndKeepData === 'function') {
                        this.app.checkForUpdatesAndKeepData();
                    }
                });
                card.appendChild(btn);

                ctx.el.appendChild(card);
            }
        });

        // PERFORMANCE
        this.registerPage('performance', {
            title: () => this._t('settings.page.performance'),
            parent: 'root',
            build: (ctx) => {
                const blockToggle = this.createToggleRow({
                    icon: 'grid',
                    label: this._t('settings.perf.activeBlocks'),
                    sub: this._t('settings.row.activeBlocksDesc'),
                    checked: this._getBlockGridEnabled(),
                    onChange: (checked) => {
                        localStorage.setItem('flux-block-grid', checked ? 'true' : 'false');
                        if (this.app && this.app.whiteboard && typeof this.app.whiteboard.setBlockBordersEnabled === 'function') {
                            this.app.whiteboard.setBlockBordersEnabled(checked);
                        }
                    }
                });

                const lodRow = document.createElement('div');
                lodRow.className = 'settings-row';
                const lodStepper = this.createStepperSlider({
                    label: this._t('settings.row.zoomOpt'),
                    value: this._getLodThreshold(),
                    min: 0.05,
                    max: 0.60,
                    step: 0.05,
                    formatValue: (v) => Number(v).toFixed(2),
                    onInput: (v) => {
                        localStorage.setItem('flux-lod-threshold', String(v));
                        if (this.app && this.app.whiteboard) {
                            this.app.whiteboard.config.lodThreshold = v;
                            if (typeof this.app.whiteboard.invalidateStaticLayer === 'function') {
                                this.app.whiteboard.invalidateStaticLayer();
                            }
                            if (typeof this.app.whiteboard.render === 'function') {
                                this.app.whiteboard.render();
                            }
                        }
                    }
                });
                lodRow.appendChild(lodStepper.el);

                ctx.el.appendChild(this.createGroup({
                    title: this._t('settings.group.engine'),
                    footer: this._t('settings.perf.lodDesc'),
                    rows: [blockToggle, lodRow]
                }).el);

                ctx.registerRefresher(() => {
                    blockToggle._setChecked(this._getBlockGridEnabled());
                    lodStepper.setValue(this._getLodThreshold());
                });
            }
        });

        // RESET APP & DATA
        this.registerPage('reset', {
            title: () => this._t('settings.page.reset'),
            parent: 'root',
            build: (ctx) => {
                const card = document.createElement('div');
                card.className = 'settings-danger-card';

                const title = document.createElement('h3');
                title.className = 'settings-danger-card-title';
                title.textContent = this._t('settings.reset.warningTitle');
                card.appendChild(title);

                const desc = document.createElement('p');
                desc.textContent = this._t('settings.reset.warningDesc');
                card.appendChild(desc);

                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'settings-action-btn danger';
                btn.textContent = this._t('settings.system.btn');
                btn.addEventListener('click', () => {
                    if (this.app && typeof this.app.hardResetApp === 'function') {
                        this.app.hardResetApp();
                    }
                });
                card.appendChild(btn);

                ctx.el.appendChild(card);
            }
        });
    }
};