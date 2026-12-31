/**
 * @class FluxWhiteboard
 * @description Advanced HTML5 Canvas rendering engine for the infinite whiteboard.
 * Core state, lifecycle, coordinate transforms, theme/grid settings, and static metadata.
 * Subsystem logic is attached via mixins loaded prior to this file.
 */
class FluxWhiteboard {
    /**
     * @param {string} canvasId - DOM ID of the target canvas element.
     */
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');

        /** @type {Object} Engine configuration parameters */
        this.config = {
            gridEnabled: true,
            gridStyle: 'dots',    // 'dots' | 'squares' | 'lines'
            gridSpacings: {
                dots: 40,
                squares: 40,
                lines: 36
            },
            gridOpacities: {
                dots: 30,
                squares: 15,
                lines: 15
            },
            dotGap: 40,           // Distance between grid elements in world space
            dotRadius: 1.6,
            minScale: 0.1,        // Max zoom out
            maxScale: 10,         // Max zoom in
            zoomSensitivity: 0.005,
            handleRadius: 10,     // Size of resize handles
            handleHitThreshold: 35,
            hitThreshold: 25,      // Tolerance for clicking lines/objects
            lodThreshold: 0.20,
            blockSize: 800,       // Dimensions of each infinite spatial chunk block
            showBlockBorders: false, // Visual borders and active status labels
            measurementUnit: 'px',
            palmRejectionMode: 'auto', // 'auto' | 'stylus' | 'off'
            stylusDetected: false,
            longPressSelectEnabled: false,
            longPressDelay: 450,
            longPressIndicatorMode: 'fade', // 'none' | 'fade' | 'instant'
            multiSelectHoldDelay: 2000,
            holdStraightenEnabled: false,
            holdStraightenDelay: 500,
            bulkSelectionThreshold: 12
        };

        // Viewport State (Camera)
        this.view = {
            offsetX: window.innerWidth / 2,
            offsetY: window.innerHeight / 2,
            scale: 1
        };

        this._lastWindowWidth = window.innerWidth;
        this._lastWindowHeight = window.innerHeight;

        // Interaction State
        this.interaction = {
            isPanning: false,
            isPinching: false,
            isZooming: false,
            isDraggingHandle: false,
            isDraggingElements: false,
            isDrawingPath: false,
            isDrawingHighlight: false,
            highlightDraft: null,
            isErasingPath: false,
            hasErasedDuringDrag: false,
            prevEraserWorld: null,
            eraserCursorWorld: null,
            isSelecting: false,
            isMultiSelectGesture: false,
            isMultiSelectMode: false,
            selectionBox: null,
            pendingTapElement: null,
            longPress: null,
            multiSelectHold: null,
            holdStraighten: null,
            pendingDeselectDraw: null,
            selectedElements: [],
            draggedElement: null,
            draggedHandle: null,
            lastMouseX: 0,
            lastMouseY: 0,
            dragLastWorldPos: { x: 0, y: 0 },
            dragStartWorldPos: { x: 0, y: 0 },
            dragOffset: { x: 0, y: 0 },

            // Pointer & Palm Rejection specific
            activePointers: new Map(),
            activePenId: null,
            activeDrawPointerId: null,
            activeDrawPointerType: null,
            activePrimaryPointerId: null,
            isTouchStrokeTentative: false,
            touchStrokeStartTime: 0,
            touchStrokeGraceMs: 240,
            lastPenActivityTime: 0,
            ignoreTouchesUntilAllUp: false,
            pendingTouchPan: null,
            pinchPrevDist: 0,
            pinchPrevMid: { x: 0, y: 0 },
            initialTouchDistance: 0,
            initialTouchCenter: { x: 0, y: 0 },

            // Double click detection
            lastClickTime: 0,
            pendingLinkHit: null,
            pendingLinkDownClient: null,

            // Deferred delta history tracking
            hasMovedDuringDrag: false,
            pendingModifyBefore: null,
            pendingModifyElements: null,
            pendingErasedItems: [],
            preSelectionBackup: null,

            // Proportional scaling data snapshot
            initialWidth: 0,
            initialHeight: 0,
            snappedPoint: null,
            aspectRatio: 1,
            initialFontSize: 16
        };

        // History System
        this.history = {
            undoStack: [], // Array of clean JSON strings
            redoStack: [],
            maxDepth: 50
        };

        // Spatial Block Engine Metrics
        this.metrics = {
            activeBlockCount: 0,
            inactiveBlockCount: 0,
            emptyVisibleCount: 0,
            renderedElements: 0,
            culledElements: 0
        };

        // Cached CanvasPattern for background grid rendering
        this._gridPatternCache = {
            canvas: null,
            pattern: null,
            gridStyle: null,
            scale: null,
            dpr: null,
            color: null,
            dotGap: null,
            dotRadius: null,
            cellPx: 0,
            gridCount: 0
        };

        // Bounded LRU cache for off-screen text/PDF canvases and image bitmaps
        this._renderFrameId = 0;
        this._staticRenderFrameId = 0;
        this._rafPending = false;
        this._rafId = null;
        this._zoomEndTimer = null;
        this.bitmapCache = {
            entries: new Map(),
            totalBytes: 0
        };

        this._isTrackpadGesturing = false;
        this._gestureLastScale = 1;
        this._lastGestureEventTime = 0;
        this._lastMouseClientPos = null;
        this._lastDpr = window.devicePixelRatio || 1;
        this._resizeRafId = null;
        this._resizeTimers = [];
        this._resizingTimer = null;
        this._resumeRafId = null;
        this._wasBackgrounded = false;

        // 2-Layer Architecture: off-screen Static Cache Layer + incremental Active Stroke buffer
        this.staticCanvas = document.createElement('canvas');
        this.staticCtx = this.staticCanvas.getContext('2d');
        this.staticCacheValid = false;
        this._lastExcludedSignature = '';
        this._lastBlockState = null;

        this.selectionCanvas = document.createElement('canvas');
        this.selectionCtx = this.selectionCanvas.getContext('2d');
        this.selectionCache = {
            valid: false,
            signature: '',
            bounds: null,
            fullBounds: null,
            scale: 1,
            dpr: 1,
            rasterScale: 1,
            pxW: 0,
            pxH: 0,
            isLowDetail: false,
            isViewportClamped: false,
            hasMixedLockDrag: false
        };
        this._isBuildingSelectionCache = false;

        this.activeStrokeCanvas = document.createElement('canvas');
        this.activeStrokeCtx = this.activeStrokeCanvas.getContext('2d');
        this.activeStroke = {
            element: null,
            committedIndex: 0,
            lastPoint: null,
            scale: 1,
            offsetX: 0,
            offsetY: 0,
            dpr: 1
        };

        // Cached design tokens from Theme Bridge (refreshed on init and theme/style switch)
        this.themeColors = window.fluxTheme
            ? window.fluxTheme.getTokens()
            : {
                isLight: false,
                bg: '#0f0f11',
                surface: '#1a1a1d',
                textPrimary: '#ffffff',
                textSecondary: '#b1b1b1',
                accent: '#00d2ff',
                danger: '#ff4757',
                gridDot: 'rgba(255, 255, 255, 0.30)',
                gridLine: 'rgba(255, 255, 255, 0.14)',
                gridRgb: '255, 255, 255',
                autoColor: '#ffffff',
                selectionColor: '#00d2ff',
                selectionGlow: 'rgba(0, 210, 255, 0.55)',
                lockedColor: '#ffa502',
                lockedGlow: 'rgba(255, 165, 2, 0.55)',
                linkColor: '#38bdf8',
                snapFill: 'rgba(0, 210, 255, 0.25)',
                snapStroke: '#00d2ff',
                eraserFill: 'rgba(255, 71, 87, 0.14)',
                eraserStroke: 'rgba(255, 71, 87, 0.8)',
                lpTrack: 'rgba(255, 255, 255, 0.16)',
                hudBg: 'rgba(22, 22, 26, 0.88)',
                hudBorder: 'rgba(255, 255, 255, 0.1)',
                hudText: '#f0f3f6',
                hudMuted: '#8b949e',
                hudAccent: '#58a6ff',
                hudDotActive: '#2da44e',
                hudDotIdle: '#6e7781',
                badgeBg: 'rgba(22, 22, 26, 0.92)',
                blockFill: 'rgba(0, 210, 255, 0.04)',
                blockBorder: 'rgba(0, 210, 255, 0.4)',
                blockEmptyBorder: 'rgba(255, 255, 255, 0.04)',
                pdfCardBorder: 'rgba(255, 255, 255, 0.18)',
                pdfCardBtnBorder: 'rgba(255, 255, 255, 0.3)',
                pdfCardRadius: 18,
                noteFont: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                noteMonoFont: '"Courier New", Courier, monospace'
            };
        this.refreshThemeColors();

        // The core data model
        this._idCounter = 0;
        this.elements = [];
        this.liveEditingElement = null;
        this.initBlockSystem();
        this.init();
    }

    generateElementId() {
        this._idCounter = (this._idCounter || 0) + 1;
        return `el_${Date.now().toString(36)}_${this._idCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    }

    setResizingState(durationMs = 240) {
        if (!document.body) return;
        document.body.classList.add('is-resizing');
        if (this._resizingTimer) {
            clearTimeout(this._resizingTimer);
            this._resizingTimer = null;
        }
        this._resizingTimer = setTimeout(() => {
            this._resizingTimer = null;
            if (document.body) {
                document.body.classList.remove('is-resizing');
            }
        }, durationMs);
    }

    /**
     * @method init
     * @description Sets up event listeners for unified pointer events (stylus/touch/mouse), wheel, and resize events.
     */
    init() {
        const onResize = () => {
            if (document.hidden || document.visibilityState === 'hidden') return;
            this.resize();
        };
        const onOrientationChange = () => {
            if (document.hidden || document.visibilityState === 'hidden') return;
            this.setResizingState(250);
            this.resize();
        };
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onOrientationChange);
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', onResize);
        }

        // Unified Pointer Events (distinguishes 'pen', 'touch', 'mouse' for accurate palm rejection)
        this.canvas.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
        window.addEventListener('pointermove', (e) => this.handlePointerMove(e));
        window.addEventListener('pointerup', (e) => this.handlePointerUp(e));
        window.addEventListener('pointercancel', (e) => this.handlePointerCancel(e));
        this.canvas.addEventListener('wheel', (e) => this.handleWheel(e), { passive: false });
        this.canvas.addEventListener('gesturestart', (e) => this.handleGestureStart(e), { passive: false });
        this.canvas.addEventListener('gesturechange', (e) => this.handleGestureChange(e), { passive: false });
        this.canvas.addEventListener('gestureend', (e) => this.handleGestureEnd(e), { passive: false });

        // Prevent Safari/WebKit native text-selection highlight, loupe, and Scribble while preserving multitouch pointers
        this.canvas.addEventListener('touchstart', (e) => {
            if (e.cancelable) e.preventDefault();
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }
        }, { passive: false });
        this.canvas.addEventListener('touchmove', (e) => {
            if (e.cancelable) e.preventDefault();
        }, { passive: false });
        this.canvas.addEventListener('selectstart', (e) => {
            e.preventDefault();
        });
        this.canvas.addEventListener('touchend', (e) => {
            if (e.touches && e.touches.length === 0) this.cleanupStaleTouches();
        }, { passive: true });
        this.canvas.addEventListener('touchcancel', (e) => {
            if (e.touches && e.touches.length === 0) this.cleanupStaleTouches();
        }, { passive: true });
        this.canvas.addEventListener('contextmenu', (e) => {
            if (this.interaction.activePenId !== null || this.interaction.isDrawingPath || (e.ctrlKey && e.button === 0)) {
                e.preventDefault();
            }
        });

        // Clean up active pointers if window loses focus or is backgrounded
        const resetPointers = () => this.resetActivePointers();
        const scheduleResumeRedraw = (markResizing, invalidateStatic) => {
            if (document.hidden || document.visibilityState === 'hidden') return;
            if (markResizing) {
                this.setResizingState(240);
            }
            if (invalidateStatic) {
                this.invalidateStaticLayer();
            }
            if (this._resumeRafId !== null) {
                cancelAnimationFrame(this._resumeRafId);
                this._resumeRafId = null;
            }
            this._resumeRafId = requestAnimationFrame(() => {
                this._resumeRafId = null;
                if (document.hidden || document.visibilityState === 'hidden') return;
                this.performResize(true);
            });
        };
        window.addEventListener('blur', resetPointers);
        window.addEventListener('pageshow', (e) => {
            if (document.hidden || document.visibilityState === 'hidden') return;
            const restored = !!(e && e.persisted) || this._wasBackgrounded;
            this._wasBackgrounded = false;
            scheduleResumeRedraw(restored, restored);
        });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden || document.visibilityState === 'hidden') {
                this._wasBackgrounded = true;
                resetPointers();
                this.clearResizeTimers();
                if (this._resumeRafId !== null) {
                    cancelAnimationFrame(this._resumeRafId);
                    this._resumeRafId = null;
                }
            } else {
                const fromBackground = this._wasBackgrounded;
                this._wasBackgrounded = false;
                scheduleResumeRedraw(true, fromBackground);
            }
        });

        if (window.fluxI18n && typeof window.fluxI18n.onChange === 'function') {
            this._unsubscribeI18n = window.fluxI18n.onChange(() => {
                this.handleLanguageChange();
            });
        }

        this.resize();
    }

    getDefaultTextPlaceholder() {
        return typeof window.t === 'function'
            ? window.t('canvas.defaultTextPlaceholder')
            : FluxWhiteboard.DEFAULT_TEXT_PLACEHOLDER;
    }

    getDefaultPlainPlaceholder() {
        return typeof window.t === 'function'
            ? window.t('canvas.defaultPlainPlaceholder')
            : FluxWhiteboard.DEFAULT_PLAIN_PLACEHOLDER;
    }

    isDefaultPlaceholderContent(rawContent) {
        if (rawContent === undefined || rawContent === null) return true;
        const str = String(rawContent);
        if (!str.trim()) return true;
        if (
            str === FluxWhiteboard.DEFAULT_TEXT_PLACEHOLDER ||
            str === FluxWhiteboard.DEFAULT_PLAIN_PLACEHOLDER
        ) {
            return true;
        }
        const i18n = window.fluxI18n;
        if (i18n && i18n.locales && typeof i18n.locales === 'object') {
            const localeKeys = Object.keys(i18n.locales);
            for (let i = 0; i < localeKeys.length; i++) {
                const dict = i18n.locales[localeKeys[i]];
                if (!dict) continue;
                if (
                    str === dict['canvas.defaultTextPlaceholder'] ||
                    str === dict['canvas.defaultPlainPlaceholder'] ||
                    str === dict['editor.mdPlaceholder'] ||
                    str === dict['editor.plainPlaceholder']
                ) {
                    return true;
                }
            }
        }
        return false;
    }

    handleLanguageChange() {
        let changed = false;
        for (let i = 0; i < this.elements.length; i++) {
            const el = this.elements[i];
            if (!el) continue;
            if (el.type === 'pdf') {
                this.releaseRenderedImage(el);
                changed = true;
            } else if (el.type === 'text') {
                const raw = (el._liveContent !== undefined && el._liveContent !== null)
                    ? el._liveContent
                    : (el.content || '');
                if (this.isDefaultPlaceholderContent(raw)) {
                    el.placeholder = this.getDefaultTextPlaceholder();
                    this.releaseRenderedImage(el);
                    changed = true;
                }
            }
        }
        if (changed || this.config.showBlockBorders) {
            this.invalidateStaticLayer();
            this.invalidateSelectionLayer();
            this.render();
        }
    }

    // Delegations to FluxMarkdownParser for callers/mixins referencing whiteboard methods
    escapeXml(str) {
        return FluxMarkdownParser.escapeXml(str);
    }

    sanitizeLinkUrl(rawHref) {
        return FluxMarkdownParser.sanitizeLinkUrl(rawHref);
    }

    contentHasMath(content) {
        return FluxMarkdownParser.contentHasMath(content);
    }

    /**
     * @method getState
     * @description Returns the current state of the whiteboard for saving.
     * Removes non-serializable objects (like Image objects) before returning.
     * @returns {Object} Clean serializable state object.
     */
    getState() {
        const cleanElements = this.elements.map(el => this.cleanElementForHistory(el));
        const canvasW = this.canvas.clientWidth || this._lastWindowWidth;
        const canvasH = this.canvas.clientHeight || this._lastWindowHeight;

        // Calculate world coordinates currently at the center of the viewport
        const currentCenterX = (canvasW / 2 - this.view.offsetX) / this.view.scale;
        const currentCenterY = (canvasH / 2 - this.view.offsetY) / this.view.scale;

        return {
            elements: cleanElements,
            view: {
                centerX: currentCenterX,
                centerY: currentCenterY,
                scale: this.view.scale,
                viewportWidth: canvasW,
                viewportHeight: canvasH,
                offsetX: this.view.offsetX,
                offsetY: this.view.offsetY
            }
        };
    }

    /**
     * @method loadState
     * @description Loads a previously saved state, adapting camera centering to current device viewport.
     * @param {Object} state - The state object loaded from JSON.
     */
    loadState(state) {
        if (!state) return;
        if (this._zoomEndTimer) {
            clearTimeout(this._zoomEndTimer);
            this._zoomEndTimer = null;
        }
        this.interaction.isZooming = false;
        this.releaseAllElementBitmaps();
        const autoColor = this.themeColors.autoColor;
        const seenIds = new Set();

        this.elements = (state.elements || []).map(el => {
            const item = this.cleanElementForHistory(el);
            if (item) {
                if (item.id === undefined || item.id === null || seenIds.has(item.id)) {
                    item.id = this.generateElementId();
                }
                seenIds.add(item.id);
                if (item.type === 'pdf' && item.isAutoColor === undefined && !item.color) {
                    item.isAutoColor = true;
                }
                if (item.isAutoColor) item.color = autoColor;
                if (item.isAutoFill) item.fillColor = autoColor;
                if (item.type === 'text' || item.type === 'pdf') {
                    item.renderedImage = null;
                    item.renderedScale = null;
                    item.renderedCrop = null;
                }
                if (item.type === 'image') {
                    item.imgObj = null;
                    item.imgObjectUrl = null;
                    item.isLoadingImg = false;
                }
                if (item.type === 'line') {
                    const sw = item.strokeWidth || item.width || 3;
                    item.strokeWidth = sw;
                    item.width = sw;
                }
            }
            return item;
        });

        const scale = (state.view && state.view.scale) ? state.view.scale : 1;
        this.view.scale = Math.min(Math.max(scale, this.config.minScale), this.config.maxScale);

        const canvasW = this.canvas.clientWidth || this._lastWindowWidth;
        const canvasH = this.canvas.clientHeight || this._lastWindowHeight;

        if (state.view && state.view.centerX !== undefined && state.view.centerY !== undefined) {
            // Resolution-independent world center: positions elements consistently on any screen size
            this.view.offsetX = (canvasW / 2) - state.view.centerX * this.view.scale;
            this.view.offsetY = (canvasH / 2) - state.view.centerY * this.view.scale;
        } else if (state.view && state.view.offsetX !== undefined && state.view.offsetY !== undefined) {
            // Backward compatibility for legacy files: adapt from saved viewport size if present
            const savedW = state.view.viewportWidth || canvasW;
            const savedH = state.view.viewportHeight || canvasH;
            const legacyCenterX = (savedW / 2 - state.view.offsetX) / this.view.scale;
            const legacyCenterY = (savedH / 2 - state.view.offsetY) / this.view.scale;
            this.view.offsetX = (canvasW / 2) - legacyCenterX * this.view.scale;
            this.view.offsetY = (canvasH / 2) - legacyCenterY * this.view.scale;
        } else {
            this.centerOnElementsOrDefault();
        }

        // Synchronize reference sizes so performResize doesn't apply unwanted delta drift
        this._lastWindowWidth = canvasW;
        this._lastWindowHeight = canvasH;

        if (this.clearMultiSelectHold) this.clearMultiSelectHold();
        this.interaction.isMultiSelectMode = false;
        this.interaction.selectedElements = [];
        this.rebuildSpatialBlocks();
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer(true);
        this.render();
    }

    applySavedView(view) {
        if (!view) return;
        const scale = view.scale ? view.scale : 1;
        this.view.scale = Math.min(Math.max(scale, this.config.minScale), this.config.maxScale);

        const canvasW = this.canvas.clientWidth || this._lastWindowWidth || window.innerWidth;
        const canvasH = this.canvas.clientHeight || this._lastWindowHeight || window.innerHeight;

        if (view.centerX !== undefined && view.centerY !== undefined) {
            this.view.offsetX = (canvasW / 2) - view.centerX * this.view.scale;
            this.view.offsetY = (canvasH / 2) - view.centerY * this.view.scale;
        } else if (view.offsetX !== undefined && view.offsetY !== undefined) {
            const savedW = view.viewportWidth || canvasW;
            const savedH = view.viewportHeight || canvasH;
            const legacyCenterX = (savedW / 2 - view.offsetX) / this.view.scale;
            const legacyCenterY = (savedH / 2 - view.offsetY) / this.view.scale;
            this.view.offsetX = (canvasW / 2) - legacyCenterX * this.view.scale;
            this.view.offsetY = (canvasH / 2) - legacyCenterY * this.view.scale;
        }

        this._lastWindowWidth = canvasW;
        this._lastWindowHeight = canvasH;
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render();
    }

    captureViewportScene() {
        const canvasW = this.canvas.clientWidth || this._lastWindowWidth || window.innerWidth;
        const canvasH = this.canvas.clientHeight || this._lastWindowHeight || window.innerHeight;
        return {
            centerX: (canvasW / 2 - this.view.offsetX) / this.view.scale,
            centerY: (canvasH / 2 - this.view.offsetY) / this.view.scale,
            scale: this.view.scale
        };
    }

    goToScene(scene) {
        if (!scene) return;
        const vCenter = this.getVisibleCenterScreen();
        const targetScale = Math.min(Math.max(scene.scale || 1, this.config.minScale), this.config.maxScale);
        this.view.scale = targetScale;
        this.view.offsetX = vCenter.x - (scene.centerX || 0) * this.view.scale;
        this.view.offsetY = vCenter.y - (scene.centerY || 0) * this.view.scale;
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render();
    }

    centerOnElementsOrDefault() {
        const vCenter = this.getVisibleCenterScreen();
        if (this.elements.length > 0) {
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const el of this.elements) {
                const b = this.getElementBounds(el);
                if (b) {
                    if (b.minX < minX) minX = b.minX;
                    if (b.maxX > maxX) maxX = b.maxX;
                    if (b.minY < minY) minY = b.minY;
                    if (b.maxY > maxY) maxY = b.maxY;
                }
            }
            if (minX !== Infinity && maxX !== -Infinity) {
                const midX = (minX + maxX) / 2;
                const midY = (minY + maxY) / 2;
                this.view.offsetX = vCenter.x - midX * this.view.scale;
                this.view.offsetY = vCenter.y - midY * this.view.scale;
                this.invalidateStaticLayer();
                return;
            }
        }
        this.view.offsetX = vCenter.x;
        this.view.offsetY = vCenter.y;
        this.view.scale = 1;
        this.invalidateStaticLayer();
    }

    clearBoard() {
        if (this._zoomEndTimer) {
            clearTimeout(this._zoomEndTimer);
            this._zoomEndTimer = null;
        }
        this.interaction.isZooming = false;
        this.releaseAllElementBitmaps();
        this.elements = [];
        this.liveEditingElement = null;
        if (this.clearMultiSelectHold) this.clearMultiSelectHold();
        this.interaction.isMultiSelectMode = false;
        this.interaction.selectedElements = [];
        this.interaction.selectionBox = null;
        this.interaction.isDrawingHighlight = false;
        this.interaction.highlightDraft = null;
        this.view.offsetX = this._lastWindowWidth / 2;
        this.view.offsetY = this._lastWindowHeight / 2;
        this.view.scale = 1;
        this.rebuildSpatialBlocks();
        this.resetActiveStrokeBuffer();
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer(true);
        document.body.classList.remove('is-drawing');
        this.render();
    }

    // --- COORDINATE SYSTEMS ---
    // Screen: Pixels on the monitor (0,0 is top-left of canvas)
    // World: Infinite coordinate system where elements live
    screenToWorld(x, y) { return { x: (x - this.view.offsetX) / this.view.scale, y: (y - this.view.offsetY) / this.view.scale }; }
    worldToScreen(x, y) { return { x: x * this.view.scale + this.view.offsetX, y: y * this.view.scale + this.view.offsetY }; }

    refreshThemeColors() {
        if (window.fluxTheme) {
            this.themeColors = window.fluxTheme.refreshTokens();
        } else {
            const styles = getComputedStyle(document.body);
            const isLight = document.body.classList.contains('light-mode');
            this.themeColors = {
                ...this.themeColors,
                isLight,
                bg: styles.getPropertyValue('--bg-color').trim() || '#0f0f11',
                surface: styles.getPropertyValue('--surface-color').trim() || '#1a1a1d',
                textPrimary: styles.getPropertyValue('--text-primary').trim() || (isLight ? '#1a1a1d' : '#ffffff'),
                textSecondary: styles.getPropertyValue('--text-secondary').trim() || (isLight ? '#666666' : '#b1b1b1'),
                accent: styles.getPropertyValue('--accent-color').trim() || '#00d2ff',
                autoColor: styles.getPropertyValue('--canvas-auto-color').trim() || (isLight ? '#1a1a1d' : '#ffffff'),
                gridDot: styles.getPropertyValue('--grid-dot-color').trim() || 'rgba(255, 255, 255, 0.30)',
                gridLine: styles.getPropertyValue('--grid-line-color').trim() || 'rgba(255, 255, 255, 0.14)'
            };
        }
        if (this.staticCanvas) this.invalidateStaticLayer();
        return this.themeColors;
    }

    /**
     * @method updateThemeColors
     * @description Refreshes cached theme tokens and updates auto-colored elements.
     */
    updateThemeColors() {
        this.refreshThemeColors();
        const newColor = this.themeColors.autoColor;
        this.elements.forEach(el => {
            if (el.isAutoColor) el.color = newColor;
            if (el.isAutoFill) el.fillColor = newColor;
            if (el.type === 'text' || el.type === 'pdf') this.releaseRenderedImage(el);
        });
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render();
    }

    setBlockBordersEnabled(on) {
        this.config.showBlockBorders = on;
        this.invalidateStaticLayer();
        this.render();
    }

    setMeasurementUnit(unitKey) {
        const valid = FluxWhiteboard.MEASUREMENT_UNITS[unitKey] ? unitKey : 'px';
        this.config.measurementUnit = valid;
        this.render();
    }

    setGridEnabled(on) {
        this.config.gridEnabled = on;
        this.invalidateStaticLayer();
        this.render();
    }

    setGridStyle(style) {
        const valid = (style === 'squares' || style === 'lines') ? style : 'dots';
        this.config.gridStyle = valid;
        if (!this.config.gridSpacings) {
            this.config.gridSpacings = { dots: 40, squares: 40, lines: 36 };
        }
        this.config.dotGap = this.config.gridSpacings[valid] || 40;
        this.invalidateStaticLayer();
        this.render();
    }

    setGridSpacing(style, spacing) {
        const valid = (style === 'squares' || style === 'lines') ? style : 'dots';
        const num = Math.min(Math.max(parseInt(spacing, 10) || 40, 15), 150);
        if (!this.config.gridSpacings) {
            this.config.gridSpacings = { dots: 40, squares: 40, lines: 36 };
        }
        this.config.gridSpacings[valid] = num;
        if (this.config.gridStyle === valid) {
            this.config.dotGap = num;
        }
        this.invalidateStaticLayer();
        this.render();
    }

    setGridOpacity(style, opacity) {
        const valid = (style === 'squares' || style === 'lines') ? style : 'dots';
        const fallback = valid === 'dots' ? 30 : 15;
        const parsed = parseInt(opacity, 10);
        const num = Math.min(Math.max(Number.isFinite(parsed) ? parsed : fallback, 5), 100);
        if (!this.config.gridOpacities) {
            this.config.gridOpacities = { dots: 30, squares: 15, lines: 15 };
        }
        this.config.gridOpacities[valid] = num;
        this.invalidateStaticLayer();
        this.render();
    }
}

Object.assign(
    FluxWhiteboard.prototype,
    window.FluxWBSpatial || {},
    window.FluxWBCache || {},
    window.FluxWBHistory || {},
    window.FluxWBTextRenderer || {},
    window.FluxWBRenderer || {},
    window.FluxWBElements || {},
    window.FluxWBInteraction || {}
);

/**
 * @static FluxWhiteboard.DEFAULT_TEXT_PLACEHOLDER
 * @description Standard default text template shown as placeholder in new text blocks.
 */
FluxWhiteboard.DEFAULT_TEXT_PLACEHOLDER = "# New Text\nType **Markdown** or $LaTeX$ here...";
FluxWhiteboard.DEFAULT_PLAIN_PLACEHOLDER = "New Text\nType here...";

FluxWhiteboard.MEASUREMENT_UNITS = {
    px: { label: 'px', name: 'Pixels', pxPerUnit: 1, decimals: 0 },
    mm: { label: 'mm', name: 'Millimeters', pxPerUnit: 96 / 25.4, decimals: 1 },
    cm: { label: 'cm', name: 'Centimeters', pxPerUnit: 96 / 2.54, decimals: 2 },
    m:  { label: 'm',  name: 'Meters', pxPerUnit: 96 / 0.0254, decimals: 3 },
    in: { label: 'in', name: 'Inches', pxPerUnit: 96, decimals: 2 },
    ft: { label: 'ft', name: 'Feet', pxPerUnit: 96 * 12, decimals: 3 },
    yd: { label: 'yd', name: 'Yards', pxPerUnit: 96 * 36, decimals: 3 },
    pt: { label: 'pt', name: 'Points', pxPerUnit: 96 / 72, decimals: 1 }
};

FluxWhiteboard.getUnitName = function(unitKey) {
    const unit = FluxWhiteboard.MEASUREMENT_UNITS[unitKey];
    if (!unit) return unitKey;
    return typeof window.t === 'function' ? window.t(`unit.${unitKey}`) : unit.name;
};

/**
 * @static FluxWhiteboard.KATEX_MACROS
 * @description Comprehensive package of macros extending KaTeX support for
 * calculus, linear algebra, physics, statistics, and international conventions.
 */
FluxWhiteboard.KATEX_MACROS = {
    // Sets & Number Systems
    "\\R": "\\mathbb{R}",
    "\\N": "\\mathbb{N}",
    "\\Z": "\\mathbb{Z}",
    "\\Q": "\\mathbb{Q}",
    "\\C": "\\mathbb{C}",
    "\\K": "\\mathbb{K}",
    "\\H": "\\mathbb{H}",
    "\\F": "\\mathbb{F}",
    "\\P": "\\mathbb{P}",
    "\\E": "\\mathbb{E}",
    "\\Complex": "\\mathbb{C}",
    "\\Real": "\\mathbb{R}",
    "\\Nat": "\\mathbb{N}",
    "\\Integer": "\\mathbb{Z}",

    // Calculus, Derivatives & Vector Analysis
    "\\dd": "\\mathrm{d}#1",
    "\\diff": "\\mathrm{d}",
    "\\dv": "\\frac{\\mathrm{d}#1}{\\mathrm{d}#2}",
    "\\pdv": "\\frac{\\partial #1}{\\partial #2}",
    "\\grad": "\\nabla",
    "\\curl": "\\nabla \\times",
    "\\divergence": "\\nabla \\cdot",
    "\\laplacian": "\\nabla^2",
    "\\eval": "\\left.#1\\right|",

    // Linear Algebra & Vectors
    "\\bm": "\\boldsymbol{#1}",
    "\\bold": "\\mathbf{#1}",
    "\\vec": "\\mathbf{#1}",
    "\\tr": "\\operatorname{tr}",
    "\\trace": "\\operatorname{tr}",
    "\\rank": "\\operatorname{rank}",
    "\\diag": "\\operatorname{diag}",
    "\\det": "\\operatorname{det}",
    "\\span": "\\operatorname{span}",
    "\\identity": "\\mathbb{I}",
    "\\trans": "^{\\top}",
    "\\transpose": "^{\\top}",

    // Brackets, Norms & Delimiters
    "\\abs": "\\left|#1\\right|",
    "\\norm": "\\left\\|#1\\right\\|",
    "\\floor": "\\left\\lfloor#1\\right\\rfloor",
    "\\ceil": "\\left\\lceil#1\\right\\rceil",
    "\\set": "\\left\\{#1\\right\\}",
    "\\llbracket": "[\\![",
    "\\rrbracket": "]\\!]",
    "\\braket": "\\left\\langle #1 \\middle| #2 \\right\\rangle",
    "\\bra": "\\left\\langle #1 \\right|",
    "\\ket": "\\left| #1 \\right\\rangle",

    // Probability & Statistics
    "\\var": "\\operatorname{Var}",
    "\\Var": "\\operatorname{Var}",
    "\\cov": "\\operatorname{Cov}",
    "\\Cov": "\\operatorname{Cov}",
    "\\corr": "\\operatorname{Corr}",

    // Optimization & Functions
    "\\argmax": "\\operatorname*{arg\\,max}",
    "\\argmin": "\\operatorname*{arg\\,min}",

    // European / Italian Notations
    "\\sen": "\\operatorname{sen}",
    "\\tg": "\\operatorname{tg}",
    "\\ctg": "\\operatorname{ctg}",
    "\\arcsen": "\\operatorname{arcsen}",
    "\\arctg": "\\operatorname{arctg}",
    "\\arcctg": "\\operatorname{arcctg}",
    "\\sh": "\\operatorname{sh}",
    "\\ch": "\\operatorname{ch}",
    "\\th": "\\operatorname{th}",
    "\\cth": "\\operatorname{cth}",

    // Math Operators & Helpers
    "\\coloneqq": "\\mathrel{\\vcenter{:}}=",
    "\\eqqcolon": "=\\mathrel{\\vcenter{:}}",
    "\\degree": "^\\circ",
    "\\deg": "\\operatorname{deg}",
    "\\celsius": "^\\circ\\mathrm{C}",
    "\\Re": "\\operatorname{Re}",
    "\\Im": "\\operatorname{Im}",
    "\\sgn": "\\operatorname{sgn}",
    "\\sign": "\\operatorname{sign}",
    "\\const": "\\operatorname{const}",
    "\\defeq": "\\stackrel{\\mathrm{def}}{=}"
};