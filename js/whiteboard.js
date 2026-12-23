/**
 * @class FluxWhiteboard
 * @description Advanced HTML5 Canvas rendering engine for the infinite whiteboard.
 * This class handles:
 * - Coordinate systems (Screen vs World space)
 * - Infinite panning and zooming
 * - Rendering of primitives (Shapes, Lines, Text, Images, PDF previews)
 * - Interaction logic (Selection, Dragging, Resizing)
 * - Undo/Redo History system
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
            selectionBox: null, 
            pendingTapElement: null,
            longPress: null,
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

    // --- SPATIAL BLOCK SYSTEM ---

    initBlockSystem() {
        /** @type {Map<string, Object>} Stores all known spatial world blocks (both active and inactive) */
        this.blocks = new Map();
        /** @type {Set<string>} Keys of currently active visible blocks */
        this.activeBlockKeys = new Set();
        /** @type {Map<string|number, Set<string>>} Map element IDs to overlapping block keys */
        this.elementBlockMap = new Map();
    }

    getBlockCoords(worldX, worldY) {
        return {
            bx: Math.floor(worldX / this.config.blockSize),
            by: Math.floor(worldY / this.config.blockSize)
        };
    }

    getBlockKey(bx, by) {
        return `${bx},${by}`;
    }

    createBlock(bx, by) {
        return {
            id: this.getBlockKey(bx, by),
            bx: bx,
            by: by,
            x: bx * this.config.blockSize,
            y: by * this.config.blockSize,
            width: this.config.blockSize,
            height: this.config.blockSize,
            active: false,
            rendered: false,
            elements: new Set()
        };
    }

    getOrCreateBlock(bx, by) {
        const key = this.getBlockKey(bx, by);
        let block = this.blocks.get(key);
        if (!block) {
            block = this.createBlock(bx, by);
            this.blocks.set(key, block);
        }
        return block;
    }

    getElementBounds(el) {
        if (!el) return null;
        if (el._bounds) return el._bounds;

        let bounds = null;
        if (el.type === 'line') {
            const minX = Math.min(el.p1.x, el.p2.x);
            const maxX = Math.max(el.p1.x, el.p2.x);
            const minY = Math.min(el.p1.y, el.p2.y);
            const maxY = Math.max(el.p1.y, el.p2.y);
            const pad = ((el.strokeWidth || el.width || 3) / 2) + 20;
            bounds = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
        } else if (el.type === 'pen') {
            if (!el.points || el.points.length === 0) {
                return null;
            }
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (let i = 0; i < el.points.length; i++) {
                const pt = el.points[i];
                if (pt.x < minX) minX = pt.x;
                if (pt.x > maxX) maxX = pt.x;
                if (pt.y < minY) minY = pt.y;
                if (pt.y > maxY) maxY = pt.y;
            }
            const pad = ((el.strokeWidth || el.width || 3) / 2) + 15;
            bounds = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
        } else if (el.type === 'shape') {
            const pad = ((el.strokeWidth || 3) / 2) + 5;
            bounds = {
                minX: el.x - pad,
                minY: el.y - pad,
                maxX: el.x + (el.width || 0) + pad,
                maxY: el.y + (el.height || 0) + pad
            };
        } else if (el.type === 'text' || el.type === 'image' || el.type === 'pdf' || el.type === 'highlight') {
            bounds = {
                minX: el.x,
                minY: el.y,
                maxX: el.x + (el.width || 0),
                maxY: el.y + (el.height || 0)
            };
        }

        if (bounds) {
            el._bounds = bounds;
        }
        return bounds;
    }

    expandPenBounds(el, pt) {
        if (!el || el.type !== 'pen' || !pt) return;
        const pad = ((el.strokeWidth || el.width || 3) / 2) + 15;
        if (!el._bounds) {
            this.getElementBounds(el);
            return;
        }
        if (pt.x - pad < el._bounds.minX) el._bounds.minX = pt.x - pad;
        if (pt.x + pad > el._bounds.maxX) el._bounds.maxX = pt.x + pad;
        if (pt.y - pad < el._bounds.minY) el._bounds.minY = pt.y - pad;
        if (pt.y + pad > el._bounds.maxY) el._bounds.maxY = pt.y + pad;
    }

    updateZIndices() {
        for (let i = 0; i < this.elements.length; i++) {
            this.elements[i]._zIndex = i;
        }
    }

    getElementBlockKeys(el) {
        const bounds = this.getElementBounds(el);
        if (!bounds) return [];
        const bs = this.config.blockSize;
        const minBx = Math.floor(bounds.minX / bs);
        const maxBx = Math.floor(bounds.maxX / bs);
        const minBy = Math.floor(bounds.minY / bs);
        const maxBy = Math.floor(bounds.maxY / bs);

        const keys = [];
        for (let bx = minBx; bx <= maxBx; bx++) {
            for (let by = minBy; by <= maxBy; by++) {
                keys.push(this.getBlockKey(bx, by));
            }
        }
        return keys;
    }

    updateElementInBlocks(el, keepBounds = false) {
        if (!el) return;
        if (!keepBounds) {
            el._bounds = null;
        }
        const currentKeys = this.getElementBlockKeys(el);
        const newKeySet = new Set(currentKeys);
        let oldKeySet = this.elementBlockMap.get(el);

        if (!oldKeySet) {
            oldKeySet = new Set();
            this.elementBlockMap.set(el, oldKeySet);
        }

        // Remove element from blocks it no longer occupies
        for (const oldKey of oldKeySet) {
            if (!newKeySet.has(oldKey)) {
                const block = this.blocks.get(oldKey);
                if (block) {
                    block.elements.delete(el);
                }
            }
        }

        // Add element to newly occupied blocks
        for (const newKey of newKeySet) {
            if (!oldKeySet.has(newKey)) {
                const [bxStr, byStr] = newKey.split(',');
                const bx = parseInt(bxStr, 10);
                const by = parseInt(byStr, 10);
                const block = this.getOrCreateBlock(bx, by);
                block.elements.add(el);
            }
        }

        this.elementBlockMap.set(el, newKeySet);
    }

    removeElementFromBlocks(el) {
        if (!el) return;
        const oldKeySet = this.elementBlockMap.get(el);
        if (oldKeySet) {
            for (const key of oldKeySet) {
                const block = this.blocks.get(key);
                if (block) {
                    block.elements.delete(el);
                }
            }
            this.elementBlockMap.delete(el);
        }
    }

    rebuildSpatialBlocks() {
        this.blocks.clear();
        this.activeBlockKeys.clear();
        this.elementBlockMap.clear();

        for (let i = 0; i < this.elements.length; i++) {
            const el = this.elements[i];
            el._zIndex = i;
            this.updateElementInBlocks(el);
        }
    }

    /**
     * @method updateActiveBlocks
     * @description High-frequency viewport calculator.
     * CRITICAL RULE: Blocks where NOTHING has been drawn (0 elements) are NEVER counted as active!
     * - ACTIVE [ON]: Block contains drawn elements AND intersects current viewport.
     * - INACTIVE [OFF]: Block contains drawn elements BUT is currently off-screen.
     * - EMPTY / IDLE: Sectors where nothing has been drawn are treated as empty background space.
     * @returns {Object} Active blocks, visible bounds, and counts.
     */
    updateActiveBlocks() {
        const topLeft = this.screenToWorld(0, 0);
        const bottomRight = this.screenToWorld(this._lastWindowWidth, this._lastWindowHeight);

        const bs = this.config.blockSize;
        const minBx = Math.floor(topLeft.x / bs);
        const maxBx = Math.floor(bottomRight.x / bs);
        const minBy = Math.floor(topLeft.y / bs);
        const maxBy = Math.floor(bottomRight.y / bs);

        const visibleKeySet = new Set();
        for (let bx = minBx; bx <= maxBx; bx++) {
            for (let by = minBy; by <= maxBy; by++) {
                visibleKeySet.add(this.getBlockKey(bx, by));
            }
        }

        // 1-block hysteresis buffer around the viewport to avoid thrashing on small pans
        const keepWarmKeySet = new Set();
        for (let bx = minBx - 1; bx <= maxBx + 1; bx++) {
            for (let by = minBy - 1; by <= maxBy + 1; by++) {
                keepWarmKeySet.add(this.getBlockKey(bx, by));
            }
        }

        const activeBlocks = [];
        let inactiveContentCount = 0;

        // Evaluate all blocks that actually contain drawn elements
        for (const [key, block] of this.blocks.entries()) {
            const hasDrawnContent = block.elements && block.elements.size > 0;

            if (hasDrawnContent) {
                if (visibleKeySet.has(key)) {
                    // Block has drawn content AND is visible -> ACTIVE [ON]
                    block.active = true;
                    block._warm = true;
                    activeBlocks.push(block);
                } else {
                    // Block has drawn content BUT is off-screen -> INACTIVE [OFF] (Sleeping)
                    block.active = false;
                    block.rendered = false;
                    inactiveContentCount++;

                    if (!keepWarmKeySet.has(key) && block._warm) {
                        for (const el of block.elements) {
                            if (el === this.interaction.draggedElement) continue;
                            const hasUnloadableImage = el.type === 'image' && (el.imgObj || el.imgObjectUrl) && (el.assetId || el.src);
                            const hasUnloadableRender = (el.type === 'text' || el.type === 'pdf') && !!el.renderedImage;
                            if (hasUnloadableImage || hasUnloadableRender) {
                                const keys = this.elementBlockMap.get(el.id);
                                let stillWarm = false;
                                if (keys) {
                                    for (const k of keys) {
                                        if (keepWarmKeySet.has(k)) {
                                            stillWarm = true;
                                            break;
                                        }
                                    }
                                }
                                if (!stillWarm) {
                                    this.releaseElementBitmap(el);
                                }
                            }
                        }
                        block._warm = false;
                    }
                }
            } else {
                // Empty block: NEVER counted as active!
                block.active = false;
                block._warm = false;
                block.rendered = false;
            }
        }

        // Clean up any empty blocks that no longer hold elements
        for (const [key, block] of this.blocks.entries()) {
            if (!block.elements || block.elements.size === 0) {
                this.blocks.delete(key);
            }
        }

        const totalVisibleSectors = (maxBx - minBx + 1) * (maxBy - minBy + 1);
        const emptyVisibleCount = Math.max(0, totalVisibleSectors - activeBlocks.length);

        this.activeBlockKeys = new Set(activeBlocks.map(b => b.id));
        this.metrics.activeBlockCount = activeBlocks.length;
        this.metrics.inactiveBlockCount = inactiveContentCount;
        this.metrics.emptyVisibleCount = emptyVisibleCount;

        return {
            activeBlocks,
            visibleBounds: { minBx, maxBx, minBy, maxBy },
            inactiveCount: inactiveContentCount,
            emptyVisibleCount
        };
    }

    /**
     * @method getBlockStats
     * @description Diagnostic helper to verify block states (active vs inactive and rendered vs culled).
     * Accessible from browser console via `window.flux.whiteboard.getBlockStats()`.
     */
    getBlockStats() {
        let active = 0;
        let inactive = 0;
        const activeList = [];
        const inactiveList = [];

        for (const [key, block] of this.blocks.entries()) {
            if (block.elements && block.elements.size > 0) {
                if (block.active) {
                    active++;
                    activeList.push({ key, items: block.elements.size });
                } else {
                    inactive++;
                    inactiveList.push({ key, items: block.elements.size });
                }
            }
        }

        return {
            contentBlocksTotal: active + inactive,
            activeCount: active,
            inactiveCount: inactive,
            emptyVisibleBlocksCount: this.metrics.emptyVisibleCount,
            activeBlocks: activeList,
            inactiveBlocks: inactiveList,
            renderedElements: this.metrics.renderedElements,
            culledElements: this.metrics.culledElements,
            totalElements: this.elements.length,
            blockSize: this.config.blockSize
        };
    }

    /**
     * @method init
     * @description Sets up event listeners for unified pointer events (stylus/touch/mouse), wheel, and resize events.
     */
    init() {
        const onResize = () => this.resize();
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', () => {
            setTimeout(onResize, 100);
            setTimeout(onResize, 350);
            setTimeout(onResize, 550);
        });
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
            if (this.interaction.activePenId !== null || this.interaction.isDrawingPath) {
                e.preventDefault();
            }
        });

        // Clean up active pointers if window loses focus or is backgrounded
        const resetPointers = () => this.resetActivePointers();
        window.addEventListener('blur', resetPointers);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) resetPointers();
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
        const isMd = !!(window.flux && window.flux.state && window.flux.state.markdownEditorEnabled);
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
                    el.placeholder = isMd ? this.getDefaultTextPlaceholder() : this.getDefaultPlainPlaceholder();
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

    // --- PALM REJECTION & STYLUS MANAGEMENT ---

    setPalmRejectionMode(mode) {
        const valid = (mode === 'stylus' || mode === 'off') ? mode : 'auto';
        this.config.palmRejectionMode = valid;
        if (valid === 'off') {
            this.config.stylusDetected = false;
        }
    }

    setLongPressSelectEnabled(enabled) {
        this.config.longPressSelectEnabled = !!enabled;
        this.clearLongPress();
    }

    setLongPressDelay(ms) {
        const parsed = parseInt(ms, 10);
        this.config.longPressDelay = Math.min(1200, Math.max(150, Number.isFinite(parsed) ? parsed : 450));
    }

    setLongPressIndicatorMode(mode) {
        const valid = (mode === 'none' || mode === 'instant') ? mode : 'fade';
        this.config.longPressIndicatorMode = valid;
    }

    setHoldStraightenEnabled(enabled) {
        this.config.holdStraightenEnabled = !!enabled;
        if (!enabled) this.clearHoldStraighten();
    }

    setHoldStraightenDelay(ms) {
        const parsed = parseInt(ms, 10);
        this.config.holdStraightenDelay = Math.min(1200, Math.max(200, Number.isFinite(parsed) ? parsed : 500));
    }

    clearHoldStraighten() {
        const hs = this.interaction.holdStraighten;
        if (!hs) return;
        if (hs.timerId) clearTimeout(hs.timerId);
        this.interaction.holdStraighten = null;
    }

    startHoldStraightenWatch(e) {
        this.clearHoldStraighten();
        if (!this.config.holdStraightenEnabled) return;
        const delay = Math.min(1200, Math.max(200, this.config.holdStraightenDelay || 500));
        const hs = {
            pointerId: e.pointerId,
            anchorClientX: e.clientX,
            anchorClientY: e.clientY,
            snapped: false,
            timerId: null
        };
        hs.timerId = setTimeout(() => {
            if (this.interaction.holdStraighten !== hs) return;
            this.snapCurrentStrokeToLine(hs);
        }, delay);
        this.interaction.holdStraighten = hs;
    }

    updateHoldStraightenWatch(e) {
        const hs = this.interaction.holdStraighten;
        if (!hs || hs.snapped || hs.pointerId !== e.pointerId) return;
        const moved = Math.hypot(e.clientX - hs.anchorClientX, e.clientY - hs.anchorClientY);
        if (moved <= 6) return;
        hs.anchorClientX = e.clientX;
        hs.anchorClientY = e.clientY;
        if (hs.timerId) clearTimeout(hs.timerId);
        const delay = Math.min(1200, Math.max(200, this.config.holdStraightenDelay || 500));
        hs.timerId = setTimeout(() => {
            if (this.interaction.holdStraighten !== hs) return;
            this.snapCurrentStrokeToLine(hs);
        }, delay);
    }

    snapCurrentStrokeToLine(hs) {
        if (!this.interaction.isDrawingPath || !this.interaction.draggedElement) return;
        const el = this.interaction.draggedElement;
        const pts = el.points;
        if (!pts || pts.length < 2) return;

        const startPt = pts[0];
        const endPt = pts[pts.length - 1];
        const screenDist = Math.hypot(
            (endPt.x - startPt.x) * this.view.scale,
            (endPt.y - startPt.y) * this.view.scale
        );
        if (screenDist < 12) return;

        hs.snapped = true;
        hs.timerId = null;
        this.interaction.isTouchStrokeTentative = false;

        el.points = [
            { x: startPt.x, y: startPt.y },
            { x: endPt.x, y: endPt.y }
        ];
        el._path2d = null;
        this.updateElementInBlocks(el);
        this.resetActiveStrokeBuffer();

        if (navigator.vibrate) {
            try { navigator.vibrate(10); } catch (_) {}
        }
        this.render();
    }

    clearLongPress() {
        const lp = this.interaction.longPress;
        if (!lp) return;
        if (lp.timerId) clearTimeout(lp.timerId);
        if (lp.rafId) cancelAnimationFrame(lp.rafId);
        this.interaction.longPress = null;
    }

    startLongPressWatch(e, mouse) {
        this.clearLongPress();
        const delay = Math.min(1200, Math.max(150, this.config.longPressDelay || 450));
        const indicatorMode = this.config.longPressIndicatorMode || 'fade';
        const lp = {
            pointerId: e.pointerId,
            pointerType: e.pointerType || 'mouse',
            startClientX: e.clientX,
            startClientY: e.clientY,
            startWorld: { x: mouse.x, y: mouse.y },
            startTime: Date.now(),
            delay,
            indicatorMode,
            triggered: false,
            timerId: null,
            rafId: null
        };

        if (indicatorMode !== 'none') {
            const graceDelay = indicatorMode === 'instant' ? 0 : Math.min(80, Math.round(delay * 0.25));
            const tickRing = () => {
                if (this.interaction.longPress !== lp || lp.triggered) return;
                const elapsed = Date.now() - lp.startTime;
                if (elapsed >= graceDelay) {
                    this.requestRender();
                }
                if (elapsed < lp.delay) {
                    lp.rafId = requestAnimationFrame(tickRing);
                }
            };

            if (indicatorMode === 'instant') {
                this.requestRender();
            }
            lp.rafId = requestAnimationFrame(tickRing);
        }

        lp.timerId = setTimeout(() => {
            if (this.interaction.longPress !== lp) return;
            this.triggerLongPressSelection(lp);
        }, delay);

        this.interaction.longPress = lp;
    }

    triggerLongPressSelection(lp) {
        lp.triggered = true;
        if (lp.rafId) {
            cancelAnimationFrame(lp.rafId);
            lp.rafId = null;
        }
        lp.timerId = null;

        this.interaction.pendingLinkHit = null;
        this.interaction.pendingLinkDownClient = null;
        this.interaction.pendingTouchPan = null;
        this.interaction.pendingDeselectDraw = null;
        this.interaction.isPanning = false;
        this.canvas.classList.remove('panning');

        // Cleanly cancel any tentative stroke/highlight/eraser created while waiting for hold
        if (this.interaction.isDrawingPath) {
            this.clearHoldStraighten();
            const drawnEl = this.interaction.draggedElement;
            if (drawnEl) {
                const idx = this.elements.indexOf(drawnEl);
                if (idx !== -1) this.elements.splice(idx, 1);
                this.removeElementFromBlocks(drawnEl);
                this.updateZIndices();
            }
            this.interaction.isDrawingPath = false;
            this.interaction.draggedElement = null;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.isTouchStrokeTentative = false;
            this.resetActiveStrokeBuffer();
            this.invalidateStaticLayer();
        }
        if (this.interaction.isDrawingHighlight) {
            this.interaction.isDrawingHighlight = false;
            this.interaction.highlightDraft = null;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.isTouchStrokeTentative = false;
        }
        if (this.interaction.isErasingPath) {
            this.interaction.isErasingPath = false;
            this.interaction.hasErasedDuringDrag = false;
            this.interaction.prevEraserWorld = null;
            this.interaction.eraserCursorWorld = null;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.isTouchStrokeTentative = false;
            this.interaction.pendingErasedItems = [];
        }
        document.body.classList.remove('is-drawing');

        this.interaction.activePrimaryPointerId = lp.pointerId;

        if (navigator.vibrate) {
            try { navigator.vibrate(14); } catch (_) {}
        }

        const worldPt = lp.startWorld;
        let hitEl = null;
        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (this.isPointInElement(worldPt, el)) {
                hitEl = el;
                break;
            }
        }

        if (hitEl) {
            this.interaction.selectedElements = [hitEl];
            this.interaction.isSelecting = false;
            this.interaction.selectionBox = null;
            if (!hitEl.locked) {
                this.interaction.isDraggingElements = true;
                this.interaction.dragLastWorldPos = { x: worldPt.x, y: worldPt.y };
                this.interaction.dragStartWorldPos = { x: worldPt.x, y: worldPt.y };
                this.interaction.dragOffset = { x: 0, y: 0 };
                this.interaction.pendingModifyBefore = null;
                this.interaction.pendingModifyElements = null;
                this.interaction.hasMovedDuringDrag = false;
            }
        } else {
            this.interaction.selectedElements = [];
            this.interaction.isSelecting = true;
            this.interaction.pendingTapElement = null;
            this.interaction.selectionBox = {
                startX: worldPt.x,
                startY: worldPt.y,
                currentX: worldPt.x,
                currentY: worldPt.y
            };
        }

        this.interaction.longPress = null;
        this.render();
        if (window.flux) window.flux.updateEditBar();
    }

    notifyStylusActivity(isContact = false) {
        if (isContact) {
            this.interaction.lastPenActivityTime = Date.now();
        }
        if (!this.config.stylusDetected) {
            this.config.stylusDetected = true;
            try { localStorage.setItem('flux-stylus-detected', 'true'); } catch (_) {}
            if (window.flux) {
                window.flux.updateEditBar();
                if (this.config.palmRejectionMode === 'auto' && window.flux.state.activeTool === 'pen' && isContact) {
                    window.flux.showToast(typeof window.t === 'function' ? window.t('canvas.stylusDetected') : 'Stylus detected — Palm Rejection active');
                }
            }
        }
    }

    isPalmRejectionActiveForPen() {
        if (this.config.palmRejectionMode === 'stylus') return true;
        if (this.config.palmRejectionMode === 'auto') return !!this.config.stylusDetected;
        return false;
    }

    isOversizedPalmContact(e) {
        if (this.config.palmRejectionMode === 'off') return false;
        const w = e.width || 0;
        const h = e.height || 0;
        // Fingers and thumbs on iPadOS can report width up to ~75px; flat palms exceed ~95px
        return w > 95 || h > 95;
    }

    getTouchPointers() {
        const list = [];
        for (const p of this.interaction.activePointers.values()) {
            if (p.type === 'touch') list.push(p);
        }
        return list;
    }

    getNonPalmTouchPointers() {
        const list = [];
        for (const p of this.interaction.activePointers.values()) {
            if (p.type === 'touch' && !p.isPalm) list.push(p);
        }
        return list;
    }

    cleanupStaleTouches() {
        for (const [id, ptr] of this.interaction.activePointers.entries()) {
            if (ptr.type === 'touch') {
                this.interaction.activePointers.delete(id);
            }
        }
        this.interaction.isPinching = false;
        this.interaction.pinchPrevDist = 0;
        this.interaction.ignoreTouchesUntilAllUp = false;
        if (this.interaction.pendingTouchPan) {
            this.interaction.pendingTouchPan = null;
            this.canvas.classList.remove('panning');
        }
    }

    abortTentativeTouchStroke() {
        if (this.interaction.isErasingPath) {
            const erased = this.interaction.pendingErasedItems;
            if (erased && erased.length > 0) {
                for (let i = erased.length - 1; i >= 0; i--) {
                    const entry = erased[i];
                    const restored = this.cloneCleanElement(entry.el);
                    const insertAt = Math.min(Math.max(0, entry.index), this.elements.length);
                    this.elements.splice(insertAt, 0, restored);
                    this.updateElementInBlocks(restored);
                }
                this.updateZIndices();
            }
            this.interaction.isErasingPath = false;
            this.interaction.hasErasedDuringDrag = false;
            this.interaction.prevEraserWorld = null;
            this.interaction.eraserCursorWorld = null;
            this.interaction.isTouchStrokeTentative = false;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.pendingErasedItems = [];
            this.invalidateStaticLayer();
            this.render();
            return;
        }
        if (this.interaction.isDrawingHighlight) {
            this.interaction.isDrawingHighlight = false;
            this.interaction.highlightDraft = null;
            this.interaction.isTouchStrokeTentative = false;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            document.body.classList.remove('is-drawing');
            this.render();
            return;
        }
        if (!this.interaction.isDrawingPath) return;
        this.clearHoldStraighten();
        const el = this.interaction.draggedElement;
        if (el) {
            const idx = this.elements.indexOf(el);
            if (idx !== -1) this.elements.splice(idx, 1);
            this.removeElementFromBlocks(el);
            this.updateZIndices();
        }
        this.interaction.isDrawingPath = false;
        this.interaction.isTouchStrokeTentative = false;
        this.interaction.draggedElement = null;
        this.interaction.activeDrawPointerId = null;
        this.interaction.activeDrawPointerType = null;
        this.resetActiveStrokeBuffer();
        document.body.classList.remove('is-drawing');
        this.render();
    }

    resetActivePointers() {
        this.clearLongPress();
        this.clearHoldStraighten();
        if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && this.interaction.activeDrawPointerType === 'touch' && this.interaction.isTouchStrokeTentative) {
            this.abortTentativeTouchStroke();
        } else if (this.interaction.isDrawingHighlight && this.interaction.highlightDraft) {
            this.finalizeHighlightDraft(null);
        } else if (this.interaction.isDrawingPath && this.interaction.draggedElement) {
            const el = this.interaction.draggedElement;
            if (el.points && el.points.length > 2) {
                const tolerance = Math.min(0.35, 0.35 / Math.max(0.5, this.view.scale));
                const maxSegDist = 6 / Math.max(0.2, this.view.scale);
                el.points = this.simplifyPenPoints(el.points, tolerance, maxSegDist);
                this.updateElementInBlocks(el);
            }
            this.recordAdd([el]);
        } else if (this.interaction.isErasingPath && this.interaction.pendingErasedItems && this.interaction.pendingErasedItems.length > 0) {
            this.pushHistory({ type: 'delete', items: this.interaction.pendingErasedItems });
        } else if (this.interaction.isDraggingElements) {
            this.commitPendingDragOffset();
        } else if (this.interaction.hasMovedDuringDrag && this.interaction.pendingModifyBefore && this.interaction.pendingModifyElements) {
            this.recordModify(
                this.interaction.pendingModifyBefore,
                this.interaction.pendingModifyElements.map(item => this.cloneCleanElement(item))
            );
        }
        this._isTrackpadGesturing = false;
        this._gestureLastScale = 1;
        this._lastGestureEventTime = 0;
        this.interaction.activePointers.clear();
        this.interaction.activePenId = null;
        this.interaction.activeDrawPointerId = null;
        this.interaction.activeDrawPointerType = null;
        this.interaction.activePrimaryPointerId = null;
        this.interaction.pendingTouchPan = null;
        this.interaction.pendingDeselectDraw = null;
        this.interaction.isTouchStrokeTentative = false;
        if (this._zoomEndTimer) {
            clearTimeout(this._zoomEndTimer);
            this._zoomEndTimer = null;
        }
        this.interaction.ignoreTouchesUntilAllUp = false;
        this.interaction.isPinching = false;
        this.interaction.isZooming = false;
        this.interaction.isPanning = false;
        this.interaction.isDraggingHandle = false;
        this.interaction.isDraggingElements = false;
        this.interaction.isDrawingPath = false;
        this.interaction.isDrawingHighlight = false;
        this.interaction.highlightDraft = null;
        this.interaction.isErasingPath = false;
        this.interaction.hasErasedDuringDrag = false;
        this.interaction.prevEraserWorld = null;
        this.interaction.eraserCursorWorld = null;
        this.interaction.isSelecting = false;
        this.interaction.selectionBox = null;
        this.interaction.pendingTapElement = null;
        this.interaction.draggedElement = null;
        this.interaction.draggedHandle = null;
        this.interaction.pendingModifyBefore = null;
        this.interaction.pendingModifyElements = null;
        this.interaction.pendingErasedItems = [];
        this.interaction.preSelectionBackup = null;
        this.interaction.pendingLinkHit = null;
        this.interaction.pendingLinkDownClient = null;
        this.interaction.hasMovedDuringDrag = false;
        this.interaction.dragStartWorldPos = { x: 0, y: 0 };
        this.interaction.dragOffset = { x: 0, y: 0 };
        this.interaction.snappedPoint = null;
        this.resetActiveStrokeBuffer();
        document.body.classList.remove('is-drawing');
        this.canvas.classList.remove('panning');
    }

    invalidateStaticLayer() {
        this.staticCacheValid = false;
    }

    invalidateSelectionLayer(clearBuffer = false) {
        this.selectionCache.valid = false;
        if (clearBuffer && this.selectionCanvas) {
            this.selectionCanvas.width = 0;
            this.selectionCanvas.height = 0;
            this.selectionCache.bounds = null;
            this.selectionCache.fullBounds = null;
            this.selectionCache.signature = '';
        }
    }

    resetActiveStrokeBuffer() {
        if (this.activeStrokeCanvas) {
            this.activeStrokeCanvas.width = 0;
            this.activeStrokeCanvas.height = 0;
        }
        this.activeStroke.element = null;
        this.activeStroke.committedIndex = 0;
        this.activeStroke.lastPoint = null;
    }

    initActiveStrokeBuffer(el) {
        const dpr = window.devicePixelRatio || 1;
        if (this.activeStrokeCanvas.width !== this.canvas.width || this.activeStrokeCanvas.height !== this.canvas.height) {
            this.activeStrokeCanvas.width = this.canvas.width;
            this.activeStrokeCanvas.height = this.canvas.height;
        }
        this.activeStrokeCtx.setTransform(1, 0, 0, 1, 0, 0);
        this.activeStrokeCtx.clearRect(0, 0, this.activeStrokeCanvas.width, this.activeStrokeCanvas.height);
        this.activeStrokeCtx.scale(dpr, dpr);

        this.activeStroke.element = el;
        this.activeStroke.committedIndex = 0;
        this.activeStroke.lastPoint = null;
        this.activeStroke.scale = this.view.scale;
        this.activeStroke.offsetX = this.view.offsetX;
        this.activeStroke.offsetY = this.view.offsetY;
        this.activeStroke.dpr = dpr;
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

    /**
     * @method getPointerPos
     * @description Normalizes pointer coordinates relative to the canvas DOM element.
     * Handles both MouseEvent and TouchEvent.
     */
    getPointerPos(e) {
        const rect = this.canvas.getBoundingClientRect();
        let clientX = e.clientX;
        let clientY = e.clientY;

        if (e.touches && e.touches.length > 0) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else if (e.changedTouches && e.changedTouches.length > 0) {
            clientX = e.changedTouches[0].clientX;
            clientY = e.changedTouches[0].clientY;
        }

        const dpr = window.devicePixelRatio || 1;
        const logicalWidth = this.canvas.width / dpr;
        const logicalHeight = this.canvas.height / dpr;

        const scaleX = rect.width > 0 ? (logicalWidth / rect.width) : 1;
        const scaleY = rect.height > 0 ? (logicalHeight / rect.height) : 1;

        return {
            x: (clientX - rect.left) * scaleX,
            y: (clientY - rect.top) * scaleY
        };
    }

    // --- COORDINATE SYSTEMS ---
    // Screen: Pixels on the monitor (0,0 is top-left of canvas)
    // World: Infinite coordinate system where elements live
    screenToWorld(x, y) { return { x: (x - this.view.offsetX) / this.view.scale, y: (y - this.view.offsetY) / this.view.scale }; }
    worldToScreen(x, y) { return { x: x * this.view.scale + this.view.offsetX, y: y * this.view.scale + this.view.offsetY }; }

    /**
     * @method saveHistory
     * @description Snapshots the current elements array to the undo stack.
     */
    /**
     * @method cleanElementForHistory
     * @description Strips DOM instances (Image, Canvas) and runtime flags so they never
     * serialize to empty `{}` objects or break Canvas rendering upon undo/redo.
     */
    cleanElementForHistory(el) {
        if (!el) return null;
        const copy = { ...el };
        delete copy.renderedImage;
        delete copy.renderedScale;
        delete copy.renderedCrop;
        delete copy.imgObj;
        delete copy.imgObjectUrl;
        delete copy.imgNaturalWidth;
        delete copy.imgDecodedWidth;
        delete copy.isRendering;
        delete copy.isLoadingImg;
        delete copy._bounds;
        delete copy._zIndex;
        delete copy._path2d;
        delete copy._parsedBlocks;
        delete copy._parsedContentKey;
        delete copy._linkRegions;
        delete copy._liveContent;
        delete copy._liveTextAlign;
        delete copy._liveDirty;
        delete copy._renderTicket;
        delete copy._needsRerender;
        // Never duplicate multi-megabyte base64 strings in undo/redo stack for PDFs or images
        if ((copy.type === 'pdf' || copy.type === 'image') && copy.assetId && copy.src) {
            delete copy.src;
        }
        return copy;
    }

    cloneCleanElement(el) {
        if (!el) return null;
        const copy = this.cleanElementForHistory(el);
        if (copy.type === 'line') {
            copy.p1 = { x: copy.p1.x, y: copy.p1.y };
            copy.p2 = { x: copy.p2.x, y: copy.p2.y };
        } else if (copy.type === 'pen' && Array.isArray(copy.points)) {
            const pts = new Array(copy.points.length);
            for (let i = 0; i < copy.points.length; i++) {
                pts[i] = { x: copy.points[i].x, y: copy.points[i].y };
            }
            copy.points = pts;
        } else if (copy.type === 'pdf' && Array.isArray(copy.annotations)) {
            copy.annotations = JSON.parse(JSON.stringify(copy.annotations));
        }
        return copy;
    }

    simplifyPenPoints(points, tolerance = 0.35, maxSegmentDist = Infinity) {
        if (!points || points.length <= 2) return points;
        const len = points.length;
        const sqTolerance = tolerance * tolerance;
        const keep = new Uint8Array(len);
        keep[0] = 1;
        keep[len - 2] = 1;
        keep[len - 1] = 1;

        const stack = [[0, len - 1]];
        while (stack.length > 0) {
            const pair = stack.pop();
            const first = pair[0];
            const last = pair[1];
            if (last - first <= 1) continue;

            const a = points[first];
            const b = points[last];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const lenSq = dx * dx + dy * dy;

            let maxDistSq = 0;
            let index = -1;

            for (let i = first + 1; i < last; i++) {
                const p = points[i];
                let distSq;
                if (lenSq === 0) {
                    const px = p.x - a.x;
                    const py = p.y - a.y;
                    distSq = px * px + py * py;
                } else {
                    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
                    if (t <= 0) {
                        const px = p.x - a.x;
                        const py = p.y - a.y;
                        distSq = px * px + py * py;
                    } else if (t >= 1) {
                        const px = p.x - b.x;
                        const py = p.y - b.y;
                        distSq = px * px + py * py;
                    } else {
                        const projX = a.x + t * dx;
                        const projY = a.y + t * dy;
                        const px = p.x - projX;
                        const py = p.y - projY;
                        distSq = px * px + py * py;
                    }
                }
                if (distSq > maxDistSq) {
                    maxDistSq = distSq;
                    index = i;
                }
            }

            if (maxDistSq > sqTolerance && index !== -1) {
                keep[index] = 1;
                stack.push([first, index]);
                stack.push([index, last]);
            }
        }

        // Preserve intermediate points whenever gaps exceed maxSegmentDist so midpoint
        // quadratic Bezier smoothing never cuts corners or shortens stroke endings
        if (Number.isFinite(maxSegmentDist) && maxSegmentDist > 0) {
            const maxSq = maxSegmentDist * maxSegmentDist;
            let lastKeptIdx = 0;
            for (let i = 1; i < len - 1; i++) {
                if (keep[i]) {
                    lastKeptIdx = i;
                    continue;
                }
                const prev = points[lastKeptIdx];
                const curr = points[i];
                const dx = curr.x - prev.x;
                const dy = curr.y - prev.y;
                if (dx * dx + dy * dy >= maxSq) {
                    keep[i] = 1;
                    lastKeptIdx = i;
                }
            }
        }

        const result = [];
        for (let i = 0; i < len; i++) {
            if (keep[i]) result.push(points[i]);
        }
        return result;
    }

    appendSamplesToPenStroke(el, samples, minScreenDist = 1.5) {
        if (!el || !el.points) return false;
        const pts = el.points;
        let added = false;

        for (let i = 0; i < samples.length; i++) {
            const ev = samples[i];
            if (!ev || !Number.isFinite(ev.clientX) || !Number.isFinite(ev.clientY)) continue;
            const pos = this.getPointerPos(ev);
            const worldPt = this.screenToWorld(pos.x, pos.y);
            const lastPt = pts[pts.length - 1];
            if (!lastPt) {
                const newPt = { x: worldPt.x, y: worldPt.y };
                pts.push(newPt);
                this.expandPenBounds(el, newPt);
                added = true;
            } else {
                const screenDist = Math.hypot((worldPt.x - lastPt.x) * this.view.scale, (worldPt.y - lastPt.y) * this.view.scale);
                if (screenDist >= minScreenDist) {
                    const newPt = { x: worldPt.x, y: worldPt.y };
                    pts.push(newPt);
                    this.expandPenBounds(el, newPt);
                    added = true;
                }
            }
        }

        if (added) {
            el._path2d = null;
            this.updateElementInBlocks(el, true);
        }
        return added;
    }

    finalizePenStroke(e) {
        const wasSnapped = !!(this.interaction.holdStraighten && this.interaction.holdStraighten.snapped);
        this.clearHoldStraighten();
        const drawnEl = this.interaction.draggedElement;
        const pts = drawnEl ? drawnEl.points : [];
        if (drawnEl && pts && pts.length > 0) {
            if (wasSnapped && pts.length >= 2) {
                if (e && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
                    const pos = this.getPointerPos(e);
                    const worldPt = this.screenToWorld(pos.x, pos.y);
                    const liftDist = Math.hypot((worldPt.x - pts[1].x) * this.view.scale, (worldPt.y - pts[1].y) * this.view.scale);
                    if (liftDist > 4) {
                        pts[1] = { x: worldPt.x, y: worldPt.y };
                    }
                    drawnEl.points = [pts[0], pts[1]];
                    this.updateElementInBlocks(drawnEl);
                }
            } else {
                if (e) {
                    const coalesced = (typeof e.getCoalescedEvents === 'function') ? e.getCoalescedEvents() : null;
                    if (coalesced && coalesced.length > 0) {
                        this.appendSamplesToPenStroke(drawnEl, coalesced, 0.5);
                    }
                    this.appendSamplesToPenStroke(drawnEl, [e], 0.25);
                }
                if (pts.length > 2) {
                    const tolerance = Math.min(0.35, 0.35 / Math.max(0.5, this.view.scale));
                    const maxSegDist = 6 / Math.max(0.2, this.view.scale);
                    drawnEl.points = this.simplifyPenPoints(pts, tolerance, maxSegDist);
                    this.updateElementInBlocks(drawnEl);
                }
            }
            drawnEl._path2d = null;
            this.recordAdd([drawnEl]);
        }

        this.interaction.isDrawingPath = false;
        this.interaction.isTouchStrokeTentative = false;
        this.interaction.activeDrawPointerId = null;
        this.interaction.activeDrawPointerType = null;
        this.interaction.draggedElement = null;
        this.resetActiveStrokeBuffer();
        this.invalidateStaticLayer();
        document.body.classList.remove('is-drawing');

        this.render();
        if (window.flux) {
            window.flux.updateEditBar();
        }
    }

    findTextBoxAtForHighlight(worldPt) {
        const pad = 10 / Math.max(0.2, this.view.scale);
        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (el.type === 'text') {
                if (
                    worldPt.x >= el.x - pad && worldPt.x <= el.x + el.width + pad &&
                    worldPt.y >= el.y - pad && worldPt.y <= el.y + el.height + pad
                ) {
                    const raw = (el._liveContent !== undefined && el._liveContent !== null) ? el._liveContent : (el.content || '');
                    const trimmed = raw.trim();
                    if (trimmed && !this.isDefaultPlaceholderContent(raw)) {
                        return el;
                    }
                }
            } else if (
                el.type === 'image' ||
                el.type === 'pdf' ||
                (el.type === 'shape' && el.fillColor && el.fillColor !== 'transparent')
            ) {
                if (this.isPointInElement(worldPt, el)) {
                    return null;
                }
            }
        }
        return null;
    }

    getTextBoxCharLayout(el) {
        if (!el || el.type !== 'text') return [];
        const isMdEnabled = !!(window.flux && window.flux.state && window.flux.state.markdownEditorEnabled);
        const rawContent = (el._liveContent !== undefined && el._liveContent !== null)
            ? el._liveContent
            : (el.content || '');
        const trimmed = rawContent.trim();
        if (!trimmed || this.isDefaultPlaceholderContent(rawContent)) {
            return [];
        }

        const isPureDisplayMath = trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4 && trimmed.indexOf('$$', 2) === trimmed.length - 2;
        if (isPureDisplayMath || (isMdEnabled && this.contentHasMath(rawContent))) {
            return this.measureSvgTextBoxCharLayout(el, rawContent, isPureDisplayMath);
        }
        if (isMdEnabled) {
            return this.measureMarkdownCanvasCharLayout(el, rawContent);
        }
        return this.measurePlainTextCharLayout(el, rawContent);
    }

    measurePlainTextCharLayout(el, content) {
        const chars = [];
        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const baseFontSize = el.fontSize || 16;
        const sansFont = '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const font = `${baseFontSize}px ${sansFont}`;
        const mCtx = this.getMeasureCtx();
        mCtx.font = font;

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const padX = 8;
        const padY = 4;
        const maxWidth = Math.max(10, w - padX * 2);
        const lh = baseFontSize * 1.45;

        const normalized = (content || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
        const rawLines = normalized.split('\n');
        const wrappedLines = [];

        for (let i = 0; i < rawLines.length; i++) {
            const line = rawLines[i];
            if (line.length === 0) {
                wrappedLines.push({ text: '', width: 0 });
                continue;
            }
            const pieces = line.match(/\S+|\s+/g) || [line];
            let currentText = '';
            let currentW = 0;

            for (let p = 0; p < pieces.length; p++) {
                const piece = pieces[p];
                const isSpace = /^\s+$/.test(piece);
                const pw = mCtx.measureText(piece).width;

                if (isSpace) {
                    if (currentText.length === 0) {
                        if (pw <= maxWidth) {
                            currentText += piece;
                            currentW += pw;
                        }
                        continue;
                    }
                    if (currentW + pw <= maxWidth) {
                        currentText += piece;
                        currentW += pw;
                    } else {
                        wrappedLines.push({ text: currentText, width: currentW });
                        currentText = '';
                        currentW = 0;
                    }
                    continue;
                }

                if (currentText.length > 0 && currentW + pw > maxWidth) {
                    const trimmedLine = currentText.replace(/\s+$/, '');
                    wrappedLines.push({ text: trimmedLine, width: mCtx.measureText(trimmedLine).width });
                    currentText = '';
                    currentW = 0;
                }

                if (pw <= maxWidth) {
                    currentText += piece;
                    currentW += pw;
                } else {
                    const glyphs = Array.from(piece);
                    let chunk = '';
                    for (let c = 0; c < glyphs.length; c++) {
                        const testChunk = chunk + glyphs[c];
                        const testW = mCtx.measureText(testChunk).width;
                        if (chunk.length > 0 && currentW + testW > maxWidth) {
                            const fullLine = currentText + chunk;
                            wrappedLines.push({ text: fullLine, width: mCtx.measureText(fullLine).width });
                            currentText = '';
                            currentW = 0;
                            chunk = glyphs[c];
                        } else {
                            chunk = testChunk;
                        }
                    }
                    if (chunk.length > 0) {
                        currentText += chunk;
                        currentW = mCtx.measureText(currentText).width;
                    }
                }
            }
            if (currentText.length > 0) {
                wrappedLines.push({ text: currentText, width: currentW });
            }
        }

        let y = padY;
        let lineIdx = 0;
        for (let i = 0; i < wrappedLines.length; i++) {
            const line = wrappedLines[i];
            if (y > h) break;
            let x = padX;
            if (textAlign === 'center') x = padX + (maxWidth - line.width) / 2;
            else if (textAlign === 'right') x = padX + (maxWidth - line.width);

            const glyphs = Array.from(line.text);
            let curX = x;
            for (let g = 0; g < glyphs.length; g++) {
                const gw = mCtx.measureText(glyphs[g]).width;
                chars.push({
                    x: el.x + curX,
                    y: el.y + y,
                    width: Math.max(0.5, gw),
                    height: lh,
                    lineIdx
                });
                curX += gw;
            }
            if (glyphs.length > 0) lineIdx++;
            y += lh;
        }
        return chars;
    }

    measureMarkdownCanvasCharLayout(el, content) {
        const chars = [];
        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const baseFontSize = el.fontSize || 16;
        const sansFont = '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const monoFont = '"Courier New", Courier, monospace';
        const mCtx = this.getMeasureCtx();

        if (!el._parsedBlocks || el._parsedContentKey !== content) {
            el._parsedBlocks = this.parseMarkdownBlocks(content);
            el._parsedContentKey = content;
        }
        const parsedBlocks = el._parsedBlocks;

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const padX = 8;
        const padY = 4;
        const baseLh = baseFontSize * 1.45;
        const paraGap = baseFontSize * 0.5;
        const headingGap = baseFontSize * 0.45;
        const listItemGap = baseFontSize * 0.25;
        const nestedListGap = baseFontSize * 0.15;
        let lineIdx = 0;

        const buildFont = (style, size) => {
            const weight = style.bold ? 'bold ' : '';
            const italic = style.italic ? 'italic ' : '';
            const fSize = style.code ? Math.max(8, size * 0.9) : size;
            const family = style.code ? monoFont : sansFont;
            return `${italic}${weight}${fSize}px ${family}`;
        };
        const measureW = (txt, font) => {
            mCtx.font = font;
            return mCtx.measureText(txt).width;
        };

        const wrapRuns = (runs, maxWidth, fontSize) => {
            const safeMaxW = Math.max(10, maxWidth);
            const lines = [];
            let currentLine = [];
            let currentW = 0;

            const flushLine = () => {
                while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
                    currentW -= currentLine.pop().width;
                }
                lines.push({ segments: currentLine, totalWidth: Math.max(0, currentW) });
                currentLine = [];
                currentW = 0;
            };

            for (let r = 0; r < runs.length; r++) {
                const run = runs[r];
                if (run.type === 'br') {
                    flushLine();
                    continue;
                }
                const font = buildFont(run.style, fontSize);
                const codePad = run.style.code ? 4 : 0;
                const pieces = run.text.match(/\S+|\s+/g) || [];
                for (let p = 0; p < pieces.length; p++) {
                    const piece = pieces[p];
                    const isSpace = /^\s+$/.test(piece);
                    if (isSpace) {
                        if (currentLine.length === 0) continue;
                        const sw = measureW(' ', font);
                        currentLine.push({ text: ' ', width: sw, style: run.style, font, isSpace: true });
                        currentW += sw;
                        continue;
                    }
                    const pw = measureW(piece, font) + codePad;
                    if (currentLine.length > 0 && currentW + pw > safeMaxW) flushLine();
                    if (pw <= safeMaxW) {
                        currentLine.push({ text: piece, width: pw, style: run.style, font, isSpace: false, codePad });
                        currentW += pw;
                    } else {
                        const glyphs = Array.from(piece);
                        let chunk = '';
                        for (let c = 0; c < glyphs.length; c++) {
                            const testChunk = chunk + glyphs[c];
                            const testW = measureW(testChunk, font) + codePad;
                            if (chunk.length > 0 && currentW + testW > safeMaxW) {
                                const cw = measureW(chunk, font) + codePad;
                                currentLine.push({ text: chunk, width: cw, style: run.style, font, isSpace: false, codePad });
                                currentW += cw;
                                flushLine();
                                chunk = glyphs[c];
                            } else {
                                chunk = testChunk;
                            }
                        }
                        if (chunk.length > 0) {
                            const cw = measureW(chunk, font) + codePad;
                            currentLine.push({ text: chunk, width: cw, style: run.style, font, isSpace: false, codePad });
                            currentW += cw;
                        }
                    }
                }
            }
            if (currentLine.length > 0 || lines.length === 0) flushLine();
            return lines;
        };

        const emitWrappedLines = (lines, leftX, maxWidth, startY, lh, alignOverride = textAlign) => {
            let y = startY;
            for (let i = 0; i < lines.length; i++) {
                if (y > h) { y += lh; continue; }
                const line = lines[i];
                let x = leftX;
                if (alignOverride === 'center') x = leftX + (maxWidth - line.totalWidth) / 2;
                else if (alignOverride === 'right') x = leftX + (maxWidth - line.totalWidth);

                let hadChars = false;
                for (let s = 0; s < line.segments.length; s++) {
                    const seg = line.segments[s];
                    const halfPad = seg.codePad ? seg.codePad / 2 : 0;
                    let cx = x + halfPad;
                    const glyphs = Array.from(seg.text);
                    for (let g = 0; g < glyphs.length; g++) {
                        const gw = measureW(glyphs[g], seg.font);
                        chars.push({
                            x: el.x + cx,
                            y: el.y + y,
                            width: Math.max(0.5, gw),
                            height: lh,
                            lineIdx
                        });
                        cx += gw;
                        hadChars = true;
                    }
                    x += seg.width;
                }
                if (hadChars) lineIdx++;
                y += lh;
            }
            return y;
        };

        const walkList = (listBlock, depth, leftX, maxWidth, startY) => {
            let y = startY;
            const indent = depth === 0 ? baseFontSize * 1.6 : baseFontSize * 1.25;
            const listLeft = textAlign === 'left' ? leftX + indent : leftX;
            const listW = textAlign === 'left' ? Math.max(10, maxWidth - indent) : maxWidth;
            let counter = listBlock.start || 1;
            for (let i = 0; i < listBlock.items.length; i++) {
                const item = listBlock.items[i];
                let runsToWrap = item.runs;
                if (textAlign !== 'left') {
                    let prefix = listBlock.ordered ? `${counter}. ` : '• ';
                    if (item.isTask) prefix = item.isChecked ? '☑ ' : '☐ ';
                    runsToWrap = [{ type: 'text', text: prefix, style: {} }, ...item.runs];
                }
                if (runsToWrap.length > 0) {
                    const lines = wrapRuns(runsToWrap, listW, baseFontSize);
                    y = emitWrappedLines(lines, listLeft, listW, y, baseLh);
                }
                for (let n = 0; n < item.nestedLists.length; n++) {
                    y += nestedListGap;
                    y = walkList(item.nestedLists[n], depth + 1, listLeft, listW, y);
                    y += nestedListGap;
                }
                y += listItemGap;
                counter++;
            }
            return y;
        };

        const walkBlocks = (blocks, leftX, maxWidth, startY) => {
            let y = startY;
            for (let idx = 0; idx < blocks.length; idx++) {
                const blk = blocks[idx];
                if (blk.type === 'paragraph') {
                    y = emitWrappedLines(wrapRuns(blk.runs, maxWidth, baseFontSize), leftX, maxWidth, y, baseLh);
                    y += paraGap;
                } else if (blk.type === 'heading') {
                    let hSize = baseFontSize;
                    if (blk.level === 1) hSize = baseFontSize * 1.5;
                    else if (blk.level === 2) hSize = baseFontSize * 1.3;
                    else if (blk.level === 3) hSize = baseFontSize * 1.1;
                    const hLh = Math.max(baseFontSize * 1.25, hSize * 1.25);
                    y = emitWrappedLines(wrapRuns(blk.runs, maxWidth, hSize), leftX, maxWidth, y, hLh);
                    y += headingGap;
                } else if (blk.type === 'list') {
                    y = walkList(blk, 0, leftX, maxWidth, y);
                    y += paraGap;
                } else if (blk.type === 'blockquote') {
                    const bPad = 10;
                    const bLeft = textAlign === 'right' ? leftX : leftX + bPad + 3;
                    const bWidth = textAlign === 'center'
                        ? Math.max(10, maxWidth - (bPad + 2) * 2)
                        : Math.max(10, maxWidth - bPad - 3);
                    const endY = walkBlocks(blk.blocks, bLeft, bWidth, y);
                    const barBottom = Math.max(y + baseLh, endY - paraGap);
                    y = barBottom + paraGap;
                } else if (blk.type === 'codeblock') {
                    const codeSize = Math.max(8, baseFontSize * 0.9);
                    const codeLh = codeSize * 1.45;
                    const codeFont = buildFont({ code: true }, baseFontSize);
                    const boxPad = 8;
                    const innerW = Math.max(10, maxWidth - boxPad * 2);
                    const wrappedLines = [];
                    for (let rl = 0; rl < blk.rawLines.length; rl++) {
                        const lineStr = blk.rawLines[rl];
                        if (lineStr.length === 0) {
                            wrappedLines.push({ segments: [], totalWidth: 0 });
                            continue;
                        }
                        const glyphs = Array.from(lineStr);
                        let chunk = '';
                        for (let c = 0; c < glyphs.length; c++) {
                            const test = chunk + glyphs[c];
                            if (chunk.length > 0 && measureW(test, codeFont) > innerW) {
                                const cw = measureW(chunk, codeFont);
                                wrappedLines.push({ segments: [{ text: chunk, width: cw, style: { code: false }, font: codeFont, isSpace: false }], totalWidth: cw });
                                chunk = glyphs[c];
                            } else {
                                chunk = test;
                            }
                        }
                        if (chunk.length > 0) {
                            const cw = measureW(chunk, codeFont);
                            wrappedLines.push({ segments: [{ text: chunk, width: cw, style: { code: false }, font: codeFont, isSpace: false }], totalWidth: cw });
                        }
                    }
                    const boxH = wrappedLines.length * codeLh + boxPad * 2;
                    emitWrappedLines(wrappedLines, leftX + boxPad, innerW, y + boxPad, codeLh);
                    y += boxH + paraGap;
                } else if (blk.type === 'table') {
                    const numCols = Math.max(1, ...blk.rows.map(r => r.cells.length));
                    const cellPadX = Math.max(6, Math.round(baseFontSize * 0.55));
                    const cellPadY = Math.max(4, Math.round(baseFontSize * 0.35));
                    const cellLh = baseLh;

                    const measureSingleLineW = (runs) => {
                        let maxW = 0, lw = 0;
                        for (let r = 0; r < runs.length; r++) {
                            const run = runs[r];
                            if (run.type === 'br') { if (lw > maxW) maxW = lw; lw = 0; continue; }
                            lw += measureW(run.text, buildFont(run.style, baseFontSize)) + (run.style.code ? 4 : 0);
                        }
                        return Math.max(maxW, lw);
                    };

                    const colNatWidths = new Array(numCols).fill(baseFontSize * 2);
                    for (let r = 0; r < blk.rows.length; r++) {
                        for (let c = 0; c < numCols; c++) {
                            const cell = blk.rows[r].cells[c];
                            if (!cell) continue;
                            const cw = measureSingleLineW(cell.runs) + cellPadX * 2;
                            if (cw > colNatWidths[c]) colNatWidths[c] = cw;
                        }
                    }

                    const totalNatW = colNatWidths.reduce((s, v) => s + v, 0);
                    let colWidths, tableW;
                    if (totalNatW <= maxWidth) {
                        colWidths = colNatWidths;
                        tableW = totalNatW;
                    } else {
                        tableW = maxWidth;
                        const minColW = Math.min(maxWidth / numCols, Math.max(baseFontSize * 2.2, cellPadX * 2 + baseFontSize));
                        const remW = Math.max(0, maxWidth - minColW * numCols);
                        const ex = colNatWidths.map(v => Math.max(0, v - minColW));
                        const totEx = ex.reduce((s, v) => s + v, 0);
                        colWidths = colNatWidths.map((_, c) => minColW + (totEx > 0 ? remW * (ex[c] / totEx) : remW / numCols));
                    }

                    let tableX = leftX;
                    if (textAlign === 'center') tableX = leftX + (maxWidth - tableW) / 2;
                    else if (textAlign === 'right') tableX = leftX + (maxWidth - tableW);

                    let curRowY = y;
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        const rowCellsLines = [];
                        let maxLines = 1;
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            const innerCellW = Math.max(8, colWidths[c] - cellPadX * 2);
                            const lines = cell ? wrapRuns(cell.runs, innerCellW, baseFontSize) : [{ segments: [], totalWidth: 0 }];
                            rowCellsLines.push(lines);
                            if (lines.length > maxLines) maxLines = lines.length;
                        }
                        const rowH = maxLines * cellLh + cellPadY * 2;
                        let cellX = tableX;
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            const cellLines = rowCellsLines[c];
                            if (cell && cellLines.length > 0) {
                                const innerCellW = Math.max(8, colWidths[c] - cellPadX * 2);
                                const cellStartY = curRowY + (rowH - cellLines.length * cellLh) / 2;
                                emitWrappedLines(cellLines, cellX + cellPadX, innerCellW, cellStartY, cellLh, cell.align || 'left');
                            }
                            cellX += colWidths[c];
                        }
                        curRowY += rowH;
                    }
                    y = curRowY + paraGap;
                } else if (blk.type === 'hr') {
                    y += baseFontSize * 0.7 + paraGap;
                }
            }
            return y;
        };

        walkBlocks(parsedBlocks, padX, Math.max(1, w - padX * 2), padY);
        return chars;
    }

    measureSvgTextBoxCharLayout(el, content, isPureDisplayMath) {
        const chars = [];
        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const fontSize = el.fontSize || 16;
        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const fontFamily = '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const lh = fontSize * 1.45;
        const em05 = fontSize * 0.5;
        const em045 = fontSize * 0.45;
        const em025 = fontSize * 0.25;
        const em015 = fontSize * 0.15;
        const indent = fontSize * 1.6;
        const indentNested = fontSize * 1.25;
        const justifyVal = textAlign === 'center' ? 'center' : (textAlign === 'right' ? 'flex-end' : 'flex-start');

        let htmlContent = '';
        if (isPureDisplayMath) {
            const rawLatex = content.trim().substring(2, content.trim().length - 2).trim();
            htmlContent = `<div class="pure-formula-container">${this.renderLatexSnippet(rawLatex, true)}</div>`;
        } else {
            htmlContent = this.processMarkdownWithMath(content);
        }

        const katexCSS = (window.flux && window.flux.katexBaseCSS) ? window.flux.katexBaseCSS : '';
        const host = document.createElement('div');
        host.style.cssText = `position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;width:${w}px;height:${h}px;overflow:hidden;`;

        const styleEl = document.createElement('style');
        styleEl.textContent = `
            ${katexCSS}
            .flux-measure-root {
                font-family: ${fontFamily};
                font-size: ${fontSize}px;
                line-height: ${lh}px;
                text-align: ${textAlign};
                width: ${w}px;
                height: ${h}px;
                overflow: hidden;
                word-wrap: break-word;
                overflow-wrap: break-word;
                word-break: break-word;
                box-sizing: border-box;
                padding: 4px 8px;
                letter-spacing: 0px;
                word-spacing: 0px;
                font-variant-ligatures: none;
            }
            .flux-measure-root p { margin: 0 0 ${em05}px 0; padding: 0; text-align: ${textAlign}; }
            .flux-measure-root h1, .flux-measure-root h2, .flux-measure-root h3,
            .flux-measure-root h4, .flux-measure-root h5, .flux-measure-root h6 {
                margin: 0 0 ${em045}px 0; padding: 0; font-weight: 600;
                line-height: ${fontSize * 1.25}px; text-align: ${textAlign};
            }
            .flux-measure-root h1 { font-size: ${fontSize * 1.5}px; }
            .flux-measure-root h2 { font-size: ${fontSize * 1.3}px; }
            .flux-measure-root h3 { font-size: ${fontSize * 1.1}px; }
            .flux-measure-root ul, .flux-measure-root ol {
                margin: 0 0 ${em05}px 0; padding: 0;
                padding-left: ${textAlign === 'left' ? indent + 'px' : '0'};
                text-align: ${textAlign};
                ${textAlign !== 'left' ? 'list-style-position: inside;' : 'list-style-position: outside;'}
            }
            .flux-measure-root ul ul, .flux-measure-root ol ol,
            .flux-measure-root ul ol, .flux-measure-root ol ul {
                margin: ${em015}px 0;
                padding-left: ${indentNested}px;
            }
            .flux-measure-root li { margin: 0 0 ${em025}px 0; padding: 0; line-height: ${lh}px; }
            .flux-measure-root blockquote {
                ${textAlign === 'right'
                    ? 'border-right: 3px solid currentColor; padding-right: 10px; padding-left: 0;'
                    : textAlign === 'center'
                    ? 'border-left: 2px solid currentColor; border-right: 2px solid currentColor; padding: 0 10px;'
                    : 'border-left: 3px solid currentColor; padding-left: 10px;'
                }
                margin: 0 0 ${em05}px 0; text-align: ${textAlign};
            }
            .flux-measure-root code { font-family: 'Courier New', Courier, monospace; font-size: ${fontSize * 0.9}px; padding: 2px 4px; }
            .flux-measure-root pre { padding: 8px; margin: 0 0 ${em05}px 0; white-space: pre-wrap; word-break: break-word; text-align: left; }
            .flux-measure-root hr { border: none; border-top: 1px solid currentColor; margin: ${em045}px 0; }
            .flux-measure-root table { border-collapse: collapse; width: auto; max-width: 100%; margin: 0 ${textAlign === 'right' ? '0' : 'auto'} ${em05}px ${textAlign === 'left' ? '0' : 'auto'}; font-size: ${fontSize}px; line-height: ${lh}px; }
            .flux-measure-root th, .flux-measure-root td { border: 1px solid currentColor; padding: ${Math.max(4, Math.round(fontSize * 0.35))}px ${Math.max(6, Math.round(fontSize * 0.55))}px; }
            .flux-measure-root .pure-formula-container,
            .flux-measure-root .katex-block-wrapper { display: flex; justify-content: ${justifyVal}; align-items: center; width: 100%; margin: ${em045}px 0; }
            .flux-measure-root .katex-display { display: block; margin: ${em025}px 0; width: 100%; text-align: ${textAlign}; }
            .flux-measure-root .katex { font-size: ${fontSize * 1.05}px; line-height: ${fontSize * 1.2}px; }
            .flux-measure-root .katex .katex-html { line-height: ${fontSize * 1.2}px; }
            .flux-measure-root .katex-mathml { display: none !important; }
        `;

        const root = document.createElement('div');
        root.className = 'flux-measure-root';
        root.innerHTML = htmlContent;
        host.appendChild(styleEl);
        host.appendChild(root);
        document.body.appendChild(host);

        try {
            const rootRect = root.getBoundingClientRect();
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
            const range = document.createRange();
            let node;
            let lineIdx = 0;
            let prevMidY = null;
            let prevLineH = lh;

            while ((node = walker.nextNode())) {
                if (!node.nodeValue || !node.parentElement) continue;
                if (node.parentElement.closest('.katex-mathml')) continue;
                const val = node.nodeValue;
                for (let i = 0; i < val.length; i++) {
                    range.setStart(node, i);
                    range.setEnd(node, i + 1);
                    const rects = range.getClientRects();
                    for (let r = 0; r < rects.length; r++) {
                        const rect = rects[r];
                        if (rect.width < 0.2 || rect.height < 0.2) continue;
                        const rx = rect.left - rootRect.left;
                        const ry = rect.top - rootRect.top;
                        if (rx > w || ry > h || rx + rect.width < 0 || ry + rect.height < 0) continue;

                        const midY = ry + rect.height / 2;
                        if (prevMidY !== null && Math.abs(midY - prevMidY) > Math.max(prevLineH, rect.height) * 0.65) {
                            lineIdx++;
                            prevMidY = midY;
                            prevLineH = rect.height;
                        } else if (prevMidY === null) {
                            prevMidY = midY;
                            prevLineH = rect.height;
                        }

                        chars.push({
                            x: el.x + Math.max(0, rx),
                            y: el.y + Math.max(0, ry),
                            width: rect.width,
                            height: rect.height,
                            lineIdx
                        });
                    }
                }
            }
        } finally {
            host.remove();
        }
        return chars;
    }

    findNearestCharIndex(chars, worldPt, maxDistWorld = Infinity) {
        if (!chars || chars.length === 0 || !worldPt) return -1;
        let bestIdx = -1;
        let bestOnLine = false;
        let bestDy = Infinity;
        let bestDist = Infinity;

        for (let i = 0; i < chars.length; i++) {
            const c = chars[i];
            const dx = worldPt.x < c.x ? (c.x - worldPt.x) : (worldPt.x > c.x + c.width ? (worldPt.x - (c.x + c.width)) : 0);
            const dy = worldPt.y < c.y ? (c.y - worldPt.y) : (worldPt.y > c.y + c.height ? (worldPt.y - (c.y + c.height)) : 0);
            const dist = Math.hypot(dx, dy);
            if (dist > maxDistWorld) continue;

            const onLine = dy <= 2;
            if (onLine && !bestOnLine) {
                bestOnLine = true;
                bestDy = dy;
                bestDist = dist;
                bestIdx = i;
            } else if (onLine === bestOnLine) {
                if (dy + 1 < bestDy || (Math.abs(dy - bestDy) <= 1 && dist < bestDist)) {
                    bestDy = dy;
                    bestDist = dist;
                    bestIdx = i;
                }
            }
        }
        return bestIdx;
    }

    computeTextHighlightRects(chars, startIdx, endIdx) {
        if (!chars || chars.length === 0 || startIdx < 0 || endIdx < 0) return [];
        const lo = Math.min(startIdx, endIdx);
        const hi = Math.max(startIdx, endIdx);
        const lines = new Map();

        for (let i = lo; i <= hi; i++) {
            const c = chars[i];
            let arr = lines.get(c.lineIdx);
            if (!arr) {
                arr = [];
                lines.set(c.lineIdx, arr);
            }
            arr.push(c);
        }

        const result = [];
        for (const arr of lines.values()) {
            arr.sort((a, b) => a.x - b.x);
            let acc = { x: arr[0].x, y: arr[0].y, width: arr[0].width, height: arr[0].height };
            for (let k = 1; k < arr.length; k++) {
                const next = arr[k];
                const gap = next.x - (acc.x + acc.width);
                const maxGap = Math.max(acc.height, next.height) * 2.5;
                if (gap <= maxGap) {
                    const minX = Math.min(acc.x, next.x);
                    const minY = Math.min(acc.y, next.y);
                    const maxX = Math.max(acc.x + acc.width, next.x + next.width);
                    const maxY = Math.max(acc.y + acc.height, next.y + next.height);
                    acc = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
                } else {
                    result.push(acc);
                    acc = { x: next.x, y: next.y, width: next.width, height: next.height };
                }
            }
            result.push(acc);
        }
        return result;
    }

    updateHighlightDraft(currentWorld) {
        const draft = this.interaction.highlightDraft;
        if (!draft || !currentWorld) return;

        if (draft.highlightMode === 'text') {
            if (!draft.charLayout || draft.charLayout.length === 0) return;
            const endIdx = this.findNearestCharIndex(draft.charLayout, currentWorld);
            if (endIdx !== -1) {
                draft.endIdx = endIdx;
                draft.rects = this.computeTextHighlightRects(draft.charLayout, draft.startIdx, draft.endIdx);
            }
            return;
        }

        if (draft.highlightMode === 'line') {
            const h = Math.max(4, draft.lineHeight || 24);
            draft.x = Math.min(draft.startX, currentWorld.x);
            draft.width = Math.abs(currentWorld.x - draft.startX);
            draft.y = draft.startY - h / 2;
            draft.height = h;
        } else {
            draft.x = Math.min(draft.startX, currentWorld.x);
            draft.y = Math.min(draft.startY, currentWorld.y);
            draft.width = Math.abs(currentWorld.x - draft.startX);
            draft.height = Math.abs(currentWorld.y - draft.startY);
        }
    }

    finalizeHighlightDraft(e) {
        const draft = this.interaction.highlightDraft;
        if (draft && e && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
            const pos = this.getPointerPos(e);
            const worldPt = this.screenToWorld(pos.x, pos.y);
            this.updateHighlightDraft(worldPt);
        }

        const minDragWorld = 2 / Math.max(0.1, this.view.scale);
        if (draft && draft.highlightMode === 'text') {
            const rects = Array.isArray(draft.rects) ? draft.rects : [];
            const createdList = [];
            for (let i = 0; i < rects.length; i++) {
                const r = rects[i];
                if (r.width > minDragWorld && r.height > 0.5) {
                    const hl = {
                        id: this.generateElementId(),
                        type: 'highlight',
                        highlightMode: 'text',
                        x: r.x,
                        y: r.y,
                        width: r.width,
                        height: r.height,
                        color: draft.color,
                        isAutoColor: !!draft.isAutoColor,
                        opacity: draft.opacity
                    };
                    this.elements.push(hl);
                    hl._zIndex = this.elements.length - 1;
                    this.updateElementInBlocks(hl);
                    createdList.push(hl);
                }
            }
            if (createdList.length > 0) {
                this.recordAdd(createdList);
                this.invalidateStaticLayer();
            }
        } else if (draft && draft.width > minDragWorld && (draft.highlightMode === 'line' || draft.height > minDragWorld)) {
            const created = {
                id: this.generateElementId(),
                type: 'highlight',
                highlightMode: draft.highlightMode === 'line' ? 'line' : 'rect',
                x: draft.x,
                y: draft.y,
                width: draft.width,
                height: draft.height,
                color: draft.color,
                isAutoColor: !!draft.isAutoColor,
                opacity: draft.opacity
            };
            this.elements.push(created);
            created._zIndex = this.elements.length - 1;
            this.updateElementInBlocks(created);
            this.recordAdd([created]);
            this.invalidateStaticLayer();
        }

        this.interaction.isDrawingHighlight = false;
        this.interaction.highlightDraft = null;
        this.interaction.isTouchStrokeTentative = false;
        this.interaction.activeDrawPointerId = null;
        this.interaction.activeDrawPointerType = null;
        document.body.classList.remove('is-drawing');

        this.render();
        if (window.flux) {
            window.flux.updateEditBar();
        }
    }

    pushHistory(cmd) {
        if (!cmd) return;
        this.history.undoStack.push(cmd);
        this.history.redoStack = [];
        if (this.history.undoStack.length > this.history.maxDepth) {
            this.history.undoStack.shift();
        }
        if (window.flux) {
            window.flux.syncHistoryUI();
            if (window.flux.markContentModified) window.flux.markContentModified();
            else window.flux.scheduleAutoSave();
        }
    }

    recordAdd(elements) {
        if (!elements || elements.length === 0) return;
        const items = [];
        for (let i = 0; i < elements.length; i++) {
            const el = elements[i];
            const idx = this.elements.indexOf(el);
            if (idx !== -1) {
                items.push({ index: idx, el: this.cloneCleanElement(el) });
            }
        }
        if (items.length > 0) {
            this.pushHistory({ type: 'add', items });
        }
    }

    recordModify(beforeList, afterList) {
        if (!beforeList || !afterList || beforeList.length === 0) return;
        const items = [];
        const len = Math.min(beforeList.length, afterList.length);
        for (let i = 0; i < len; i++) {
            if (beforeList[i] && afterList[i]) {
                items.push({ before: beforeList[i], after: afterList[i] });
            }
        }
        if (items.length > 0) {
            this.pushHistory({ type: 'modify', items });
        }
    }

    recordReorder(fromIndex, toIndex) {
        if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
        this.pushHistory({ type: 'reorder', fromIndex, toIndex });
    }

    applyHistoryCommand(cmd, isUndo) {
        if (!cmd) return;

        if (cmd.type === 'add') {
            if (isUndo) {
                for (let i = cmd.items.length - 1; i >= 0; i--) {
                    const item = cmd.items[i];
                    const idx = this.elements.findIndex(e => e.id === item.el.id);
                    if (idx !== -1) {
                        const liveEl = this.elements[idx];
                        item.index = idx;
                        item.el = this.cloneCleanElement(liveEl);
                        this.removeElementFromBlocks(liveEl);
                        this.releaseElementBitmap(liveEl);
                        this.elements.splice(idx, 1);
                    }
                }
                this.updateZIndices();
            } else {
                for (let i = 0; i < cmd.items.length; i++) {
                    const item = cmd.items[i];
                    const restored = this.cloneCleanElement(item.el);
                    const insertAt = Math.min(Math.max(0, item.index), this.elements.length);
                    this.elements.splice(insertAt, 0, restored);
                    this.updateElementInBlocks(restored);
                }
                this.updateZIndices();
            }
        } else if (cmd.type === 'delete') {
            if (isUndo) {
                for (let i = cmd.items.length - 1; i >= 0; i--) {
                    const item = cmd.items[i];
                    const restored = this.cloneCleanElement(item.el);
                    const insertAt = Math.min(Math.max(0, item.index), this.elements.length);
                    this.elements.splice(insertAt, 0, restored);
                    this.updateElementInBlocks(restored);
                }
                this.updateZIndices();
            } else {
                for (let i = 0; i < cmd.items.length; i++) {
                    const item = cmd.items[i];
                    const idx = this.elements.findIndex(e => e.id === item.el.id);
                    if (idx !== -1) {
                        const liveEl = this.elements[idx];
                        item.index = idx;
                        this.removeElementFromBlocks(liveEl);
                        this.releaseElementBitmap(liveEl);
                        this.elements.splice(idx, 1);
                    }
                }
                this.updateZIndices();
            }
        } else if (cmd.type === 'modify') {
            for (let i = 0; i < cmd.items.length; i++) {
                const item = cmd.items[i];
                const target = isUndo ? item.before : item.after;
                const idx = this.elements.findIndex(e => e.id === target.id);
                if (idx !== -1) {
                    const oldEl = this.elements[idx];
                    this.removeElementFromBlocks(oldEl);
                    this.releaseElementBitmap(oldEl);
                    const restored = this.cloneCleanElement(target);
                    restored._zIndex = idx;
                    this.elements[idx] = restored;
                    this.updateElementInBlocks(restored);
                }
            }
        } else if (cmd.type === 'reorder') {
            const src = isUndo ? cmd.toIndex : cmd.fromIndex;
            const dst = isUndo ? cmd.fromIndex : cmd.toIndex;
            if (src >= 0 && src < this.elements.length && dst >= 0 && dst < this.elements.length) {
                const moved = this.elements.splice(src, 1)[0];
                this.elements.splice(dst, 0, moved);
                this.updateZIndices();
            }
        }
    }

    undo() {
        if (this.history.undoStack.length === 0) return;
        const cmd = this.history.undoStack.pop();
        this.history.redoStack.push(cmd);

        this.applyHistoryCommand(cmd, true);
        this.interaction.selectedElements = [];
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer(true);
        this.render();

        if (window.flux) {
            window.flux.syncHistoryUI();
            window.flux.updateEditBar();
            if (window.flux.markContentModified) window.flux.markContentModified();
            else window.flux.scheduleAutoSave();
        }
    }

    redo() {
        if (this.history.redoStack.length === 0) return;
        const cmd = this.history.redoStack.pop();
        this.history.undoStack.push(cmd);

        this.applyHistoryCommand(cmd, false);
        this.interaction.selectedElements = [];
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer(true);
        this.render();

        if (window.flux) {
            window.flux.syncHistoryUI();
            window.flux.updateEditBar();
            if (window.flux.markContentModified) window.flux.markContentModified();
            else window.flux.scheduleAutoSave();
        }
    }

    // --- ELEMENT CREATION METHODS ---
    // These methods create specific element types and push them to the array.

    getVisibleCenterScreen() {
        const w = this.canvas.clientWidth || this._lastWindowWidth || window.innerWidth;
        const h = this.canvas.clientHeight || this._lastWindowHeight || window.innerHeight;
        let sx = w / 2;
        let sy = h / 2;

        if (window.flux && window.flux.pdfViewer && window.flux.pdfViewer.isSplit()) {
            const sm = window.flux.pdfViewer.state.splitMode;
            if (sm === 'left') sx = w * 0.75;
            else if (sm === 'right') sx = w * 0.25;
            else if (sm === 'top') sy = h * 0.75;
            else if (sm === 'bottom') sy = h * 0.25;
        } else if (window.flux && window.flux.isEditorSplit && window.flux.isEditorSplit()) {
            const sm = window.flux.state.editorSplitMode;
            if (sm === 'left') sx = w * 0.75;
            else if (sm === 'right') sx = w * 0.25;
            else if (sm === 'top') sy = h * 0.75;
            else if (sm === 'bottom') sy = h * 0.25;
        }

        return { x: sx, y: sy };
    }

    addLine(color, snapAngle = false, snapEndpoints = false, isAutoColor = true) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newLine = { 
            id: this.generateElementId(), 
            type: 'line', 
            p1: { x: center.x - 50, y: center.y }, 
            p2: { x: center.x + 50, y: center.y }, 
            color, 
            isAutoColor: !!isAutoColor, 
            width: 3, 
            strokeWidth: 3,
            dashStyle: 'solid', 
            arrowStart: false, 
            arrowEnd: false,
            snapAngle: !!snapAngle,
            snapEndpoints: !!snapEndpoints
        };

        this.elements.push(newLine); 
        newLine._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newLine);
        this.recordAdd([newLine]);
        this.interaction.selectedElements = [newLine]; 
        this.invalidateStaticLayer();
        this.render(); 
        
        if(window.flux) window.flux.updateEditBar();
    }

    snapLineEndpoints(el) {
        if (!el || el.type !== 'line' || el.locked) return;
        const snapThreshold = 30 / this.view.scale;

        ['p1', 'p2'].forEach(key => {
            let closestDist = Infinity;
            let bestTarget = null;
            for (let i = 0; i < this.elements.length; i++) {
                const other = this.elements[i];
                if (other === el || other.type !== 'line') continue;
                [other.p1, other.p2].forEach(pt => {
                    const d = Math.hypot(el[key].x - pt.x, el[key].y - pt.y);
                    if (d <= snapThreshold && d < closestDist) {
                        closestDist = d;
                        bestTarget = pt;
                    }
                });
            }
            if (bestTarget) {
                el[key].x = bestTarget.x;
                el[key].y = bestTarget.y;
            }
        });
    }

    /**
     * @method snapLineTo45
     * @description Snaps a line to the nearest 45-degree angle (horizontal, vertical, or 45° diagonal)
     * keeping p1 as the origin anchor point.
     * @param {Object} el - The line element to snap.
     */
    snapLineTo45(el) {
        if (!el || el.type !== 'line' || el.locked) return;
        const dx = el.p2.x - el.p1.x;
        const dy = el.p2.y - el.p1.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.001) return;

        const angle = Math.atan2(dy, dx);
        const step = Math.PI / 4;
        const normMod = ((Math.round(angle / step) % 8) + 8) % 8;

        if (normMod === 0) {
            el.p2.x = el.p1.x + dist;
            el.p2.y = el.p1.y;
        } else if (normMod === 2) {
            el.p2.x = el.p1.x;
            el.p2.y = el.p1.y + dist;
        } else if (normMod === 4) {
            el.p2.x = el.p1.x - dist;
            el.p2.y = el.p1.y;
        } else if (normMod === 6) {
            el.p2.x = el.p1.x;
            el.p2.y = el.p1.y - dist;
        } else {
            const dDiag = dist / Math.SQRT2;
            const sx = (normMod === 1 || normMod === 7) ? 1 : -1;
            const sy = (normMod === 1 || normMod === 3) ? 1 : -1;
            el.p2.x = el.p1.x + sx * dDiag;
            el.p2.y = el.p1.y + sy * dDiag;
        }
    }

    startPath(color, isAutoColor = true, width = 3, dashStyle = 'solid', opacity = 1) {
        const cleanOpacity = (typeof opacity === 'number' && Number.isFinite(opacity))
            ? Math.min(1, Math.max(0.05, opacity))
            : 1;
        const newLine = { 
            id: this.generateElementId(), 
            type: 'pen', 
            points: [], 
            color, 
            isAutoColor: !!isAutoColor, 
            width: width, 
            strokeWidth: width,
            dashStyle: dashStyle,
            opacity: cleanOpacity
        };
        
        this.elements.push(newLine); 
        newLine._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newLine);
        this.interaction.draggedElement = newLine; 
        this.interaction.isDrawingPath = true;
        document.body.classList.add('is-drawing');
    }

    addShape(shapeType, color, isAutoColor = true, fillColor = 'transparent', isAutoFill = false) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newShape = { 
            id: this.generateElementId(), 
            type: 'shape', 
            shapeType, 
            x: center.x - 100, 
            y: center.y - 100, 
            width: 200, 
            height: 200, 
            color, 
            fillColor: fillColor || 'transparent', 
            isAutoColor: !!isAutoColor, 
            isAutoFill: !!isAutoFill, 
            strokeWidth: 3, 
            dashStyle: 'solid' 
        };
        
        this.elements.push(newShape); 
        newShape._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newShape);
        this.recordAdd([newShape]);
        this.interaction.selectedElements = [newShape]; 
        this.invalidateStaticLayer();
        this.render(); 
        
        if(window.flux) window.flux.updateEditBar();
    }

    addText(color, isAutoColor = true) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const isMd = !!(window.flux && window.flux.state && window.flux.state.markdownEditorEnabled);
        const newText = { 
            id: this.generateElementId(), 
            type: 'text', 
            content: "", 
            placeholder: isMd ? this.getDefaultTextPlaceholder() : this.getDefaultPlainPlaceholder(),
            x: center.x - 125, 
            y: center.y - 75, 
            width: 250, 
            height: 150, 
            color, 
            isAutoColor: !!isAutoColor, 
            fontSize: 16, 
            textAlign: 'left',
            renderedImage: null 
        };

        this.elements.push(newText); 
        newText._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newText);
        this.recordAdd([newText]);
        this.interaction.selectedElements = [newText]; 
        this.invalidateStaticLayer();
        this.render(); 
        
        if(window.flux) window.flux.updateEditBar();
    }

    addTextWithContent(content, color, isAutoColor = true) {
        const normalized = String(content || '').replace(/\r\n?/g, '\n');
        const trimmed = normalized.trim();
        const isPureMath = trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4 && trimmed.indexOf('$$', 2) === trimmed.length - 2;

        const fontSize = 16;
        const lines = normalized.split('\n');
        const maxLineLen = Math.max(...lines.map(l => l.length), 1);
        const width = Math.min(520, Math.max(250, Math.round(maxLineLen * 9.5 + 32)));
        const charsPerLine = Math.max(20, Math.floor((width - 24) / 9.2));
        let totalLines = 0;
        for (let i = 0; i < lines.length; i++) {
            totalLines += Math.max(1, Math.ceil(lines[i].length / charsPerLine));
        }
        const height = Math.min(600, Math.max(90, Math.round(totalLines * (fontSize * 1.55) + 28)));

        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newText = {
            id: this.generateElementId(),
            type: 'text',
            content: normalized,
            placeholder: this.getDefaultTextPlaceholder(),
            x: center.x - width / 2,
            y: center.y - height / 2,
            width,
            height,
            color,
            isAutoColor: !!isAutoColor,
            fontSize,
            textAlign: isPureMath ? 'center' : 'left',
            renderedImage: null
        };

        this.elements.push(newText);
        newText._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newText);
        this.recordAdd([newText]);
        this.interaction.selectedElements = [newText];
        this.invalidateStaticLayer();
        this.render();

        if (window.flux) window.flux.updateEditBar();
    }

    addFormula(color, isAutoColor = true) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newFormula = { 
            id: this.generateElementId(), 
            type: 'text', 
            content: "$$ x = 0 $$", 
            x: center.x - 100, 
            y: center.y - 50, 
            width: 200, 
            height: 100, 
            color, 
            isAutoColor: !!isAutoColor, 
            fontSize: 16, 
            textAlign: 'center',
            renderedImage: null 
        };
        
        this.elements.push(newFormula); 
        newFormula._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newFormula);
        this.recordAdd([newFormula]);
        this.interaction.selectedElements = [newFormula]; 
        this.invalidateStaticLayer();
        this.render(); 
        
        if(window.flux) window.flux.updateEditBar();
    }

    addImage(src, assetId = null, blob = null) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newImg = {
            id: this.generateElementId(),
            type: 'image',
            assetId: assetId || null,
            x: center.x - 150,
            y: center.y - 150,
            width: 300,
            height: 300,
            imgObj: null,
            imgObjectUrl: null
        };
        if (!assetId && src) {
            newImg.src = src;
        }

        let objectUrl = null;
        let imgSource = src || null;
        if (blob instanceof Blob) {
            objectUrl = URL.createObjectURL(blob);
            imgSource = objectUrl;
        }

        if (imgSource) {
            newImg.isLoadingImg = true;
            // Preload image to calculate aspect ratio, downscale for RAM efficiency, and keep centered
            const temp = new Image();
            temp.onload = () => {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                if (!this.elements.includes(newImg)) {
                    this.disposeBitmapRef(temp);
                    newImg.isLoadingImg = false;
                    return;
                }
                const ratio = (temp.naturalWidth || temp.width) / Math.max(1, temp.naturalHeight || temp.height);
                if (ratio > 1) newImg.height = newImg.width / ratio;
                else newImg.width = newImg.height * ratio;
                newImg.x = center.x - newImg.width / 2;
                newImg.y = center.y - newImg.height / 2;

                const targetW = this.getImageTargetWidth(newImg);
                const downscaled = this.createDownscaledBitmapFromImage(temp, targetW);
                if (downscaled && downscaled.ref) {
                    if (downscaled.ref !== temp) {
                        this.disposeBitmapRef(temp);
                    }
                    newImg.imgObj = downscaled.ref;
                    newImg.imgNaturalWidth = downscaled.natW;
                    newImg.imgDecodedWidth = downscaled.decodedW;
                    this.registerBitmapCache(newImg, downscaled.ref);
                } else {
                    newImg.imgObj = temp;
                    this.registerBitmapCache(newImg, temp);
                }
                newImg.imgObjectUrl = null;
                newImg.isLoadingImg = false;
                this.updateElementInBlocks(newImg);
                this.invalidateStaticLayer();
                this.render();
            };
            temp.onerror = () => {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                this.disposeBitmapRef(temp);
                newImg.isLoadingImg = false;
            };
            temp.src = imgSource;
        }

        this.elements.push(newImg);
        newImg._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newImg);
        this.recordAdd([newImg]);
        this.interaction.selectedElements = [newImg];
        this.invalidateStaticLayer();
        this.render();
        if(window.flux) window.flux.updateEditBar();
    }

    /**
     * @method addPDF
     * @description Creates a PDF element wrapper. 
     * Note: This does NOT render the PDF pages on the board directly to avoid memory issues.
     * It renders a preview card, and opens the full reader on double click.
     */
    addPDF(fileName, fileUrl, assetId = null, color = null, isAutoColor = true) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        
        const autoColor = this.themeColors.autoColor;
        const newPDF = {
            id: this.generateElementId(),
            type: 'pdf',
            name: fileName,
            assetId: assetId || null,
            src: fileUrl || null, 
            x: center.x - 155, 
            y: center.y - 45,  
            width: 310,
            height: 90, 
            color: color || autoColor,
            isAutoColor: !!isAutoColor,
            renderedImage: null,
            annotations: [] // Stores highlights/drawings relative to the PDF pages
        };

        this.elements.push(newPDF);
        newPDF._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newPDF);
        this.recordAdd([newPDF]);
        this.interaction.selectedElements = [newPDF];
        this.invalidateStaticLayer();
        this.render();
        if(window.flux) window.flux.updateEditBar();
    }

    /**
     * @method pasteElements
     * @description Inserts elements into the board with fresh IDs.
     * Centers them in current viewport when pasted from another board/workspace.
     */
    pasteElements(rawElements, isSameBoard) {
        if (!rawElements || rawElements.length === 0) return;

        const newSelected = [];
        const autoColor = this.themeColors.autoColor;

        // Calculate bounding box of source elements
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const el of rawElements) {
            const b = this.getElementBounds(el);
            if (b) {
                if (b.minX < minX) minX = b.minX;
                if (b.maxX > maxX) maxX = b.maxX;
                if (b.minY < minY) minY = b.minY;
                if (b.maxY > maxY) maxY = b.maxY;
            }
        }

        let shiftX = 0;
        let shiftY = 0;

        if (minX !== Infinity && maxX !== -Infinity) {
            const vCenter = this.getVisibleCenterScreen();
            const worldCenter = this.screenToWorld(vCenter.x, vCenter.y);
            const sourceCenterX = (minX + maxX) / 2;
            const sourceCenterY = (minY + maxY) / 2;
            shiftX = worldCenter.x - sourceCenterX;
            shiftY = worldCenter.y - sourceCenterY;
        }

        for (const raw of rawElements) {
            const clone = JSON.parse(JSON.stringify(raw));
            delete clone._bounds;
            delete clone._zIndex;
            delete clone._path2d;
            clone.id = this.generateElementId();
            clone.locked = false;

            if (clone.isAutoColor) clone.color = autoColor;
            if (clone.isAutoFill) clone.fillColor = autoColor;

            if (clone.type === 'line') {
                clone.p1.x += shiftX; clone.p1.y += shiftY;
                clone.p2.x += shiftX; clone.p2.y += shiftY;
            } else if (clone.type === 'pen') {
                clone.points.forEach(p => { p.x += shiftX; p.y += shiftY; });
            } else if (clone.type === 'shape' || clone.type === 'text' || clone.type === 'image' || clone.type === 'pdf' || clone.type === 'highlight') {
                clone.x += shiftX; clone.y += shiftY;
            }

            if (clone.type === 'text' || clone.type === 'pdf') {
                clone.renderedImage = null;
                clone.renderedScale = null;
                clone.renderedCrop = null;
            }
            if (clone.type === 'image') {
                clone.imgObj = null;
                clone.imgObjectUrl = null;
                clone.isLoadingImg = false;
                if (clone.assetId && clone.src) delete clone.src;
            }
            if (clone.type === 'pdf' && !clone.annotations) clone.annotations = [];

            this.elements.push(clone);
            clone._zIndex = this.elements.length - 1;
            this.updateElementInBlocks(clone);
            newSelected.push(clone);
        }

        this.recordAdd(newSelected);
        this.interaction.selectedElements = newSelected;
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render();
        if (window.flux) window.flux.updateEditBar();
    }

    duplicateSelected() {
        if (this.interaction.selectedElements.length === 0) return;
        const newSelected = [];
        
        this.interaction.selectedElements.forEach(el => {
            const clone = this.cloneCleanElement(el);
            clone.id = this.generateElementId();
            clone.locked = false;
            
            const offset = 20 / this.view.scale;
            
            // Offset positions so duplicates don't stack perfectly on top
            if (clone.type === 'line') { 
                clone.p1.x += offset; clone.p1.y += offset; 
                clone.p2.x += offset; clone.p2.y += offset; 
            } else if (clone.type === 'pen') { 
                clone.points.forEach(p => { p.x += offset; p.y += offset; }); 
            } else if (clone.type === 'shape' || clone.type === 'text' || clone.type === 'image' || clone.type === 'pdf' || clone.type === 'highlight') { 
                clone.x += offset; clone.y += offset; 
            }
            
            // Invalidate render caches
            if (clone.type === 'text' || clone.type === 'pdf') {
                clone.renderedImage = null;
                clone.renderedScale = null;
                clone.renderedCrop = null;
            }

            if (clone.type === 'pdf' && !clone.annotations) {
                clone.annotations = [];
            }

            this.elements.push(clone); 
            clone._zIndex = this.elements.length - 1;
            this.updateElementInBlocks(clone);
            newSelected.push(clone);
        });

        this.recordAdd(newSelected);
        this.interaction.selectedElements = newSelected; 
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render();
        if (window.flux) window.flux.updateEditBar();
    }

    deleteSelected() {
        if (this.interaction.selectedElements.length === 0) return;
        const selectedSet = new Set(this.interaction.selectedElements);
        const deletedItems = [];

        // Remove in descending index order so undo re-insert in reverse restores exact indices
        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (selectedSet.has(el)) {
                deletedItems.push({ index: i, el: this.cloneCleanElement(el) });
                this.removeElementFromBlocks(el);
                this.releaseElementBitmap(el);
                this.elements.splice(i, 1);
            }
        }

        if (deletedItems.length > 0) {
            this.updateZIndices();
            this.pushHistory({ type: 'delete', items: deletedItems });
        }

        this.interaction.selectedElements = []; 
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer(true);
        this.render(); 
        if(window.flux) window.flux.updateEditBar();
    }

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

    // --- UNIFIED POINTER & WHEEL EVENT HANDLERS ---

    scheduleZoomEndRefresh(delay = 150) {
        if (this._zoomEndTimer) {
            clearTimeout(this._zoomEndTimer);
        }
        this._zoomEndTimer = setTimeout(() => {
            this._zoomEndTimer = null;
            if (this.interaction.isPinching) return;
            this.interaction.isZooming = false;
            this.invalidateStaticLayer();
            this.invalidateSelectionLayer();
            this.requestRender();
        }, delay);
    }

    handleWheel(e) {
        e.preventDefault();
        const now = Date.now();
        if (this._isTrackpadGesturing && (!this._lastGestureEventTime || now - this._lastGestureEventTime > 400)) {
            this._isTrackpadGesturing = false;
        }
        const modeMult = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 100 : 1);
        const deltaX = e.deltaX * modeMult;
        const deltaY = e.deltaY * modeMult;

        // Control + Wheel = Zoom (also trackpad pinch in Chrome/Firefox/Edge)
        if (e.ctrlKey) {
            if (this._isTrackpadGesturing || (this._lastGestureEventTime && now - this._lastGestureEventTime < 120)) {
                return;
            }
            const factor = Math.max(0.5, Math.min(2.0, Math.exp(-deltaY * this.config.zoomSensitivity)));
            this.interaction.isZooming = true;
            this.applyZoom(factor, e.clientX, e.clientY);
            this.scheduleZoomEndRefresh(150);
        } else {
            if (now - (this._lastGestureEventTime || 0) > 400) {
                this._isTrackpadGesturing = false;
            }
            // Regular Wheel = Pan
            this.view.offsetX -= deltaX; 
            this.view.offsetY -= deltaY; 
        }
        this.invalidateStaticLayer();
        this.requestRender();
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot();
        }
    }

    isTouchScreenGestureActive() {
        let hasTouchPointer = false;
        for (const ptr of this.interaction.activePointers.values()) {
            if (ptr.type === 'touch') {
                hasTouchPointer = true;
                break;
            }
        }
        if (this.interaction.isPinching || hasTouchPointer) return true;
        return !!(window.__fluxLastTouchTime && (Date.now() - window.__fluxLastTouchTime) < 800);
    }

    getGestureClientPoint(e) {
        if (typeof e.clientX === 'number' && typeof e.clientY === 'number' && (e.clientX !== 0 || e.clientY !== 0)) {
            return { x: e.clientX, y: e.clientY };
        }
        if (this._lastMouseClientPos) {
            return this._lastMouseClientPos;
        }
        const rect = this.canvas.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }

    handleGestureStart(e) {
        if (e.cancelable) e.preventDefault();
        if (this.isTouchScreenGestureActive()) return;
        this._isTrackpadGesturing = true;
        this._gestureLastScale = (typeof e.scale === 'number' && Number.isFinite(e.scale) && e.scale > 0) ? e.scale : 1;
        this._lastGestureEventTime = Date.now();
        this.interaction.isZooming = true;
    }

    handleGestureChange(e) {
        if (e.cancelable) e.preventDefault();
        if (this.isTouchScreenGestureActive()) return;
        const scale = (typeof e.scale === 'number' && Number.isFinite(e.scale) && e.scale > 0) ? e.scale : 1;
        if (!this._isTrackpadGesturing) {
            this._isTrackpadGesturing = true;
            this._gestureLastScale = scale;
            this._lastGestureEventTime = Date.now();
            return;
        }
        const prevScale = this._gestureLastScale || 1;
        const factor = scale / prevScale;
        this._gestureLastScale = scale;
        this._lastGestureEventTime = Date.now();
        if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 0.0001) return;

        const pt = this.getGestureClientPoint(e);
        this.interaction.isZooming = true;
        this.applyZoom(factor, pt.x, pt.y);
        this.invalidateStaticLayer();
        this.requestRender();
        this.scheduleZoomEndRefresh(150);
    }

    handleGestureEnd(e) {
        if (e.cancelable) e.preventDefault();
        if (!this._isTrackpadGesturing) return;
        this._isTrackpadGesturing = false;
        this._gestureLastScale = 1;
        this._lastGestureEventTime = Date.now();
        this.scheduleZoomEndRefresh(150);
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot();
        }
    }

    applyZoom(factor, x, y) {
        const newScale = Math.min(Math.max(this.view.scale * factor, this.config.minScale), this.config.maxScale);
        if (newScale === this.view.scale) return;
        
        // Zoom towards pointer logic
        const pointer = this.getPointerPos({ clientX: x, clientY: y });
        const mouseWorld = this.screenToWorld(pointer.x, pointer.y); 
        
        this.view.scale = newScale;
        
        // Re-calculate offset so that mouseWorld stays under pointer
        this.view.offsetX = pointer.x - mouseWorld.x * this.view.scale; 
        this.view.offsetY = pointer.y - mouseWorld.y * this.view.scale;
    }

    /**
     * @method getPdfPreviewHit
     * @description Detects if the click or touch hits the "Preview" button inside a PDF element card.
     */
    getPdfPreviewHit(mouse) {
        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (el.type === 'pdf') {
                const scale = el.width / 310;
                const btnXStart = el.x + (66 * scale);
                const btnXEnd = el.x + (164 * scale);
                const btnYStart = el.y + (42 * scale);
                const btnYEnd = el.y + (74 * scale);

                if (mouse.x >= btnXStart && mouse.x <= btnXEnd &&
                    mouse.y >= btnYStart && mouse.y <= btnYEnd) {
                    return el;
                }
            }
        }
        return null;
    }

    sanitizeLinkUrl(rawHref) {
        if (!rawHref || typeof rawHref !== 'string') return null;
        const trimmed = rawHref.trim();
        if (!trimmed || trimmed.startsWith('#')) return null;
        if (/^(https?:|mailto:|tel:)/i.test(trimmed)) return trimmed;
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;
        if (trimmed.startsWith('//')) return `https:${trimmed}`;
        if (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) return null;
        return `https://${trimmed}`;
    }

    getLinkHit(mouse) {
        if (this.view.scale < this.config.lodThreshold) return null;
        if (window.flux && window.flux.state && !window.flux.state.markdownEditorEnabled) return null;

        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (el.type === 'text') {
                if (!el._linkRegions || el._linkRegions.length === 0) continue;
                if (mouse.x < el.x || mouse.x > el.x + el.width || mouse.y < el.y || mouse.y > el.y + el.height) continue;

                const localX = mouse.x - el.x;
                const localY = mouse.y - el.y;
                for (let j = 0; j < el._linkRegions.length; j++) {
                    const r = el._linkRegions[j];
                    if (localX >= r.x && localX <= r.x + r.width && localY >= r.y && localY <= r.y + r.height) {
                        return { element: el, url: r.url };
                    }
                }
            } else if (
                el.type === 'image' ||
                el.type === 'pdf' ||
                (el.type === 'shape' && el.fillColor && el.fillColor !== 'transparent')
            ) {
                if (this.isPointInElement(mouse, el)) {
                    return null;
                }
            }
        }
        return null;
    }

    openExternalLink(url) {
        const safeUrl = this.sanitizeLinkUrl(url);
        if (!safeUrl) return;

        if (window.flux && typeof window.flux.requestOpenLink === 'function') {
            window.flux.requestOpenLink(safeUrl);
            return;
        }

        this.launchExternalLink(safeUrl);
    }

    launchExternalLink(safeUrl) {
        if (!safeUrl) return;

        if (/^(mailto:|tel:)/i.test(safeUrl)) {
            const a = document.createElement('a');
            a.href = safeUrl;
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            a.remove();
            return;
        }

        const win = window.open(safeUrl, '_blank');
        if (win) {
            try { win.opener = null; } catch (_) {}
        } else {
            const a = document.createElement('a');
            a.href = safeUrl;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            a.remove();
        }
    }

    handlePointerDown(e) {
        if (e.cancelable) e.preventDefault();
        if (window.getSelection) {
            const sel = window.getSelection();
            if (sel && sel.removeAllRanges) sel.removeAllRanges();
        }

        const pType = e.pointerType || 'mouse';
        const tool = window.flux ? window.flux.state.activeTool : 'select';

        // 1. STYLUS (Apple Pencil / S-Pen / Tablet Pen)
        if (pType === 'pen') {
            this.notifyStylusActivity(true);

            // If a palm/touch started a stroke, erase, or pending pan right before the pen landed, abort it immediately
            if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && this.interaction.activeDrawPointerType === 'touch') {
                this.abortTentativeTouchStroke();
            }
            if (this.interaction.pendingTouchPan) {
                this.interaction.pendingTouchPan = null;
                this.canvas.classList.remove('panning');
            }
            if (this.interaction.isPinching) {
                this.interaction.isPinching = false;
                this.interaction.pinchPrevDist = 0;
            }
            if (this.interaction.isPanning && this.interaction.activePrimaryPointerId !== e.pointerId) {
                this.interaction.isPanning = false;
                this.canvas.classList.remove('panning');
            }

            this.interaction.activePenId = e.pointerId;
            this.interaction.activePointers.set(e.pointerId, {
                id: e.pointerId,
                type: 'pen',
                x: e.clientX,
                y: e.clientY,
                isPalm: false,
                downTime: Date.now()
            });

            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            this.handlePrimaryPointerDown(e);
            return;
        }

        // 2. TOUCH (Finger or Palm)
        if (pType === 'touch') {
            // While stylus is physically touching the screen, strictly ignore all palm/finger touches
            if (this.interaction.activePenId !== null) {
                return;
            }

            this.interaction.activePointers.set(e.pointerId, {
                id: e.pointerId,
                type: 'touch',
                x: e.clientX,
                y: e.clientY,
                isPalm: false,
                downTime: Date.now()
            });

            const touches = this.getTouchPointers();

            // Two-finger Pinch-to-Zoom & 2-Finger Pan (works across all tools, including Pen between strokes)
            if (touches.length >= 2) {
                this.focusCanvas();
                this.clearLongPress();
                if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && this.interaction.activeDrawPointerType === 'touch' && this.interaction.isTouchStrokeTentative) {
                    this.abortTentativeTouchStroke();
                }
                const shouldRestoreSelection = this.interaction.isSelecting ||
                    ((this.interaction.isDraggingElements || this.interaction.isDraggingHandle) && !this.interaction.hasMovedDuringDrag);
                if (this.interaction.isSelecting) {
                    this.interaction.isSelecting = false;
                    this.interaction.selectionBox = null;
                    this.interaction.pendingTapElement = null;
                }
                if (this.interaction.isDraggingElements || this.interaction.isDraggingHandle) {
                    if (this.interaction.isDraggingElements) {
                        this.commitPendingDragOffset();
                    } else if (this.interaction.hasMovedDuringDrag && this.interaction.pendingModifyBefore && this.interaction.pendingModifyElements) {
                        this.recordModify(
                            this.interaction.pendingModifyBefore,
                            this.interaction.pendingModifyElements.map(item => this.cloneCleanElement(item))
                        );
                    }
                    this.interaction.isDraggingElements = false;
                    this.interaction.isDraggingHandle = false;
                    this.interaction.draggedElement = null;
                    this.interaction.draggedHandle = null;
                    this.interaction.pendingModifyBefore = null;
                    this.interaction.pendingModifyElements = null;
                    this.interaction.hasMovedDuringDrag = false;
                }
                if (shouldRestoreSelection && this.interaction.preSelectionBackup) {
                    this.interaction.selectedElements = this.interaction.preSelectionBackup;
                    this.interaction.preSelectionBackup = null;
                    if (window.flux) window.flux.updateEditBar();
                } else {
                    this.interaction.preSelectionBackup = null;
                }
                if (this.interaction.isPanning) {
                    this.interaction.isPanning = false;
                    this.canvas.classList.remove('panning');
                }
                this.interaction.pendingTouchPan = null;
                this.interaction.activePrimaryPointerId = null;
                this.interaction.ignoreTouchesUntilAllUp = false;

                const t0 = touches[0];
                const t1 = touches[1];
                this.interaction.isPinching = true;
                this.interaction.pinchPrevDist = Math.hypot(t0.x - t1.x, t0.y - t1.y);
                this.interaction.pinchPrevMid = { x: (t0.x + t1.x) / 2, y: (t0.y + t1.y) / 2 };
                this.render();
                return;
            }

            if (this.interaction.ignoreTouchesUntilAllUp) {
                return;
            }

            // Ignore oversized flat palm contacts
            if (this.isOversizedPalmContact(e)) {
                const ptr = this.interaction.activePointers.get(e.pointerId);
                if (ptr) ptr.isPalm = true;
                return;
            }

            // In Pen mode with Palm Rejection active: single touch never draws ink,
            // but deliberate dragging (>= 10px) smoothly pans the view between writing strokes!
            // When Hold-to-Select is active, also allow resizing/moving selected items or holding still to select.
            if (tool === 'pen' && this.isPalmRejectionActiveForPen()) {
                if (Date.now() - this.interaction.lastPenActivityTime < 120) {
                    return;
                }
                this.focusCanvas();

                if (this.config.longPressSelectEnabled && this.interaction.selectedElements.length > 0) {
                    const pos = this.getPointerPos(e);
                    const mouse = this.screenToWorld(pos.x, pos.y);
                    const hitHandle = this.interaction.selectedElements.some(el =>
                        !el.locked && this.getElementHandles(el).some(h =>
                            Math.hypot(mouse.x - h.x, mouse.y - h.y) * this.view.scale < this.config.handleHitThreshold
                        )
                    );
                    const hitSelected = this.interaction.selectedElements.some(el => !el.locked && this.isPointInElement(mouse, el));
                    if (hitHandle || hitSelected) {
                        this.handlePrimaryPointerDown(e);
                        return;
                    }
                }

                this.interaction.pendingTouchPan = {
                    pointerId: e.pointerId,
                    startX: e.clientX,
                    startY: e.clientY,
                    lastX: e.clientX,
                    lastY: e.clientY,
                    activated: false
                };
                if (this.config.longPressSelectEnabled) {
                    const pos = this.getPointerPos(e);
                    const mouse = this.screenToWorld(pos.x, pos.y);
                    this.startLongPressWatch(e, mouse);
                }
                return;
            }

            // Brief cooldown after pen lift when finger drawing is allowed (Auto before lock)
            if (this.config.palmRejectionMode !== 'off' && (Date.now() - this.interaction.lastPenActivityTime < 350)) {
                return;
            }

            this.handlePrimaryPointerDown(e);
            return;
        }

        // 3. MOUSE
        if (e.button !== 0 && e.button !== 1) return;
        this.interaction.activePointers.set(e.pointerId, {
            id: e.pointerId,
            type: 'mouse',
            x: e.clientX,
            y: e.clientY,
            isPalm: false,
            downTime: Date.now()
        });
        try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
        this.handlePrimaryPointerDown(e);
    }

    focusCanvas() {
        if (window.flux) {
            if (window.flux.blurEditorSplitFocus) {
                window.flux.blurEditorSplitFocus();
            }
            if (window.flux.pdfViewer) {
                if (window.flux.pdfViewer.blurSplitFocus) {
                    window.flux.pdfViewer.blurSplitFocus();
                } else {
                    window.flux.pdfViewer.state.lastInteracted = 'whiteboard';
                    window.flux.syncHistoryUI();
                }
            }
        }
        const active = document.activeElement;
        if (active && active !== this.canvas && active !== document.body && typeof active.blur === 'function') {
            active.blur();
        }
        if (this.canvas && document.activeElement !== this.canvas) {
            try {
                this.canvas.focus({ preventScroll: true });
            } catch (_) {
                this.canvas.focus();
            }
        }
    }

    handlePrimaryPointerDown(e) {
        const pos = this.getPointerPos(e);
        const mouse = this.screenToWorld(pos.x, pos.y);
        const tool = window.flux ? window.flux.state.activeTool : 'select';
        const pType = e.pointerType || 'mouse';

        this.interaction.pendingLinkHit = null;
        this.interaction.pendingLinkDownClient = null;

        this.focusCanvas();

        // 1. PDF PREVIEW BUTTON DETECTION (works with Select and Pan tools)
        const isLeftOrContact = pType !== 'mouse' || e.button === 0;
        if (isLeftOrContact && (tool === 'select' || tool === 'pan' || !tool)) {
            const pdfEl = this.getPdfPreviewHit(mouse);
            if (pdfEl) {
                this.canvas.dispatchEvent(new CustomEvent('flux-pdf-preview', { detail: { element: pdfEl } }));
                return;
            }
        }

        // 2. PANNING (Middle click, Shift+Drag, or Pan Tool)
        if (e.shiftKey || (pType === 'mouse' && e.button === 1) || tool === 'pan') {
            if (this.config.longPressSelectEnabled && tool === 'pan' && isLeftOrContact && !e.shiftKey) {
                // Allow double-click/tap editing on text/formula blocks without a separate Select tool
                const now = Date.now();
                if (now - this.interaction.lastClickTime < 300) {
                    for (let i = this.elements.length - 1; i >= 0; i--) {
                        const el = this.elements[i];
                        if (this.isPointInElement(mouse, el) && el.type === 'text') {
                            this.interaction.lastClickTime = 0;
                            this.canvas.dispatchEvent(new CustomEvent('flux-doubleclick', { detail: { element: el } }));
                            return;
                        }
                    }
                }
                this.interaction.lastClickTime = now;

                // Allow resizing handles of currently selected elements
                if (this.interaction.selectedElements.length <= this.config.bulkSelectionThreshold) {
                    for (const el of this.interaction.selectedElements) {
                        if (el.locked) continue;
                        const handles = this.getElementHandles(el);
                        for (let i = 0; i < handles.length; i++) {
                            const h = handles[i];
                            if (Math.hypot(mouse.x - h.x, mouse.y - h.y) * this.view.scale < this.config.handleHitThreshold) {
                                this.interaction.isDraggingHandle = true;
                                this.interaction.activePrimaryPointerId = e.pointerId;
                                this.interaction.draggedElement = el;
                                this.interaction.draggedHandle = (h.id !== undefined) ? h.id : i;
                                this.interaction.pendingModifyBefore = [this.cloneCleanElement(el)];
                                this.interaction.pendingModifyElements = [el];
                                this.interaction.hasMovedDuringDrag = false;

                                this.interaction.initialWidth = el.width || 0;
                                this.interaction.initialHeight = el.height || 0;
                                this.interaction.aspectRatio = (el.width / el.height) || 1;
                                this.interaction.initialFontSize = el.fontSize || 16;
                                return;
                            }
                        }
                    }
                }

                // Allow dragging an already-selected unlocked element (or tapping links inside it)
                const hitSelected = [...this.interaction.selectedElements]
                    .reverse()
                    .find(el => this.isPointInElement(mouse, el));
                if (hitSelected && !hitSelected.locked) {
                    const linkHit = this.getLinkHit(mouse);
                    if (linkHit) {
                        this.interaction.pendingLinkHit = linkHit;
                        this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                    }
                    this.interaction.isDraggingElements = true;
                    this.interaction.activePrimaryPointerId = e.pointerId;
                    this.interaction.dragLastWorldPos = mouse;
                    this.interaction.dragStartWorldPos = { x: mouse.x, y: mouse.y };
                    this.interaction.dragOffset = { x: 0, y: 0 };
                    this.interaction.pendingModifyBefore = null;
                    this.interaction.pendingModifyElements = null;
                    this.interaction.hasMovedDuringDrag = false;
                    this.render();
                    return;
                }

                const linkHit = this.getLinkHit(mouse);
                if (linkHit) {
                    this.interaction.pendingLinkHit = linkHit;
                    this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                }
                this.interaction.activePrimaryPointerId = e.pointerId;
                this.interaction.lastMouseX = e.clientX;
                this.interaction.lastMouseY = e.clientY;
                this.startLongPressWatch(e, mouse);
                return;
            }

            if (isLeftOrContact && tool === 'pan' && !e.shiftKey) {
                const linkHit = this.getLinkHit(mouse);
                if (linkHit) {
                    this.interaction.pendingLinkHit = linkHit;
                    this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                }
            }
            this.interaction.isPanning = true;
            this.interaction.activePrimaryPointerId = e.pointerId;
            this.interaction.lastMouseX = e.clientX;
            this.interaction.lastMouseY = e.clientY;
            this.canvas.classList.add('panning');
            this.render();
            return;
        }

        // 3. DOUBLE CLICK DETECTION (Text editing - only in Select mode so fast handwriting doesn't open editor!)
        if (tool === 'select' || !tool) {
            const now = Date.now();
            if (now - this.interaction.lastClickTime < 300) {
                for (let i = this.elements.length - 1; i >= 0; i--) {
                    const el = this.elements[i];
                    if (this.isPointInElement(mouse, el)) {
                        if (el.type === 'text') {
                            this.canvas.dispatchEvent(new CustomEvent('flux-doubleclick', { detail: { element: el } }));
                            return;
                        }
                    }
                }
            }
            this.interaction.lastClickTime = now;
        }

        // 4. PEN TOOL
        if (tool === 'pen') {
            if (this.config.longPressSelectEnabled && this.interaction.selectedElements.length > 0) {
                // Allow double-click/tap editing on text/formula blocks
                const now = Date.now();
                if (now - this.interaction.lastClickTime < 300) {
                    for (let i = this.elements.length - 1; i >= 0; i--) {
                        const el = this.elements[i];
                        if (this.isPointInElement(mouse, el) && el.type === 'text') {
                            this.interaction.lastClickTime = 0;
                            this.canvas.dispatchEvent(new CustomEvent('flux-doubleclick', { detail: { element: el } }));
                            return;
                        }
                    }
                }
                this.interaction.lastClickTime = now;

                // Allow resizing handles of currently selected elements
                if (this.interaction.selectedElements.length <= this.config.bulkSelectionThreshold) {
                    for (const el of this.interaction.selectedElements) {
                        if (el.locked) continue;
                        const handles = this.getElementHandles(el);
                        for (let i = 0; i < handles.length; i++) {
                            const h = handles[i];
                            if (Math.hypot(mouse.x - h.x, mouse.y - h.y) * this.view.scale < this.config.handleHitThreshold) {
                                this.interaction.isDraggingHandle = true;
                                this.interaction.activePrimaryPointerId = e.pointerId;
                                this.interaction.draggedElement = el;
                                this.interaction.draggedHandle = (h.id !== undefined) ? h.id : i;
                                this.interaction.pendingModifyBefore = [this.cloneCleanElement(el)];
                                this.interaction.pendingModifyElements = [el];
                                this.interaction.hasMovedDuringDrag = false;
                                this.interaction.initialWidth = el.width || 0;
                                this.interaction.initialHeight = el.height || 0;
                                this.interaction.aspectRatio = (el.width / el.height) || 1;
                                this.interaction.initialFontSize = el.fontSize || 16;
                                return;
                            }
                        }
                    }
                }

                // Allow dragging an already-selected unlocked element
                const hitSelected = [...this.interaction.selectedElements]
                    .reverse()
                    .find(el => this.isPointInElement(mouse, el));
                if (hitSelected && !hitSelected.locked) {
                    const linkHit = this.getLinkHit(mouse);
                    if (linkHit) {
                        this.interaction.pendingLinkHit = linkHit;
                        this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                    }
                    this.interaction.isDraggingElements = true;
                    this.interaction.activePrimaryPointerId = e.pointerId;
                    this.interaction.dragLastWorldPos = mouse;
                    this.interaction.dragStartWorldPos = { x: mouse.x, y: mouse.y };
                    this.interaction.dragOffset = { x: 0, y: 0 };
                    this.interaction.pendingModifyBefore = null;
                    this.interaction.pendingModifyElements = null;
                    this.interaction.hasMovedDuringDrag = false;
                    this.render();
                    return;
                }

                // Tapping outside deselects, holding selects/marquees, dragging immediately deselects & draws
                this.interaction.activePrimaryPointerId = e.pointerId;
                this.interaction.pendingDeselectDraw = {
                    pointerId: e.pointerId,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startWorld: { x: mouse.x, y: mouse.y },
                    pType
                };
                this.startLongPressWatch(e, mouse);
                return;
            }

            this.startPenToolActionAt(mouse, e, pType, !!this.config.longPressSelectEnabled);
            return;
        }

        // 5. RESIZE HANDLES
        if (this.interaction.selectedElements.length <= this.config.bulkSelectionThreshold) {
            for (const el of this.interaction.selectedElements) {
                if (el.locked) continue;
                const handles = this.getElementHandles(el);
                for (let i = 0; i < handles.length; i++) {
                    const h = handles[i];
                    if (Math.hypot(mouse.x - h.x, mouse.y - h.y) * this.view.scale < this.config.handleHitThreshold) {
                        this.interaction.isDraggingHandle = true;
                        this.interaction.activePrimaryPointerId = e.pointerId;
                        this.interaction.draggedElement = el;
                        this.interaction.draggedHandle = (h.id !== undefined) ? h.id : i;
                        this.interaction.pendingModifyBefore = [this.cloneCleanElement(el)];
                        this.interaction.pendingModifyElements = [el];
                        this.interaction.hasMovedDuringDrag = false;

                        this.interaction.initialWidth = el.width || 0;
                        this.interaction.initialHeight = el.height || 0;
                        this.interaction.aspectRatio = (el.width / el.height) || 1;
                        this.interaction.initialFontSize = el.fontSize || 16;
                        return;
                    }
                }
            }
        }

        // 6. ELEMENT SELECTION & DRAGGING
        if (tool === 'select' || !tool) {
            if (isLeftOrContact) {
                const linkHit = this.getLinkHit(mouse);
                if (linkHit) {
                    this.interaction.pendingLinkHit = linkHit;
                    this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                }
            }
            this.interaction.preSelectionBackup = this.interaction.selectedElements.slice();
            let hitEl = null;
            for (let i = this.elements.length - 1; i >= 0; i--) {
                const el = this.elements[i];
                if (this.isPointInElement(mouse, el)) {
                    hitEl = el;
                    break;
                }
            }

            const isAlreadySelected = hitEl && this.interaction.selectedElements.includes(hitEl);
            const allowMarqueeInside = hitEl && (
                hitEl.locked ||
                ((hitEl.type === 'text' || hitEl.type === 'image' || hitEl.type === 'highlight') && !isAlreadySelected)
            );

            if (hitEl && !allowMarqueeInside) {
                if (!isAlreadySelected) {
                    this.interaction.selectedElements = [hitEl];
                }
                this.interaction.isDraggingElements = true;
                this.interaction.activePrimaryPointerId = e.pointerId;
                this.interaction.dragLastWorldPos = mouse;
                this.interaction.dragStartWorldPos = { x: mouse.x, y: mouse.y };
                this.interaction.dragOffset = { x: 0, y: 0 };
                this.interaction.pendingModifyBefore = null;
                this.interaction.pendingModifyElements = null;
                this.interaction.hasMovedDuringDrag = false;
                this.interaction.pendingTapElement = null;
            } else {
                // Defer clearing selectedElements until confirmed single-pointer marquee drag or tap-up
                // so a 2-finger pan/zoom never cancels the active selection when finger 1 lands first.
                this.interaction.isSelecting = true;
                this.interaction.activePrimaryPointerId = e.pointerId;
                this.interaction.pendingTapElement = hitEl || null;
                this.interaction.selectionBox = { startX: mouse.x, startY: mouse.y, currentX: mouse.x, currentY: mouse.y };
            }
        }
        this.render();
        if (window.flux) window.flux.updateEditBar();
    }

    handlePointerMove(e) {
        const pType = e.pointerType || 'mouse';
        if (pType === 'mouse' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
            this._lastMouseClientPos = { x: e.clientX, y: e.clientY };
        }

        // Always detect stylus hover / movement so palm rejection engages before tip touches screen
        if (pType === 'pen') {
            this.notifyStylusActivity(e.buttons > 0);
        }

        const tracked = this.interaction.activePointers.get(e.pointerId);
        if (tracked) {
            tracked.x = e.clientX;
            tracked.y = e.clientY;
            if (pType === 'touch' && !tracked.isPalm && this.isOversizedPalmContact(e)) {
                tracked.isPalm = true;
                if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && this.interaction.activeDrawPointerId === e.pointerId) {
                    this.abortTentativeTouchStroke();
                }
            }
        }

        // Handle touch multitouch pinch-to-zoom, 1-finger pan in Pen mode, and palm filtering
        if (pType === 'touch') {
            if (this.interaction.activePenId !== null) return;

            if (this.interaction.isPinching) {
                this.interaction.pendingLinkHit = null;
                this.interaction.pendingLinkDownClient = null;
                const touches = this.getTouchPointers();
                if (touches.length >= 2) {
                    const t0 = touches[0];
                    const t1 = touches[1];
                    const dist = Math.hypot(t0.x - t1.x, t0.y - t1.y);
                    const mid = { x: (t0.x + t1.x) / 2, y: (t0.y + t1.y) / 2 };

                    const rect = this.canvas.getBoundingClientRect();
                    const dpr = window.devicePixelRatio || 1;
                    const scaleX = rect.width > 0 ? ((this.canvas.width / dpr) / rect.width) : 1;
                    const scaleY = rect.height > 0 ? ((this.canvas.height / dpr) / rect.height) : 1;

                    // Pan first by midpoint delta, then zoom around current midpoint for exact anchoring
                    this.view.offsetX += (mid.x - this.interaction.pinchPrevMid.x) * scaleX;
                    this.view.offsetY += (mid.y - this.interaction.pinchPrevMid.y) * scaleY;

                    if (this.interaction.pinchPrevDist > 0 && dist > 0) {
                        this.applyZoom(dist / this.interaction.pinchPrevDist, mid.x, mid.y);
                    }

                    this.interaction.pinchPrevDist = dist;
                    this.interaction.pinchPrevMid = mid;
                    this.invalidateStaticLayer();
                    this.requestRender();
                }
                return;
            }

            if (this.interaction.pendingTouchPan && e.pointerId === this.interaction.pendingTouchPan.pointerId) {
                const panState = this.interaction.pendingTouchPan;
                if (this.isOversizedPalmContact(e)) {
                    if (tracked) tracked.isPalm = true;
                    this.interaction.pendingTouchPan = null;
                    this.canvas.classList.remove('panning');
                    return;
                }

                if (!panState.activated) {
                    const moved = Math.hypot(e.clientX - panState.startX, e.clientY - panState.startY);
                    if (moved < 10) {
                        return;
                    }
                    this.clearLongPress();
                    panState.activated = true;
                    this.canvas.classList.add('panning');
                }

                const rect = this.canvas.getBoundingClientRect();
                const dpr = window.devicePixelRatio || 1;
                const scaleX = rect.width > 0 ? ((this.canvas.width / dpr) / rect.width) : 1;
                const scaleY = rect.height > 0 ? ((this.canvas.height / dpr) / rect.height) : 1;

                this.view.offsetX += (e.clientX - panState.lastX) * scaleX;
                this.view.offsetY += (e.clientY - panState.lastY) * scaleY;
                panState.lastX = e.clientX;
                panState.lastY = e.clientY;
                this.invalidateStaticLayer();
                this.requestRender();
                return;
            }

            if ((tracked && tracked.isPalm) || this.interaction.ignoreTouchesUntilAllUp) return;
        }

        // Cancel Hold-to-Select watch as soon as any active pen/highlighter/eraser/pan pointer moves beyond 8px
        if (this.interaction.longPress && e.pointerId === this.interaction.longPress.pointerId && !this.interaction.longPress.triggered) {
            const lp = this.interaction.longPress;
            const moved = Math.hypot(e.clientX - lp.startClientX, e.clientY - lp.startClientY);
            if (moved > 8) {
                this.clearLongPress();
                if (this.interaction.pendingDeselectDraw && e.pointerId === this.interaction.pendingDeselectDraw.pointerId) {
                    const pending = this.interaction.pendingDeselectDraw;
                    this.interaction.pendingDeselectDraw = null;
                    this.interaction.activePrimaryPointerId = null;
                    this.startPenToolActionAt(pending.startWorld, e, pending.pType, false);
                } else if (!this.interaction.isDrawingPath && !this.interaction.isDrawingHighlight && !this.interaction.isErasingPath) {
                    const activeTool = window.flux ? window.flux.state.activeTool : 'select';
                    if (activeTool === 'pan') {
                        this.interaction.isPanning = true;
                        this.interaction.lastMouseX = lp.startClientX;
                        this.interaction.lastMouseY = lp.startClientY;
                        this.canvas.classList.add('panning');
                    } else {
                        this.interaction.activePrimaryPointerId = null;
                        this.render();
                        return;
                    }
                }
            } else if (!this.interaction.isDrawingPath && !this.interaction.isDrawingHighlight && !this.interaction.isErasingPath) {
                return;
            }
        }

        // 1A. STROKE ERASER (High-frequency coalesced events so fast swipes never miss a stroke)
        if (this.interaction.isErasingPath && e.pointerId === this.interaction.activeDrawPointerId) {
            if (pType === 'pen' && e.buttons === 0) return;

            const events = (typeof e.getCoalescedEvents === 'function') ? e.getCoalescedEvents() : null;
            const samples = (events && events.length > 0) ? events : [e];
            let erasedAny = false;

            for (let i = 0; i < samples.length; i++) {
                const ev = samples[i];
                if (!Number.isFinite(ev.clientX) || !Number.isFinite(ev.clientY)) continue;
                const pos = this.getPointerPos(ev);
                const worldPt = this.screenToWorld(pos.x, pos.y);
                const prevPt = this.interaction.prevEraserWorld || worldPt;
                if (this.erasePenStrokesAlongSegment(prevPt, worldPt)) {
                    erasedAny = true;
                }
                this.interaction.prevEraserWorld = worldPt;
                this.interaction.eraserCursorWorld = worldPt;
            }

            if (erasedAny) {
                this.interaction.hasErasedDuringDrag = true;
                this.invalidateStaticLayer();
            }
            this.requestRender();
            return;
        }

        // 1B. DRAWING (High-frequency coalesced events for crisp handwriting)
        if (this.interaction.isDrawingPath && e.pointerId === this.interaction.activeDrawPointerId) {
            if (pType === 'pen' && e.buttons === 0 && (!e.pressure || e.pressure <= 0)) {
                return;
            }

            const hs = this.interaction.holdStraighten;
            if (hs && hs.snapped) {
                const pos = this.getPointerPos(e);
                const worldPt = this.screenToWorld(pos.x, pos.y);
                const el = this.interaction.draggedElement;
                if (el && el.points && el.points.length >= 2) {
                    el.points[1] = { x: worldPt.x, y: worldPt.y };
                    el._path2d = null;
                    this.updateElementInBlocks(el);
                    this.requestRender();
                }
                return;
            }

            const events = (typeof e.getCoalescedEvents === 'function') ? e.getCoalescedEvents() : null;
            const samples = (events && events.length > 0) ? events : [e];
            const added = this.appendSamplesToPenStroke(this.interaction.draggedElement, samples, 1.5);

            if (pType === 'touch' && this.interaction.isTouchStrokeTentative) {
                const pts = this.interaction.draggedElement ? this.interaction.draggedElement.points : null;
                if (pts && pts.length >= 2) {
                    const p0 = pts[0];
                    const pLast = pts[pts.length - 1];
                    const travelPx = Math.hypot((pLast.x - p0.x) * this.view.scale, (pLast.y - p0.y) * this.view.scale);
                    if (travelPx > 24 || (Date.now() - this.interaction.touchStrokeStartTime) > this.interaction.touchStrokeGraceMs) {
                        this.interaction.isTouchStrokeTentative = false;
                    }
                }
            }

            this.updateHoldStraightenWatch(e);

            if (added) {
                this.requestRender();
            }
            return;
        }

        // 1C. HIGHLIGHTER DRAWING
        if (this.interaction.isDrawingHighlight && e.pointerId === this.interaction.activeDrawPointerId) {
            if (pType === 'pen' && e.buttons === 0 && (!e.pressure || e.pressure <= 0)) {
                return;
            }

            const pos = this.getPointerPos(e);
            const worldPt = this.screenToWorld(pos.x, pos.y);
            this.updateHighlightDraft(worldPt);

            if (pType === 'touch' && this.interaction.isTouchStrokeTentative && this.interaction.highlightDraft) {
                const draft = this.interaction.highlightDraft;
                const travelPx = Math.hypot((worldPt.x - draft.startX) * this.view.scale, (worldPt.y - draft.startY) * this.view.scale);
                if (travelPx > 24 || (Date.now() - this.interaction.touchStrokeStartTime) > this.interaction.touchStrokeGraceMs) {
                    this.interaction.isTouchStrokeTentative = false;
                }
            }

            this.requestRender();
            return;
        }

        if (this.interaction.pendingLinkHit && this.interaction.pendingLinkDownClient && e.pointerId === this.interaction.activePrimaryPointerId) {
            const movedDist = Math.hypot(
                e.clientX - this.interaction.pendingLinkDownClient.x,
                e.clientY - this.interaction.pendingLinkDownClient.y
            );
            if (movedDist > 6) {
                this.interaction.pendingLinkHit = null;
                this.interaction.pendingLinkDownClient = null;
            }
        }

        // 2. PANNING
        if (this.interaction.isPanning && e.pointerId === this.interaction.activePrimaryPointerId) {
            this.view.offsetX += e.clientX - this.interaction.lastMouseX;
            this.view.offsetY += e.clientY - this.interaction.lastMouseY;
            this.interaction.lastMouseX = e.clientX;
            this.interaction.lastMouseY = e.clientY;
            this.invalidateStaticLayer();
            this.requestRender();
            return;
        }

        const pos = this.getPointerPos(e);
        const mouse = this.screenToWorld(pos.x, pos.y);

        // 3. RESIZING
        if (this.interaction.isDraggingHandle && e.pointerId === this.interaction.activePrimaryPointerId) {
            if (!this.interaction.hasMovedDuringDrag) {
                this.interaction.hasMovedDuringDrag = true;
            }
            this.resizeElement(this.interaction.draggedElement, this.interaction.draggedHandle, mouse);
            this.updateElementInBlocks(this.interaction.draggedElement);
            this.requestRender();
            return;
        }

        // 4. DRAGGING ELEMENTS
        if (this.interaction.isDraggingElements && e.pointerId === this.interaction.activePrimaryPointerId) {
            const totalDx = mouse.x - this.interaction.dragStartWorldPos.x;
            const totalDy = mouse.y - this.interaction.dragStartWorldPos.y;

            if (!this.interaction.hasMovedDuringDrag) {
                if (Math.abs(totalDx) <= 0.01 && Math.abs(totalDy) <= 0.01) {
                    this.interaction.dragLastWorldPos = mouse;
                    return;
                }
                const movable = this.interaction.selectedElements.filter(el => !el.locked);
                if (movable.length === 0) {
                    this.interaction.dragLastWorldPos = mouse;
                    return;
                }
                this.interaction.pendingModifyBefore = movable.map(el => this.cloneCleanElement(el));
                this.interaction.pendingModifyElements = movable;
                this.interaction.hasMovedDuringDrag = true;
            }

            this.interaction.dragOffset = { x: totalDx, y: totalDy };
            this.interaction.dragLastWorldPos = mouse;
            this.requestRender();
            return;
        }

        // 5. MARQUEE SELECTION
        if (this.interaction.isSelecting && e.pointerId === this.interaction.activePrimaryPointerId) {
            this.interaction.selectionBox.currentX = mouse.x;
            this.interaction.selectionBox.currentY = mouse.y;
            const box = this.interaction.selectionBox;
            const screenDist = Math.hypot((box.currentX - box.startX) * this.view.scale, (box.currentY - box.startY) * this.view.scale);
            if (screenDist > 8) {
                this.interaction.pendingTapElement = null;
                if (this.interaction.selectedElements.length > 0) {
                    this.interaction.selectedElements = [];
                    if (window.flux) window.flux.updateEditBar();
                }
            }
            this.requestRender();
            return;
        }

        // 6. HOVER CURSOR LOGIC (only when hovering directly over canvas)
        if (e.target === this.canvas) {
            const tool = window.flux ? window.flux.state.activeTool : 'select';
            let cursorSet = false;
            if (!this.interaction.isPanning && !this.interaction.isDraggingHandle && !this.interaction.isDrawingPath && (tool === 'select' || tool === 'pan' || !tool)) {
                const pdfEl = this.getPdfPreviewHit(mouse);
                if (pdfEl) {
                    this.canvas.style.cursor = 'pointer';
                    cursorSet = true;
                } else {
                    const linkHit = this.getLinkHit(mouse);
                    if (linkHit) {
                        this.canvas.style.cursor = 'pointer';
                        cursorSet = true;
                    } else if (this.config.longPressSelectEnabled && tool === 'pan' && this.interaction.selectedElements.length > 0) {
                        const hitSelected = this.interaction.selectedElements.some(el => !el.locked && this.isPointInElement(mouse, el));
                        if (hitSelected) {
                            this.canvas.style.cursor = 'move';
                            cursorSet = true;
                        }
                    }
                }
            }
            if (!cursorSet && !this.interaction.isPanning) {
                if (tool === 'pen' && window.flux && window.flux.state && window.flux.state.penEraserActive) {
                    this.canvas.style.cursor = 'crosshair';
                } else if (tool === 'pen' && window.flux && window.flux.state && window.flux.state.penType === 'highlighter') {
                    if (window.flux.state.highlighterMode === 'text') {
                        this.canvas.style.cursor = this.findTextBoxAtForHighlight(mouse) ? 'text' : 'default';
                    } else {
                        this.canvas.style.cursor = 'crosshair';
                    }
                } else {
                    this.canvas.style.cursor = (tool === 'pan') ? 'grab' : 'default';
                }
            }
        }
    }

    handlePointerUp(e) {
        const pType = e.pointerType || 'mouse';
        this.interaction.activePointers.delete(e.pointerId);

        if (e.pointerId === this.interaction.activePenId) {
            this.interaction.activePenId = null;
            this.interaction.lastPenActivityTime = Date.now();
        }

        if (pType === 'touch' && this.interaction.pendingTouchPan && e.pointerId === this.interaction.pendingTouchPan.pointerId) {
            const wasActivated = this.interaction.pendingTouchPan.activated;
            this.clearLongPress();
            this.interaction.pendingTouchPan = null;
            this.canvas.classList.remove('panning');
            if (wasActivated && window.flux) {
                window.flux.scheduleAutoSave();
            } else if (!wasActivated && this.config.longPressSelectEnabled && this.interaction.selectedElements.length > 0) {
                this.interaction.selectedElements = [];
                this.render();
                if (window.flux) window.flux.updateEditBar();
            } else {
                this.render();
            }
            return;
        }

        if (pType === 'touch' && this.interaction.isPinching) {
            this.interaction.pendingLinkHit = null;
            this.interaction.pendingLinkDownClient = null;
            const remainingTouches = this.getTouchPointers();
            if (remainingTouches.length < 2) {
                this.interaction.isPinching = false;
                this.interaction.isZooming = true;
                this.interaction.pinchPrevDist = 0;
                this.interaction.ignoreTouchesUntilAllUp = remainingTouches.length > 0;
                this.scheduleZoomEndRefresh(150);
                this.render();
                if (window.flux && window.flux.scheduleRuntimeSnapshot) {
                    window.flux.scheduleRuntimeSnapshot();
                }
            }
            return;
        }

        if (pType === 'touch' && this.interaction.ignoreTouchesUntilAllUp) {
            if (this.getTouchPointers().length === 0) {
                this.interaction.ignoreTouchesUntilAllUp = false;
            }
            return;
        }

        // Finalize active pen/touch stroke eraser gesture
        if (this.interaction.isErasingPath && e.pointerId === this.interaction.activeDrawPointerId) {
            this.clearLongPress();
            const pos = this.getPointerPos(e);
            const worldPt = this.screenToWorld(pos.x, pos.y);
            const prevPt = this.interaction.prevEraserWorld || worldPt;
            if (this.erasePenStrokesAlongSegment(prevPt, worldPt)) {
                this.interaction.hasErasedDuringDrag = true;
                this.invalidateStaticLayer();
            }

            const didErase = this.interaction.hasErasedDuringDrag && this.interaction.pendingErasedItems.length > 0;
            if (didErase) {
                this.pushHistory({ type: 'delete', items: this.interaction.pendingErasedItems });
            }

            this.interaction.isErasingPath = false;
            this.interaction.hasErasedDuringDrag = false;
            this.interaction.prevEraserWorld = null;
            this.interaction.eraserCursorWorld = null;
            this.interaction.isTouchStrokeTentative = false;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.pendingErasedItems = [];
            document.body.classList.remove('is-drawing');

            this.render();
            if (didErase && window.flux) {
                window.flux.updateEditBar();
            }
            return;
        }

        // Finalize active pen/touch drawing stroke cleanly without cutting corners or tails
        if (this.interaction.isDrawingPath && e.pointerId === this.interaction.activeDrawPointerId) {
            this.clearLongPress();
            this.finalizePenStroke(e);
            return;
        }

        // Finalize active highlighter drag
        if (this.interaction.isDrawingHighlight && e.pointerId === this.interaction.activeDrawPointerId) {
            this.clearLongPress();
            this.finalizeHighlightDraft(e);
            return;
        }

        if (e.pointerId !== this.interaction.activePrimaryPointerId) {
            return;
        }

        if (this.interaction.longPress && e.pointerId === this.interaction.longPress.pointerId) {
            this.clearLongPress();
            this.interaction.pendingDeselectDraw = null;
            const linkToOpen = this.interaction.pendingLinkHit;
            const linkDownClient = this.interaction.pendingLinkDownClient;
            this.interaction.activePrimaryPointerId = null;
            this.interaction.pendingLinkHit = null;
            this.interaction.pendingLinkDownClient = null;
            this.canvas.classList.remove('panning');

            if (linkToOpen && linkDownClient && Math.hypot(e.clientX - linkDownClient.x, e.clientY - linkDownClient.y) <= 6) {
                this.interaction.lastClickTime = 0;
                this.render();
                this.openExternalLink(linkToOpen.url);
                return;
            }

            if (this.interaction.selectedElements.length > 0) {
                this.interaction.selectedElements = [];
                this.render();
                if (window.flux) window.flux.updateEditBar();
            } else {
                this.render();
            }
            return;
        }

        if (this.interaction.isDraggingElements) {
            this.commitPendingDragOffset();
        } else if (this.interaction.hasMovedDuringDrag && this.interaction.pendingModifyBefore && this.interaction.pendingModifyElements) {
            this.recordModify(
                this.interaction.pendingModifyBefore,
                this.interaction.pendingModifyElements.map(el => this.cloneCleanElement(el))
            );
        }

        const wasInteracting = this.interaction.isSelecting ||
                               this.interaction.isPanning ||
                               this.interaction.isDraggingHandle ||
                               this.interaction.isDraggingElements;

        if (this.interaction.isSelecting) {
            if (this.interaction.pendingTapElement) {
                this.interaction.selectedElements = [this.interaction.pendingTapElement];
            } else {
                this.finalizeSelection();
            }
        }

        this.interaction.isSelecting = false;
        this.interaction.isPanning = false;
        this.interaction.isDraggingHandle = false;
        this.interaction.isDraggingElements = false;
        this.interaction.activePrimaryPointerId = null;
        this.interaction.pendingTapElement = null;
        this.interaction.draggedElement = null;
        this.interaction.draggedHandle = null;
        this.interaction.pendingModifyBefore = null;
        this.interaction.pendingModifyElements = null;
        const linkToOpen = this.interaction.pendingLinkHit;
        const linkDownClient = this.interaction.pendingLinkDownClient;
        this.interaction.pendingLinkHit = null;
        this.interaction.pendingLinkDownClient = null;

        this.interaction.preSelectionBackup = null;
        this.interaction.hasMovedDuringDrag = false;
        this.interaction.snappedPoint = null;

        this.canvas.classList.remove('panning');
        if (wasInteracting) {
            this.render();
            if (window.flux) {
                window.flux.updateEditBar();
                window.flux.scheduleAutoSave();
            }
        }

        if (linkToOpen && linkDownClient && Math.hypot(e.clientX - linkDownClient.x, e.clientY - linkDownClient.y) <= 6) {
            this.interaction.lastClickTime = 0;
            this.openExternalLink(linkToOpen.url);
        }
    }

    handlePointerCancel(e) {
        const pType = e.pointerType || 'mouse';
        this.interaction.activePointers.delete(e.pointerId);

        if (e.pointerId === this.interaction.activePenId) {
            this.interaction.activePenId = null;
        }

        if (this.interaction.pendingTouchPan && e.pointerId === this.interaction.pendingTouchPan.pointerId) {
            this.clearLongPress();
            this.interaction.pendingTouchPan = null;
            this.canvas.classList.remove('panning');
        }

        // If OS palm rejection cancelled a touch stroke or erase, abort and restore cleanly
        if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && e.pointerId === this.interaction.activeDrawPointerId) {
            this.clearLongPress();
            if (pType === 'touch') {
                this.abortTentativeTouchStroke();
            } else {
                if (this.interaction.isDrawingHighlight) {
                    this.finalizeHighlightDraft(e);
                } else if (this.interaction.isDrawingPath && this.interaction.draggedElement) {
                    this.finalizePenStroke(e);
                } else {
                    if (this.interaction.isErasingPath && this.interaction.hasErasedDuringDrag && this.interaction.pendingErasedItems.length > 0) {
                        this.pushHistory({ type: 'delete', items: this.interaction.pendingErasedItems });
                    }
                    this.interaction.isDrawingPath = false;
                    this.interaction.isDrawingHighlight = false;
                    this.interaction.highlightDraft = null;
                    this.interaction.isErasingPath = false;
                    this.interaction.hasErasedDuringDrag = false;
                    this.interaction.prevEraserWorld = null;
                    this.interaction.eraserCursorWorld = null;
                    this.interaction.activeDrawPointerId = null;
                    this.interaction.activeDrawPointerType = null;
                    this.interaction.draggedElement = null;
                    this.interaction.pendingErasedItems = [];
                    this.resetActiveStrokeBuffer();
                    this.invalidateStaticLayer();
                    document.body.classList.remove('is-drawing');
                    this.render();
                }
            }
        }

        if (e.pointerId === this.interaction.activePrimaryPointerId) {
            this.clearLongPress();
            this.interaction.pendingDeselectDraw = null;
            if (this.interaction.isDraggingElements) {
                this.commitPendingDragOffset();
            } else if (this.interaction.hasMovedDuringDrag && this.interaction.pendingModifyBefore && this.interaction.pendingModifyElements) {
                this.recordModify(
                    this.interaction.pendingModifyBefore,
                    this.interaction.pendingModifyElements.map(el => this.cloneCleanElement(el))
                );
            }
            if (this.interaction.isSelecting && this.interaction.preSelectionBackup) {
                this.interaction.selectedElements = this.interaction.preSelectionBackup;
                if (window.flux) window.flux.updateEditBar();
            }
            this.interaction.isSelecting = false;
            this.interaction.selectionBox = null;
            this.interaction.pendingTapElement = null;
            this.interaction.isPanning = false;
            this.interaction.isDraggingHandle = false;
            this.interaction.isDraggingElements = false;
            this.interaction.activePrimaryPointerId = null;
            this.interaction.draggedElement = null;
            this.interaction.draggedHandle = null;
            this.interaction.pendingModifyBefore = null;
            this.interaction.pendingModifyElements = null;
            this.interaction.preSelectionBackup = null;
            this.interaction.hasMovedDuringDrag = false;
            this.interaction.pendingLinkHit = null;
            this.interaction.pendingLinkDownClient = null;
            this.interaction.snappedPoint = null;
            this.canvas.classList.remove('panning');
            this.render();
        }

        if (this.interaction.isPinching && this.getTouchPointers().length < 2) {
            this.interaction.isPinching = false;
            this.interaction.pinchPrevDist = 0;
        }

        if (this.getTouchPointers().length === 0) {
            this.interaction.ignoreTouchesUntilAllUp = false;
        }
    }

    commitPendingDragOffset() {
        const dragOffset = this.interaction.dragOffset;
        const dx = dragOffset ? dragOffset.x : 0;
        const dy = dragOffset ? dragOffset.y : 0;

        if (
            this.interaction.isDraggingElements &&
            this.interaction.hasMovedDuringDrag &&
            this.interaction.pendingModifyElements &&
            this.interaction.pendingModifyElements.length > 0 &&
            (dx !== 0 || dy !== 0)
        ) {
            const movable = this.interaction.pendingModifyElements;
            for (let i = 0; i < movable.length; i++) {
                const el = movable[i];
                if (el.type === 'line') {
                    el.p1.x += dx; el.p1.y += dy;
                    el.p2.x += dx; el.p2.y += dy;
                } else if (el.type === 'pen') {
                    const pts = el.points;
                    for (let j = 0; j < pts.length; j++) {
                        pts[j].x += dx;
                        pts[j].y += dy;
                    }
                    el._path2d = null;
                } else if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'pdf' || el.type === 'highlight') {
                    el.x += dx;
                    el.y += dy;
                }

                if (el._bounds) {
                    el._bounds.minX += dx;
                    el._bounds.maxX += dx;
                    el._bounds.minY += dy;
                    el._bounds.maxY += dy;
                    this.updateElementInBlocks(el, true);
                } else {
                    this.updateElementInBlocks(el);
                }
            }

            if (this.interaction.pendingModifyBefore) {
                this.recordModify(
                    this.interaction.pendingModifyBefore,
                    movable.map(el => this.cloneCleanElement(el))
                );
            }
            this.invalidateSelectionLayer();
        }

        this.interaction.dragOffset = { x: 0, y: 0 };
        this.interaction.pendingModifyBefore = null;
        this.interaction.pendingModifyElements = null;
        this.interaction.hasMovedDuringDrag = false;
    }

    // --- ELEMENT MANIPULATION ---

    getElementHandles(el) {
        if (el.type === 'line') return [el.p1, el.p2];
        
        // PDF has handles only on corners (resize constrain preferred)
        if (el.type === 'pdf') {
            const {x, y, width: w, height: h} = el;
            return [
                {x, y, id: 0}, 
                {x: x+w, y, id: 2}, 
                {x: x+w, y: y+h, id: 4}, 
                {x, y: y+h, id: 6}
            ];
        }

        // Horizontal line highlights only expose left/right width handles
        if (el.type === 'highlight' && el.highlightMode === 'line') {
            const {x, y, width: w, height: h} = el;
            return [
                {x: x + w, y: y + h / 2, id: 3},
                {x, y: y + h / 2, id: 7}
            ];
        }

        // Box elements (Text, Shape, Image, Rectangle Highlight) have 8 handles
        if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'highlight') {
            const {x, y, width: w, height: h} = el;
            return [
                {x, y, id: 0}, {x: x+w/2, y, id: 1}, {x: x+w, y, id: 2}, 
                {x: x+w, y: y+h/2, id: 3}, {x: x+w, y: y+h, id: 4}, {x: x+w/2, y: y+h, id: 5}, 
                {x, y: y+h, id: 6}, {x, y: y+h/2, id: 7}
            ];
        }
        return [];
    }

    startPenToolActionAt(worldPt, e, pType, allowLongPress = false) {
        this.interaction.selectedElements = [];

        // 4A. PEN STROKE ERASER MODE (Erase entire stroke/highlight on contact)
        if (window.flux && window.flux.state && window.flux.state.penEraserActive) {
            this.interaction.pendingErasedItems = [];
            this.interaction.isErasingPath = true;
            this.interaction.hasErasedDuringDrag = false;
            this.interaction.activeDrawPointerId = e.pointerId;
            this.interaction.activeDrawPointerType = pType;
            this.interaction.isTouchStrokeTentative = (pType === 'touch');
            this.interaction.touchStrokeStartTime = Date.now();
            this.interaction.prevEraserWorld = { x: worldPt.x, y: worldPt.y };
            this.interaction.eraserCursorWorld = { x: worldPt.x, y: worldPt.y };
            document.body.classList.add('is-drawing');

            if (this.erasePenStrokesAlongSegment(worldPt, worldPt)) {
                this.interaction.hasErasedDuringDrag = true;
                this.invalidateStaticLayer();
            }
            if (allowLongPress && !this.interaction.hasErasedDuringDrag) {
                this.startLongPressWatch(e, worldPt);
            }
            this.render();
            if (window.flux) window.flux.updateEditBar();
            return;
        }

        const autoColor = this.themeColors.autoColor;

        if (window.flux && window.flux.state && window.flux.state.penType === 'highlighter') {
            const fState = window.flux.state;
            const hlColor = fState.highlighterIsAuto
                ? autoColor
                : (fState.highlighterColor || '#facc15');
            const hlAuto = !!fState.highlighterIsAuto;
            const hlOpacity = (typeof fState.highlighterOpacity === 'number' && Number.isFinite(fState.highlighterOpacity))
                ? Math.min(1, Math.max(0.05, fState.highlighterOpacity))
                : 0.4;
            const hlMode = (fState.highlighterMode === 'line' || fState.highlighterMode === 'text')
                ? fState.highlighterMode
                : 'rect';
            const hlHeight = Math.max(4, fState.highlighterHeight || 24);

            if (hlMode === 'text') {
                const targetTextBox = this.findTextBoxAtForHighlight(worldPt);
                const charLayout = targetTextBox ? this.getTextBoxCharLayout(targetTextBox) : [];
                const maxHitDist = targetTextBox ? Math.max(28, (targetTextBox.fontSize || 16) * 1.8) : 0;
                const startIdx = (targetTextBox && charLayout.length > 0)
                    ? this.findNearestCharIndex(charLayout, worldPt, maxHitDist)
                    : -1;

                if (!targetTextBox || startIdx === -1) {
                    if (allowLongPress) {
                        this.interaction.activePrimaryPointerId = e.pointerId;
                        this.startLongPressWatch(e, worldPt);
                    }
                    return;
                }

                this.interaction.isDrawingHighlight = true;
                this.interaction.activeDrawPointerId = e.pointerId;
                this.interaction.activeDrawPointerType = pType;
                this.interaction.isTouchStrokeTentative = (pType === 'touch');
                this.interaction.touchStrokeStartTime = Date.now();
                this.interaction.highlightDraft = {
                    highlightMode: 'text',
                    targetEl: targetTextBox,
                    charLayout,
                    startX: worldPt.x,
                    startY: worldPt.y,
                    startIdx,
                    endIdx: startIdx,
                    rects: [],
                    color: hlColor,
                    isAutoColor: hlAuto,
                    opacity: hlOpacity
                };
                if (allowLongPress) {
                    this.startLongPressWatch(e, worldPt);
                }
                document.body.classList.add('is-drawing');
                this.render();
                window.flux.updateEditBar();
                return;
            }

            this.interaction.isDrawingHighlight = true;
            this.interaction.activeDrawPointerId = e.pointerId;
            this.interaction.activeDrawPointerType = pType;
            this.interaction.isTouchStrokeTentative = (pType === 'touch');
            this.interaction.touchStrokeStartTime = Date.now();
            this.interaction.highlightDraft = {
                highlightMode: hlMode,
                startX: worldPt.x,
                startY: worldPt.y,
                lineHeight: hlHeight,
                x: worldPt.x,
                y: hlMode === 'line' ? (worldPt.y - hlHeight / 2) : worldPt.y,
                width: 0,
                height: hlMode === 'line' ? hlHeight : 0,
                color: hlColor,
                isAutoColor: hlAuto,
                opacity: hlOpacity
            };
            if (allowLongPress) {
                this.startLongPressWatch(e, worldPt);
            }
            document.body.classList.add('is-drawing');
            this.render();
            window.flux.updateEditBar();
            return;
        }

        let penColor = autoColor;
        let isAuto = true;
        let strokeWidth = 3;
        let dashStyle = 'solid';
        let penOpacity = 1;

        if (window.flux && window.flux.state) {
            if (window.flux.state.penIsAuto) {
                penColor = autoColor;
                isAuto = true;
            } else if (window.flux.state.penColor) {
                penColor = window.flux.state.penColor;
                isAuto = false;
            }
            if (window.flux.state.penWidth) strokeWidth = window.flux.state.penWidth;
            if (window.flux.state.penDashStyle) dashStyle = window.flux.state.penDashStyle;
            if (typeof window.flux.state.penOpacity === 'number') penOpacity = window.flux.state.penOpacity;
        }

        this.startPath(penColor, isAuto, strokeWidth, dashStyle, penOpacity);
        this.interaction.activeDrawPointerId = e.pointerId;
        this.interaction.activeDrawPointerType = pType;
        this.interaction.isTouchStrokeTentative = (pType === 'touch');
        this.interaction.touchStrokeStartTime = Date.now();
        const firstPt = { x: worldPt.x, y: worldPt.y };
        this.interaction.draggedElement.points.push(firstPt);
        this.expandPenBounds(this.interaction.draggedElement, firstPt);
        this.updateElementInBlocks(this.interaction.draggedElement, true);
        if (penOpacity >= 0.999 && dashStyle === 'solid') {
            this.initActiveStrokeBuffer(this.interaction.draggedElement);
        }
        this.startHoldStraightenWatch(e);
        if (allowLongPress) {
            this.startLongPressWatch(e, worldPt);
        }
        this.render();
        if (window.flux) window.flux.updateEditBar();
    }

    resizeElement(el, handleIdx, mouse) {
        if (!el || el.locked) return;
        this.invalidateSelectionLayer();
        if (el.renderedImage) this.releaseRenderedImage(el); // Invalidate & free cache
        
        if (el.type === 'line') { 
            const key = handleIdx === 0 ? 'p1' : 'p2'; 
            const otherKey = handleIdx === 0 ? 'p2' : 'p1';

            let targetX = mouse.x;
            let targetY = mouse.y;
            let didSnapEndpoint = false;

            if (el.snapEndpoints) {
                const snapScreenRadius = 26;
                const snapWorldRadius = snapScreenRadius / this.view.scale;
                let closestDist = Infinity;
                let bestEndpoint = null;

                for (let i = 0; i < this.elements.length; i++) {
                    const other = this.elements[i];
                    if (other === el || other.type !== 'line') continue;

                    const candidates = [other.p1, other.p2];
                    for (let c = 0; c < candidates.length; c++) {
                        const pt = candidates[c];
                        const d = Math.hypot(targetX - pt.x, targetY - pt.y);
                        if (d <= snapWorldRadius && d < closestDist) {
                            closestDist = d;
                            bestEndpoint = pt;
                        }
                    }
                }

                if (bestEndpoint) {
                    targetX = bestEndpoint.x;
                    targetY = bestEndpoint.y;
                    didSnapEndpoint = true;
                    this.interaction.snappedPoint = { x: targetX, y: targetY };
                } else {
                    this.interaction.snappedPoint = null;
                }
            } else {
                this.interaction.snappedPoint = null;
            }

            if (!didSnapEndpoint && el.snapAngle) {
                const anchor = el[otherKey];
                const dx = targetX - anchor.x;
                const dy = targetY - anchor.y;
                const dist = Math.hypot(dx, dy);

                if (dist > 0.001) {
                    const angle = Math.atan2(dy, dx);
                    const step = Math.PI / 4;
                    const normMod = ((Math.round(angle / step) % 8) + 8) % 8;

                    if (normMod === 0) {
                        el[key].x = anchor.x + dist;
                        el[key].y = anchor.y;
                    } else if (normMod === 2) {
                        el[key].x = anchor.x;
                        el[key].y = anchor.y + dist;
                    } else if (normMod === 4) {
                        el[key].x = anchor.x - dist;
                        el[key].y = anchor.y;
                    } else if (normMod === 6) {
                        el[key].x = anchor.x;
                        el[key].y = anchor.y - dist;
                    } else {
                        const dDiag = dist / Math.SQRT2;
                        const sx = (normMod === 1 || normMod === 7) ? 1 : -1;
                        const sy = (normMod === 1 || normMod === 3) ? 1 : -1;
                        el[key].x = anchor.x + sx * dDiag;
                        el[key].y = anchor.y + sy * dDiag;
                    }
                } else {
                    el[key].x = targetX;
                    el[key].y = targetY;
                }
            } else {
                el[key].x = targetX; 
                el[key].y = targetY; 
            }
            return; 
        }
        
        if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'pdf' || el.type === 'highlight') {
            const minW = el.type === 'highlight' ? 8 : 20;
            const minH = el.type === 'highlight' ? 4 : 20;
            const right = el.x + el.width;
            const bottom = el.y + el.height;
            const isCorner = [0, 2, 4, 6].includes(handleIdx);
            const proportional = isCorner && el.type !== 'text' && el.type !== 'highlight';
            const ratio = this.interaction.aspectRatio;

            // 1. Calculate new dimensions based on handle direction
            switch(handleIdx) {
                case 0: el.width = right - mouse.x; el.height = bottom - mouse.y; break;
                case 1: el.height = bottom - mouse.y; break;
                case 2: el.width = mouse.x - el.x; el.height = bottom - mouse.y; break;
                case 3: el.width = mouse.x - el.x; break;
                case 4: el.width = mouse.x - el.x; el.height = mouse.y - el.y; break;
                case 5: el.height = mouse.y - el.y; break;
                case 6: el.width = right - mouse.x; el.height = mouse.y - el.y; break;
                case 7: el.width = right - mouse.x; break;
            }

            // 2. Enforce Proportional scaling for Images/PDFs/Shapes on corners
            if (proportional) {
                if (el.width / ratio > el.height) el.height = el.width / ratio;
                else el.width = el.height * ratio;
            }

            // 3. Min size constraints
            if (el.width < minW) { 
                el.width = minW; 
                if (proportional) el.height = el.width / ratio; 
            }
            if (el.height < minH) { 
                el.height = minH; 
                if (proportional) el.width = el.height * ratio; 
            }

            // 4. Adjust Position (Anchor logic)
            if (handleIdx === 0) { el.x = right - el.width; el.y = bottom - el.height; }
            else if (handleIdx === 1) { el.y = bottom - el.height; }
            else if (handleIdx === 2) { el.y = bottom - el.height; }
            else if (handleIdx === 6) { el.x = right - el.width; }
            else if (handleIdx === 7) { el.x = right - el.width; }
        }
    }

    /**
     * @method isPointInElement
     * @description Hit testing logic for selection.
     */
    isPointInElement(p, el) {
        if (el.type === 'line' || el.type === 'pen') {
            const b = this.getElementBounds(el);
            if (b) {
                const hitMargin = Math.max(
                    this.config.hitThreshold / this.view.scale,
                    (el.strokeWidth || el.width || 3) / 2 + 15 / this.view.scale
                );
                if (
                    p.x < b.minX - hitMargin ||
                    p.x > b.maxX + hitMargin ||
                    p.y < b.minY - hitMargin ||
                    p.y > b.maxY + hitMargin
                ) {
                    return false;
                }
            }

            // Calculate distance to segment/polyline
            const effectiveHitThreshold = Math.max(this.config.hitThreshold, ((el.strokeWidth || el.width || 3) * this.view.scale) / 2 + 15);
            if (el.type === 'line') return this.getDistPointToSegment(p, el.p1, el.p2) * this.view.scale < effectiveHitThreshold;
            const pts = el.points;
            if (!pts || pts.length === 0) return false;
            if (pts.length === 1) {
                return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) * this.view.scale < effectiveHitThreshold;
            }
            // For pen, check every segment
            for (let i = 0; i < pts.length - 1; i++) {
                if (this.getDistPointToSegment(p, pts[i], pts[i + 1]) * this.view.scale < effectiveHitThreshold) {
                    return true;
                }
            }
            return false;
        }
        // AABB check for boxes
        if (el.type === 'highlight') {
            const padY = el.highlightMode === 'line'
                ? Math.max(0, (14 / this.view.scale - el.height) / 2)
                : 0;
            return p.x >= el.x && p.x <= el.x + el.width && p.y >= el.y - padY && p.y <= el.y + el.height + padY;
        }
        if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'pdf') {
            return p.x >= el.x && p.x <= el.x + el.width && p.y >= el.y && p.y <= el.y + el.height;
        }
        return false;
    }

    finalizeSelection() {
        const box = this.interaction.selectionBox; if (!box) return;
        const x1 = Math.min(box.startX, box.currentX), y1 = Math.min(box.startY, box.currentY);
        const x2 = Math.max(box.startX, box.currentX), y2 = Math.max(box.startY, box.currentY);

        const minBc = this.getBlockCoords(x1, y1);
        const maxBc = this.getBlockCoords(x2, y2);
        const candidateSet = new Set();

        for (let bx = minBc.bx; bx <= maxBc.bx; bx++) {
            for (let by = minBc.by; by <= maxBc.by; by++) {
                const block = this.blocks.get(this.getBlockKey(bx, by));
                if (!block || !block.elements || block.elements.size === 0) continue;
                for (const el of block.elements) {
                    candidateSet.add(el);
                }
            }
        }

        const selected = [];
        for (const el of candidateSet) {
            if (el.type === 'line') {
                if (el.p1.x >= x1 && el.p1.x <= x2 && el.p1.y >= y1 && el.p1.y <= y2) {
                    selected.push(el);
                }
            } else if (el.type === 'pen') {
                const pts = el.points;
                if (!pts || pts.length === 0) continue;
                const b = this.getElementBounds(el);
                if (b) {
                    if (b.maxX < x1 || b.minX > x2 || b.maxY < y1 || b.minY > y2) continue;
                    if (b.minX >= x1 && b.maxX <= x2 && b.minY >= y1 && b.maxY <= y2) {
                        selected.push(el);
                        continue;
                    }
                }
                for (let i = 0; i < pts.length; i++) {
                    const p = pts[i];
                    if (p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2) {
                        selected.push(el);
                        break;
                    }
                }
            } else if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'pdf' || el.type === 'highlight') {
                // Strict containment for box elements
                if (el.x >= x1 && el.x + el.width <= x2 && el.y >= y1 && el.y + el.height <= y2) {
                    selected.push(el);
                }
            }
        }

        if (selected.length > 1) {
            selected.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
        }
        this.interaction.selectedElements = selected;
    }

    getDistPointToSegment(p, v, w) {
        const l2 = Math.pow(v.x - w.x, 2) + Math.pow(v.y - w.y, 2);
        if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
        let t = Math.max(0, Math.min(1, ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2));
        return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
    }


    // --- RENDERING PIPELINE ---

    resize() { 
        this.performResize();
        // Run on next animation frame and timeouts to handle orientation animation transitions gracefully
        requestAnimationFrame(() => this.performResize());
        clearTimeout(this._resizeTimer);
        this._resizeTimer = setTimeout(() => this.performResize(), 150);
        setTimeout(() => this.performResize(), 350);
    }

    performResize() {
        const dpr = window.devicePixelRatio || 1;
        
        // Force the layout engine to determine dimensions instead of manually feeding them
        this.canvas.style.width = '100%';
        this.canvas.style.height = '100%';
        
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        
        if (width === 0 || height === 0) return;

        // Keep the world point currently centered on screen stationary when resizing or rotating
        if (this._lastWindowWidth && this._lastWindowHeight) {
            const dx = (width - this._lastWindowWidth) / 2;
            const dy = (height - this._lastWindowHeight) / 2;
            this.view.offsetX += dx;
            this.view.offsetY += dy;
        }
        this._lastWindowWidth = width;
        this._lastWindowHeight = height;

        this.canvas.width = Math.round(width * dpr); 
        this.canvas.height = Math.round(height * dpr); 
        this.ctx.setTransform(1, 0, 0, 1, 0, 0); // Reset transform before applying new DPR scale
        this.ctx.scale(dpr, dpr); 
        this.ctx.imageSmoothingEnabled = true; 

        if (this.staticCanvas && this.staticCtx) {
            this.staticCanvas.width = this.canvas.width;
            this.staticCanvas.height = this.canvas.height;
            this.staticCtx.setTransform(1, 0, 0, 1, 0, 0);
            this.staticCtx.scale(dpr, dpr);
            this.staticCtx.imageSmoothingEnabled = true;
        }

        this.resetActiveStrokeBuffer();
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render(); 
    }

    getStaticExcludedSet() {
        const selected = this.interaction.selectedElements;
        const liveEl = (this.liveEditingElement && this.elements.includes(this.liveEditingElement))
            ? this.liveEditingElement
            : null;
        if ((!selected || selected.length === 0) && !liveEl) return null;
        const set = new Set(selected || []);
        if (liveEl) set.add(liveEl);
        return set;
    }

    setLiveEditingElement(el) {
        if (this.liveEditingElement && this.liveEditingElement !== el) {
            this.liveEditingElement._liveDirty = false;
        }
        this.liveEditingElement = (el && this.elements.includes(el)) ? el : null;
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render();
    }

    refreshLiveTextElement(el) {
        if (!el || !this.elements.includes(el)) return;
        const isLowDetail = this.view.scale < this.config.lodThreshold;
        const inView = !isLowDetail && this.isElementInView(el);

        if (!inView) {
            el._liveDirty = true;
            return;
        }

        el._liveDirty = false;
        this.renderMarkdownToImage(el);
        this.requestRender();
    }

    getExcludedSignature(excludedSet) {
        if (!excludedSet || excludedSet.size === 0) return '';
        const ids = [];
        for (const el of excludedSet) {
            ids.push(el.id);
        }
        if (ids.length > 1) ids.sort();
        return ids.join(',');
    }

    requestRender() {
        if (this._rafPending) return;
        this._rafPending = true;
        this._rafId = requestAnimationFrame(() => {
            this._rafPending = false;
            this._rafId = null;
            this.render();
        });
    }

    cancelPendingRender() {
        if (this._rafId !== null) {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
        this._rafPending = false;
    }

    render() {
        this.cancelPendingRender();
        this._renderFrameId++;
        const dpr = window.devicePixelRatio || 1;
        const logicalW = (this.canvas.width / dpr) || this._lastWindowWidth;
        const logicalH = (this.canvas.height / dpr) || this._lastWindowHeight;
        if (!logicalW || !logicalH || this.canvas.width === 0 || this.canvas.height === 0) return;

        // Elements excluded from the static cache (selected/dragged/resized elements)
        const excludedSet = this.getStaticExcludedSet();
        const excludedSignature = this.getExcludedSignature(excludedSet);
        if (excludedSignature !== this._lastExcludedSignature) {
            this.staticCacheValid = false;
            this._lastExcludedSignature = excludedSignature;
        }

        // 1. Rebuild Static Cache Layer ONLY when invalidated (pan, zoom, element add/edit/delete, theme, resize)
        if (
            !this.staticCacheValid ||
            this.staticCanvas.width !== this.canvas.width ||
            this.staticCanvas.height !== this.canvas.height
        ) {
            this.renderStaticLayer(excludedSet);
            this.staticCacheValid = true;
        }

        // 2. Blit Static Cache Layer onto the primary canvas (1:1 pixel copy, zero resampling)
        this.ctx.save();
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.drawImage(this.staticCanvas, 0, 0);
        this.ctx.restore();

        // 3. Active Interaction Layer: live stroke, selected/moving elements, marquee, indicators, HUD
        this.renderActiveLayer(excludedSet);
    }

    renderStaticLayer(excludedSet) {
        const dpr = window.devicePixelRatio || 1;
        if (this.staticCanvas.width !== this.canvas.width || this.staticCanvas.height !== this.canvas.height) {
            this.staticCanvas.width = this.canvas.width;
            this.staticCanvas.height = this.canvas.height;
        }
        this.staticCtx.setTransform(1, 0, 0, 1, 0, 0);
        this.staticCtx.scale(dpr, dpr);
        this.staticCtx.imageSmoothingEnabled = true;

        const logicalW = (this.staticCanvas.width / dpr) || this._lastWindowWidth;
        const logicalH = (this.staticCanvas.height / dpr) || this._lastWindowHeight;

        const prevCtx = this.ctx;
        this.ctx = this.staticCtx;
        try {
            // Clear exact viewport using cached theme background color
            this.ctx.fillStyle = this.themeColors.bg;
            this.ctx.fillRect(0, 0, logicalW, logicalH);

            // 1. Calculate active blocks (ON) vs inactive blocks (OFF)
            const blockState = this.updateActiveBlocks();
            this._lastBlockState = blockState;
            const activeBlocks = blockState.activeBlocks;
            this._staticRenderFrameId = this._renderFrameId;

            // 2. Render dot grid across visible viewport
            const isLowDetail = this.view.scale < this.config.lodThreshold;
            if (this.config.gridEnabled && !isLowDetail) {
                this.drawBlockGrid(blockState.visibleBounds);
            }

            // 3. Render block borders if enabled
            if (this.config.showBlockBorders) {
                this.drawBlockBorders(activeBlocks, blockState.visibleBounds);
            }

            // 4. Render all non-active/non-excluded elements belonging to active blocks
            this.drawElements(activeBlocks, excludedSet);
        } finally {
            this.ctx = prevCtx;
        }
    }

    ensureSelectionCacheLayer(cacheCandidates, isBulkSelection, hasMixedLockDrag, isLowDetail, dx, dy) {
        const dpr = window.devicePixelRatio || 1;
        const sigParts = new Array(cacheCandidates.length);
        for (let i = 0; i < cacheCandidates.length; i++) {
            sigParts[i] = cacheCandidates[i].id;
        }
        const signature = `${sigParts.join(',')}|b:${isBulkSelection ? 1 : 0}|m:${hasMixedLockDrag ? 1 : 0}`;
        const isActivelyZooming = this.interaction.isPinching || this.interaction.isZooming;

        if (
            this.selectionCache.signature !== signature ||
            this.selectionCache.hasMixedLockDrag !== hasMixedLockDrag
        ) {
            this.selectionCache.valid = false;
        } else if (
            !isActivelyZooming &&
            (this.selectionCache.scale !== this.view.scale ||
             this.selectionCache.dpr !== dpr ||
             this.selectionCache.isLowDetail !== isLowDetail)
        ) {
            this.selectionCache.valid = false;
        }

        const logicalW = (this.canvas.width / dpr) || this._lastWindowWidth || window.innerWidth;
        const logicalH = (this.canvas.height / dpr) || this._lastWindowHeight || window.innerHeight;

        if (this.selectionCache.valid && this.selectionCache.isViewportClamped && this.selectionCache.fullBounds) {
            const vpMinX = (0 - this.view.offsetX) / this.view.scale - dx;
            const vpMaxX = (logicalW - this.view.offsetX) / this.view.scale - dx;
            const vpMinY = (0 - this.view.offsetY) / this.view.scale - dy;
            const vpMaxY = (logicalH - this.view.offsetY) / this.view.scale - dy;
            const fb = this.selectionCache.fullBounds;
            const needMinX = Math.max(fb.minX, vpMinX);
            const needMaxX = Math.min(fb.maxX, vpMaxX);
            const needMinY = Math.max(fb.minY, vpMinY);
            const needMaxY = Math.min(fb.maxY, vpMaxY);

            if (needMaxX > needMinX && needMaxY > needMinY) {
                const cb = this.selectionCache.bounds;
                if (!cb || needMinX < cb.minX - 0.5 || needMaxX > cb.maxX + 0.5 || needMinY < cb.minY - 0.5 || needMaxY > cb.maxY + 0.5) {
                    this.selectionCache.valid = false;
                }
            }
        }

        if (this.selectionCache.valid) return;

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < cacheCandidates.length; i++) {
            const b = this.getElementBounds(cacheCandidates[i]);
            if (!b) continue;
            if (b.minX < minX) minX = b.minX;
            if (b.minY < minY) minY = b.minY;
            if (b.maxX > maxX) maxX = b.maxX;
            if (b.maxY > maxY) maxY = b.maxY;
        }
        if (minX === Infinity) {
            this.selectionCache.valid = false;
            return;
        }

        const screenPadWorld = (!isBulkSelection ? (this.config.handleRadius + 10) : 6) / Math.max(0.1, this.view.scale);
        const fullBounds = {
            minX: minX - screenPadWorld,
            minY: minY - screenPadWorld,
            maxX: maxX + screenPadWorld,
            maxY: maxY + screenPadWorld
        };

        const isMobile = this.isMobileOrLowMem();
        const maxDim = isMobile ? 2048 : 3072;
        const maxPixels = isMobile ? (1024 * 1024) : (2 * 1024 * 1024);
        const desiredScale = this.view.scale * dpr;

        const fullW = fullBounds.maxX - fullBounds.minX;
        const fullH = fullBounds.maxY - fullBounds.minY;
        const fullReqW = fullW * desiredScale;
        const fullReqH = fullH * desiredScale;

        let isViewportClamped = false;
        let targetBounds = fullBounds;
        let rasterScale = desiredScale;

        if (fullReqW > maxDim || fullReqH > maxDim || (Math.ceil(fullReqW) * Math.ceil(fullReqH)) > maxPixels) {
            isViewportClamped = true;
            const vpMinX = (0 - this.view.offsetX) / this.view.scale - dx;
            const vpMaxX = (logicalW - this.view.offsetX) / this.view.scale - dx;
            const vpMinY = (0 - this.view.offsetY) / this.view.scale - dy;
            const vpMaxY = (logicalH - this.view.offsetY) / this.view.scale - dy;
            const vpW = Math.max(1, vpMaxX - vpMinX);
            const vpH = Math.max(1, vpMaxY - vpMinY);

            const tMinX = Math.max(fullBounds.minX, vpMinX - vpW * 0.35);
            const tMaxX = Math.min(fullBounds.maxX, vpMaxX + vpW * 0.35);
            const tMinY = Math.max(fullBounds.minY, vpMinY - vpH * 0.35);
            const tMaxY = Math.min(fullBounds.maxY, vpMaxY + vpH * 0.35);

            if (tMaxX <= tMinX || tMaxY <= tMinY) {
                this.selectionCache = {
                    valid: true,
                    signature,
                    bounds: null,
                    fullBounds,
                    scale: this.view.scale,
                    dpr,
                    rasterScale,
                    pxW: 0,
                    pxH: 0,
                    isLowDetail,
                    isViewportClamped: true,
                    hasMixedLockDrag
                };
                return;
            }

            targetBounds = { minX: tMinX, minY: tMinY, maxX: tMaxX, maxY: tMaxY };
            const tW = targetBounds.maxX - targetBounds.minX;
            const tH = targetBounds.maxY - targetBounds.minY;
            const tReqW = tW * desiredScale;
            const tReqH = tH * desiredScale;

            if (tReqW > maxDim || tReqH > maxDim || (Math.ceil(tReqW) * Math.ceil(tReqH)) > maxPixels) {
                const dimFactor = Math.min(maxDim / Math.max(1, tReqW), maxDim / Math.max(1, tReqH));
                const areaFactor = Math.sqrt(maxPixels / Math.max(1, tReqW * tReqH));
                const clampFactor = Math.min(1, dimFactor, areaFactor) * 0.998;
                rasterScale = desiredScale * clampFactor;
            }
        }

        const worldW = Math.max(0.001, targetBounds.maxX - targetBounds.minX);
        const worldH = Math.max(0.001, targetBounds.maxY - targetBounds.minY);
        const pxW = Math.max(1, Math.min(maxDim, Math.ceil(worldW * rasterScale)));
        const pxH = Math.max(1, Math.min(maxDim, Math.ceil(worldH * rasterScale)));

        if (this.selectionCanvas.width !== pxW || this.selectionCanvas.height !== pxH) {
            this.selectionCanvas.width = pxW;
            this.selectionCanvas.height = pxH;
        }

        const sCtx = this.selectionCtx;
        const pixelScale = rasterScale / this.view.scale;
        sCtx.setTransform(1, 0, 0, 1, 0, 0);
        sCtx.clearRect(0, 0, pxW, pxH);
        sCtx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
        sCtx.imageSmoothingEnabled = true;

        const ordered = cacheCandidates.length > 1
            ? [...cacheCandidates].sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0))
            : cacheCandidates;

        const prevCtx = this.ctx;
        const prevOffX = this.view.offsetX;
        const prevOffY = this.view.offsetY;
        this.ctx = sCtx;
        this.view.offsetX = -targetBounds.minX * this.view.scale;
        this.view.offsetY = -targetBounds.minY * this.view.scale;
        this._isBuildingSelectionCache = true;
        try {
            const showSel = !isBulkSelection;
            for (let i = 0; i < ordered.length; i++) {
                const el = ordered[i];
                if (isViewportClamped) {
                    const b = this.getElementBounds(el);
                    if (b && (b.maxX < targetBounds.minX || b.minX > targetBounds.maxX || b.maxY < targetBounds.minY || b.minY > targetBounds.maxY)) {
                        continue;
                    }
                }
                this.renderSingleElement(el, isLowDetail, showSel);
            }
        } finally {
            this._isBuildingSelectionCache = false;
            this.ctx = prevCtx;
            this.view.offsetX = prevOffX;
            this.view.offsetY = prevOffY;
        }

        this.selectionCache = {
            valid: true,
            signature,
            bounds: targetBounds,
            fullBounds,
            scale: this.view.scale,
            dpr,
            rasterScale,
            pxW,
            pxH,
            isLowDetail,
            isViewportClamped,
            hasMixedLockDrag
        };
    }

    renderActiveLayer(excludedSet) {
        const isLowDetail = this.view.scale < this.config.lodThreshold;

        // 1. Render selected / dragged / resized / live-edited elements on top of the static cache
        const selected = this.interaction.selectedElements;
        const isBulkSelection = selected.length > this.config.bulkSelectionThreshold;
        const liveEl = (this.liveEditingElement && this.elements.includes(this.liveEditingElement))
            ? this.liveEditingElement
            : null;

        let totalPenPoints = 0;
        let hasLocked = false;
        let hasUnlocked = false;
        const nonLiveSelected = [];
        for (let i = 0; i < selected.length; i++) {
            const el = selected[i];
            if (el === liveEl) continue;
            nonLiveSelected.push(el);
            if (el.locked) hasLocked = true;
            else hasUnlocked = true;
            if (el.type === 'pen' && el.points) {
                totalPenPoints += el.points.length;
            }
        }

        const hasMixedLockDrag = !!(this.interaction.isDraggingElements && hasLocked && hasUnlocked);
        const cacheCandidates = hasMixedLockDrag
            ? nonLiveSelected.filter(el => !el.locked)
            : nonLiveSelected;

        const useSelectionCache = !this.interaction.isDrawingPath && cacheCandidates.length > 0 && (
            selected.length > 8 ||
            totalPenPoints > 300 ||
            (this.interaction.isDraggingElements && selected.length > 1)
        );

        if (excludedSet && excludedSet.size > 0) {
            const selectedSet = new Set(selected);
            const dragOffset = this.interaction.dragOffset;
            const dx = (this.interaction.isDraggingElements && dragOffset) ? dragOffset.x : 0;
            const dy = (this.interaction.isDraggingElements && dragOffset) ? dragOffset.y : 0;
            const hasDragOffset = (dx !== 0 || dy !== 0);

            if (useSelectionCache) {
                const cacheSet = new Set(cacheCandidates);

                // Render stationary excluded items (e.g. locked items during mixed drag, or liveEditingElement)
                const uncached = [];
                for (const el of excludedSet) {
                    if (!cacheSet.has(el)) uncached.push(el);
                }
                if (uncached.length > 1) {
                    uncached.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
                }
                for (let i = 0; i < uncached.length; i++) {
                    const el = uncached[i];
                    if (this.interaction.isDrawingPath && el === this.interaction.draggedElement) continue;
                    if (el.locked && this.isElementInView(el)) {
                        this.renderSingleElement(el, isLowDetail, !isBulkSelection && selectedSet.has(el));
                    }
                }

                this.ensureSelectionCacheLayer(cacheCandidates, isBulkSelection, hasMixedLockDrag, isLowDetail, dx, dy);
                if (this.selectionCache.valid && this.selectionCache.bounds && this.selectionCanvas.width > 0 && this.selectionCanvas.height > 0) {
                    const cb = this.selectionCache.bounds;
                    const blitWorldW = this.selectionCache.pxW / this.selectionCache.rasterScale;
                    const blitWorldH = this.selectionCache.pxH / this.selectionCache.rasterScale;
                    const sx = (cb.minX + dx) * this.view.scale + this.view.offsetX;
                    const sy = (cb.minY + dy) * this.view.scale + this.view.offsetY;
                    const sw = blitWorldW * this.view.scale;
                    const sh = blitWorldH * this.view.scale;
                    this.ctx.drawImage(this.selectionCanvas, sx, sy, sw, sh);
                }

                for (let i = 0; i < uncached.length; i++) {
                    const el = uncached[i];
                    if (el.locked) continue;
                    if (this.interaction.isDrawingPath && el === this.interaction.draggedElement) continue;
                    const elDx = (hasDragOffset && selectedSet.has(el)) ? dx : 0;
                    const elDy = (hasDragOffset && selectedSet.has(el)) ? dy : 0;
                    if (this.isElementInView(el, null, null, elDx, elDy)) {
                        const showSel = !isBulkSelection && selectedSet.has(el);
                        if (elDx !== 0 || elDy !== 0) {
                            this.ctx.save();
                            this.ctx.translate(elDx * this.view.scale, elDy * this.view.scale);
                            this.renderSingleElement(el, isLowDetail, showSel);
                            this.ctx.restore();
                        } else {
                            this.renderSingleElement(el, isLowDetail, showSel);
                        }
                    }
                }
            } else {
                if (this.selectionCanvas && this.selectionCanvas.width > 0) {
                    this.invalidateSelectionLayer(true);
                }
                const activeSelected = Array.from(excludedSet);
                if (activeSelected.length > 1) {
                    activeSelected.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
                }
                for (let i = 0; i < activeSelected.length; i++) {
                    const el = activeSelected[i];
                    if (this.interaction.isDrawingPath && el === this.interaction.draggedElement) continue;
                    const elDx = (!el.locked && hasDragOffset && selectedSet.has(el)) ? dx : 0;
                    const elDy = (!el.locked && hasDragOffset && selectedSet.has(el)) ? dy : 0;
                    if (this.isElementInView(el, null, null, elDx, elDy)) {
                        const showSel = !isBulkSelection && selectedSet.has(el);
                        if (elDx !== 0 || elDy !== 0) {
                            this.ctx.save();
                            this.ctx.translate(elDx * this.view.scale, elDy * this.view.scale);
                            this.renderSingleElement(el, isLowDetail, showSel);
                            this.ctx.restore();
                        } else {
                            this.renderSingleElement(el, isLowDetail, showSel);
                        }
                    }
                }
            }
        } else if (this.selectionCanvas && this.selectionCanvas.width > 0) {
            this.invalidateSelectionLayer(true);
        }

        if (isBulkSelection) {
            this.drawGroupSelectionBox(this.interaction.selectedElements);
        }

        // 2. Render active pen stroke incrementally
        if (this.interaction.isDrawingPath && this.interaction.draggedElement) {
            this.drawIncrementalPenStroke(this.interaction.draggedElement);
        }

        // 2B. Render active highlighter live preview
        if (this.interaction.isDrawingHighlight && this.interaction.highlightDraft) {
            const draft = this.interaction.highlightDraft;
            const autoColor = this.themeColors.autoColor;
            const fillColor = draft.isAutoColor ? autoColor : (draft.color || '#facc15');

            const previewRects = (draft.highlightMode === 'text')
                ? (Array.isArray(draft.rects) ? draft.rects : [])
                : ((draft.width > 0 && draft.height > 0) ? [draft] : []);

            if (previewRects.length > 0) {
                this.ctx.save();
                for (let i = 0; i < previewRects.length; i++) {
                    const pr = previewRects[i];
                    if (pr.width <= 0 || pr.height <= 0) continue;
                    const sPos = this.worldToScreen(pr.x, pr.y);
                    const sW = pr.width * this.view.scale;
                    const sH = pr.height * this.view.scale;
                    const radius = Math.min(6 * this.view.scale, sW * 0.2, sH * 0.2);

                    this.ctx.beginPath();
                    if (typeof this.ctx.roundRect === 'function' && radius > 0.5) {
                        this.ctx.roundRect(sPos.x, sPos.y, sW, sH, radius);
                    } else {
                        this.ctx.rect(sPos.x, sPos.y, sW, sH);
                    }
                    this.ctx.globalAlpha = draft.opacity;
                    this.ctx.fillStyle = fillColor;
                    this.ctx.fill();

                    this.ctx.globalAlpha = Math.min(1, draft.opacity + 0.35);
                    this.ctx.strokeStyle = fillColor;
                    this.ctx.lineWidth = 1;
                    this.ctx.setLineDash([4, 4]);
                    this.ctx.stroke();
                }
                this.ctx.restore();
            }
        }

        // 2C. Render long-press selection progress ring
        if (this.interaction.longPress && !this.interaction.longPress.triggered) {
            const lp = this.interaction.longPress;
            const mode = lp.indicatorMode || this.config.longPressIndicatorMode || 'fade';
            if (mode !== 'none') {
                const elapsed = Date.now() - lp.startTime;
                const graceDelay = mode === 'instant' ? 0 : Math.min(80, Math.round(lp.delay * 0.25));
                if (elapsed >= graceDelay) {
                    let alpha = 1;
                    if (mode === 'fade') {
                        const fadeEnd = lp.delay * 0.75;
                        const fadeDuration = Math.max(1, fadeEnd - graceDelay);
                        const t = Math.min(1, (elapsed - graceDelay) / fadeDuration);
                        alpha = t * t;
                    }
                    const progress = Math.min(1, (elapsed - graceDelay) / Math.max(1, lp.delay - graceDelay));
                    const sp = this.worldToScreen(lp.startWorld.x, lp.startWorld.y);
                    const radius = 22;
                    this.ctx.save();
                    this.ctx.globalAlpha = alpha;
                    this.ctx.beginPath();
                    this.ctx.arc(sp.x, sp.y, radius, 0, Math.PI * 2);
                    this.ctx.strokeStyle = this.themeColors.lpTrack;
                    this.ctx.lineWidth = 3;
                    this.ctx.stroke();

                    if (progress > 0) {
                        this.ctx.beginPath();
                        this.ctx.arc(sp.x, sp.y, radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
                        this.ctx.strokeStyle = this.themeColors.accent;
                        this.ctx.lineWidth = 3.5;
                        this.ctx.lineCap = 'round';
                        this.ctx.stroke();
                    }
                    this.ctx.restore();
                }
            }
        }

        // 3. Render marquee selection box
        this.drawSelectionMarquee();

        // 4. Render magnetic snap indicator
        if (this.interaction.snappedPoint) {
            const sp = this.worldToScreen(this.interaction.snappedPoint.x, this.interaction.snappedPoint.y);
            this.ctx.save();
            this.ctx.beginPath();
            this.ctx.arc(sp.x, sp.y, 8, 0, Math.PI * 2);
            this.ctx.fillStyle = this.themeColors.snapFill;
            this.ctx.fill();
            this.ctx.strokeStyle = this.themeColors.snapStroke;
            this.ctx.lineWidth = 2;
            this.ctx.stroke();
            this.ctx.restore();
        }

        // 5. Stroke eraser contact indicator
        if (this.interaction.isErasingPath && this.interaction.eraserCursorWorld) {
            const ep = this.worldToScreen(this.interaction.eraserCursorWorld.x, this.interaction.eraserCursorWorld.y);
            this.ctx.save();
            this.ctx.beginPath();
            this.ctx.arc(ep.x, ep.y, 12, 0, Math.PI * 2);
            this.ctx.fillStyle = this.themeColors.eraserFill;
            this.ctx.fill();
            this.ctx.strokeStyle = this.themeColors.eraserStroke;
            this.ctx.lineWidth = 1.5;
            this.ctx.stroke();
            this.ctx.restore();
        }

        // 6. Real-time spatial monitor HUD
        if (this.config.showBlockBorders && this._lastBlockState) {
            const bs = this._lastBlockState;
            this.drawBlockHUD(bs.activeBlocks.length, bs.inactiveCount, bs.emptyVisibleCount);
        }
    }

    drawIncrementalPenStroke(el) {
        if (!el || !el.points || el.points.length === 0) return;
        const pts = el.points;
        const autoColor = this.themeColors.autoColor;
        const strokeColor = el.isAutoColor ? autoColor : (el.color || autoColor);
        const lineW = (el.strokeWidth || el.width || 3) * this.view.scale;

        const elOpacity = (typeof el.opacity === 'number' && Number.isFinite(el.opacity))
            ? Math.min(1, Math.max(0.05, el.opacity))
            : 1;

        // Dashed/dotted or semi-transparent strokes render as a single unified path so opacity never compounds at overlaps
        if (elOpacity < 0.999 || el.dashStyle === 'dashed' || el.dashStyle === 'dotted') {
            this.renderSingleElement(el, false, false);
            return;
        }

        // Single dot before stroke moves
        if (pts.length === 1) {
            const s0 = this.worldToScreen(pts[0].x, pts[0].y);
            const r = Math.max(0.5, lineW / 2);
            this.ctx.save();
            this.ctx.beginPath();
            this.ctx.arc(s0.x, s0.y, r, 0, Math.PI * 2);
            this.ctx.fillStyle = strokeColor;
            this.ctx.fill();
            this.ctx.restore();
            return;
        }

        // If viewport or DPR changed mid-stroke, reset incremental buffer so it catches up cleanly
        const dpr = window.devicePixelRatio || 1;
        if (
            this.activeStroke.element !== el ||
            this.activeStroke.scale !== this.view.scale ||
            this.activeStroke.offsetX !== this.view.offsetX ||
            this.activeStroke.offsetY !== this.view.offsetY ||
            this.activeStroke.dpr !== dpr ||
            this.activeStrokeCanvas.width !== this.canvas.width ||
            this.activeStrokeCanvas.height !== this.canvas.height
        ) {
            this.initActiveStrokeBuffer(el);
        }

        // Commit only newly finalized quadratic Bezier segments (1..pts.length-2) onto activeStrokeCanvas
        if (pts.length >= 3 && this.activeStroke.committedIndex < pts.length - 2) {
            const aCtx = this.activeStrokeCtx;
            aCtx.save();
            aCtx.strokeStyle = strokeColor;
            aCtx.lineWidth = lineW;
            aCtx.lineCap = 'round';
            aCtx.lineJoin = 'round';
            aCtx.beginPath();

            let startIdx = Math.max(1, this.activeStroke.committedIndex + 1);
            let prevEnd = (startIdx === 1)
                ? this.worldToScreen(pts[0].x, pts[0].y)
                : this.activeStroke.lastPoint;

            aCtx.moveTo(prevEnd.x, prevEnd.y);
            for (let i = startIdx; i < pts.length - 1; i++) {
                const pCurr = this.worldToScreen(pts[i].x, pts[i].y);
                const pNext = this.worldToScreen(pts[i + 1].x, pts[i + 1].y);
                const midX = (pCurr.x + pNext.x) / 2;
                const midY = (pCurr.y + pNext.y) / 2;
                aCtx.quadraticCurveTo(pCurr.x, pCurr.y, midX, midY);
                this.activeStroke.lastPoint = { x: midX, y: midY };
                this.activeStroke.committedIndex = i;
            }
            aCtx.stroke();
            aCtx.restore();
        }

        // Blit committed stroke buffer 1:1 onto main canvas
        if (this.activeStroke.committedIndex >= 1) {
            this.ctx.save();
            this.ctx.setTransform(1, 0, 0, 1, 0, 0);
            this.ctx.drawImage(this.activeStrokeCanvas, 0, 0);
            this.ctx.restore();
        }

        // Draw only the transient tail from last committed midpoint (or p0) to the newest point
        const tailStart = (this.activeStroke.committedIndex >= 1 && this.activeStroke.lastPoint)
            ? this.activeStroke.lastPoint
            : this.worldToScreen(pts[0].x, pts[0].y);
        const sLast = this.worldToScreen(pts[pts.length - 1].x, pts[pts.length - 1].y);

        this.ctx.save();
        this.ctx.strokeStyle = strokeColor;
        this.ctx.lineWidth = lineW;
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';
        this.ctx.beginPath();
        this.ctx.moveTo(tailStart.x, tailStart.y);
        this.ctx.lineTo(sLast.x, sLast.y);
        this.ctx.stroke();
        this.ctx.restore();
    }

    drawBlockGrid(visibleBounds) {
        // Disappear if zoom optimization threshold is exceeded
        if (this.view.scale < this.config.lodThreshold) return;

        const gridStyle = this.config.gridStyle || 'dots';
        const gap = (this.config.gridSpacings && this.config.gridSpacings[gridStyle]) || this.config.dotGap || 40;
        const screenGap = gap * this.view.scale;
        if (screenGap < 8) return; // Prevent dense moire patterns

        const dpr = window.devicePixelRatio || 1;
        const defaultOpacity = gridStyle === 'dots' ? 30 : 15;
        const opacityPct = (this.config.gridOpacities && this.config.gridOpacities[gridStyle] !== undefined)
            ? this.config.gridOpacities[gridStyle]
            : defaultOpacity;
        const alpha = Math.min(1, Math.max(0.05, opacityPct / 100));
        const rgb = this.themeColors.gridRgb || (this.themeColors.isLight ? '0, 0, 0' : '255, 255, 255');
        const activeColor = `rgba(${rgb}, ${alpha})`;
        const cache = this._gridPatternCache;

        if (
            !cache.pattern ||
            cache.gridStyle !== gridStyle ||
            cache.scale !== this.view.scale ||
            cache.dpr !== dpr ||
            cache.color !== activeColor ||
            cache.dotGap !== gap ||
            cache.dotRadius !== this.config.dotRadius
        ) {
            const physicalGap = screenGap * dpr;
            let gridCount = 1;
            if (physicalGap < 24) gridCount = 4;
            else if (physicalGap < 56) gridCount = 2;

            const cellPx = Math.min(256, Math.max(4, Math.round(physicalGap)));
            const tilePx = cellPx * gridCount;
            const patternScale = screenGap / cellPx;

            if (!cache.canvas) {
                cache.canvas = document.createElement('canvas');
            }
            cache.canvas.width = tilePx;
            cache.canvas.height = tilePx;

            const tileCtx = cache.canvas.getContext('2d');
            tileCtx.clearRect(0, 0, tilePx, tilePx);
            tileCtx.fillStyle = activeColor;

            if (gridStyle === 'dots') {
                const dotRadius = this.config.dotRadius * Math.sqrt(this.view.scale);
                const tileDotRadius = dotRadius / patternScale;

                if (tileDotRadius <= 1.1) {
                    const size = Math.max(1, tileDotRadius * 2);
                    const half = size / 2;
                    for (let ix = 0; ix < gridCount; ix++) {
                        const cx = (ix + 0.5) * cellPx;
                        for (let iy = 0; iy < gridCount; iy++) {
                            const cy = (iy + 0.5) * cellPx;
                            tileCtx.fillRect(cx - half, cy - half, size, size);
                        }
                    }
                } else {
                    tileCtx.beginPath();
                    for (let ix = 0; ix < gridCount; ix++) {
                        const cx = (ix + 0.5) * cellPx;
                        for (let iy = 0; iy < gridCount; iy++) {
                            const cy = (iy + 0.5) * cellPx;
                            tileCtx.moveTo(cx + tileDotRadius, cy);
                            tileCtx.arc(cx, cy, tileDotRadius, 0, Math.PI * 2);
                        }
                    }
                    tileCtx.fill();
                }
            } else {
                const lineThickness = Math.max(1 / (patternScale * dpr), 0.9 / patternScale);
                const half = lineThickness / 2;

                if (gridStyle === 'squares') {
                    for (let ix = 0; ix < gridCount; ix++) {
                        const cx = (ix + 0.5) * cellPx;
                        tileCtx.fillRect(cx - half, 0, lineThickness, tilePx);
                    }
                }
                for (let iy = 0; iy < gridCount; iy++) {
                    const cy = (iy + 0.5) * cellPx;
                    tileCtx.fillRect(0, cy - half, tilePx, lineThickness);
                }
            }

            cache.pattern = this.ctx.createPattern(cache.canvas, 'repeat');
            cache.gridStyle = gridStyle;
            cache.scale = this.view.scale;
            cache.dpr = dpr;
            cache.color = activeColor;
            cache.dotGap = gap;
            cache.dotRadius = this.config.dotRadius;
            cache.cellPx = cellPx;
            cache.gridCount = gridCount;
        }

        if (!cache.pattern) return;

        const patternScale = screenGap / cache.cellPx;
        const tileScreenSize = cache.gridCount * screenGap;
        const rawX = this.view.offsetX - 0.5 * screenGap;
        const rawY = this.view.offsetY - 0.5 * screenGap;
        const originX = ((rawX % tileScreenSize) + tileScreenSize) % tileScreenSize - tileScreenSize;
        const originY = ((rawY % tileScreenSize) + tileScreenSize) % tileScreenSize - tileScreenSize;

        const logicalW = (this.canvas.width / dpr) || this._lastWindowWidth;
        const logicalH = (this.canvas.height / dpr) || this._lastWindowHeight;
        const pad = 2 / patternScale;

        this.ctx.save();
        this.ctx.translate(originX, originY);
        this.ctx.scale(patternScale, patternScale);
        this.ctx.fillStyle = cache.pattern;
        this.ctx.fillRect(
            -originX / patternScale - pad,
            -originY / patternScale - pad,
            logicalW / patternScale + pad * 2,
            logicalH / patternScale + pad * 2
        );
        this.ctx.restore();
    }

    drawBlockBorders(activeBlocks, visibleBounds) {
        if (!this.config.showBlockBorders) return;

        const bs = this.config.blockSize;
        const activeMap = new Map();
        for (let i = 0; i < activeBlocks.length; i++) {
            activeMap.set(activeBlocks[i].id, activeBlocks[i]);
        }

        const { minBx, maxBx, minBy, maxBy } = visibleBounds;

        this.ctx.save();

        for (let bx = minBx; bx <= maxBx; bx++) {
            for (let by = minBy; by <= maxBy; by++) {
                const key = this.getBlockKey(bx, by);
                const block = activeMap.get(key);
                const screenPos = this.worldToScreen(bx * bs, by * bs);
                const sW = bs * this.view.scale;
                const sH = bs * this.view.scale;

                if (block && block.elements && block.elements.size > 0) {
                    this.ctx.fillStyle = this.themeColors.blockFill;
                    this.ctx.fillRect(screenPos.x, screenPos.y, sW, sH);

                    this.ctx.strokeStyle = this.themeColors.blockBorder;
                    this.ctx.lineWidth = 1.5;
                    this.ctx.setLineDash([5, 5]);
                    this.ctx.strokeRect(screenPos.x, screenPos.y, sW, sH);

                    this.ctx.font = '10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
                    this.ctx.fillStyle = this.themeColors.selectionColor;
                    const count = block.elements.size;
                    const unitWord = typeof window.t === 'function'
                        ? window.t(count === 1 ? 'canvas.hud.blockItemOne' : 'canvas.hud.blockItemMany')
                        : (count === 1 ? 'item' : 'items');
                    const label = `[ ${bx},${by} ]  ·  ${count} ${unitWord}`;
                    this.ctx.fillText(label, screenPos.x + 8, screenPos.y + 16);
                } else {
                    this.ctx.strokeStyle = this.themeColors.blockEmptyBorder;
                    this.ctx.lineWidth = 1;
                    this.ctx.setLineDash([3, 6]);
                    this.ctx.strokeRect(screenPos.x, screenPos.y, sW, sH);
                }
            }
        }

        this.ctx.restore();
    }

    drawBlockHUD(activeCount, inactiveCount, emptyCount) {
        const bg = this.themeColors.hudBg;
        const border = this.themeColors.hudBorder;
        const textMain = this.themeColors.hudText;
        const textMuted = this.themeColors.hudMuted;
        const accent = this.themeColors.hudAccent;
        const dotColor = activeCount > 0 ? this.themeColors.hudDotActive : this.themeColors.hudDotIdle;

        const renderedEl = this.metrics.renderedElements;
        const culledEl = this.metrics.culledElements;

        const tr = typeof window.t === 'function' ? window.t : null;
        const hudTitle = tr ? tr('canvas.hud.title') : 'SPATIAL ENGINE';
        const hudActive = tr ? tr('canvas.hud.active', { count: activeCount }) : `${activeCount} active`;
        const hudOff = tr ? tr('canvas.hud.off', { count: inactiveCount }) : `· ${inactiveCount} off`;
        const hudItems = tr ? tr('canvas.hud.items') : 'Items: ';
        const hudRendered = tr ? tr('canvas.hud.rendered', { count: renderedEl }) : `${renderedEl} rendered`;
        const hudCulled = tr ? tr('canvas.hud.culled', { count: culledEl }) : `· ${culledEl} culled`;
        const hudTotal = tr ? tr('canvas.hud.total', { count: this.elements.length }) : `(total ${this.elements.length})`;

        const padX = 14;
        const padY = 10;
        const height = 54;
        const x = 16;
        const y = this._lastWindowHeight - 80 - height;

        const dpr = window.devicePixelRatio || 1;

        this.ctx.save();
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const titleFont = '600 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        const metricFont = '500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
        const subFont = '400 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

        this.ctx.font = titleFont;
        const titleW = this.ctx.measureText(hudTitle).width;
        this.ctx.font = metricFont;
        const activeW = this.ctx.measureText(hudActive).width;
        const offW = this.ctx.measureText(hudOff).width;
        const topRowW = 13 + titleW + 10 + activeW + 6 + offW;

        this.ctx.font = subFont;
        const itemsW = this.ctx.measureText(hudItems).width;
        const renderedW = this.ctx.measureText(hudRendered).width;
        const culledW = this.ctx.measureText(hudCulled).width;
        const totalW = this.ctx.measureText(hudTotal).width;
        const subRowW = itemsW + renderedW + 5 + culledW + 5 + totalW;

        const width = Math.max(248, Math.ceil(Math.max(topRowW, subRowW) + padX * 2));

        // Backdrop panel
        this.ctx.fillStyle = bg;
        this.ctx.strokeStyle = border;
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        if (typeof this.ctx.roundRect === 'function') {
            this.ctx.roundRect(x, y, width, height, 10);
        } else {
            this.ctx.rect(x, y, width, height);
        }
        this.ctx.fill();
        this.ctx.stroke();

        // Status indicator dot
        this.ctx.beginPath();
        this.ctx.arc(x + padX + 3, y + padY + 6, 3.5, 0, Math.PI * 2);
        this.ctx.fillStyle = dotColor;
        this.ctx.fill();

        // Header
        this.ctx.font = titleFont;
        this.ctx.fillStyle = accent;
        this.ctx.fillText(hudTitle, x + padX + 13, y + padY + 9);

        // Blocks metric on the right
        let metricX = x + padX + 13 + titleW + 10;
        this.ctx.font = metricFont;
        this.ctx.fillStyle = textMain;
        this.ctx.fillText(hudActive, metricX, y + padY + 9);
        metricX += activeW + 6;
        this.ctx.fillStyle = textMuted;
        this.ctx.fillText(hudOff, metricX, y + padY + 9);

        // Subline: Element metrics
        let subX = x + padX;
        this.ctx.font = subFont;
        this.ctx.fillStyle = textMuted;
        this.ctx.fillText(hudItems, subX, y + padY + 28);
        subX += itemsW;
        this.ctx.fillStyle = textMain;
        this.ctx.fillText(hudRendered, subX, y + padY + 28);
        subX += renderedW + 5;
        this.ctx.fillStyle = textMuted;
        this.ctx.fillText(hudCulled, subX, y + padY + 28);
        subX += culledW + 5;
        this.ctx.fillText(hudTotal, subX, y + padY + 28);

        this.ctx.restore();
    }

    isElementInView(el, viewTopLeft = null, viewBottomRight = null, dx = 0, dy = 0) {
        if (!viewTopLeft || !viewBottomRight) {
            const margin = 50;
            viewTopLeft = this.screenToWorld(-margin, -margin);
            viewBottomRight = this.screenToWorld(this._lastWindowWidth + margin, this._lastWindowHeight + margin);
        }

        const bounds = this.getElementBounds(el);
        if (!bounds) return true;

        return !(bounds.maxX + dx < viewTopLeft.x || bounds.minX + dx > viewBottomRight.x || 
                 bounds.maxY + dy < viewTopLeft.y || bounds.minY + dy > viewBottomRight.y);
    }

    drawElements(activeBlocks, excludedSet = null) {
        const isLowDetail = this.view.scale < this.config.lodThreshold;
        const margin = 50;
        const viewTopLeft = this.screenToWorld(-margin, -margin);
        const viewBottomRight = this.screenToWorld(this._lastWindowWidth + margin, this._lastWindowHeight + margin);
        const activeDrawEl = this.interaction.isDrawingPath ? this.interaction.draggedElement : null;

        // Collect only unique, in-view static elements from active blocks (O(visible) instead of O(total))
        const seen = new Set();
        const visibleElements = [];
        for (let i = 0; i < activeBlocks.length; i++) {
            for (const el of activeBlocks[i].elements) {
                if (seen.has(el)) continue;
                seen.add(el);
                if (el === activeDrawEl) continue;
                if (excludedSet && excludedSet.has(el)) continue;
                if (this.isElementInView(el, viewTopLeft, viewBottomRight)) {
                    visibleElements.push(el);
                }
            }
        }

        if (visibleElements.length > 1) {
            visibleElements.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
        }

        for (let i = 0; i < visibleElements.length; i++) {
            this.renderSingleElement(visibleElements[i], isLowDetail, false);
        }

        this.evictBitmapCache();
        const extraActiveCount = (excludedSet ? excludedSet.size : 0) + (activeDrawEl ? 1 : 0);
        this.metrics.renderedElements = visibleElements.length + extraActiveCount;
        this.metrics.culledElements = Math.max(0, this.elements.length - this.metrics.renderedElements);
    }

    renderSingleElement(el, isLowDetail, isSelected) {
        this.ctx.save();
        
        const showIndividualSelection = isSelected && this.interaction.selectedElements.length <= this.config.bulkSelectionThreshold;
        const autoColor = this.themeColors.autoColor;
        const elOpacity = (typeof el.opacity === 'number' && Number.isFinite(el.opacity))
            ? Math.min(1, Math.max(0.05, el.opacity))
            : 1;

        // Lines and pen lines
        if (el.type === 'line' || el.type === 'pen') {
            const strokeColor = el.isAutoColor ? autoColor : (el.color || autoColor);
            this.ctx.strokeStyle = strokeColor;
            this.ctx.lineWidth = (el.strokeWidth || el.width || 3) * this.view.scale;
            this.ctx.lineCap = 'round'; 
            this.ctx.lineJoin = 'round';
            
            if (!isLowDetail) {
                if (el.dashStyle === 'dashed') this.ctx.setLineDash([15 * this.view.scale, 10 * this.view.scale]);
                else if (el.dashStyle === 'dotted') this.ctx.setLineDash([2 * this.view.scale, 8 * this.view.scale]);
            }

            if (el.type === 'line') {
                const sP1 = this.worldToScreen(el.p1.x, el.p1.y);
                const sP2 = this.worldToScreen(el.p2.x, el.p2.y);
                const strokeVal = el.strokeWidth || el.width || 3;
                const hL = (strokeVal * 4 + 6) * this.view.scale;
                const arrowAltitude = hL * Math.cos(Math.PI / 6);

                const dx = sP2.x - sP1.x;
                const dy = sP2.y - sP1.y;
                const len = Math.hypot(dx, dy);

                let startTrim = 0;
                let endTrim = 0;

                if (!isLowDetail) {
                    if (el.arrowStart) startTrim = arrowAltitude;
                    if (el.arrowEnd) endTrim = arrowAltitude;
                }

                if (isSelected) {
                    this.ctx.save();
                    this.ctx.globalAlpha = 1;
                    const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                    this.ctx.strokeStyle = el.locked ? this.themeColors.lockedGlow : this.themeColors.selectionGlow;
                    this.ctx.lineWidth = (strokeVal * this.view.scale) + (9 * Math.sqrt(this.view.scale));
                    this.ctx.shadowColor = glowColor;
                    this.ctx.shadowBlur = 14 * Math.sqrt(Math.max(0.2, this.view.scale));
                    this.ctx.setLineDash([]);
                    this.ctx.beginPath();
                    this.ctx.moveTo(sP1.x, sP1.y);
                    this.ctx.lineTo(sP2.x, sP2.y);
                    this.ctx.stroke();
                    this.ctx.restore();
                }
                
                if (showIndividualSelection) {
                    this.ctx.save();
                    const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                    this.ctx.shadowBlur = 0;
                    this.ctx.globalAlpha = 0.25;
                    this.ctx.strokeStyle = glowColor;
                    this.ctx.lineWidth = (strokeVal * this.view.scale) + (9 * Math.sqrt(this.view.scale));
                    this.ctx.setLineDash([]);
                    this.ctx.beginPath();
                    this.ctx.moveTo(sP1.x, sP1.y);
                    this.ctx.lineTo(sP2.x, sP2.y);
                    this.ctx.stroke();
                    this.ctx.restore();
                }

                if (len > 0.001) {
                    const ux = dx / len;
                    const uy = dy / len;

                    if (startTrim + endTrim < len) {
                        const startX = sP1.x + ux * startTrim;
                        const startY = sP1.y + uy * startTrim;
                        const endX = sP2.x - ux * endTrim;
                        const endY = sP2.y - uy * endTrim;

                        this.ctx.beginPath();
                        this.ctx.moveTo(startX, startY);
                        this.ctx.lineTo(endX, endY);
                        this.ctx.stroke();
                    }
                }

                if (!isLowDetail) {
                    if (el.arrowStart) this.drawArrowhead(el.p2, el.p1, strokeColor, strokeVal);
                    if (el.arrowEnd) this.drawArrowhead(el.p1, el.p2, strokeColor, strokeVal);
                }
                if (showIndividualSelection && !el.locked) {
                    this.ctx.globalAlpha = 1;
                    this.drawHandle(sP1.x, sP1.y, strokeColor);
                    this.drawHandle(sP2.x, sP2.y, strokeColor);
                }
            } else {
                if (el.points && el.points.length > 0) {
                    const strokeVal = el.strokeWidth || el.width || 3;
                    if (el.points.length === 1) {
                        const s0 = this.worldToScreen(el.points[0].x, el.points[0].y);
                        const r = Math.max(0.5, (strokeVal * this.view.scale) / 2);
                        if (showIndividualSelection) {
                            this.ctx.save();
                            const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                            this.ctx.shadowBlur = 0;
                            this.ctx.globalAlpha = 0.25;
                            this.ctx.fillStyle = glowColor;
                            this.ctx.beginPath();
                            this.ctx.arc(s0.x, s0.y, r + 4.5 * Math.sqrt(this.view.scale), 0, Math.PI * 2);
                            this.ctx.fill();
                            this.ctx.restore();
                        }
                        this.ctx.globalAlpha = elOpacity;
                        this.ctx.beginPath();
                        this.ctx.arc(s0.x, s0.y, r, 0, Math.PI * 2);
                        this.ctx.fillStyle = strokeColor;
                        this.ctx.fill();
                    } else {
                        const step = isLowDetail ? 3 : 1;
                        const worldPath = (!isLowDetail && step === 1) ? this.getPenWorldPath2D(el) : null;

                        if (worldPath) {
                            this.ctx.save();
                            this.ctx.translate(this.view.offsetX, this.view.offsetY);
                            this.ctx.scale(this.view.scale, this.view.scale);
                            this.ctx.lineCap = 'round';
                            this.ctx.lineJoin = 'round';

                            if (showIndividualSelection) {
                                this.ctx.save();
                                const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                                this.ctx.shadowBlur = 0;
                                this.ctx.globalAlpha = 0.25;
                                this.ctx.strokeStyle = glowColor;
                                this.ctx.lineWidth = strokeVal + (9 / Math.sqrt(this.view.scale));
                                this.ctx.setLineDash([]);
                                this.ctx.stroke(worldPath);
                                this.ctx.restore();
                            }

                            this.ctx.globalAlpha = elOpacity;
                            this.ctx.strokeStyle = strokeColor;
                            this.ctx.lineWidth = strokeVal;
                            if (el.dashStyle === 'dashed') this.ctx.setLineDash([15, 10]);
                            else if (el.dashStyle === 'dotted') this.ctx.setLineDash([2, 8]);
                            else this.ctx.setLineDash([]);
                            this.ctx.stroke(worldPath);
                            this.ctx.restore();
                        } else {
                            if (showIndividualSelection) {
                                this.ctx.save();
                                const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                                this.ctx.shadowBlur = 0;
                                this.ctx.globalAlpha = 0.25;
                                this.ctx.strokeStyle = glowColor;
                                this.ctx.lineWidth = (strokeVal * this.view.scale) + (9 * Math.sqrt(this.view.scale));
                                this.ctx.setLineDash([]);
                                this.ctx.beginPath();
                                this.buildSmoothPenPath(el.points, step);
                                this.ctx.stroke();
                                this.ctx.restore();
                            }

                            this.ctx.globalAlpha = elOpacity;
                            this.ctx.beginPath();
                            this.buildSmoothPenPath(el.points, step);
                            this.ctx.stroke();
                        }
                    }
                }
            }
        } 
        // Shapes, text and PDFs
        else {
            const sPos = this.worldToScreen(el.x, el.y);
            const sW = el.width * this.view.scale;
            const sH = el.height * this.view.scale;

            if (isLowDetail && (el.type === 'text' || el.type === 'pdf' || el.type === 'image')) {
                if (el.type === 'pdf') {
                    const isAutoBorder = (el.isAutoColor !== false && !el.color) || !!el.isAutoColor;
                    const borderColor = isAutoBorder ? this.themeColors.pdfCardBorder : el.color;
                    this.ctx.fillStyle = this.themeColors.surface;
                    this.ctx.globalAlpha = elOpacity;
                    this.ctx.fillRect(sPos.x, sPos.y, sW, sH);
                    this.ctx.lineWidth = isAutoBorder ? 1 : 2;
                    this.ctx.strokeStyle = borderColor;
                    this.ctx.strokeRect(sPos.x, sPos.y, sW, sH);
                } else {
                    const placeholderColor = el.color || this.themeColors.textSecondary;
                    this.ctx.fillStyle = placeholderColor;
                    this.ctx.globalAlpha = 0.15 * elOpacity;
                    this.ctx.fillRect(sPos.x, sPos.y, sW, sH);
                    this.ctx.globalAlpha = elOpacity;
                    this.ctx.lineWidth = 1;
                    this.ctx.strokeStyle = placeholderColor;
                    this.ctx.strokeRect(sPos.x, sPos.y, sW, sH);
                }
            } 
            else if (el.type === 'shape') {
                const strokeColor = el.isAutoColor ? autoColor : (el.color || autoColor);
                const fillColor = el.isAutoFill ? autoColor : (el.fillColor || 'transparent');
                this.ctx.globalAlpha = elOpacity;
                this.ctx.strokeStyle = strokeColor;
                this.ctx.lineWidth = (el.strokeWidth || 3) * this.view.scale;
                if (!isLowDetail) {
                    if (el.dashStyle === 'dashed') this.ctx.setLineDash([15 * this.view.scale, 10 * this.view.scale]);
                    else if (el.dashStyle === 'dotted') this.ctx.setLineDash([2 * this.view.scale, 8 * this.view.scale]);
                    else this.ctx.setLineDash([]);
                }
                this.ctx.beginPath(); 
                this.drawShapePath(el.shapeType, sPos.x, sPos.y, sW, sH);
                if (fillColor !== 'transparent') { this.ctx.fillStyle = fillColor; this.ctx.fill(); }
                if (strokeColor !== 'transparent') this.ctx.stroke();
            } 
            else if (el.type === 'text') {
                this.ctx.globalAlpha = elOpacity;
                this.drawTextElement(el, showIndividualSelection);
            } 
            else if (el.type === 'image') {
                this.ctx.globalAlpha = elOpacity;
                this.drawImageElement(el, showIndividualSelection);
            } 
            else if (el.type === 'pdf') {
                this.ctx.globalAlpha = elOpacity;
                this.drawPDFElement(el, showIndividualSelection);
            }
            else if (el.type === 'highlight') {
                const fillColor = el.isAutoColor ? autoColor : (el.color || '#facc15');
                const radius = Math.min(6 * this.view.scale, sW * 0.2, sH * 0.2);
                this.ctx.globalAlpha = elOpacity;
                this.ctx.fillStyle = fillColor;
                this.ctx.beginPath();
                if (typeof this.ctx.roundRect === 'function' && radius > 0.5) {
                    this.ctx.roundRect(sPos.x, sPos.y, sW, sH, radius);
                } else {
                    this.ctx.rect(sPos.x, sPos.y, sW, sH);
                }
                this.ctx.fill();
            }
            
            if (showIndividualSelection) this.drawSelectionBox(sPos, sW, sH, el);
        }
        this.ctx.restore();
    }

    setBlockBordersEnabled(on) {
        this.config.showBlockBorders = on;
        this.invalidateStaticLayer();
        this.render();
    }

    isMobileOrLowMem() {
        const isTouchDevice = (navigator.maxTouchPoints && navigator.maxTouchPoints > 1) ||
            /iPad|iPhone|iPod|Android/i.test(navigator.userAgent || '');
        return isTouchDevice || window.innerWidth < 1024 ||
            (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4);
    }

    getBitmapCacheLimits() {
        const isMobile = this.isMobileOrLowMem();
        return {
            maxBytes: isMobile ? (32 * 1024 * 1024) : (56 * 1024 * 1024),
            maxItems: isMobile ? 45 : 90
        };
    }

    disposeBitmapRef(ref) {
        if (!ref) return;
        if (ref instanceof HTMLCanvasElement) {
            ref.width = 0;
            ref.height = 0;
        } else if (typeof ImageBitmap !== 'undefined' && ref instanceof ImageBitmap) {
            try { ref.close(); } catch (_) {}
        } else if (ref instanceof HTMLImageElement) {
            ref.onload = null;
            ref.onerror = null;
            ref.src = '';
        }
    }

    estimateBitmapBytes(el, ref) {
        if (!ref) return 0;
        if (ref instanceof HTMLCanvasElement) {
            return Math.max(0, (ref.width || 0) * (ref.height || 0) * 4);
        }
        if (typeof ImageBitmap !== 'undefined' && ref instanceof ImageBitmap) {
            return Math.max(0, (ref.width || 0) * (ref.height || 0) * 4);
        }
        if (ref instanceof HTMLImageElement) {
            const w = ref.naturalWidth || ref.width || Math.round(el ? (el.width || 0) : 0);
            const h = ref.naturalHeight || ref.height || Math.round(el ? (el.height || 0) : 0);
            return Math.max(0, w * h * 4);
        }
        return 0;
    }

    touchBitmapCache(el, ref) {
        if (!el || !ref) return;
        const existing = this.bitmapCache.entries.get(el);
        if (!existing || existing.ref !== ref) {
            this.registerBitmapCache(el, ref);
            return;
        }
        existing.lastUsedFrame = this._renderFrameId;
        this.bitmapCache.entries.delete(el);
        this.bitmapCache.entries.set(el, existing);
    }

    registerBitmapCache(el, ref) {
        if (!el || !ref) return;
        const existing = this.bitmapCache.entries.get(el);
        if (existing) {
            this.bitmapCache.totalBytes = Math.max(0, this.bitmapCache.totalBytes - existing.bytes);
            if (existing.ref && existing.ref !== ref) {
                this.disposeBitmapRef(existing.ref);
            }
            this.bitmapCache.entries.delete(el);
        }

        const bytes = this.estimateBitmapBytes(el, ref);
        const entry = {
            el,
            ref,
            bytes,
            lastUsedFrame: this._renderFrameId
        };
        this.bitmapCache.entries.set(el, entry);
        this.bitmapCache.totalBytes += bytes;
        this.evictBitmapCache();
    }

    unregisterBitmapCache(el) {
        if (!el) return;
        const existing = this.bitmapCache.entries.get(el);
        if (existing) {
            this.bitmapCache.totalBytes = Math.max(0, this.bitmapCache.totalBytes - existing.bytes);
            if (existing.ref && existing.ref !== el.renderedImage && existing.ref !== el.imgObj) {
                this.disposeBitmapRef(existing.ref);
            }
            this.bitmapCache.entries.delete(el);
        }
    }

    evictBitmapCache() {
        const { maxBytes, maxItems } = this.getBitmapCacheLimits();
        const cache = this.bitmapCache;
        if (cache.totalBytes <= maxBytes && cache.entries.size <= maxItems) return;

        let projectedBytes = cache.totalBytes;
        let projectedCount = cache.entries.size;
        const toEvict = [];
        const selectedSet = (this.interaction.selectedElements && this.interaction.selectedElements.length > 0)
            ? new Set(this.interaction.selectedElements)
            : null;

        for (const [el, entry] of cache.entries) {
            if (projectedBytes <= maxBytes && projectedCount <= maxItems) {
                break;
            }
            if (selectedSet && selectedSet.has(el)) {
                continue;
            }
            // Do not evict bitmaps currently visible in the cached static layer or active frame
            const minActiveFrame = this._staticRenderFrameId || this._renderFrameId;
            if (entry.lastUsedFrame >= minActiveFrame) {
                continue;
            }
            toEvict.push(el);
            projectedBytes -= entry.bytes;
            projectedCount--;
        }

        for (let i = 0; i < toEvict.length; i++) {
            this.releaseElementBitmap(toEvict[i]);
        }
    }

    releaseRenderedImage(el) {
        if (!el) return;
        if (el.renderedImage) {
            this.disposeBitmapRef(el.renderedImage);
            el.renderedImage = null;
            el.renderedScale = null;
            el.renderedCrop = null;
        }
        el._linkRegions = null;
        el.isRendering = false;
        this.unregisterBitmapCache(el);
    }

    releaseImageBitmap(el) {
        if (!el || el.type !== 'image') return;
        if (el.imgObjectUrl) {
            URL.revokeObjectURL(el.imgObjectUrl);
            el.imgObjectUrl = null;
        }
        if (el.imgObj) {
            this.disposeBitmapRef(el.imgObj);
            el.imgObj = null;
        }
        el.imgNaturalWidth = null;
        el.imgDecodedWidth = null;
        el.isLoadingImg = false;
        this.unregisterBitmapCache(el);
    }

    releaseElementBitmap(el) {
        if (!el) return;
        if (el.type === 'image') {
            this.releaseImageBitmap(el);
        } else if (el.type === 'text' || el.type === 'pdf') {
            this.releaseRenderedImage(el);
        }
    }

    releaseAllElementBitmaps() {
        if (Array.isArray(this.elements)) {
            for (let i = 0; i < this.elements.length; i++) {
                this.releaseElementBitmap(this.elements[i]);
            }
        }
        for (const el of Array.from(this.bitmapCache.entries.keys())) {
            this.releaseElementBitmap(el);
        }
        this.bitmapCache.entries.clear();
        this.bitmapCache.totalBytes = 0;
    }

    releaseAllImageBitmaps() {
        this.releaseAllElementBitmaps();
    }

    getImageTargetWidth(el) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const isMobile = this.isMobileOrLowMem();
        const maxEdge = isMobile ? 1024 : 1536;
        return Math.min(maxEdge, Math.max(128, Math.round((el.width || 300) * Math.max(1, this.view.scale) * dpr)));
    }

    createDownscaledBitmapFromImage(img, targetW) {
        const natW = img.naturalWidth || img.width || 0;
        const natH = img.naturalHeight || img.height || 0;
        if (!natW || !natH) return null;

        const isMobile = this.isMobileOrLowMem();
        const maxEdge = isMobile ? 1024 : 1536;
        const ratio = natW / natH;
        let outW = natW;
        let outH = natH;

        if (outW > targetW) {
            outW = targetW;
            outH = Math.max(1, Math.round(outW / ratio));
        }
        if (outH > maxEdge) {
            outH = maxEdge;
            outW = Math.max(1, Math.round(outH * ratio));
        }

        if (outW >= natW && outH >= natH) {
            return { ref: img, natW, natH, decodedW: natW };
        }

        const offCanvas = document.createElement('canvas');
        offCanvas.width = outW;
        offCanvas.height = outH;
        const ctx = offCanvas.getContext('2d');
        if (ctx) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, outW, outH);
        }
        return { ref: offCanvas, natW, natH, decodedW: outW };
    }

    async loadImageElementBitmap(el) {
        if (!el || el.isLoadingImg) return;
        el.isLoadingImg = true;

        try {
            let imgSource = null;
            let objectUrl = null;

            if (el.assetId && window.FluxDB) {
                const asset = await window.FluxDB.getAsset(el.assetId);
                if (!this.elements.includes(el)) {
                    el.isLoadingImg = false;
                    return;
                }
                if (asset instanceof Blob) {
                    objectUrl = URL.createObjectURL(asset);
                    imgSource = objectUrl;
                } else if (asset instanceof ArrayBuffer || ArrayBuffer.isView(asset)) {
                    const blob = new Blob([asset]);
                    objectUrl = URL.createObjectURL(blob);
                    imgSource = objectUrl;
                } else if (typeof asset === 'string') {
                    imgSource = asset;
                }
            }

            if (!imgSource && el.src) {
                imgSource = el.src;
            }

            if (!imgSource) {
                el.isLoadingImg = false;
                return;
            }

            const img = new Image();
            img.onload = () => {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                if (!this.elements.includes(el)) {
                    this.disposeBitmapRef(img);
                    el.isLoadingImg = false;
                    return;
                }

                const targetW = this.getImageTargetWidth(el);
                const downscaled = this.createDownscaledBitmapFromImage(img, targetW);
                if (downscaled && downscaled.ref) {
                    if (downscaled.ref !== img) {
                        this.disposeBitmapRef(img);
                    }
                    el.imgObj = downscaled.ref;
                    el.imgNaturalWidth = downscaled.natW;
                    el.imgDecodedWidth = downscaled.decodedW;
                    this.registerBitmapCache(el, downscaled.ref);
                } else {
                    el.imgObj = img;
                    this.registerBitmapCache(el, img);
                }

                el.imgObjectUrl = null;
                el.isLoadingImg = false;
                this.invalidateStaticLayer();
                if (this.interaction.selectedElements.includes(el)) {
                    this.invalidateSelectionLayer();
                }
                this.render();
            };
            img.onerror = () => {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                this.disposeBitmapRef(img);
                el.isLoadingImg = false;
                console.warn("Could not load image element:", el.id);
            };
            img.src = imgSource;
        } catch (err) {
            el.isLoadingImg = false;
            console.warn("Error loading image asset:", err);
        }
    }

    drawImageElement(el, isSelected) {
        const sPos = this.worldToScreen(el.x, el.y);
        const sW = el.width * this.view.scale;
        const sH = el.height * this.view.scale;

        const isValidCanvas = el.imgObj instanceof HTMLCanvasElement && el.imgObj.width > 0 && el.imgObj.height > 0;
        const isValidImage = el.imgObj instanceof HTMLImageElement && el.imgObj.complete && el.imgObj.naturalWidth > 0;
        const isValidBitmap = typeof ImageBitmap !== 'undefined' && el.imgObj instanceof ImageBitmap && el.imgObj.width > 0;

        if (isValidCanvas || isValidImage || isValidBitmap) {
            const isActivelyZooming = this.interaction.isPinching || this.interaction.isZooming || this._isBuildingSelectionCache;
            if (!isActivelyZooming && !el.isLoadingImg && el.imgNaturalWidth && el.imgDecodedWidth && (el.assetId || el.src)) {
                const desiredW = this.getImageTargetWidth(el);
                if (desiredW > el.imgDecodedWidth * 1.5 && el.imgDecodedWidth < el.imgNaturalWidth) {
                    this.loadImageElementBitmap(el);
                }
            }
            this.touchBitmapCache(el, el.imgObj);
            this.ctx.drawImage(el.imgObj, sPos.x, sPos.y, sW, sH);
        } else if (!el.isLoadingImg && (el.assetId || el.src)) {
            this.loadImageElementBitmap(el);
        }

        if (isSelected) this.drawSelectionBox(sPos, sW, sH, el);
    }

    drawPDFElement(el, isSelected) {
        const sPos = this.worldToScreen(el.x, el.y);
        const sW = el.width * this.view.scale;
        const sH = el.height * this.view.scale;

        const isValidCanvas = el.renderedImage instanceof HTMLCanvasElement && el.renderedImage.width > 0 && el.renderedImage.height > 0;
        const isValidImage = el.renderedImage instanceof HTMLImageElement && el.renderedImage.complete && el.renderedImage.naturalWidth > 0;

        if (isValidCanvas || isValidImage) {
            this.touchBitmapCache(el, el.renderedImage);
            this.ctx.drawImage(el.renderedImage, sPos.x, sPos.y, sW, sH);
        } else if (!el.isRendering) {
            if (el.renderedImage) this.releaseRenderedImage(el);
            this.renderPDFToImage(el);
        }

        if (isSelected) {
            this.ctx.save();
            this.ctx.globalAlpha = 1;
            const isLocked = !!el.locked;
            const accent = this.themeColors.selectionColor;
            const lockedColor = this.themeColors.lockedColor;
            this.ctx.lineWidth = 1;
            this.ctx.strokeStyle = isLocked ? lockedColor : accent;
            this.ctx.setLineDash(isLocked ? [2, 4] : [5, 5]);
            this.ctx.strokeRect(sPos.x, sPos.y, sW, sH);
            this.ctx.setLineDash([]);
            if (!isLocked) {
                this.getElementHandles(el).forEach(h => {
                    const sh = this.worldToScreen(h.x, h.y);
                    this.drawHandle(sh.x, sh.y, accent);
                });
            }
            this.ctx.restore();
        }
    }

    /**
     * @method renderPDFToImage
     * @description Generates an SVG representation of the PDF Preview Card and rasterizes it to Canvas.
     * Uses foreignObject to embed HTML styled via inline CSS, then releases the SVG DOM immediately.
     */
    renderPDFToImage(el) {
        if (el.isRendering) return;
        el.isRendering = true;

        const fontFamily = this.themeColors.noteFont || "Arial, Helvetica, sans-serif";
        
        // Colors & radii derived from Theme Bridge design tokens
        const bgColor = this.themeColors.surface;
        const isAutoBorder = (el.isAutoColor !== false && !el.color) || !!el.isAutoColor;
        const borderColor = isAutoBorder ? this.themeColors.pdfCardBorder : el.color;
        const textColor = this.themeColors.textPrimary || this.themeColors.autoColor;
        const btnColor = textColor;
        const btnBorderColor = this.themeColors.pdfCardBtnBorder;
        
        // Dynamic scaling of UI elements inside SVG based on size
        const baseWidth = 310;
        const scale = el.width / baseWidth;
        
        const fontSize = 14 * scale;
        const btnFontSize = 11 * scale;
        const paddingY = 12 * scale;
        const paddingX = 16 * scale;
        const gap = 14 * scale;
        const iconSize = 32 * scale;
        const iconWrapperSize = 40 * scale;
        const borderRadius = (this.themeColors.pdfCardRadius || 18) * scale;
        const btnPaddingY = 6 * scale;
        const btnPaddingX = 16 * scale;
        const btnBorderRadius = 8 * scale;
        const borderWidth = isAutoBorder ? Math.max(1, 1 * scale) : Math.max(1.5, 2 * scale);

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));

        const svgString = `
        <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
            <foreignObject x="0" y="0" width="${w}" height="${h}">
                <html xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;width:100%;height:100%;">
                <head>
                    <style>
                        html, body {
                            margin: 0 !important;
                            padding: 0 !important;
                            border: 0 !important;
                            width: 100% !important;
                            height: 100% !important;
                            overflow: hidden !important;
                            background: transparent !important;
                        }
                        * {
                            box-sizing: border-box;
                            -webkit-text-size-adjust: none !important;
                            text-size-adjust: none !important;
                            letter-spacing: 0px !important;
                            word-spacing: 0px !important;
                            font-variant-ligatures: none !important;
                        }
                        .pdf-card {
                            font-family: ${fontFamily};
                            width: ${w}px;
                            height: ${h}px;
                            display: flex;
                            align-items: center;
                            background: ${bgColor};
                            border: ${borderWidth}px solid ${borderColor};
                            border-radius: ${borderRadius}px;
                            padding: ${paddingY}px ${paddingX}px;
                            box-sizing: border-box;
                            gap: ${gap}px;
                            overflow: hidden;
                        }
                        .icon-wrapper {
                            display: flex; align-items: center; justify-content: center;
                            background: transparent; height: 100%; width: ${iconWrapperSize}px;
                            flex-shrink: 0; color: ${textColor};
                        }
                        .content {
                            display: flex; flex-direction: column; justify-content: center;
                            gap: ${7 * scale}px; overflow: hidden; flex: 1;
                        }
                        .title {
                            color: ${textColor}; font-size: ${fontSize}px; font-weight: 500;
                            margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
                            line-height: 1.25;
                        }
                        .btn {
                            background: transparent; color: ${btnColor};
                            border: ${borderWidth}px solid ${btnBorderColor};
                            border-radius: ${btnBorderRadius}px; padding: ${btnPaddingY}px ${btnPaddingX}px;
                            font-size: ${btnFontSize}px; font-weight: 600; text-transform: uppercase;
                            letter-spacing: ${0.6 * scale}px; width: fit-content;
                            line-height: 1.2;
                        }
                    </style>
                </head>
                <body style="margin:0;padding:0;width:100%;height:100%;background:transparent;">
                    <div class="pdf-card">
                        <div class="icon-wrapper">
                            <svg xmlns="http://www.w3.org/2000/svg" width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/>
                                <path d="M14 2v5a1 1 0 0 0 1 1h5"/>
                                <path d="M10 9H8"/>
                                <path d="M16 13H8"/>
                                <path d="M16 17H8"/>
                            </svg>
                        </div>
                        <div class="content">
                            <div class="title">${this.escapeXml(el.name)}</div>
                            <div class="btn">${this.escapeXml(typeof window.t === 'function' ? window.t('canvas.pdfPreview') : 'Preview')}</div>
                        </div>
                    </div>
                </body>
                </html>
            </foreignObject>
        </svg>`;

        const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            if (!this.elements.includes(el)) {
                this.disposeBitmapRef(img);
                el.isRendering = false;
                return;
            }
            const renderScale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
            const offCanvas = document.createElement('canvas');
            offCanvas.width = Math.max(1, Math.round(w * renderScale));
            offCanvas.height = Math.max(1, Math.round(h * renderScale));
            const oCtx = offCanvas.getContext('2d');
            if (oCtx) {
                oCtx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
                oCtx.drawImage(img, 0, 0, w, h);
            }
            this.disposeBitmapRef(img);

            el.renderedImage = offCanvas;
            el.renderedScale = renderScale;
            el.isRendering = false;
            this.registerBitmapCache(el, offCanvas);
            this.invalidateStaticLayer();
            if (this.interaction.selectedElements.includes(el)) {
                this.invalidateSelectionLayer();
            }
            this.render();
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            this.disposeBitmapRef(img);
            el.isRendering = false;
        };
        img.src = url;
    }

    getTextRenderSpec(el) {
        const w = Math.max(1, Math.round(el.width || 1));
        const h = Math.max(1, Math.round(el.height || 1));
        const dpr = Math.min(2.5, window.devicePixelRatio || 1);
        const isMobile = this.isMobileOrLowMem();
        const maxCropScale = isMobile ? 16 : 24;
        const maxDim = isMobile ? 2400 : 3600;
        const maxArea = isMobile ? (2.2 * 1024 * 1024) : (4.2 * 1024 * 1024);

        const desiredScale = Math.min(maxCropScale, Math.max(0.75, dpr * Math.max(0.5, this.view.scale)));
        const fullPxW = w * desiredScale;
        const fullPxH = h * desiredScale;

        // If the entire element fits within texture bounds at crisp native resolution, render it whole
        if (fullPxW <= maxDim && fullPxH <= maxDim && (fullPxW * fullPxH) <= maxArea) {
            return {
                scale: desiredScale,
                crop: { x: 0, y: 0, width: w, height: h },
                isCropped: false
            };
        }

        // Otherwise, render only the visible viewport slice (+ pan margin) at full crisp resolution
        const screenDpr = window.devicePixelRatio || 1;
        const logicalW = (this.canvas.width / screenDpr) || this._lastWindowWidth || window.innerWidth;
        const logicalH = (this.canvas.height / screenDpr) || this._lastWindowHeight || window.innerHeight;
        const viewTL = this.screenToWorld(0, 0);
        const viewBR = this.screenToWorld(logicalW, logicalH);

        const viewW = Math.max(1, viewBR.x - viewTL.x);
        const viewH = Math.max(1, viewBR.y - viewTL.y);
        const padX = viewW * 0.18;
        const padY = viewH * 0.18;

        const cropX = Math.max(0, Math.floor(viewTL.x - padX - el.x));
        const cropY = Math.max(0, Math.floor(viewTL.y - padY - el.y));
        const cropMaxX = Math.min(w, Math.ceil(viewBR.x + padX - el.x));
        const cropMaxY = Math.min(h, Math.ceil(viewBR.y + padY - el.y));

        const cropW = cropMaxX - cropX;
        const cropH = cropMaxY - cropY;

        if (cropW <= 0 || cropH <= 0) {
            return null;
        }

        const maxDimScale = maxDim / Math.max(cropW, cropH);
        const maxAreaScale = Math.sqrt(maxArea / (cropW * cropH));
        const scale = Math.max(0.5, Math.min(desiredScale, maxDimScale, maxAreaScale));

        return {
            scale,
            crop: { x: cropX, y: cropY, width: cropW, height: cropH },
            isCropped: cropX > 0 || cropY > 0 || cropW < w || cropH < h
        };
    }

    isTextCropCoveringViewport(el) {
        if (!el || !el.renderedCrop) return false;
        const c = el.renderedCrop;
        if (c.x <= 0 && c.y <= 0 && c.x + c.width >= el.width && c.y + c.height >= el.height) {
            return true;
        }

        const screenDpr = window.devicePixelRatio || 1;
        const logicalW = (this.canvas.width / screenDpr) || this._lastWindowWidth || window.innerWidth;
        const logicalH = (this.canvas.height / screenDpr) || this._lastWindowHeight || window.innerHeight;
        const viewTL = this.screenToWorld(0, 0);
        const viewBR = this.screenToWorld(logicalW, logicalH);

        const needMinX = Math.max(0, viewTL.x - el.x);
        const needMinY = Math.max(0, viewTL.y - el.y);
        const needMaxX = Math.min(el.width, viewBR.x - el.x);
        const needMaxY = Math.min(el.height, viewBR.y - el.y);

        if (needMaxX <= needMinX || needMaxY <= needMinY) return true;

        return (
            needMinX >= c.x - 1 &&
            needMinY >= c.y - 1 &&
            needMaxX <= c.x + c.width + 1 &&
            needMaxY <= c.y + c.height + 1
        );
    }

    getTextRenderScale(el) {
        const spec = this.getTextRenderSpec(el);
        return spec ? spec.scale : 1;
    }

    drawTextElement(el, isSelected) {
        const sPos = this.worldToScreen(el.x, el.y);
        const sW = el.width * this.view.scale;
        const sH = el.height * this.view.scale;
        
        if (isSelected) this.drawSelectionBox(sPos, sW, sH, el);

        if (el._liveDirty && !el.isRendering) {
            el._liveDirty = false;
            this.renderMarkdownToImage(el);
        }

        if (el.renderedImage instanceof HTMLCanvasElement && el.renderedImage.width > 0 && el.renderedImage.height > 0) {
            const isActivelyZooming = this.interaction.isPinching || this.interaction.isZooming || this._isBuildingSelectionCache;
            if (!isActivelyZooming && !el.isRendering) {
                const spec = this.getTextRenderSpec(el);
                if (spec) {
                    const cropUncovered = !this.isTextCropCoveringViewport(el);
                    const scaleMismatch = !el.renderedScale || spec.scale > el.renderedScale * 1.15 || spec.scale < el.renderedScale * 0.65;
                    if (cropUncovered || scaleMismatch) {
                        this.renderMarkdownToImage(el, spec);
                    }
                }
            }
            if (el.renderedImage instanceof HTMLCanvasElement && el.renderedImage.width > 0) {
                this.touchBitmapCache(el, el.renderedImage);
                const crop = el.renderedCrop || { x: 0, y: 0, width: el.width, height: el.height };
                const cPos = this.worldToScreen(el.x + crop.x, el.y + crop.y);
                const cW = crop.width * this.view.scale;
                const cH = crop.height * this.view.scale;
                this.ctx.drawImage(el.renderedImage, cPos.x, cPos.y, cW, cH);
                return;
            }
        }

        if (el.renderedImage instanceof HTMLImageElement && el.renderedImage.complete && el.renderedImage.naturalWidth > 0) {
            this.touchBitmapCache(el, el.renderedImage);
            const crop = el.renderedCrop || { x: 0, y: 0, width: el.width, height: el.height };
            const cPos = this.worldToScreen(el.x + crop.x, el.y + crop.y);
            const cW = crop.width * this.view.scale;
            const cH = crop.height * this.view.scale;
            this.ctx.drawImage(el.renderedImage, cPos.x, cPos.y, cW, cH);
        } else if (!el.isRendering) {
            if (el.renderedImage) this.releaseRenderedImage(el);
            this.renderMarkdownToImage(el);
            if (el.renderedImage instanceof HTMLCanvasElement && el.renderedImage.width > 0) {
                this.touchBitmapCache(el, el.renderedImage);
                const crop = el.renderedCrop || { x: 0, y: 0, width: el.width, height: el.height };
                const cPos = this.worldToScreen(el.x + crop.x, el.y + crop.y);
                const cW = crop.width * this.view.scale;
                const cH = crop.height * this.view.scale;
                this.ctx.drawImage(el.renderedImage, cPos.x, cPos.y, cW, cH);
            }
        }
    }

    /**
     * @method normalizeLatex
     * @description Pre-processes LaTeX code by unescaping entities and converting
     * common document environments (align, equation, etc.) to KaTeX-compatible ones.
     */
    normalizeLatex(tex) {
        if (!tex) return "";
        let clean = tex;

        // Unescape HTML entities that might have been escaped previously
        clean = clean.replace(/&amp;/g, '&')
                     .replace(/&lt;/g, '<')
                     .replace(/&gt;/g, '>')
                     .replace(/&quot;/g, '"')
                     .replace(/&#39;/g, "'");

        // Convert standard AMS document environments to KaTeX-supported blocks
        clean = clean.replace(/\\begin\{align\*?\}/g, '\\begin{aligned}')
                     .replace(/\\end\{align\*?\}/g, '\\end{aligned}')
                     .replace(/\\begin\{equation\*?\}/g, '\\begin{aligned}')
                     .replace(/\\end\{equation\*?\}/g, '\\end{aligned}')
                     .replace(/\\begin\{eqnarray\*?\}/g, '\\begin{aligned}')
                     .replace(/\\end\{eqnarray\*?\}/g, '\\end{aligned}')
                     .replace(/\\begin\{split\*?\}/g, '\\begin{aligned}')
                     .replace(/\\end\{split\*?\}/g, '\\end{aligned}')
                     .replace(/\\begin\{gather\*?\}/g, '\\begin{gathered}')
                     .replace(/\\end\{gather\*?\}/g, '\\end{gathered}')
                     .replace(/\\begin\{multline\*?\}/g, '\\begin{gathered}')
                     .replace(/\\end\{multline\*?\}/g, '\\end{gathered}');

        // Strip unsupported non-rendering commands often present in copied LaTeX
        clean = clean.replace(/\\label\{[^}]*\}/g, '')
                     .replace(/\\nonumber/g, '')
                     .replace(/\\notag/g, '');

        return clean.trim();
    }

    /**
     * @method renderLatexSnippet
     * @description Renders a single LaTeX formula using KaTeX with rich macros and error tolerance.
     */
    renderLatexSnippet(rawTex, displayMode) {
        if (!window.katex) return rawTex;
        const cleanTex = this.normalizeLatex(rawTex);
        try {
            return window.katex.renderToString(cleanTex, {
                displayMode: displayMode,
                throwOnError: false,
                errorColor: (this.themeColors && this.themeColors.danger) || '#ff4757',
                strict: false,
                trust: true,
                macros: FluxWhiteboard.KATEX_MACROS
            });
        } catch (e) {
            console.warn("KaTeX render error:", e);
            return `<span class="katex-error" style="color: #ff4757;">${rawTex}</span>`;
        }
    }

    /**
     * @method processMarkdownWithMath
     * @description Pre-extracts LaTeX formulas before Marked parses markdown.
     * Prevents markdown parser from stripping backslashes, matrices, underscores or asterisks.
     */
    escapeXml(str) {
        if (!str) return "";
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /**
     * @method sanitizeHtmlToXhtml
     * @description Converts HTML5 output (from Marked/KaTeX) into strict well-formed XHTML
     * so SVG foreignObject XML parsing never fails on void tags (<br>, <hr>, <img>, <input>)
     * or named HTML entities.
     */
    sanitizeHtmlToXhtml(html) {
        if (!html) return "";
        const xmlSafe = html.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(`<!DOCTYPE html><html><body>${xmlSafe}</body></html>`, 'text/html');
            const serializer = new XMLSerializer();
            return Array.from(doc.body.childNodes)
                .filter(node => node.nodeType !== Node.COMMENT_NODE)
                .map(node => serializer.serializeToString(node))
                .join('');
        } catch (e) {
            return xmlSafe
                .replace(/<br\s*>/gi, '<br />')
                .replace(/<hr\s*>/gi, '<hr />')
                .replace(/<(img|input|col|wbr)([^>]*?)(?<!\/)>/gi, '<$1$2 />');
        }
    }

    processMarkdownWithMath(content) {
        if (!content) return "";

        // 1. Temporarily extract code blocks so math inside code blocks remains literal
        const codeBlocks = [];
        let text = content.replace(/(```[\s\S]*?```|`[^`\n]+`)/g, (match) => {
            const token = `FLUXCODEBLOCK${codeBlocks.length}END`;
            codeBlocks.push(match);
            return token;
        });

        // 2. Extract and pre-render Display Math: $$ ... $$ or \[ ... \]
        const displayMathBlocks = [];
        text = text.replace(/(?:\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\])/g, (match, tex1, tex2) => {
            const rawTex = tex1 !== undefined ? tex1 : tex2;
            const token = `FLUXMDISPLAY${displayMathBlocks.length}END`;
            displayMathBlocks.push(this.renderLatexSnippet(rawTex, true));
            return `\n\n${token}\n\n`;
        });

        // 3. Extract and pre-render Inline Math: $ ... $ or \( ... \)
        const inlineMathBlocks = [];
        text = text.replace(/(?:\$([^\$\n]+?)\$|\\\(([\s\S]*?)\\\))/g, (match, tex1, tex2) => {
            const rawTex = tex1 !== undefined ? tex1 : tex2;
            if (!rawTex || !rawTex.trim()) return match;
            const token = `FLUXMINLINE${inlineMathBlocks.length}END`;
            inlineMathBlocks.push(this.renderLatexSnippet(rawTex, false));
            return token;
        });

        // 4. Restore code blocks
        text = text.replace(/FLUXCODEBLOCK(\d+)END/g, (_, idx) => codeBlocks[Number(idx)]);

        // 5. Parse Markdown with marked
        if (window.marked && typeof window.marked.setOptions === 'function') {
            window.marked.setOptions({ breaks: true, gfm: true });
        }
        let html = window.marked ? window.marked.parse(text) : `<p>${text}</p>`;

        // 6. Restore pre-rendered math HTML
        html = html.replace(/<p>\s*FLUXMDISPLAY(\d+)END\s*<\/p>/g, (_, idx) => `<div class="katex-block-wrapper">${displayMathBlocks[Number(idx)]}</div>`);
        html = html.replace(/FLUXMDISPLAY(\d+)END/g, (_, idx) => `<div class="katex-block-wrapper">${displayMathBlocks[Number(idx)]}</div>`);
        html = html.replace(/FLUXMINLINE(\d+)END/g, (_, idx) => inlineMathBlocks[Number(idx)]);

        return html;
    }

    /**
     * @method renderMarkdownToImage
     * @description Converts Markdown + LaTeX content into an SVG image.
     * Supports text alignment (left, center, right) and comprehensive math formulas.
     */
    contentHasMath(content) {
        if (!content) return false;
        const withoutCode = content.replace(/(```[\s\S]*?```|`[^`\n]+`)/g, '');
        return /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\$[^\$\n]+?\$|\\\([\s\S]*?\\\)/.test(withoutCode);
    }

    getMeasureCtx() {
        if (!this._measureCanvas) {
            this._measureCanvas = document.createElement('canvas');
            this._measureCanvas.width = 1;
            this._measureCanvas.height = 1;
            this._measureCtx = this._measureCanvas.getContext('2d');
        }
        return this._measureCtx;
    }

    renderMarkdownToImage(el, spec = null) {
        const renderSpec = spec || this.getTextRenderSpec(el);
        if (!renderSpec) return;

        const isMdEnabled = !!(window.flux && window.flux.state && window.flux.state.markdownEditorEnabled);
        const rawContent = (el._liveContent !== undefined && el._liveContent !== null)
            ? el._liveContent
            : ((el.content !== undefined && el.content !== null) ? el.content : "");
        const trimmed = rawContent.trim();
        const isPureDisplayMath = trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4 && trimmed.indexOf('$$', 2) === trimmed.length - 2;

        if (isPureDisplayMath) {
            this.renderMarkdownToSvgImage(el, rawContent, false, renderSpec);
            return;
        }

        const defaultMdPlaceholder = this.getDefaultTextPlaceholder();
        const defaultPlainPlaceholder = this.getDefaultPlainPlaceholder();
        const isPlaceholder = !trimmed || this.isDefaultPlaceholderContent(rawContent);
        const content = isPlaceholder
            ? (isMdEnabled ? defaultMdPlaceholder : defaultPlainPlaceholder)
            : rawContent;

        if (!isMdEnabled) {
            this.renderPlainTextToCanvas(el, content, isPlaceholder, renderSpec);
        } else if (this.contentHasMath(content)) {
            this.renderMarkdownToSvgImage(el, content, isPlaceholder, renderSpec);
        } else {
            this.renderMarkdownToCanvas(el, content, isPlaceholder, renderSpec);
        }
    }

    renderPlainTextToCanvas(el, content, isPlaceholder, renderSpec = null) {
        const spec = renderSpec || this.getTextRenderSpec(el);
        if (!spec) return;

        el._renderTicket = (el._renderTicket || 0) + 1;
        el.isRendering = false;
        el._needsRerender = false;

        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const baseFontSize = el.fontSize || 16;
        const autoColor = this.themeColors.autoColor;
        const color = el.isAutoColor ? autoColor : (el.color || autoColor);

        const sansFont = this.themeColors.noteFont || '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const font = `${baseFontSize}px ${sansFont}`;

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const crop = spec.crop;
        const cropX = crop.x;
        const cropY = crop.y;
        const cropW = crop.width;
        const cropH = crop.height;
        const renderScale = spec.scale;
        const targetPxW = Math.max(1, Math.round(cropW * renderScale));
        const targetPxH = Math.max(1, Math.round(cropH * renderScale));
        const actualScaleX = targetPxW / cropW;
        const actualScaleY = targetPxH / cropH;

        let offCanvas = null;
        if (
            el.renderedImage instanceof HTMLCanvasElement &&
            el.renderedImage.width === targetPxW &&
            el.renderedImage.height === targetPxH
        ) {
            offCanvas = el.renderedImage;
        } else {
            offCanvas = document.createElement('canvas');
            offCanvas.width = targetPxW;
            offCanvas.height = targetPxH;
        }
        const ctx = offCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetPxW, targetPxH);
        ctx.save();
        ctx.setTransform(actualScaleX, 0, 0, actualScaleY, 0, 0);
        ctx.translate(-cropX, -cropY);
        ctx.beginPath();
        ctx.rect(cropX, cropY, cropW, cropH);
        ctx.clip();

        if (isPlaceholder) {
            ctx.globalAlpha = 0.6;
        }

        const mCtx = this.getMeasureCtx();
        mCtx.font = font;

        const padX = 8;
        const padY = 4;
        const maxWidth = Math.max(10, w - padX * 2);
        const lh = baseFontSize * 1.45;

        const normalized = (content || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
        const rawLines = normalized.split('\n');
        const wrappedLines = [];

        for (let i = 0; i < rawLines.length; i++) {
            const line = rawLines[i];
            if (line.length === 0) {
                wrappedLines.push({ text: '', width: 0 });
                continue;
            }

            const pieces = line.match(/\S+|\s+/g) || [line];
            let currentText = '';
            let currentW = 0;

            for (let p = 0; p < pieces.length; p++) {
                const piece = pieces[p];
                const isSpace = /^\s+$/.test(piece);
                const pw = mCtx.measureText(piece).width;

                if (isSpace) {
                    if (currentText.length === 0) {
                        if (pw <= maxWidth) {
                            currentText += piece;
                            currentW += pw;
                        }
                        continue;
                    }
                    if (currentW + pw <= maxWidth) {
                        currentText += piece;
                        currentW += pw;
                    } else {
                        wrappedLines.push({ text: currentText, width: currentW });
                        currentText = '';
                        currentW = 0;
                    }
                    continue;
                }

                if (currentText.length > 0 && currentW + pw > maxWidth) {
                    const trimmedLine = currentText.replace(/\s+$/, '');
                    wrappedLines.push({ text: trimmedLine, width: mCtx.measureText(trimmedLine).width });
                    currentText = '';
                    currentW = 0;
                }

                if (pw <= maxWidth) {
                    currentText += piece;
                    currentW += pw;
                } else {
                    const chars = Array.from(piece);
                    let chunk = '';
                    for (let c = 0; c < chars.length; c++) {
                        const testChunk = chunk + chars[c];
                        const testW = mCtx.measureText(testChunk).width;
                        if (chunk.length > 0 && currentW + testW > maxWidth) {
                            const fullLine = currentText + chunk;
                            wrappedLines.push({ text: fullLine, width: mCtx.measureText(fullLine).width });
                            currentText = '';
                            currentW = 0;
                            chunk = chars[c];
                        } else {
                            chunk = testChunk;
                        }
                    }
                    if (chunk.length > 0) {
                        currentText += chunk;
                        currentW = mCtx.measureText(currentText).width;
                    }
                }
            }

            if (currentText.length > 0) {
                wrappedLines.push({ text: currentText, width: currentW });
            }
        }

        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textBaseline = 'alphabetic';

        let y = padY;
        for (let i = 0; i < wrappedLines.length; i++) {
            const line = wrappedLines[i];
            if (y + lh < cropY || y > cropY + cropH) {
                y += lh;
                continue;
            }
            let x = padX;
            if (textAlign === 'center') {
                x = padX + (maxWidth - line.width) / 2;
            } else if (textAlign === 'right') {
                x = padX + (maxWidth - line.width);
            }
            const baselineY = y + lh / 2 + baseFontSize * 0.33;
            if (line.text.length > 0) {
                ctx.fillText(line.text, x, baselineY);
            }
            y += lh;
        }

        ctx.restore();
        el.renderedImage = offCanvas;
        el.renderedScale = renderScale;
        el.renderedCrop = { x: cropX, y: cropY, width: cropW, height: cropH };
        el.isRendering = false;
        el._linkRegions = null;
        this.registerBitmapCache(el, offCanvas);
    }

    parseMarkdownBlocks(content) {
        if (window.marked && typeof window.marked.setOptions === 'function') {
            window.marked.setOptions({ breaks: true, gfm: true });
        }
        const html = window.marked ? window.marked.parse(content) : `<p>${this.escapeXml(content)}</p>`;
        const doc = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${html}</body></html>`, 'text/html');

        const collectInlineRuns = (node, style, outRuns) => {
            if (!node) return;
            if (node.nodeType === Node.TEXT_NODE) {
                const raw = node.nodeValue || '';
                if (raw.length > 0) {
                    const normalized = raw.replace(/\r\n?/g, '\n').replace(/[ \t\n]+/g, ' ');
                    outRuns.push({ type: 'text', text: normalized, style: { ...style } });
                }
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return;

            const tag = node.tagName.toLowerCase();
            if (tag === 'br') {
                outRuns.push({ type: 'br' });
                return;
            }
            if (tag === 'input' && node.type === 'checkbox') {
                return;
            }

            const nextStyle = { ...style };
            if (tag === 'strong' || tag === 'b') nextStyle.bold = true;
            else if (tag === 'em' || tag === 'i') nextStyle.italic = true;
            else if (tag === 'u' || tag === 'ins') nextStyle.underline = true;
            else if (tag === 'del' || tag === 's') nextStyle.strike = true;
            else if (tag === 'code') nextStyle.code = true;
            else if (tag === 'a') {
                const safeHref = this.sanitizeLinkUrl(node.getAttribute('href') || '');
                if (safeHref) {
                    nextStyle.link = true;
                    nextStyle.href = safeHref;
                    nextStyle.underline = true;
                }
            }

            for (let i = 0; i < node.childNodes.length; i++) {
                collectInlineRuns(node.childNodes[i], nextStyle, outRuns);
            }
        };

        const extractListBlock = (listEl) => {
            const ordered = listEl.tagName.toLowerCase() === 'ol';
            const start = parseInt(listEl.getAttribute('start') || '1', 10) || 1;
            const items = [];
            const children = Array.from(listEl.children).filter(c => c.tagName && c.tagName.toLowerCase() === 'li');
            for (let i = 0; i < children.length; i++) {
                const li = children[i];
                const checkbox = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
                const isTask = !!checkbox;
                const isChecked = isTask && checkbox.checked;

                const runs = [];
                const nestedLists = [];
                for (let c = 0; c < li.childNodes.length; c++) {
                    const child = li.childNodes[c];
                    if (child.nodeType === Node.ELEMENT_NODE) {
                        const cTag = child.tagName.toLowerCase();
                        if (cTag === 'ul' || cTag === 'ol') {
                            nestedLists.push(extractListBlock(child));
                            continue;
                        }
                    }
                    collectInlineRuns(child, {}, runs);
                }
                items.push({ isTask, isChecked, runs, nestedLists });
            }
            return { type: 'list', ordered, start, items };
        };

        const extractBlocks = (container) => {
            const blocks = [];
            const children = Array.from(container.childNodes);
            for (let idx = 0; idx < children.length; idx++) {
                const node = children[idx];
                if (node.nodeType === Node.TEXT_NODE) {
                    const txt = (node.nodeValue || '').trim();
                    if (!txt) continue;
                    blocks.push({
                        type: 'paragraph',
                        runs: [{ type: 'text', text: txt.replace(/\r\n?/g, '\n').replace(/[ \t\n]+/g, ' '), style: {} }]
                    });
                    continue;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) continue;

                const tag = node.tagName.toLowerCase();
                if (tag === 'p') {
                    const runs = [];
                    collectInlineRuns(node, {}, runs);
                    blocks.push({ type: 'paragraph', runs });
                } else if (/^h[1-6]$/.test(tag)) {
                    const level = parseInt(tag[1], 10);
                    const runs = [];
                    collectInlineRuns(node, { bold: true }, runs);
                    blocks.push({ type: 'heading', level, runs });
                } else if (tag === 'ul' || tag === 'ol') {
                    blocks.push(extractListBlock(node));
                } else if (tag === 'blockquote') {
                    blocks.push({ type: 'blockquote', blocks: extractBlocks(node) });
                } else if (tag === 'pre') {
                    const codeText = (node.textContent || '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
                    blocks.push({ type: 'codeblock', rawLines: codeText.split('\n') });
                } else if (tag === 'table') {
                    const rows = [];
                    const extractTrs = (sectionEl, forceHeader) => {
                        const trs = Array.from(sectionEl.children).filter(c => c.tagName && c.tagName.toLowerCase() === 'tr');
                        for (let r = 0; r < trs.length; r++) {
                            const tr = trs[r];
                            const cellEls = Array.from(tr.children).filter(c => {
                                const ct = c.tagName && c.tagName.toLowerCase();
                                return ct === 'th' || ct === 'td';
                            });
                            if (cellEls.length === 0) continue;
                            const isHeader = forceHeader || cellEls.every(c => c.tagName.toLowerCase() === 'th');
                            const cells = cellEls.map(cellEl => {
                                const rawAlign = (cellEl.style && cellEl.style.textAlign) || cellEl.getAttribute('align') || 'left';
                                const align = (rawAlign === 'center' || rawAlign === 'right') ? rawAlign : 'left';
                                const runs = [];
                                collectInlineRuns(cellEl, isHeader ? { bold: true } : {}, runs);
                                return { align, runs };
                            });
                            rows.push({ isHeader, cells });
                        }
                    };
                    for (let c = 0; c < node.children.length; c++) {
                        const child = node.children[c];
                        const cTag = child.tagName ? child.tagName.toLowerCase() : '';
                        if (cTag === 'thead') extractTrs(child, true);
                        else if (cTag === 'tbody' || cTag === 'tfoot') extractTrs(child, false);
                        else if (cTag === 'tr') extractTrs({ children: [child] }, false);
                    }
                    if (rows.length > 0) {
                        blocks.push({ type: 'table', rows });
                    }
                } else if (tag === 'hr') {
                    blocks.push({ type: 'hr' });
                } else {
                    const runs = [];
                    collectInlineRuns(node, {}, runs);
                    if (runs.length > 0) {
                        blocks.push({ type: 'paragraph', runs });
                    }
                }
            }
            return blocks;
        };

        return extractBlocks(doc.body);
    }

    /**
     * @method renderMarkdownToCanvas
     * @description Deterministic Canvas 2D Markdown renderer.
     * Eliminates cross-device layout shifts caused by WebKit TextAutosizer,
     * dynamic system fonts (-apple-system), and CSS <foreignObject> rounding differences.
     */
    renderMarkdownToCanvas(el, content, isPlaceholder, renderSpec = null) {
        const spec = renderSpec || this.getTextRenderSpec(el);
        if (!spec) return;

        el._renderTicket = (el._renderTicket || 0) + 1;
        el.isRendering = false;
        el._needsRerender = false;

        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const baseFontSize = el.fontSize || 16;
        const autoColor = this.themeColors.autoColor;
        const color = el.isAutoColor ? autoColor : (el.color || autoColor);
        const linkColor = el.isAutoColor ? this.themeColors.linkColor : color;

        const sansFont = this.themeColors.noteFont || '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const monoFont = this.themeColors.noteMonoFont || '"Courier New", Courier, monospace';

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const crop = spec.crop;
        const cropX = crop.x;
        const cropY = crop.y;
        const cropW = crop.width;
        const cropH = crop.height;
        const renderScale = spec.scale;
        const targetPxW = Math.max(1, Math.round(cropW * renderScale));
        const targetPxH = Math.max(1, Math.round(cropH * renderScale));
        const actualScaleX = targetPxW / cropW;
        const actualScaleY = targetPxH / cropH;

        let offCanvas = null;
        if (
            el.renderedImage instanceof HTMLCanvasElement &&
            el.renderedImage.width === targetPxW &&
            el.renderedImage.height === targetPxH
        ) {
            offCanvas = el.renderedImage;
        } else {
            offCanvas = document.createElement('canvas');
            offCanvas.width = targetPxW;
            offCanvas.height = targetPxH;
        }
        const ctx = offCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetPxW, targetPxH);
        ctx.save();
        ctx.setTransform(actualScaleX, 0, 0, actualScaleY, 0, 0);
        ctx.translate(-cropX, -cropY);
        ctx.beginPath();
        ctx.rect(cropX, cropY, cropW, cropH);
        ctx.clip();

        if (isPlaceholder) {
            ctx.globalAlpha = 0.6;
        }

        const mCtx = this.getMeasureCtx();

        // Reuse cached parsed Markdown AST blocks if content hasn't changed (avoids DOMParser on zoom/resize)
        if (!el._parsedBlocks || el._parsedContentKey !== content) {
            el._parsedBlocks = this.parseMarkdownBlocks(content);
            el._parsedContentKey = content;
        }
        const parsedBlocks = el._parsedBlocks;

        const padX = 8;
        const padY = 4;
        const baseLh = baseFontSize * 1.45;
        const paraGap = baseFontSize * 0.5;
        const headingGap = baseFontSize * 0.45;
        const listItemGap = baseFontSize * 0.25;
        const nestedListGap = baseFontSize * 0.15;
        const linkRegions = [];
        const canCollectLinks = !isPlaceholder;

        const buildCanvasFont = (style, size) => {
            const weight = style.bold ? 'bold ' : '';
            const italic = style.italic ? 'italic ' : '';
            const fSize = style.code ? Math.max(8, size * 0.9) : size;
            const family = style.code ? monoFont : sansFont;
            return `${italic}${weight}${fSize}px ${family}`;
        };

        const measureTextWidth = (text, font) => {
            mCtx.font = font;
            return mCtx.measureText(text).width;
        };

        const wrapRuns = (runs, maxWidth, fontSize) => {
            const safeMaxW = Math.max(10, maxWidth);
            const lines = [];
            let currentLine = [];
            let currentW = 0;

            const flushLine = () => {
                while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
                    currentW -= currentLine.pop().width;
                }
                lines.push({ segments: currentLine, totalWidth: Math.max(0, currentW) });
                currentLine = [];
                currentW = 0;
            };

            for (let r = 0; r < runs.length; r++) {
                const run = runs[r];
                if (run.type === 'br') {
                    flushLine();
                    continue;
                }

                const font = buildCanvasFont(run.style, fontSize);
                const codePad = run.style.code ? 4 : 0;
                const pieces = run.text.match(/\S+|\s+/g) || [];

                for (let p = 0; p < pieces.length; p++) {
                    const piece = pieces[p];
                    const isSpace = /^\s+$/.test(piece);

                    if (isSpace) {
                        if (currentLine.length === 0) continue;
                        const sw = measureTextWidth(' ', font);
                        currentLine.push({ text: ' ', width: sw, style: run.style, font, fontSize, isSpace: true });
                        currentW += sw;
                        continue;
                    }

                    const pw = measureTextWidth(piece, font) + codePad;
                    if (currentLine.length > 0 && currentW + pw > safeMaxW) {
                        flushLine();
                    }

                    if (pw <= safeMaxW) {
                        currentLine.push({ text: piece, width: pw, style: run.style, font, fontSize, isSpace: false, codePad });
                        currentW += pw;
                    } else {
                        const chars = Array.from(piece);
                        let chunk = '';
                        for (let c = 0; c < chars.length; c++) {
                            const testChunk = chunk + chars[c];
                            const testW = measureTextWidth(testChunk, font) + codePad;
                            if (chunk.length > 0 && currentW + testW > safeMaxW) {
                                const cw = measureTextWidth(chunk, font) + codePad;
                                currentLine.push({ text: chunk, width: cw, style: run.style, font, fontSize, isSpace: false, codePad });
                                currentW += cw;
                                flushLine();
                                chunk = chars[c];
                            } else {
                                chunk = testChunk;
                            }
                        }
                        if (chunk.length > 0) {
                            const cw = measureTextWidth(chunk, font) + codePad;
                            currentLine.push({ text: chunk, width: cw, style: run.style, font, fontSize, isSpace: false, codePad });
                            currentW += cw;
                        }
                    }
                }
            }

            if (currentLine.length > 0 || lines.length === 0) {
                flushLine();
            }

            return lines;
        };

        const drawWrappedLines = (lines, leftX, maxWidth, startY, lh, fontSize, baseAlpha, alignOverride = textAlign) => {
            let y = startY;
            for (let i = 0; i < lines.length; i++) {
                if (y + lh < cropY || y > cropY + cropH) {
                    y += lh;
                    continue;
                }
                const line = lines[i];
                let x = leftX;
                if (alignOverride === 'center') {
                    x = leftX + (maxWidth - line.totalWidth) / 2;
                } else if (alignOverride === 'right') {
                    x = leftX + (maxWidth - line.totalWidth);
                }

                for (let s = 0; s < line.segments.length; s++) {
                    const seg = line.segments[s];
                    const activeSize = seg.style.code ? Math.max(8, seg.fontSize * 0.9) : seg.fontSize;
                    const baselineY = y + lh / 2 + activeSize * 0.33;

                    if (seg.style.code && !seg.isSpace) {
                        const prevAlpha = ctx.globalAlpha;
                        ctx.globalAlpha = baseAlpha * 0.2;
                        ctx.fillStyle = '#7f7f7f';
                        const bgH = activeSize * 1.25;
                        const bgY = y + (lh - bgH) / 2;
                        ctx.beginPath();
                        if (typeof ctx.roundRect === 'function') {
                            ctx.roundRect(x, bgY, seg.width, bgH, 3);
                        } else {
                            ctx.rect(x, bgY, seg.width, bgH);
                        }
                        ctx.fill();
                        ctx.globalAlpha = prevAlpha;
                    }

                    ctx.font = seg.font;
                    const segColor = seg.style.link ? linkColor : color;
                    ctx.fillStyle = segColor;
                    ctx.textBaseline = 'alphabetic';
                    const textDrawX = x + (seg.codePad ? seg.codePad / 2 : 0);
                    ctx.fillText(seg.text, textDrawX, baselineY);

                    if (seg.style.underline && (!seg.isSpace || seg.style.link)) {
                        ctx.strokeStyle = segColor;
                        ctx.lineWidth = Math.max(1, activeSize * 0.075);
                        const ulY = baselineY + Math.max(1.5, activeSize * 0.14);
                        ctx.beginPath();
                        ctx.moveTo(x, ulY);
                        ctx.lineTo(x + seg.width, ulY);
                        ctx.stroke();
                    }

                    if (seg.style.strike && !seg.isSpace) {
                        ctx.strokeStyle = segColor;
                        ctx.lineWidth = Math.max(1, activeSize * 0.075);
                        const stY = baselineY - activeSize * 0.3;
                        ctx.beginPath();
                        ctx.moveTo(x, stY);
                        ctx.lineTo(x + seg.width, stY);
                        ctx.stroke();
                    }

                    if (canCollectLinks && seg.style.link && seg.style.href && seg.width > 0) {
                        const rx = Math.max(0, x);
                        const ry = Math.max(0, y);
                        const rx2 = Math.min(w, x + seg.width);
                        const ry2 = Math.min(h, y + lh);
                        if (rx2 > rx && ry2 > ry) {
                            const last = linkRegions[linkRegions.length - 1];
                            if (
                                last &&
                                last.url === seg.style.href &&
                                Math.abs(last.y - ry) < 0.5 &&
                                Math.abs(last.height - (ry2 - ry)) < 0.5 &&
                                rx <= last.x + last.width + 1
                            ) {
                                last.width = Math.max(last.width, rx2 - last.x);
                            } else {
                                linkRegions.push({
                                    x: rx,
                                    y: ry,
                                    width: rx2 - rx,
                                    height: ry2 - ry,
                                    url: seg.style.href
                                });
                            }
                        }
                    }

                    x += seg.width;
                }
                y += lh;
            }
            return y;
        };

        const renderListBlock = (listBlock, depth, leftX, maxWidth, startY, baseAlpha) => {
            let y = startY;
            const indent = depth === 0 ? baseFontSize * 1.6 : baseFontSize * 1.25;
            const listLeft = textAlign === 'left' ? leftX + indent : leftX;
            const listW = textAlign === 'left' ? Math.max(10, maxWidth - indent) : maxWidth;
            let counter = listBlock.start || 1;

            for (let i = 0; i < listBlock.items.length; i++) {
                const item = listBlock.items[i];
                let runsToWrap = item.runs;

                if (textAlign !== 'left') {
                    let prefix = listBlock.ordered ? `${counter}. ` : '• ';
                    if (item.isTask) prefix = item.isChecked ? '☑ ' : '☐ ';
                    runsToWrap = [{ type: 'text', text: prefix, style: {} }, ...item.runs];
                } else {
                    const markerCenterY = y + baseLh / 2;
                    if (y + baseLh < cropY || y > cropY + cropH) {
                        // Marker is outside visible crop; skip marker drawing
                    } else if (item.isTask) {
                        const cbSize = baseFontSize * 0.82;
                        const cbX = listLeft - cbSize - baseFontSize * 0.45;
                        const cbY = markerCenterY - cbSize / 2;
                        ctx.strokeStyle = color;
                        ctx.lineWidth = Math.max(1.2, baseFontSize * 0.08);
                        ctx.beginPath();
                        if (typeof ctx.roundRect === 'function') {
                            ctx.roundRect(cbX, cbY, cbSize, cbSize, Math.max(2, cbSize * 0.2));
                        } else {
                            ctx.rect(cbX, cbY, cbSize, cbSize);
                        }
                        if (item.isChecked) {
                            const prevAlpha = ctx.globalAlpha;
                            ctx.globalAlpha = baseAlpha * 0.25;
                            ctx.fillStyle = color;
                            ctx.fill();
                            ctx.globalAlpha = prevAlpha;
                        }
                        ctx.stroke();

                        if (item.isChecked) {
                            ctx.beginPath();
                            ctx.moveTo(cbX + cbSize * 0.22, cbY + cbSize * 0.52);
                            ctx.lineTo(cbX + cbSize * 0.43, cbY + cbSize * 0.74);
                            ctx.lineTo(cbX + cbSize * 0.80, cbY + cbSize * 0.28);
                            ctx.stroke();
                        }
                    } else if (listBlock.ordered) {
                        const numStr = `${counter}.`;
                        const numFont = buildCanvasFont({}, baseFontSize);
                        const numW = measureTextWidth(numStr, numFont);
                        ctx.font = numFont;
                        ctx.fillStyle = color;
                        ctx.textBaseline = 'alphabetic';
                        ctx.fillText(numStr, listLeft - numW - baseFontSize * 0.4, markerCenterY + baseFontSize * 0.33);
                    } else {
                        const r = Math.max(1.8, baseFontSize * 0.16);
                        const bx = listLeft - baseFontSize * 0.6;
                        ctx.beginPath();
                        ctx.arc(bx, markerCenterY, r, 0, Math.PI * 2);
                        if (depth % 2 === 0) {
                            ctx.fillStyle = color;
                            ctx.fill();
                        } else {
                            ctx.strokeStyle = color;
                            ctx.lineWidth = Math.max(1, baseFontSize * 0.08);
                            ctx.stroke();
                        }
                    }
                }

                if (runsToWrap.length > 0) {
                    const lines = wrapRuns(runsToWrap, listW, baseFontSize);
                    y = drawWrappedLines(lines, listLeft, listW, y, baseLh, baseFontSize, baseAlpha);
                }

                for (let n = 0; n < item.nestedLists.length; n++) {
                    y += nestedListGap;
                    y = renderListBlock(item.nestedLists[n], depth + 1, listLeft, listW, y, baseAlpha);
                    y += nestedListGap;
                }

                y += listItemGap;
                counter++;
            }
            return y;
        };

        const renderBlocks = (blocks, leftX, maxWidth, startY, baseAlpha) => {
            let y = startY;
            for (let idx = 0; idx < blocks.length; idx++) {
                const blk = blocks[idx];

                if (blk.type === 'paragraph') {
                    const lines = wrapRuns(blk.runs, maxWidth, baseFontSize);
                    y = drawWrappedLines(lines, leftX, maxWidth, y, baseLh, baseFontSize, baseAlpha);
                    y += paraGap;
                } else if (blk.type === 'heading') {
                    let hSize = baseFontSize;
                    if (blk.level === 1) hSize = baseFontSize * 1.5;
                    else if (blk.level === 2) hSize = baseFontSize * 1.3;
                    else if (blk.level === 3) hSize = baseFontSize * 1.1;
                    const hLh = Math.max(baseFontSize * 1.25, hSize * 1.25);

                    const lines = wrapRuns(blk.runs, maxWidth, hSize);
                    y = drawWrappedLines(lines, leftX, maxWidth, y, hLh, hSize, baseAlpha);
                    y += headingGap;
                } else if (blk.type === 'list') {
                    y = renderListBlock(blk, 0, leftX, maxWidth, y, baseAlpha);
                    y += paraGap;
                } else if (blk.type === 'blockquote') {
                    const bPad = 10;
                    const bLeft = textAlign === 'right' ? leftX : leftX + bPad + 3;
                    const bWidth = textAlign === 'center'
                        ? Math.max(10, maxWidth - (bPad + 2) * 2)
                        : Math.max(10, maxWidth - bPad - 3);
                    const blockStartY = y;

                    const prevAlpha = ctx.globalAlpha;
                    const qAlpha = baseAlpha * 0.8;
                    ctx.globalAlpha = qAlpha;
                    const endY = renderBlocks(blk.blocks, bLeft, bWidth, y, qAlpha);
                    const barBottom = Math.max(blockStartY + baseLh, endY - paraGap);

                    ctx.strokeStyle = color;
                    ctx.lineWidth = textAlign === 'center' ? 2 : 3;
                    ctx.beginPath();
                    if (textAlign === 'right') {
                        const rx = leftX + maxWidth - 1.5;
                        ctx.moveTo(rx, blockStartY);
                        ctx.lineTo(rx, barBottom);
                    } else if (textAlign === 'center') {
                        const lx = leftX + 1;
                        const rx = leftX + maxWidth - 1;
                        ctx.moveTo(lx, blockStartY);
                        ctx.lineTo(lx, barBottom);
                        ctx.moveTo(rx, blockStartY);
                        ctx.lineTo(rx, barBottom);
                    } else {
                        const lx = leftX + 1.5;
                        ctx.moveTo(lx, blockStartY);
                        ctx.lineTo(lx, barBottom);
                    }
                    ctx.stroke();
                    ctx.globalAlpha = prevAlpha;

                    y = barBottom + paraGap;
                } else if (blk.type === 'codeblock') {
                    const codeSize = Math.max(8, baseFontSize * 0.9);
                    const codeLh = codeSize * 1.45;
                    const codeFont = buildCanvasFont({ code: true }, baseFontSize);
                    const boxPad = 8;
                    const innerW = Math.max(10, maxWidth - boxPad * 2);

                    const wrappedLines = [];
                    for (let rl = 0; rl < blk.rawLines.length; rl++) {
                        const lineStr = blk.rawLines[rl];
                        if (lineStr.length === 0) {
                            wrappedLines.push({ segments: [], totalWidth: 0 });
                            continue;
                        }
                        const chars = Array.from(lineStr);
                        let chunk = '';
                        for (let c = 0; c < chars.length; c++) {
                            const test = chunk + chars[c];
                            if (chunk.length > 0 && measureTextWidth(test, codeFont) > innerW) {
                                const cw = measureTextWidth(chunk, codeFont);
                                wrappedLines.push({
                                    segments: [{ text: chunk, width: cw, style: { code: false }, font: codeFont, fontSize: codeSize, isSpace: false }],
                                    totalWidth: cw
                                });
                                chunk = chars[c];
                            } else {
                                chunk = test;
                            }
                        }
                        if (chunk.length > 0) {
                            const cw = measureTextWidth(chunk, codeFont);
                            wrappedLines.push({
                                segments: [{ text: chunk, width: cw, style: { code: false }, font: codeFont, fontSize: codeSize, isSpace: false }],
                                totalWidth: cw
                            });
                        }
                    }

                    const boxH = wrappedLines.length * codeLh + boxPad * 2;
                    if (y + boxH >= cropY && y <= cropY + cropH) {
                        const prevAlpha = ctx.globalAlpha;
                        ctx.globalAlpha = baseAlpha * 0.14;
                        ctx.fillStyle = '#7f7f7f';
                        ctx.beginPath();
                        if (typeof ctx.roundRect === 'function') {
                            ctx.roundRect(leftX, y, maxWidth, boxH, 6);
                        } else {
                            ctx.rect(leftX, y, maxWidth, boxH);
                        }
                        ctx.fill();
                        ctx.globalAlpha = prevAlpha;

                        drawWrappedLines(wrappedLines, leftX + boxPad, innerW, y + boxPad, codeLh, codeSize, baseAlpha);
                    }
                    y += boxH + paraGap;
                } else if (blk.type === 'table') {
                    const numCols = Math.max(1, ...blk.rows.map(r => r.cells.length));
                    const cellPadX = Math.max(6, Math.round(baseFontSize * 0.55));
                    const cellPadY = Math.max(4, Math.round(baseFontSize * 0.35));
                    const cellLh = baseLh;

                    const measureRunsSingleLineWidth = (runs) => {
                        let maxW = 0;
                        let lineW = 0;
                        for (let r = 0; r < runs.length; r++) {
                            const run = runs[r];
                            if (run.type === 'br') {
                                if (lineW > maxW) maxW = lineW;
                                lineW = 0;
                                continue;
                            }
                            const f = buildCanvasFont(run.style, baseFontSize);
                            lineW += measureTextWidth(run.text, f) + (run.style.code ? 4 : 0);
                        }
                        return Math.max(maxW, lineW);
                    };

                    const colNatWidths = new Array(numCols).fill(baseFontSize * 2);
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            if (!cell) continue;
                            const cellNatW = measureRunsSingleLineWidth(cell.runs) + cellPadX * 2;
                            if (cellNatW > colNatWidths[c]) colNatWidths[c] = cellNatW;
                        }
                    }

                    const totalNatW = colNatWidths.reduce((sum, cw) => sum + cw, 0);
                    let colWidths;
                    let tableW;
                    if (totalNatW <= maxWidth) {
                        colWidths = colNatWidths;
                        tableW = totalNatW;
                    } else {
                        tableW = maxWidth;
                        const minColW = Math.min(maxWidth / numCols, Math.max(baseFontSize * 2.2, cellPadX * 2 + baseFontSize));
                        const remainingW = Math.max(0, maxWidth - minColW * numCols);
                        const excessList = colNatWidths.map(cw => Math.max(0, cw - minColW));
                        const totalExcess = excessList.reduce((sum, ex) => sum + ex, 0);
                        colWidths = colNatWidths.map((_, c) =>
                            minColW + (totalExcess > 0 ? remainingW * (excessList[c] / totalExcess) : remainingW / numCols)
                        );
                    }

                    let tableX = leftX;
                    if (textAlign === 'center') {
                        tableX = leftX + (maxWidth - tableW) / 2;
                    } else if (textAlign === 'right') {
                        tableX = leftX + (maxWidth - tableW);
                    }

                    const wrappedGrid = [];
                    const rowHeights = [];
                    let tableH = 0;
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        const rowCellsLines = [];
                        let maxLines = 1;
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            const innerCellW = Math.max(8, colWidths[c] - cellPadX * 2);
                            const lines = cell ? wrapRuns(cell.runs, innerCellW, baseFontSize) : [{ segments: [], totalWidth: 0 }];
                            rowCellsLines.push(lines);
                            if (lines.length > maxLines) maxLines = lines.length;
                        }
                        const rowH = maxLines * cellLh + cellPadY * 2;
                        wrappedGrid.push(rowCellsLines);
                        rowHeights.push(rowH);
                        tableH += rowH;
                    }

                    if (y + tableH < cropY || y > cropY + cropH) {
                        y += tableH + paraGap;
                        continue;
                    }

                    // 1. Background fills clipped to rounded table box
                    ctx.save();
                    ctx.beginPath();
                    if (typeof ctx.roundRect === 'function') {
                        ctx.roundRect(tableX, y, tableW, tableH, 6);
                    } else {
                        ctx.rect(tableX, y, tableW, tableH);
                    }
                    ctx.clip();

                    let curRowY = y;
                    let bodyRowIdx = 0;
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        const rowH = rowHeights[r];
                        if (row.isHeader) {
                            ctx.globalAlpha = baseAlpha * 0.16;
                            ctx.fillStyle = '#7f7f7f';
                            ctx.fillRect(tableX, curRowY, tableW, rowH);
                        } else {
                            if (bodyRowIdx % 2 === 1) {
                                ctx.globalAlpha = baseAlpha * 0.06;
                                ctx.fillStyle = '#7f7f7f';
                                ctx.fillRect(tableX, curRowY, tableW, rowH);
                            }
                            bodyRowIdx++;
                        }
                        curRowY += rowH;
                    }

                    // 2. Inner row & column grid lines
                    ctx.strokeStyle = color;
                    curRowY = y;
                    for (let r = 0; r < blk.rows.length - 1; r++) {
                        curRowY += rowHeights[r];
                        const isHeaderSep = blk.rows[r].isHeader && !blk.rows[r + 1].isHeader;
                        ctx.globalAlpha = baseAlpha * (isHeaderSep ? 0.35 : 0.22);
                        ctx.lineWidth = isHeaderSep ? 1.5 : 1;
                        ctx.beginPath();
                        ctx.moveTo(tableX, curRowY);
                        ctx.lineTo(tableX + tableW, curRowY);
                        ctx.stroke();
                    }

                    ctx.globalAlpha = baseAlpha * 0.22;
                    ctx.lineWidth = 1;
                    let curColX = tableX;
                    for (let c = 0; c < numCols - 1; c++) {
                        curColX += colWidths[c];
                        ctx.beginPath();
                        ctx.moveTo(curColX, y);
                        ctx.lineTo(curColX, y + tableH);
                        ctx.stroke();
                    }
                    ctx.restore();

                    // 3. Outer table border
                    const prevAlpha = ctx.globalAlpha;
                    ctx.globalAlpha = baseAlpha * 0.32;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    if (typeof ctx.roundRect === 'function') {
                        ctx.roundRect(tableX, y, tableW, tableH, 6);
                    } else {
                        ctx.rect(tableX, y, tableW, tableH);
                    }
                    ctx.stroke();
                    ctx.globalAlpha = prevAlpha;

                    // 4. Cell text
                    curRowY = y;
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        const rowH = rowHeights[r];
                        let cellX = tableX;
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            const cellW = colWidths[c];
                            const cellLines = wrappedGrid[r][c];
                            if (cell && cellLines.length > 0) {
                                const innerCellW = Math.max(8, cellW - cellPadX * 2);
                                const contentH = cellLines.length * cellLh;
                                const cellStartY = curRowY + (rowH - contentH) / 2;
                                drawWrappedLines(cellLines, cellX + cellPadX, innerCellW, cellStartY, cellLh, baseFontSize, baseAlpha, cell.align || 'left');
                            }
                            cellX += cellW;
                        }
                        curRowY += rowH;
                    }

                    y += tableH + paraGap;
                } else if (blk.type === 'hr') {
                    const prevAlpha = ctx.globalAlpha;
                    ctx.globalAlpha = baseAlpha * 0.3;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1;
                    const hrY = y + baseFontSize * 0.35;
                    ctx.beginPath();
                    ctx.moveTo(leftX, hrY);
                    ctx.lineTo(leftX + maxWidth, hrY);
                    ctx.stroke();
                    ctx.globalAlpha = prevAlpha;
                    y += baseFontSize * 0.7 + paraGap;
                }
            }
            return y;
        };

        renderBlocks(parsedBlocks, padX, Math.max(1, w - padX * 2), padY, isPlaceholder ? 0.6 : 1);

        ctx.restore();
        el.renderedImage = offCanvas;
        el.renderedScale = renderScale;
        el.renderedCrop = { x: cropX, y: cropY, width: cropW, height: cropH };
        el.isRendering = false;
        el._linkRegions = canCollectLinks ? linkRegions : [];
        this.registerBitmapCache(el, offCanvas);
    }

    measureSvgLinkRegions(htmlContent, w, h, fontSize, textAlign, fontFamily, lh, em05, em045, em025, em015, indent, indentNested) {
        if (!htmlContent || !htmlContent.includes('<a ')) return [];
        const regions = [];
        const host = document.createElement('div');
        host.style.cssText = `position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;width:${w}px;height:${h}px;overflow:hidden;`;

        const styleEl = document.createElement('style');
        styleEl.textContent = `
            .flux-measure-root {
                font-family: ${fontFamily};
                font-size: ${fontSize}px;
                line-height: ${lh}px;
                text-align: ${textAlign};
                width: ${w}px;
                height: ${h}px;
                overflow: hidden;
                word-wrap: break-word;
                overflow-wrap: break-word;
                word-break: break-word;
                box-sizing: border-box;
                padding: 4px 8px;
                letter-spacing: 0px;
                word-spacing: 0px;
                font-variant-ligatures: none;
            }
            .flux-measure-root p { margin: 0 0 ${em05}px 0; padding: 0; text-align: ${textAlign}; }
            .flux-measure-root h1, .flux-measure-root h2, .flux-measure-root h3,
            .flux-measure-root h4, .flux-measure-root h5, .flux-measure-root h6 {
                margin: 0 0 ${em045}px 0; padding: 0; font-weight: 600;
                line-height: ${fontSize * 1.25}px; text-align: ${textAlign};
            }
            .flux-measure-root h1 { font-size: ${fontSize * 1.5}px; }
            .flux-measure-root h2 { font-size: ${fontSize * 1.3}px; }
            .flux-measure-root h3 { font-size: ${fontSize * 1.1}px; }
            .flux-measure-root ul, .flux-measure-root ol {
                margin: 0 0 ${em05}px 0; padding: 0;
                padding-left: ${textAlign === 'left' ? indent + 'px' : '0'};
                text-align: ${textAlign};
                ${textAlign !== 'left' ? 'list-style-position: inside;' : 'list-style-position: outside;'}
            }
            .flux-measure-root ul ul, .flux-measure-root ol ol,
            .flux-measure-root ul ol, .flux-measure-root ol ul {
                margin: ${em015}px 0;
                padding-left: ${indentNested}px;
            }
            .flux-measure-root li { margin: 0 0 ${em025}px 0; padding: 0; line-height: ${lh}px; }
            .flux-measure-root blockquote {
                ${textAlign === 'right'
                    ? 'border-right: 3px solid currentColor; padding-right: 10px; padding-left: 0;'
                    : textAlign === 'center'
                    ? 'border-left: 2px solid currentColor; border-right: 2px solid currentColor; padding: 0 10px;'
                    : 'border-left: 3px solid currentColor; padding-left: 10px;'
                }
                margin: 0 0 ${em05}px 0; text-align: ${textAlign};
            }
            .flux-measure-root code { font-family: 'Courier New', Courier, monospace; font-size: ${fontSize * 0.9}px; padding: 2px 4px; }
            .flux-measure-root pre { padding: 8px; margin: 0 0 ${em05}px 0; white-space: pre-wrap; word-break: break-word; text-align: left; }
            .flux-measure-root hr { border: none; border-top: 1px solid currentColor; margin: ${em045}px 0; }
            .flux-measure-root table { border-collapse: collapse; width: auto; max-width: 100%; margin: 0 ${textAlign === 'right' ? '0' : 'auto'} ${em05}px ${textAlign === 'left' ? '0' : 'auto'}; font-size: ${fontSize}px; line-height: ${lh}px; }
            .flux-measure-root th, .flux-measure-root td { border: 1px solid currentColor; padding: ${Math.max(4, Math.round(fontSize * 0.35))}px ${Math.max(6, Math.round(fontSize * 0.55))}px; }
            .flux-measure-root .katex-block-wrapper { display: flex; width: 100%; margin: ${em045}px 0; }
            .flux-measure-root .katex-display { display: block; margin: ${em025}px 0; width: 100%; }
            .flux-measure-root .katex { font-size: ${fontSize * 1.05}px; line-height: ${fontSize * 1.2}px; }
            .flux-measure-root .katex .katex-html { line-height: ${fontSize * 1.2}px; }
            .flux-measure-root .katex-mathml { display: none; }
        `;

        const root = document.createElement('div');
        root.className = 'flux-measure-root';
        root.innerHTML = htmlContent;

        host.appendChild(styleEl);
        host.appendChild(root);
        document.body.appendChild(host);

        try {
            const rootRect = root.getBoundingClientRect();
            const links = root.querySelectorAll('a[href]');
            for (let i = 0; i < links.length; i++) {
                const aEl = links[i];
                const safeUrl = this.sanitizeLinkUrl(aEl.getAttribute('href'));
                if (!safeUrl) continue;
                const rects = aEl.getClientRects();
                for (let j = 0; j < rects.length; j++) {
                    const rect = rects[j];
                    const rx = Math.max(0, rect.left - rootRect.left);
                    const ry = Math.max(0, rect.top - rootRect.top);
                    const rx2 = Math.min(w, rect.right - rootRect.left);
                    const ry2 = Math.min(h, rect.bottom - rootRect.top);
                    if (rx2 > rx && ry2 > ry) {
                        regions.push({
                            x: rx,
                            y: ry,
                            width: rx2 - rx,
                            height: ry2 - ry,
                            url: safeUrl
                        });
                    }
                }
            }
        } finally {
            host.remove();
        }
        return regions;
    }

    async renderMarkdownToSvgImage(el, content, isPlaceholder, renderSpec = null) {
        const spec = renderSpec || this.getTextRenderSpec(el);
        if (!spec) return;

        if (el.isRendering) {
            el._needsRerender = true;
            return;
        }
        el.isRendering = true;
        el._needsRerender = false;
        const ticket = (el._renderTicket = (el._renderTicket || 0) + 1);

        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const fontSize = el.fontSize || 16;
        const autoColor = this.themeColors.autoColor;
        const color = el.isAutoColor ? autoColor : (el.color || autoColor);
        const linkColor = el.isAutoColor ? this.themeColors.linkColor : color;
        const fontFamily = this.themeColors.noteFont || '"Helvetica Neue", Helvetica, Arial, sans-serif';

        let htmlContent = "";

        // Check if content is exclusively a single LaTeX block ($$ ... $$)
        const trimmed = content.trim();
        const isPureDisplayMath = trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4 && trimmed.indexOf('$$', 2) === trimmed.length - 2;

        if (isPureDisplayMath) {
            const rawLatex = trimmed.substring(2, trimmed.length - 2).trim();
            const rendered = this.renderLatexSnippet(rawLatex, true);
            htmlContent = `<div class="pure-formula-container">${rendered}</div>`;
        } else {
            htmlContent = this.processMarkdownWithMath(content);
        }

        htmlContent = this.sanitizeHtmlToXhtml(htmlContent);

        let katexCSS = "";
        if (window.flux) {
            if (typeof window.flux.getKatexStylesForHtml === 'function') {
                katexCSS = await window.flux.getKatexStylesForHtml(htmlContent);
            } else {
                katexCSS = window.flux.katexStyles || "";
            }
        }

        if (!this.elements.includes(el) || el._renderTicket !== ticket) {
            el.isRendering = false;
            if (this.elements.includes(el) && el._needsRerender) {
                el._needsRerender = false;
                this.renderMarkdownToImage(el);
            }
            return;
        }

        const justifyVal = textAlign === 'center' ? 'center' : (textAlign === 'right' ? 'flex-end' : 'flex-start');

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const crop = spec.crop;
        const cropX = crop.x;
        const cropY = crop.y;
        const cropW = crop.width;
        const cropH = crop.height;
        const isCropped = cropX > 0 || cropY > 0 || cropW < w || cropH < h;
        const renderScale = spec.scale;

        const lh = fontSize * 1.45;
        const em05 = fontSize * 0.5;
        const em045 = fontSize * 0.45;
        const em025 = fontSize * 0.25;
        const em015 = fontSize * 0.15;
        const indent = fontSize * 1.6;
        const indentNested = fontSize * 1.25;

        el._linkRegions = (!isPlaceholder && !isPureDisplayMath && htmlContent.includes('<a '))
            ? this.measureSvgLinkRegions(htmlContent, w, h, fontSize, textAlign, fontFamily, lh, em05, em045, em025, em015, indent, indentNested)
            : [];

        const svgW = isCropped ? cropW : w;
        const svgH = isCropped ? cropH : h;
        const bodyContentHtml = isCropped
            ? `<div style="width:${w}px;height:${h}px;margin-left:${-cropX}px;margin-top:${-cropY}px;overflow:hidden;"><div class="text-root">${htmlContent}</div></div>`
            : `<div class="text-root">${htmlContent}</div>`;

        const svgString = `
        <svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
            <foreignObject x="0" y="0" width="${svgW}" height="${svgH}">
                <html xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;width:100%;height:100%;">
                <head>
                    <style>
                        html, body {
                            margin: 0 !important;
                            padding: 0 !important;
                            border: 0 !important;
                            width: 100% !important;
                            height: 100% !important;
                            overflow: hidden !important;
                            background: transparent !important;
                            -webkit-text-size-adjust: none !important;
                            text-size-adjust: none !important;
                        }
                        ${katexCSS}
                        * {
                            box-sizing: border-box;
                            -webkit-text-size-adjust: none !important;
                            text-size-adjust: none !important;
                            letter-spacing: 0px !important;
                            word-spacing: 0px !important;
                            font-variant-ligatures: none !important;
                        }
                        .text-root {
                            font-family: ${fontFamily};
                            font-size: ${fontSize}px;
                            line-height: ${lh}px;
                            color: ${color};
                            text-align: ${textAlign};
                            width: ${w}px;
                            min-width: ${w}px;
                            max-width: ${w}px;
                            height: ${h}px;
                            overflow: hidden;
                            word-wrap: break-word;
                            overflow-wrap: break-word;
                            word-break: break-word;
                            box-sizing: border-box;
                            padding: 4px 8px;
                            ${isPlaceholder ? 'opacity: 0.6;' : ''}
                            -webkit-text-size-adjust: none !important;
                            text-size-adjust: none !important;
                            text-rendering: geometricPrecision;
                            -webkit-font-smoothing: antialiased;
                            -moz-osx-font-smoothing: grayscale;
                        }
                        div.text-root, div.text-root > p, div.text-root li, div.text-root blockquote {
                            line-height: ${lh}px !important;
                            font-size: ${fontSize}px !important;
                            text-rendering: geometricPrecision;
                            -webkit-font-smoothing: antialiased;
                            -moz-osx-font-smoothing: grayscale;
                        }
                        p {
                            margin: 0 0 ${em05}px 0 !important;
                            padding: 0;
                            text-align: ${textAlign};
                        }
                        h1, h2, h3, h4, h5, h6 {
                            margin: 0 0 ${em045}px 0 !important;
                            padding: 0;
                            font-weight: 600;
                            line-height: ${fontSize * 1.25}px !important;
                            text-align: ${textAlign};
                        }
                        h1 { font-size: ${fontSize * 1.5}px !important; }
                        h2 { font-size: ${fontSize * 1.3}px !important; }
                        h3 { font-size: ${fontSize * 1.1}px !important; }
                        ul, ol { 
                            margin: 0 0 ${em05}px 0 !important; 
                            padding: 0;
                            padding-left: ${textAlign === 'left' ? indent + 'px' : '0'} !important; 
                            text-align: ${textAlign}; 
                            ${textAlign !== 'left' ? 'list-style-position: inside;' : 'list-style-position: outside;'} 
                        }
                        ul ul, ol ol, ul ol, ol ul {
                            margin: ${em015}px 0 !important;
                            padding-left: ${indentNested}px !important;
                        }
                        li {
                            margin: 0 0 ${em025}px 0 !important;
                            padding: 0;
                            line-height: ${lh}px !important;
                        }
                        blockquote { 
                            ${textAlign === 'right' 
                                ? `border-right: 3px solid ${color}; padding-right: 10px; padding-left: 0;` 
                                : textAlign === 'center'
                                ? `border-left: 2px solid ${color}; border-right: 2px solid ${color}; padding: 0 10px;`
                                : `border-left: 3px solid ${color}; padding-left: 10px;`
                            }
                            opacity: 0.8;
                            margin: 0 0 ${em05}px 0 !important;
                            text-align: ${textAlign}; 
                        }
                        code {
                            background: rgba(127,127,127,0.2);
                            padding: 2px 4px;
                            border-radius: 3px;
                            font-family: 'Courier New', Courier, monospace;
                            font-size: ${fontSize * 0.9}px !important;
                        }
                        pre {
                            background: rgba(127,127,127,0.14);
                            padding: 8px;
                            border-radius: 6px;
                            margin: 0 0 ${em05}px 0 !important;
                            white-space: pre-wrap;
                            word-break: break-word;
                            text-align: left;
                        }
                        pre code {
                            background: transparent;
                            padding: 0;
                        }
                        hr {
                            border: none;
                            border-top: 1px solid ${color};
                            opacity: 0.3;
                            margin: ${em045}px 0 !important;
                        }
                        del, s {
                            text-decoration: line-through;
                        }
                        a {
                            color: ${linkColor};
                            text-decoration: underline;
                        }
                        table {
                            border-collapse: collapse;
                            width: auto;
                            max-width: 100%;
                            margin: 0 ${textAlign === 'right' ? '0' : 'auto'} ${em05}px ${textAlign === 'left' ? '0' : 'auto'} !important;
                            font-size: ${fontSize}px !important;
                            line-height: ${lh}px !important;
                        }
                        th, td {
                            border: 1px solid rgba(127, 127, 127, 0.35);
                            padding: ${Math.max(4, Math.round(fontSize * 0.35))}px ${Math.max(6, Math.round(fontSize * 0.55))}px;
                            text-align: left;
                            vertical-align: middle;
                            word-break: break-word;
                        }
                        th[align="center"], td[align="center"] { text-align: center; }
                        th[align="right"], td[align="right"] { text-align: right; }
                        th[align="left"], td[align="left"] { text-align: left; }
                        th {
                            font-weight: 700;
                            background: rgba(127, 127, 127, 0.16);
                        }
                        tbody tr:nth-child(even) td {
                            background: rgba(127, 127, 127, 0.06);
                        }
                        .pure-formula-container, .katex-block-wrapper {
                            display: flex;
                            justify-content: ${justifyVal};
                            align-items: center;
                            width: 100%;
                            margin: ${em045}px 0 !important;
                        }
                        .katex-display { 
                            display: block !important; 
                            margin: ${em025}px 0 !important; 
                            text-align: ${textAlign} !important; 
                            width: 100%;
                        }
                        .katex-display > .katex { text-align: initial; }
                        .katex {
                            font-size: ${fontSize * 1.05}px !important;
                            color: ${color};
                            line-height: ${fontSize * 1.2}px !important;
                            text-indent: 0;
                            text-rendering: auto;
                        }
                        .katex .katex-html {
                            line-height: ${fontSize * 1.2}px !important;
                        }
                        .katex-error { color: ${this.themeColors.danger || '#ff4757'} !important; }
                        .katex-mathml { display: none !important; }
                    </style>
                </head>
                <body style="margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;">
                    ${bodyContentHtml}
                </body>
                </html>
            </foreignObject>
        </svg>`;

        const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            if (!this.elements.includes(el) || el._renderTicket !== ticket) {
                this.disposeBitmapRef(img);
                el.isRendering = false;
                if (this.elements.includes(el) && el._needsRerender) {
                    el._needsRerender = false;
                    this.renderMarkdownToImage(el);
                }
                return;
            }

            // Rasterize SVG into a bounded Canvas (reusing matching canvas) and release SVG immediately
            const targetPxW = Math.max(1, Math.round(svgW * renderScale));
            const targetPxH = Math.max(1, Math.round(svgH * renderScale));
            const actualScaleX = targetPxW / svgW;
            const actualScaleY = targetPxH / svgH;
            let offCanvas = null;
            if (
                el.renderedImage instanceof HTMLCanvasElement &&
                el.renderedImage.width === targetPxW &&
                el.renderedImage.height === targetPxH
            ) {
                offCanvas = el.renderedImage;
            } else {
                offCanvas = document.createElement('canvas');
                offCanvas.width = targetPxW;
                offCanvas.height = targetPxH;
            }
            const oCtx = offCanvas.getContext('2d');
            if (oCtx) {
                oCtx.setTransform(1, 0, 0, 1, 0, 0);
                oCtx.clearRect(0, 0, targetPxW, targetPxH);
                oCtx.setTransform(actualScaleX, 0, 0, actualScaleY, 0, 0);
                oCtx.drawImage(img, 0, 0, svgW, svgH);
            }
            this.disposeBitmapRef(img);

            el.renderedImage = offCanvas;
            el.renderedScale = renderScale;
            el.renderedCrop = { x: cropX, y: cropY, width: svgW, height: svgH };
            el.isRendering = false;
            this.registerBitmapCache(el, offCanvas);
            if (el !== this.liveEditingElement) {
                this.invalidateStaticLayer();
            }
            if (this.interaction.selectedElements.includes(el)) {
                this.invalidateSelectionLayer();
            }
            this.render();

            if (el._needsRerender) {
                el._needsRerender = false;
                this.renderMarkdownToImage(el);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            this.disposeBitmapRef(img);
            el.isRendering = false;
            if (this.elements.includes(el) && el._needsRerender) {
                el._needsRerender = false;
                this.renderMarkdownToImage(el);
            }
        };
        img.src = url;
    }

    drawShapePath(t, x, y, w, h) {
        switch(t) {
            case 'rect': this.ctx.rect(x,y,w,h); break;
            case 'circle': this.ctx.ellipse(x+w/2, y+h/2, w/2, h/2, 0, 0, Math.PI*2); break;
            case 'triangle': this.ctx.moveTo(x+w/2,y); this.ctx.lineTo(x+w,y+h); this.ctx.lineTo(x,y+h); this.ctx.closePath(); break;
            case 'diamond': this.ctx.moveTo(x+w/2,y); this.ctx.lineTo(x+w,y+h/2); this.ctx.lineTo(x+w/2,y+h); this.ctx.lineTo(x,y+h/2); this.ctx.closePath(); break;
            case 'hexagon': const hx=w*0.25; this.ctx.moveTo(x+hx,y); this.ctx.lineTo(x+w-hx,y); this.ctx.lineTo(x+w,y+h/2); this.ctx.lineTo(x+w-hx,y+h); this.ctx.lineTo(x+hx,y+h); this.ctx.lineTo(x,y+h/2); this.ctx.closePath(); break;
            case 'star': const cx=x+w/2,cy=y+h/2,sp=5,oR=w/2,iR=w/4; let rot=Math.PI/2*3,st=Math.PI/sp; this.ctx.moveTo(cx,cy-oR); for(let i=0;i<sp;i++){ this.ctx.lineTo(cx+Math.cos(rot)*oR,cy+Math.sin(rot)*oR); rot+=st; this.ctx.lineTo(cx+Math.cos(rot)*iR,cy+Math.sin(rot)*iR); rot+=st; } this.ctx.closePath(); break;
        }
    }

    drawArrowhead(f, t, c, w) {
        const strokeVal = w || 3;
        const hL = (strokeVal * 4 + 6) * this.view.scale;
        const a = Math.atan2(t.y - f.y, t.x - f.x);
        const sT = this.worldToScreen(t.x, t.y);
        this.ctx.beginPath();
        this.ctx.moveTo(sT.x, sT.y);
        this.ctx.lineTo(sT.x - hL * Math.cos(a - Math.PI / 6), sT.y - hL * Math.sin(a - Math.PI / 6));
        this.ctx.lineTo(sT.x - hL * Math.cos(a + Math.PI / 6), sT.y - hL * Math.sin(a + Math.PI / 6));
        this.ctx.closePath();
        this.ctx.fillStyle = c;
        this.ctx.fill();
    }

    drawSelectionBox(sPos, sW, sH, el) {
        this.ctx.save();
        this.ctx.globalAlpha = 1;
        const isLocked = !!(el && el.locked);
        const accent = this.themeColors.selectionColor;
        const lockedColor = this.themeColors.lockedColor;
        this.ctx.lineWidth = 1;
        this.ctx.strokeStyle = isLocked ? lockedColor : accent;
        this.ctx.setLineDash(isLocked ? [2, 4] : [5, 5]);
        this.ctx.strokeRect(sPos.x, sPos.y, sW, sH);
        this.ctx.setLineDash([]);
        if (!isLocked) {
            this.getElementHandles(el).forEach(h => {
                const sh = this.worldToScreen(h.x, h.y);
                this.drawHandle(sh.x, sh.y, accent);
            });
        }
        this.ctx.restore();
    }

    getSelectionWorldBounds(elements = this.interaction.selectedElements, dragOffset = this.interaction.dragOffset) {
        if (!elements || elements.length === 0) return null;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const hasOffset = !!(dragOffset && (dragOffset.x !== 0 || dragOffset.y !== 0));

        for (let i = 0; i < elements.length; i++) {
            const el = elements[i];
            const b = this.getElementBounds(el);
            if (!b) continue;
            const dx = (hasOffset && !el.locked) ? dragOffset.x : 0;
            const dy = (hasOffset && !el.locked) ? dragOffset.y : 0;
            if (b.minX + dx < minX) minX = b.minX + dx;
            if (b.minY + dy < minY) minY = b.minY + dy;
            if (b.maxX + dx > maxX) maxX = b.maxX + dx;
            if (b.maxY + dy > maxY) maxY = b.maxY + dy;
        }

        if (minX === Infinity) return null;
        return { minX, minY, maxX, maxY };
    }

    drawGroupSelectionBox(elements = this.interaction.selectedElements) {
        const bounds = this.getSelectionWorldBounds(elements, this.interaction.dragOffset);
        if (!bounds) return;

        const sTL = this.worldToScreen(bounds.minX, bounds.minY);
        const sBR = this.worldToScreen(bounds.maxX, bounds.maxY);
        const sW = sBR.x - sTL.x;
        const sH = sBR.y - sTL.y;

        let allLocked = elements.length > 0;
        for (let i = 0; i < elements.length; i++) {
            if (!elements[i].locked) {
                allLocked = false;
                break;
            }
        }

        this.ctx.save();
        this.ctx.globalAlpha = 1;
        this.ctx.lineWidth = 1;
        this.ctx.strokeStyle = allLocked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
        this.ctx.setLineDash(allLocked ? [2, 4] : [5, 5]);
        this.ctx.strokeRect(sTL.x, sTL.y, sW, sH);
        this.ctx.restore();
    }

    setMeasurementUnit(unitKey) {
        const valid = FluxWhiteboard.MEASUREMENT_UNITS[unitKey] ? unitKey : 'px';
        this.config.measurementUnit = valid;
        this.render();
    }

    formatSelectionDimensions(worldW, worldH) {
        const unitKey = this.config.measurementUnit || 'px';
        const unit = FluxWhiteboard.MEASUREMENT_UNITS[unitKey] || FluxWhiteboard.MEASUREMENT_UNITS.px;
        const wVal = worldW / unit.pxPerUnit;
        const hVal = worldH / unit.pxPerUnit;
        const wStr = unit.decimals === 0 ? String(Math.round(wVal)) : wVal.toFixed(unit.decimals);
        const hStr = unit.decimals === 0 ? String(Math.round(hVal)) : hVal.toFixed(unit.decimals);
        return `${wStr} × ${hStr} ${unit.label}`;
    }

    drawSelectionDimensionBadge(rx, ry, rw, rh, label) {
        const dpr = window.devicePixelRatio || 1;
        const logicalW = (this.canvas.width / dpr) || this._lastWindowWidth || window.innerWidth;
        const logicalH = (this.canvas.height / dpr) || this._lastWindowHeight || window.innerHeight;

        this.ctx.save();
        this.ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
        const textMetrics = this.ctx.measureText(label);
        const padX = 10;
        const boxW = Math.ceil(textMetrics.width + padX * 2);
        const boxH = 24;
        const gap = 8;

        let bx = rx + rw / 2 - boxW / 2;
        let by = ry + rh + gap;

        if (by + boxH > logicalH - 86) {
            by = ry - boxH - gap;
        }

        bx = Math.max(8, Math.min(logicalW - boxW - 8, bx));
        by = Math.max(8, Math.min(logicalH - boxH - 8, by));

        this.ctx.fillStyle = this.themeColors.badgeBg;
        this.ctx.strokeStyle = this.themeColors.accent;
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        if (typeof this.ctx.roundRect === 'function') {
            this.ctx.roundRect(bx, by, boxW, boxH, 8);
        } else {
            this.ctx.rect(bx, by, boxW, boxH);
        }
        this.ctx.fill();
        this.ctx.stroke();

        this.ctx.fillStyle = this.themeColors.textPrimary || this.themeColors.autoColor;
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this.ctx.fillText(label, bx + boxW / 2, by + boxH / 2 + 0.5);
        this.ctx.restore();
    }

    drawSelectionMarquee() {
        if (!this.interaction.isSelecting || !this.interaction.selectionBox) return;
        const b = this.interaction.selectionBox; 
        if (this.interaction.pendingTapElement) {
            const screenDist = Math.hypot((b.currentX - b.startX) * this.view.scale, (b.currentY - b.startY) * this.view.scale);
            if (screenDist <= 8) return;
        }
        const p1 = this.worldToScreen(b.startX, b.startY);
        const p2 = this.worldToScreen(b.currentX, b.currentY);
        const rx = Math.min(p1.x, p2.x);
        const ry = Math.min(p1.y, p2.y);
        const rw = Math.abs(p2.x - p1.x);
        const rh = Math.abs(p2.y - p1.y);

        this.ctx.save(); 
        this.ctx.setLineDash([5, 5]); 
        this.ctx.strokeStyle = this.themeColors.accent;
        this.ctx.lineWidth = 1; 
        this.ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
        this.ctx.globalAlpha = 0.1; 
        this.ctx.fillStyle = this.ctx.strokeStyle; 
        this.ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y); 
        this.ctx.restore();

        if (rw > 4 || rh > 4) {
            const worldW = Math.abs(b.currentX - b.startX);
            const worldH = Math.abs(b.currentY - b.startY);
            const label = this.formatSelectionDimensions(worldW, worldH);
            this.drawSelectionDimensionBadge(rx, ry, rw, rh, label);
        }
    }

    drawHandle(x,y,c) { 
        this.ctx.beginPath(); 
        this.ctx.arc(x,y,this.config.handleRadius,0,Math.PI*2); 
        this.ctx.fillStyle = this.themeColors.surface; 
        this.ctx.fill(); 
        this.ctx.strokeStyle=c; 
        this.ctx.lineWidth=2; 
        this.ctx.stroke(); 
    }
    
    getPenWorldPath2D(el) {
        if (!el || !el.points || el.points.length < 2 || typeof Path2D === 'undefined') return null;
        if (el._path2d) return el._path2d;

        const pts = el.points;
        const len = pts.length;
        const path = new Path2D();
        path.moveTo(pts[0].x, pts[0].y);

        if (len === 2) {
            path.lineTo(pts[1].x, pts[1].y);
        } else {
            for (let i = 1; i < len - 1; i++) {
                const curr = pts[i];
                const next = pts[i + 1];
                path.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
            }
            const last = pts[len - 1];
            path.lineTo(last.x, last.y);
        }

        el._path2d = path;
        return path;
    }

    buildSmoothPenPath(points, step = 1) {
        if (!points || points.length === 0) return;
        const scale = this.view.scale;
        const ox = this.view.offsetX;
        const oy = this.view.offsetY;
        const len = points.length;

        this.ctx.moveTo(points[0].x * scale + ox, points[0].y * scale + oy);

        if (len === 2 || step > 1) {
            for (let i = step; i < len; i += step) {
                this.ctx.lineTo(points[i].x * scale + ox, points[i].y * scale + oy);
            }
            const last = points[len - 1];
            this.ctx.lineTo(last.x * scale + ox, last.y * scale + oy);
            return;
        }

        // Quadratic Bezier smoothing through midpoints for fluid, natural handwriting
        for (let i = 1; i < len - 1; i++) {
            const curr = points[i];
            const next = points[i + 1];
            const cx = curr.x * scale + ox;
            const cy = curr.y * scale + oy;
            const midX = (cx + (next.x * scale + ox)) * 0.5;
            const midY = (cy + (next.y * scale + oy)) * 0.5;
            this.ctx.quadraticCurveTo(cx, cy, midX, midY);
        }
        const last = points[len - 1];
        this.ctx.lineTo(last.x * scale + ox, last.y * scale + oy);
    }

    segmentsIntersect(a1, a2, b1, b2) {
        const ccw = (p1, p2, p3) => (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
        return (ccw(a1, b1, b2) !== ccw(a2, b1, b2)) && (ccw(a1, a2, b1) !== ccw(a1, a2, b2));
    }

    getDistSegmentToSegment(a1, a2, b1, b2) {
        if (a1.x === a2.x && a1.y === a2.y) {
            return this.getDistPointToSegment(a1, b1, b2);
        }
        if (b1.x === b2.x && b1.y === b2.y) {
            return this.getDistPointToSegment(b1, a1, a2);
        }
        if (this.segmentsIntersect(a1, a2, b1, b2)) return 0;
        return Math.min(
            this.getDistPointToSegment(a1, b1, b2),
            this.getDistPointToSegment(a2, b1, b2),
            this.getDistPointToSegment(b1, a1, a2),
            this.getDistPointToSegment(b2, a1, a2)
        );
    }

    erasePenStrokesAlongSegment(p1, p2) {
        const screenRadius = 12;
        const worldRadius = screenRadius / this.view.scale;
        const segMinX = Math.min(p1.x, p2.x) - worldRadius;
        const segMaxX = Math.max(p1.x, p2.x) + worldRadius;
        const segMinY = Math.min(p1.y, p2.y) - worldRadius;
        const segMaxY = Math.max(p1.y, p2.y) + worldRadius;

        const toRemove = [];
        for (let i = 0; i < this.elements.length; i++) {
            const el = this.elements[i];
            if (el.locked) continue;

            if (el.type === 'highlight') {
                const rx1 = el.x - worldRadius;
                const ry1 = el.y - worldRadius;
                const rx2 = el.x + (el.width || 0) + worldRadius;
                const ry2 = el.y + (el.height || 0) + worldRadius;

                if (Math.max(p1.x, p2.x) < rx1 || Math.min(p1.x, p2.x) > rx2 ||
                    Math.max(p1.y, p2.y) < ry1 || Math.min(p1.y, p2.y) > ry2) {
                    continue;
                }

                const p1In = p1.x >= rx1 && p1.x <= rx2 && p1.y >= ry1 && p1.y <= ry2;
                const p2In = p2.x >= rx1 && p2.x <= rx2 && p2.y >= ry1 && p2.y <= ry2;
                let hit = p1In || p2In;
                if (!hit) {
                    const tl = { x: rx1, y: ry1 };
                    const tr = { x: rx2, y: ry1 };
                    const br = { x: rx2, y: ry2 };
                    const bl = { x: rx1, y: ry2 };
                    hit = this.segmentsIntersect(p1, p2, tl, tr) ||
                          this.segmentsIntersect(p1, p2, tr, br) ||
                          this.segmentsIntersect(p1, p2, br, bl) ||
                          this.segmentsIntersect(p1, p2, bl, tl);
                }
                if (hit) {
                    toRemove.push(el);
                }
                continue;
            }

            if (el.type !== 'pen' || !el.points || el.points.length === 0) continue;

            const bounds = this.getElementBounds(el);
            if (bounds) {
                if (bounds.maxX < segMinX || bounds.minX > segMaxX || bounds.maxY < segMinY || bounds.minY > segMaxY) {
                    continue;
                }
            }

            const halfStroke = (el.strokeWidth || el.width || 3) / 2;
            const threshold = worldRadius + halfStroke;

            let hit = false;
            if (el.points.length === 1) {
                if (this.getDistPointToSegment(el.points[0], p1, p2) <= threshold) {
                    hit = true;
                }
            } else {
                for (let j = 0; j < el.points.length - 1; j++) {
                    if (this.getDistSegmentToSegment(p1, p2, el.points[j], el.points[j + 1]) <= threshold) {
                        hit = true;
                        break;
                    }
                }
            }

            if (hit) {
                toRemove.push(el);
            }
        }

        if (toRemove.length > 0) {
            const removeSet = new Set(toRemove);
            if (!this.interaction.pendingErasedItems) {
                this.interaction.pendingErasedItems = [];
            }
            for (let i = this.elements.length - 1; i >= 0; i--) {
                const el = this.elements[i];
                if (removeSet.has(el)) {
                    this.interaction.pendingErasedItems.push({ index: i, el: this.cloneCleanElement(el) });
                    this.removeElementFromBlocks(el);
                    this.elements.splice(i, 1);
                }
            }
            this.updateZIndices();
            this.interaction.selectedElements = this.interaction.selectedElements.filter(el => !removeSet.has(el));
            return true;
        }
        return false;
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

/**
 * @static FluxWhiteboard.KATEX_MACROS
 * @description Comprehensive package of macros extending KaTeX support for
 * calculus, linear algebra, physics, statistics, and international conventions.
 */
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