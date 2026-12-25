/**
 * @object FluxAppSettings
 * @description Mixin managing persistent user preferences, device detection, theme/style syncing,
 * grid, gestures, PDF viewer defaults, pen/toolbar positioning, and editor mode settings for FluxApp.
 */
window.FluxAppSettings = {
    detectDeviceType() {
        const ua = navigator.userAgent || '';
        const isIPad = /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const isTabletUA = isIPad || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || /Tablet/i.test(ua);
        const isPhoneUA = /iPhone|iPod|Android.*Mobile|Windows Phone|Mobi/i.test(ua);
        if (isTabletUA) return 'tablet';
        if (isPhoneUA) return 'smartphone';
        return 'computer';
    },

    getDefaultLongPressIndicatorMode(deviceType = this.state.deviceType) {
        return (deviceType === 'smartphone' || deviceType === 'tablet') ? 'none' : 'fade';
    },

    setDeviceType(type, persist = true) {
        const valid = (type === 'smartphone' || type === 'tablet' || type === 'computer')
            ? type
            : 'computer';
        this.state.deviceType = valid;
        if (persist) {
            try {
                localStorage.setItem('flux-device-type', valid);
            } catch (_) {}
        }
        if (localStorage.getItem('flux-long-press-indicator') === null) {
            this.setLongPressIndicatorMode(this.getDefaultLongPressIndicatorMode(valid), false);
        }
        return valid;
    },

    loadSettings() {
        if (window.fluxTheme) {
            window.fluxTheme.init();
            this.state.themeMode = window.fluxTheme.getMode();
            window.fluxTheme.onChange(({ mode, isLight, reason, isInitial }) => {
                this.state.themeMode = mode;
                this.syncThemeModeButtons(mode);
                if (reason === 'mode' || reason === 'system') {
                    this.renderUIStyleSelector();
                } else {
                    this.syncUIStyleButtons();
                }
                if (reason === 'style' && isInitial) {
                    if (this.whiteboard && this.whiteboard.refreshThemeColors) {
                        this.whiteboard.refreshThemeColors();
                        this.whiteboard.render();
                    }
                } else if (reason === 'system' || reason === 'style') {
                    this.applyTheme(isLight);
                }
            });
            if (window.fluxUILoader) {
                window.fluxUILoader.applyPresetOverrides(window.fluxTheme.activeStyleId, { refreshViews: false });
            }
            this.setThemeMode(this.state.themeMode, false, true);
            this.renderUIStyleSelector();
        } else {
            const themeSaved = localStorage.getItem('flux-theme') || 'dark';
            this.setThemeMode(themeSaved, false, true);
        }

        if (window.fluxI18n) {
            this.state.languageMode = window.fluxI18n.getMode();
            this.ui.syncLanguageModeButtons(this.state.languageMode);
            if (!this._i18nUnsubscribe) {
                this._i18nUnsubscribe = window.fluxI18n.onChange(({ mode }) => {
                    this.state.languageMode = mode;
                    this.ui.syncLanguageModeButtons(mode);
                    this.refreshLocalizedUI();
                });
            }
        }

        const savedTopBarLayout = localStorage.getItem('flux-top-bar-layout') || 'default';
        this.setTopBarLayout(savedTopBarLayout, false);

        const savedTopMargin = localStorage.getItem('flux-top-margin-enabled') ?? localStorage.getItem('flux-portrait-margin-enabled');
        const isMarginEnabled = savedTopMargin === 'true';

        const savedMarginVal = localStorage.getItem('flux-top-margin-value') ?? localStorage.getItem('flux-portrait-margin-value');
        const marginVal = savedMarginVal !== null ? parseInt(savedMarginVal, 10) : 0;
        this.setTopMarginValue(marginVal);

        const savedMarginMode = localStorage.getItem('flux-top-margin-mode') || 'portrait';
        this.setTopMarginMode(savedMarginMode);

        this.setTopMarginEnabled(isMarginEnabled);

        const savedGeminiBtn = localStorage.getItem('flux-gemini-button');
        this.setGeminiButtonEnabled(savedGeminiBtn !== 'false');

        const parseGridGap = (key, fallback) => {
            const raw = localStorage.getItem(key);
            if (raw === null) return fallback;
            const parsed = parseInt(raw, 10);
            return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 15), 150) : fallback;
        };
        this.state.gridSpacings = {
            dots: parseGridGap('flux-grid-gap-dots', 40),
            squares: parseGridGap('flux-grid-gap-squares', 40),
            lines: parseGridGap('flux-grid-gap-lines', 36)
        };
        if (this.whiteboard) {
            this.whiteboard.setGridSpacing('dots', this.state.gridSpacings.dots);
            this.whiteboard.setGridSpacing('squares', this.state.gridSpacings.squares);
            this.whiteboard.setGridSpacing('lines', this.state.gridSpacings.lines);
        }

        const parseGridOpacity = (key, fallback) => {
            const raw = localStorage.getItem(key);
            if (raw === null) return fallback;
            const parsed = parseInt(raw, 10);
            return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 5), 100) : fallback;
        };
        this.state.gridOpacities = {
            dots: parseGridOpacity('flux-grid-opacity-dots', 10),
            squares: parseGridOpacity('flux-grid-opacity-squares', 10),
            lines: parseGridOpacity('flux-grid-opacity-lines', 10)
        };
        if (this.whiteboard) {
            this.whiteboard.setGridOpacity('dots', this.state.gridOpacities.dots);
            this.whiteboard.setGridOpacity('squares', this.state.gridOpacities.squares);
            this.whiteboard.setGridOpacity('lines', this.state.gridOpacities.lines);
        }

        const savedGridStyle = localStorage.getItem('flux-grid-style') || 'dots';
        this.setGridStyle(savedGridStyle);

        const g = localStorage.getItem('flux-grid');
        this.setGridEnabled(g !== 'false');

        const savedUnit = localStorage.getItem('flux-measurement-unit') || 'px';
        this.setMeasurementUnit(savedUnit);

        const savedDeviceType = localStorage.getItem('flux-device-type');
        this.state.deviceType = (savedDeviceType === 'smartphone' || savedDeviceType === 'tablet' || savedDeviceType === 'computer')
            ? savedDeviceType
            : this.detectDeviceType();

        const savedLongPressDelay = parseInt(localStorage.getItem('flux-long-press-delay'), 10);
        this.setLongPressDelay(Number.isFinite(savedLongPressDelay) ? savedLongPressDelay : 450);

        const savedLongPressIndicator = localStorage.getItem('flux-long-press-indicator') || this.getDefaultLongPressIndicatorMode(this.state.deviceType);
        this.setLongPressIndicatorMode(savedLongPressIndicator, false);

        const savedLongPressSelect = localStorage.getItem('flux-long-press-select') === 'true';
        this.setLongPressSelectEnabled(savedLongPressSelect, false);

        const savedHoldStraightenDelay = parseInt(localStorage.getItem('flux-hold-straighten-delay'), 10);
        this.setHoldStraightenDelay(Number.isFinite(savedHoldStraightenDelay) ? savedHoldStraightenDelay : 500);

        const savedHoldStraighten = localStorage.getItem('flux-hold-straighten') === 'true';
        this.setHoldStraightenEnabled(savedHoldStraighten, false);

        const savedRememberColors = localStorage.getItem('flux-remember-element-colors') === 'true';
        this.setRememberElementColors(savedRememberColors, false);
        try {
            const rawLastColors = localStorage.getItem('flux-last-element-colors');
            if (rawLastColors) {
                const parsed = JSON.parse(rawLastColors);
                if (parsed && typeof parsed === 'object') {
                    Object.keys(this.state.lastElementColors).forEach(key => {
                        const entry = parsed[key];
                        if (entry && typeof entry === 'object' && typeof entry.color === 'string') {
                            this.state.lastElementColors[key] = {
                                color: entry.color,
                                isAuto: !!entry.isAuto
                            };
                        }
                    });
                }
            }
        } catch (_) {}

        const savedPdfNavMode = localStorage.getItem('flux-pdf-nav-mode') || this.getDefaultPdfNavMode();
        this.setPdfNavMode(savedPdfNavMode, false);

        const savedPdfEdgeWidthRaw = localStorage.getItem('flux-pdf-edge-width-pct');
        const savedPdfEdgeWidth = savedPdfEdgeWidthRaw !== null ? parseInt(savedPdfEdgeWidthRaw, 10) : NaN;
        this.setPdfEdgeZoneWidth(Number.isFinite(savedPdfEdgeWidth) ? savedPdfEdgeWidth : 15, false);

        const savedPdfNavDelay = parseInt(localStorage.getItem('flux-pdf-nav-delay'), 10);
        this.setPdfNavDelay(Number.isFinite(savedPdfNavDelay) ? savedPdfNavDelay : 3);

        const savedPdfToolbarPos = localStorage.getItem('flux-pdf-toolbar-pos') || 'bottom';
        this.setPdfToolbarPosition(savedPdfToolbarPos);

        const savedMarkdownEditor = localStorage.getItem('flux-markdown-editor');
        this.setMarkdownEditorEnabled(savedMarkdownEditor === 'true');

        const savedSyntaxHighlight = localStorage.getItem('flux-syntax-highlight');
        this.setSyntaxHighlightEnabled(savedSyntaxHighlight !== 'false');

        const savedEditorCoverTopbar = localStorage.getItem('flux-editor-cover-topbar') === 'true';
        this.setEditorCoverTopbar(savedEditorCoverTopbar, false);

        const savedBlockGrid = localStorage.getItem('flux-block-grid');
        if (this.whiteboard) {
            this.whiteboard.setBlockBordersEnabled(savedBlockGrid === 'true');
        }

        const savedLod = localStorage.getItem('flux-lod-threshold');
        if (savedLod && this.whiteboard) {
            const val = parseFloat(savedLod);
            if (Number.isFinite(val)) {
                this.whiteboard.config.lodThreshold = val;
            }
        }

        const savedPenColor = localStorage.getItem('flux-pen-color');
        const savedPenIsAuto = localStorage.getItem('flux-pen-is-auto');
        if (savedPenColor !== null) {
            this.state.penColor = savedPenColor;
            this.state.penIsAuto = savedPenIsAuto === 'true';
        }
        const savedPenWidth = localStorage.getItem('flux-pen-width');
        if (savedPenWidth !== null) {
            this.state.penWidth = parseInt(savedPenWidth, 10) || 3;
        }
        const savedPenStyle = localStorage.getItem('flux-pen-style');
        if (savedPenStyle !== null) {
            this.state.penDashStyle = savedPenStyle;
        }
        const savedPenOpacity = parseFloat(localStorage.getItem('flux-pen-opacity'));
        if (Number.isFinite(savedPenOpacity)) {
            this.state.penOpacity = Math.min(1, Math.max(0.05, savedPenOpacity));
        }
        const savedHighlighterColor = localStorage.getItem('flux-highlighter-color');
        const savedHighlighterIsAuto = localStorage.getItem('flux-highlighter-is-auto');
        if (savedHighlighterColor !== null) {
            this.state.highlighterColor = savedHighlighterColor;
            this.state.highlighterIsAuto = savedHighlighterIsAuto === 'true';
        }
        const savedHighlighterOpacity = parseFloat(localStorage.getItem('flux-highlighter-opacity'));
        if (Number.isFinite(savedHighlighterOpacity)) {
            this.state.highlighterOpacity = Math.min(1, Math.max(0.05, savedHighlighterOpacity));
        }
        const savedHighlighterMode = localStorage.getItem('flux-highlighter-mode');
        this.setHighlighterMode((savedHighlighterMode === 'line' || savedHighlighterMode === 'text') ? savedHighlighterMode : 'rect', true);
        const savedHighlighterHeight = parseInt(localStorage.getItem('flux-highlighter-height'), 10);
        if (Number.isFinite(savedHighlighterHeight)) {
            this.state.highlighterHeight = Math.min(120, Math.max(4, savedHighlighterHeight));
        }
        const savedPenType = localStorage.getItem('flux-pen-type');
        this.setPenType(savedPenType === 'highlighter' ? 'highlighter' : 'pen', true);

        const savedPalmMode = localStorage.getItem('flux-palm-rejection-mode') || 'auto';
        const savedStylusDetected = localStorage.getItem('flux-stylus-detected') === 'true';
        if (this.whiteboard) {
            this.whiteboard.config.stylusDetected = savedStylusDetected;
        }
        this.setPalmRejectionMode(savedPalmMode);

        const validPos = (p) => (p === 'top' || p === 'left' || p === 'right') ? p : 'bottom';
        const savedDrawingPos = validPos(localStorage.getItem('flux-pen-toolbar-pos'));
        this.state.penToolbarPosition = savedDrawingPos;
        this.state.toolbarPositions.drawing = savedDrawingPos;
        ['text', 'line', 'shape', 'pen', 'highlight', 'image', 'pdf', 'mixed'].forEach(k => {
            this.state.toolbarPositions[k] = validPos(localStorage.getItem(`flux-toolbar-pos-${k}`));
        });
        this.syncPenPositionModalUI(this.getActiveEditBarContextKey());
    },

    setPalmRejectionMode(mode) {
        const valid = (mode === 'stylus' || mode === 'off') ? mode : 'auto';
        this.state.palmRejectionMode = valid;
        localStorage.setItem('flux-palm-rejection-mode', valid);
        if (valid === 'off') {
            localStorage.setItem('flux-stylus-detected', 'false');
        }
        if (this.whiteboard) {
            this.whiteboard.setPalmRejectionMode(valid);
        }
        this.ui.setPalmRejectionUI(valid);
        this.updateEditBar();
    },

    setPenType(type, skipRefresh = false) {
        const valid = type === 'highlighter' ? 'highlighter' : 'pen';
        this.state.penType = valid;
        if (!skipRefresh) {
            localStorage.setItem('flux-pen-type', valid);
            if (this.state.penEraserActive) {
                this.state.penEraserActive = false;
            }
        }
        this.ui.setPenTypeUI(valid);
        if (!skipRefresh) {
            this.updateEditBar();
            this.scheduleRuntimeSnapshot(1000);
        }
    },

    setHighlighterMode(mode, skipRefresh = false) {
        const valid = (mode === 'line' || mode === 'text') ? mode : 'rect';
        this.state.highlighterMode = valid;
        if (!skipRefresh) {
            localStorage.setItem('flux-highlighter-mode', valid);
        }
        this.ui.setHighlighterModeUI(valid);
        if (!skipRefresh) {
            this.updateEditBar();
            this.scheduleRuntimeSnapshot(1000);
        }
    },

    togglePenEraser(forceState) {
        const next = (typeof forceState === 'boolean') ? forceState : !this.state.penEraserActive;
        this.state.penEraserActive = next;
        this.updateEditBar();
        if (this.whiteboard) this.whiteboard.render();
    },

    getActiveEditBarContextKey() {
        if (this.whiteboard && this.whiteboard.interaction.selectedElements.length > 0) {
            const sel = this.whiteboard.interaction.selectedElements;
            const firstType = sel[0].type;
            if (firstType && sel.every(el => el.type === firstType)) {
                return firstType;
            }
            return 'mixed';
        }
        return 'drawing';
    },

    getToolbarPositionForContext(ctxKey) {
        const key = ctxKey || 'drawing';
        const pos = this.state.toolbarPositions ? this.state.toolbarPositions[key] : null;
        return (pos === 'top' || pos === 'left' || pos === 'right') ? pos : 'bottom';
    },

    syncPenPositionModalUI(ctxKey) {
        this.ui.syncPenPositionModalUI(this.getToolbarPositionForContext(ctxKey));
    },

    setToolbarPositionForContext(ctxKey, pos) {
        const key = ctxKey || 'drawing';
        const valid = (pos === 'top' || pos === 'left' || pos === 'right') ? pos : 'bottom';
        if (!this.state.toolbarPositions) this.state.toolbarPositions = {};
        this.state.toolbarPositions[key] = valid;

        if (key === 'drawing') {
            this.state.penToolbarPosition = valid;
            localStorage.setItem('flux-pen-toolbar-pos', valid);
        } else {
            localStorage.setItem(`flux-toolbar-pos-${key}`, valid);
        }

        this.syncPenPositionModalUI(key);
        this.updateEditBar();
    },

    setPenToolbarPosition(pos) {
        this.setToolbarPositionForContext('drawing', pos);
    },

    setAllToolbarPositions(pos) {
        const valid = (pos === 'top' || pos === 'left' || pos === 'right') ? pos : 'bottom';
        const keys = ['drawing', 'text', 'line', 'shape', 'pen', 'highlight', 'image', 'pdf', 'mixed'];
        if (!this.state.toolbarPositions) this.state.toolbarPositions = {};

        keys.forEach(key => {
            this.state.toolbarPositions[key] = valid;
            if (key === 'drawing') {
                this.state.penToolbarPosition = valid;
                localStorage.setItem('flux-pen-toolbar-pos', valid);
            } else {
                localStorage.setItem(`flux-toolbar-pos-${key}`, valid);
            }
        });

        this.syncPenPositionModalUI(this.getActiveEditBarContextKey());
        this.updateEditBar();
    },

    setGeminiButtonEnabled(enabled) {
        const isEnabled = !!enabled;
        this.state.geminiButtonEnabled = isEnabled;
        localStorage.setItem('flux-gemini-button', isEnabled ? 'true' : 'false');
        this.syncGeminiButtonVisibility();
    },

    syncGeminiButtonVisibility() {
        this.ui.syncGeminiButtonVisibility(this.state.boardActive, this.state.geminiButtonEnabled);
    },

    setMeasurementUnit(unitKey) {
        const unitMap = (typeof FluxWhiteboard !== 'undefined' && FluxWhiteboard.MEASUREMENT_UNITS)
            ? FluxWhiteboard.MEASUREMENT_UNITS
            : null;
        const valid = (unitMap && unitMap[unitKey]) ? unitKey : 'px';
        this.state.measurementUnit = valid;
        localStorage.setItem('flux-measurement-unit', valid);

        this.ui.setMeasurementUnitUI(valid, unitMap);
        if (this.whiteboard) {
            this.whiteboard.setMeasurementUnit(valid);
        }
    },

    setLongPressSelectEnabled(enabled, persist = true) {
        const isEnabled = !!enabled;
        this.state.longPressSelectEnabled = isEnabled;
        if (persist) {
            localStorage.setItem('flux-long-press-select', isEnabled ? 'true' : 'false');
        }
        this.ui.setLongPressSelectUI(isEnabled);

        if (this.whiteboard) {
            this.whiteboard.setLongPressSelectEnabled(isEnabled);
        }

        if (isEnabled && localStorage.getItem('flux-long-press-indicator') === null) {
            this.setLongPressIndicatorMode(this.getDefaultLongPressIndicatorMode(), false);
        }

        if (isEnabled && this.state.activeTool === 'select') {
            this.selectTool('select', true);
        }
    },

    setLongPressDelay(ms) {
        const parsed = parseInt(ms, 10);
        const clamped = Math.min(1200, Math.max(150, Number.isFinite(parsed) ? parsed : 450));
        const snapped = Math.round(clamped / 50) * 50;
        this.state.longPressDelay = snapped;
        localStorage.setItem('flux-long-press-delay', snapped);

        this.ui.setLongPressDelayUI(snapped);
        if (this.whiteboard) {
            this.whiteboard.setLongPressDelay(snapped);
        }
    },

    setLongPressIndicatorMode(mode, persist = true) {
        const valid = (mode === 'none' || mode === 'instant') ? mode : 'fade';
        this.state.longPressIndicatorMode = valid;
        if (persist) {
            localStorage.setItem('flux-long-press-indicator', valid);
        }
        this.ui.setLongPressIndicatorUI(valid);
        if (this.whiteboard) {
            this.whiteboard.setLongPressIndicatorMode(valid);
        }
    },

    setHoldStraightenEnabled(enabled, persist = true) {
        const isEnabled = !!enabled;
        this.state.holdStraightenEnabled = isEnabled;
        if (persist) {
            localStorage.setItem('flux-hold-straighten', isEnabled ? 'true' : 'false');
        }
        this.ui.setHoldStraightenUI(isEnabled);
        if (this.whiteboard) {
            this.whiteboard.setHoldStraightenEnabled(isEnabled);
        }
    },

    setHoldStraightenDelay(ms) {
        const parsed = parseInt(ms, 10);
        const clamped = Math.min(1200, Math.max(200, Number.isFinite(parsed) ? parsed : 500));
        const snapped = Math.round(clamped / 50) * 50;
        this.state.holdStraightenDelay = snapped;
        localStorage.setItem('flux-hold-straighten-delay', snapped);

        this.ui.setHoldStraightenDelayUI(snapped);
        if (this.whiteboard) {
            this.whiteboard.setHoldStraightenDelay(snapped);
        }
    },

    setRememberElementColors(enabled, persist = true) {
        const isEnabled = !!enabled;
        this.state.rememberElementColors = isEnabled;
        if (persist) {
            localStorage.setItem('flux-remember-element-colors', isEnabled ? 'true' : 'false');
        }
        this.ui.setRememberColorsUI(isEnabled);
    },

    getElementColorPreset(key) {
        if (key === 'shapeFill') {
            if (!this.state.rememberElementColors) {
                return { color: 'transparent', isAuto: false };
            }
            const entry = this.state.lastElementColors && this.state.lastElementColors.shapeFill;
            if (!entry) return { color: 'transparent', isAuto: false };
            if (entry.isAuto || entry.color === 'auto') {
                return { color: this.getAutoColor(), isAuto: true };
            }
            return { color: entry.color || 'transparent', isAuto: false };
        }

        if (!this.state.rememberElementColors) {
            return { color: this.getAutoColor(), isAuto: true };
        }
        const entry = this.state.lastElementColors && this.state.lastElementColors[key];
        if (!entry || entry.isAuto || entry.color === 'auto' || !entry.color) {
            return { color: this.getAutoColor(), isAuto: true };
        }
        return { color: entry.color, isAuto: false };
    },

    saveLastElementColor(el, pickingMode, color, isAuto) {
        if (!el) return;
        let key = null;
        if (pickingMode === 'fill') {
            if (el.type === 'shape') key = 'shapeFill';
        } else {
            if (el.type === 'line') key = 'line';
            else if (el.type === 'shape') key = 'shape';
            else if (el.type === 'pdf') key = 'pdf';
            else if (el.type === 'text') key = 'text';
        }
        if (!key) return;

        if (!this.state.lastElementColors) this.state.lastElementColors = {};
        this.state.lastElementColors[key] = {
            color: isAuto ? 'auto' : color,
            isAuto: !!isAuto
        };
        try {
            localStorage.setItem('flux-last-element-colors', JSON.stringify(this.state.lastElementColors));
        } catch (_) {}
    },

    getDefaultPdfNavMode(deviceType = this.state.deviceType) {
        if (deviceType) {
            return (deviceType === 'smartphone' || deviceType === 'tablet') ? 'edges' : 'arrows';
        }
        const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
        const isMobileUA = /Mobi|Android|iPhone|iPad|iPod/i.test(ua);
        const isIpadOS = /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
        const isCoarsePointer = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        return (isMobileUA || isIpadOS || isCoarsePointer) ? 'edges' : 'arrows';
    },

    setPdfNavMode(mode, persist = true) {
        const valid = mode === 'edges' ? 'edges' : 'arrows';
        this.state.pdfNavMode = valid;
        if (persist) {
            localStorage.setItem('flux-pdf-nav-mode', valid);
        }
        this.ui.setPdfNavModeUI(valid);
        if (this.pdfViewer && this.pdfViewer.setNavMode) {
            this.pdfViewer.setNavMode(valid);
        }
    },

    setPdfEdgeZoneWidth(pct, persist = true) {
        const parsed = parseInt(pct, 10);
        const clamped = Math.min(45, Math.max(5, Number.isFinite(parsed) ? parsed : 15));
        this.state.pdfEdgeZoneWidth = clamped;
        if (persist) {
            localStorage.setItem('flux-pdf-edge-width-pct', String(clamped));
        }
        this.ui.setPdfEdgeWidthUI(clamped);
        if (this.pdfViewer && this.pdfViewer.setEdgeZoneWidth) {
            this.pdfViewer.setEdgeZoneWidth(clamped);
        }
    },

    setPdfNavDelay(sec) {
        const parsed = parseInt(sec, 10);
        const clamped = Math.min(15, Math.max(0, Number.isFinite(parsed) ? parsed : 3));
        this.state.pdfNavDelaySec = clamped;
        localStorage.setItem('flux-pdf-nav-delay', clamped);

        this.ui.setPdfNavDelayUI(clamped);
        if (this.pdfViewer && this.pdfViewer.setNavArrowsDelay) {
            this.pdfViewer.setNavArrowsDelay(clamped);
        }
    },

    setPdfToolbarPosition(pos) {
        const valid = pos === 'top' ? 'top' : 'bottom';
        this.state.pdfToolbarPosition = valid;
        localStorage.setItem('flux-pdf-toolbar-pos', valid);

        this.ui.setPdfToolbarPositionUI(valid);
        if (this.pdfViewer && this.pdfViewer.setToolbarPosition) {
            this.pdfViewer.setToolbarPosition(valid);
        }
    },

    setMarkdownEditorEnabled(enabled) {
        const isEnabled = !!enabled;
        this.state.markdownEditorEnabled = isEnabled;
        if (!isEnabled) {
            this.closeEditorHeadingsPopover();
        }
        const placeholderText = t(isEnabled ? 'editor.mdPlaceholder' : 'editor.plainPlaceholder');

        this.ui.setMarkdownEditorUI(isEnabled, placeholderText);
        localStorage.setItem('flux-markdown-editor', isEnabled ? 'true' : 'false');
        this.updateMarkdownHighlight();
        if (this.whiteboard) {
            this.whiteboard.elements.forEach(el => {
                if (el.type === 'text') {
                    this.whiteboard.releaseRenderedImage(el);
                }
            });
            this.whiteboard.invalidateStaticLayer();
            this.whiteboard.render();
        }
    },

    setSyntaxHighlightEnabled(enabled) {
        const isEnabled = !!enabled;
        this.state.syntaxHighlightEnabled = isEnabled;
        this.ui.setSyntaxHighlightUI(isEnabled);
        localStorage.setItem('flux-syntax-highlight', isEnabled ? 'true' : 'false');
        this.updateMarkdownHighlight();
    },

    setTopBarLayout(layout, persist = true) {
        const validLayout = layout === 'swapped' ? 'swapped' : 'default';
        this.state.topBarLayout = validLayout;
        this.ui.setTopBarLayoutUI(validLayout);
        if (persist) {
            localStorage.setItem('flux-top-bar-layout', validLayout);
        }
    },

    setTopMarginEnabled(enabled) {
        this.ui.setTopMarginEnabledUI(enabled);
        localStorage.setItem('flux-top-margin-enabled', enabled ? 'true' : 'false');
        this.refreshViewportAfterMarginChange();
    },

    setTopMarginMode(mode) {
        const validMode = (mode === 'landscape' || mode === 'both') ? mode : 'portrait';
        this.state.topMarginMode = validMode;
        this.ui.setTopMarginModeUI(validMode);
        localStorage.setItem('flux-top-margin-mode', validMode);
        this.refreshViewportAfterMarginChange();
    },

    applyEffectiveGrid(board = this.getActiveBoard()) {
        if (!this.whiteboard) return;
        const override = board && board.gridStyle ? board.gridStyle : null;
        if (override === 'none') {
            this.whiteboard.setGridEnabled(false);
        } else if (override === 'dots' || override === 'squares' || override === 'lines') {
            this.whiteboard.setGridEnabled(true);
            this.whiteboard.setGridStyle(override);
        } else {
            const globalEnabled = this.state.gridEnabled !== false;
            this.whiteboard.setGridEnabled(globalEnabled);
            if (globalEnabled) {
                this.whiteboard.setGridStyle(this.state.gridStyle || 'dots');
            }
        }
    },

    setGridEnabled(enabled) {
        const isEnabled = !!enabled;
        this.state.gridEnabled = isEnabled;
        this.ui.setGridEnabledUI(isEnabled);
        localStorage.setItem('flux-grid', isEnabled ? 'true' : 'false');
        this.applyEffectiveGrid();
    },

    setGridStyle(style) {
        const validStyle = (style === 'squares' || style === 'lines') ? style : 'dots';
        this.state.gridStyle = validStyle;
        localStorage.setItem('flux-grid-style', validStyle);

        const spacing = this.state.gridSpacings[validStyle] || (validStyle === 'lines' ? 36 : 40);
        const opacity = (this.state.gridOpacities && this.state.gridOpacities[validStyle] !== undefined)
            ? this.state.gridOpacities[validStyle]
            : 10;

        this.ui.setGridStyleUI(validStyle, spacing, opacity);
        this.applyEffectiveGrid();
    },

    setGridSpacing(val) {
        const style = this.state.gridStyle || 'dots';
        const fallback = style === 'lines' ? 36 : 40;
        const parsed = parseInt(val, 10);
        const num = Math.min(Math.max(Number.isFinite(parsed) ? parsed : fallback, 15), 150);

        this.state.gridSpacings[style] = num;
        localStorage.setItem(`flux-grid-gap-${style}`, num);

        this.ui.setGridSpacingUI(num);
        if (this.whiteboard) {
            this.whiteboard.setGridSpacing(style, num);
        }
    },

    setGridOpacity(val) {
        const style = this.state.gridStyle || 'dots';
        const fallback = 10;
        const parsed = parseInt(val, 10);
        const num = Math.min(Math.max(Number.isFinite(parsed) ? parsed : fallback, 5), 100);

        this.state.gridOpacities[style] = num;
        localStorage.setItem(`flux-grid-opacity-${style}`, num);

        this.ui.setGridOpacityUI(num);
        if (this.whiteboard) {
            this.whiteboard.setGridOpacity(style, num);
        }
    },

    setTopMarginValue(val) {
        const num = Math.min(Math.max(parseInt(val, 10) || 0, 0), 250);
        this.ui.setTopMarginValueUI(num);
        localStorage.setItem('flux-top-margin-value', num);
        this.refreshViewportAfterMarginChange();
    },

    refreshViewportAfterMarginChange() {
        if (this.whiteboard) this.whiteboard.resize();
        if (this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden')) {
            this.pdfViewer.clampPan();
            this.pdfViewer.updateTransform();
        }
    },

    syncProjectThemeColors(project) {
        if (!project || !project.boards) return;
        const autoColor = this.getAutoColor();
        project.boards.forEach(board => {
            if (board.elements) {
                board.elements.forEach(el => {
                    if (el.type === 'pdf' && el.isAutoColor === undefined && !el.color) {
                        el.isAutoColor = true;
                    }
                    if (el.isAutoColor) el.color = autoColor;
                    if (el.isAutoFill) el.fillColor = autoColor;
                    if (el.type === 'text' || el.type === 'pdf') el.renderedImage = null;
                });
            }
        });
    },

    resolveIsLightTheme(mode) {
        if (window.fluxTheme) return window.fluxTheme.resolveIsLight(mode);
        return mode === 'light';
    },

    syncThemeModeButtons(mode) {
        this.ui.syncThemeModeButtons(mode);
    },

    renderUIStyleSelector() {
        if (this.settingsUI) {
            this.settingsUI.refresh();
        }
    },

    syncUIStyleButtons() {
        if (this.settingsUI) {
            this.settingsUI.refresh();
        }
    },

    setThemeMode(mode, persist = true, isInitialLoad = false) {
        const validMode = (mode === 'light' || mode === 'system') ? mode : 'dark';
        this.state.themeMode = validMode;
        this.syncThemeModeButtons(validMode);

        let isLight;
        if (window.fluxTheme) {
            isLight = window.fluxTheme.setMode(validMode, persist, true);
        } else {
            isLight = validMode === 'light';
            if (persist) localStorage.setItem('flux-theme', validMode);
            document.body.classList.toggle('light-mode', isLight);
        }

        if (isInitialLoad) {
            if (this.whiteboard && this.whiteboard.refreshThemeColors) {
                this.whiteboard.refreshThemeColors();
            }
            this.renderUIStyleSelector();
        } else {
            this.applyTheme(isLight);
            this.renderUIStyleSelector();
        }
    },

    applyTheme(isL) {
        if (window.fluxTheme) {
            window.fluxTheme.applyThemeDOM(isL);
        } else {
            document.body.classList.toggle('light-mode', isL);
        }

        const autoColor = this.getAutoColor();

        // 1. Update active whiteboard
        if (this.whiteboard) {
            this.whiteboard.updateThemeColors(isL);
        }

        // 2. Update all boards in active project
        if (this.project && this.project.boards) {
            this.project.boards.forEach(board => {
                if (board.elements) {
                    board.elements.forEach(el => {
                        if (el.isAutoColor) el.color = autoColor;
                        if (el.isAutoFill) el.fillColor = autoColor;
                        if (el.type === 'text' || el.type === 'pdf') el.renderedImage = null;
                    });
                }
            });
        }

        if (this.state.boardActive) {
            this.autoSaveProject(true);
        }
    }
};