/**
 * @class FluxPdfViewer
 * @description Manages the PDF overlay interface seamlessly integrating Lens functionality.
 * Features:
 * - PDF Rendering using pdf.js (double-buffering for performance)
 * - PDF-Lib export delegated to FluxPdfExporter
 * - Search and annotation workflows attached via FluxPdfSearch and FluxPdfAnnotations mixins
 * - Infinite Canvas Zoom and Pan
 */
class FluxPdfViewer {
    constructor() {
        this.ui = new FluxPdfUI();
        this.dom = this.ui.dom;

        this.pdfDoc = null;
        this._activePage = null;
        this.loadingTask = null;
        this.elementId = null;
        this.assetId = null;
        this.fileName = typeof window.t === 'function' ? window.t('pdf.defaultFileName') : "Document.pdf";
        this.currentBlobUrl = null;
        this.offscreenCanvas = null;
        this._minimizedViewState = null;

        this.lastActiveEditor = null;
        this.lastCaretStart = 0;
        this.lastCaretEnd = 0;

        this.pageTextCache = new Map();
        this.pageSearchCache = new Map();
        this.textRenderTask = null;
        this.searchDebounceTimer = null;
        this.searchState = {
            query: '',
            matches: [],
            currentIndex: -1,
            searchToken: 0
        };

        this.state = {
            currentPage: 1,
            totalPages: 0,
            activeTool: 'pan',
            navMode: 'arrows',
            edgeZoneWidthPct: 15,
            toolbarPosition: localStorage.getItem('flux-pdf-toolbar-pos') === 'top' ? 'top' : 'bottom',
            splitMode: null, // null | 'left' | 'right' | 'top' | 'bottom'
            lastSplitMode: null,
            lastClosedSplitMode: null,
            coverTopbar: false,
            lastInteracted: 'pdf',

            zoom: 1,
            renderedZoom: 1,
            panX: 0,
            panY: 0,
            pageWidth: 0,
            pageHeight: 0,
            renderTask: null,
            lastRenderedDpr: window.devicePixelRatio || 1,

            annotations: [],
            undoStack: [],
            redoStack: [],

            isInteracting: false,
            isPinching: false,
            pointerDownPos: { x: 0, y: 0 },
            stageStartPos: { x: 0, y: 0 },
            drawStartNorm: null,
            activePointers: new Map(),

            prevPinchDist: 0,
            prevPinchMidX: 0,
            prevPinchMidY: 0,

            pendingCommentCoord: null,
            activeEditingCommentId: null,

            pendingTextCoord: null,
            activeEditingTextId: null,
            defaultTextFontSize: Math.min(96, Math.max(8, parseInt(localStorage.getItem('flux-pdf-text-size'), 10) || 16)),
            defaultTextColor: localStorage.getItem('flux-pdf-text-color') || '#111827',
            modalTextFontSize: 16,
            modalTextColor: '#111827',

            highlightColor: localStorage.getItem('flux-pdf-highlight-color') || 'yellow',
            highlightMode: (() => {
                const m = localStorage.getItem('flux-pdf-highlight-mode');
                return (m === 'line' || m === 'text') ? m : 'rect';
            })(),
            highlightLineHeight: Math.max(1, parseInt(localStorage.getItem('flux-pdf-highlight-line-height'), 10) || 16),
            textHighlightStartAnchor: null,
            textHighlightPreviewRects: [],

            selectedAnnotId: null,
            preGestureSelectedAnnotId: null,
            isResizing: false,
            isMovingSelected: false,
            transformPendingDeselect: false,
            highlightToolPendingDeselect: false,
            hasPushedHistoryForDrag: false,
            activeResizeHandle: null,
            resizeStartClient: { x: 0, y: 0 },
            resizeInitialBounds: null,

            lastTextTapTime: 0,
            lastTextTapId: null,

            activePenId: null,
            lastPenActivityTime: 0,
            isTouchHighlightTentative: false,
            touchHighlightStartTime: 0,
            pendingTouchPan: null
        };

        const savedNavDelay = parseInt(localStorage.getItem('flux-pdf-nav-delay'), 10);
        this.navHideDelaySec = Number.isFinite(savedNavDelay) ? Math.min(15, Math.max(0, savedNavDelay)) : 3;
        this.renderDebounceTimer = null;
        this._transformRafPending = false;
        this._transformRafId = null;
        this._annotRafPending = false;
        this._annotRafId = null;
        this._isTrackpadGesturing = false;
        this._gestureLastScale = 1;
        this._lastGestureEventTime = 0;
        this._lastMouseClientPos = null;
        this._lastPinchEndTime = 0;
        this._sizeInputHistory = { before: null, pushed: false };
        this._annotationsDirty = false;
        this._resizeObserver = null;
        this._lastFittedContainerW = 0;
        this._lastFittedContainerH = 0;
        this._lastFittedPage = 0;
        this._pendingRestoreView = null;
        this._restoreViewGuardTimer = null;
        this.init();
    }

    init() {
        if (this.dom.btnClose) this.dom.btnClose.addEventListener('click', () => this.close());
        if (this.dom.btnMinimize) this.dom.btnMinimize.addEventListener('click', () => this.minimize());
        if (this.dom.pill) this.dom.pill.addEventListener('click', () => this.restore());
        if (this.dom.title) {
            this.dom.title.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openPdfOptionsModal();
            });
        }
        if (this.dom.btnCloseOptions) {
            this.dom.btnCloseOptions.addEventListener('click', () => this.closePdfOptionsModal());
        }
        if (this.dom.optionsModal) {
            this.dom.optionsModal.addEventListener('click', (e) => {
                if (e.target === this.dom.optionsModal) this.closePdfOptionsModal();
            });
        }
        if (this.dom.btnExport) this.dom.btnExport.addEventListener('click', () => {
            this.closePdfOptionsModal();
            this.exportAnnotatedPDF();
        });
        if (this.dom.btnAdjustEdgeZone) {
            this.dom.btnAdjustEdgeZone.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closePdfOptionsModal();
                this.openEdgeWidthControl();
            });
        }
        if (this.dom.edgeWidthControl) {
            this.dom.edgeWidthControl.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.edgeWidthControl.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.btnEdgeWidthMinus) {
            this.dom.btnEdgeWidthMinus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeEdgeZoneWidth(-1);
            });
        }
        if (this.dom.btnEdgeWidthPlus) {
            this.dom.btnEdgeWidthPlus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeEdgeZoneWidth(1);
            });
        }
        if (this.dom.btnEdgeWidthDone) {
            this.dom.btnEdgeWidthDone.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closeEdgeWidthControl();
            });
        }
        if (this.dom.edgeWidthInput) {
            const inputEl = this.dom.edgeWidthInput;
            inputEl.addEventListener('focus', () => {
                try { inputEl.select(); } catch (_) {}
            });
            inputEl.addEventListener('input', () => {
                const raw = inputEl.value.trim();
                if (!raw) return;
                const parsed = parseInt(raw, 10);
                if (!Number.isFinite(parsed)) return;
                const clamped = Math.min(45, Math.max(5, parsed));
                this.applyEdgeZoneWidthPct(clamped);
            });
            const commitEdgeInput = () => {
                const raw = inputEl.value.trim();
                const parsed = parseInt(raw, 10);
                const fallback = Number.isFinite(this.state.edgeZoneWidthPct) ? this.state.edgeZoneWidthPct : 15;
                const clamped = Number.isFinite(parsed) ? Math.min(45, Math.max(5, parsed)) : fallback;
                this.applyEdgeZoneWidthPct(clamped);
                inputEl.value = clamped;
            };
            inputEl.addEventListener('change', commitEdgeInput);
            inputEl.addEventListener('blur', commitEdgeInput);
            inputEl.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    commitEdgeInput();
                    inputEl.blur();
                }
            });
        }

        if (this.dom.btnSearch) {
            this.dom.btnSearch.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleSearch();
            });
            this.dom.btnSearch.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnSearch.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.searchBar) {
            ['pointerdown', 'mousedown', 'touchstart', 'touchend'].forEach(evt => {
                this.dom.searchBar.addEventListener(evt, (e) => e.stopPropagation());
            });
        }
        if (this.dom.searchInput) {
            this.dom.searchInput.addEventListener('input', () => {
                clearTimeout(this.searchDebounceTimer);
                const q = this.dom.searchInput.value;
                this.searchDebounceTimer = setTimeout(() => {
                    this.performSearch(q);
                }, 160);
            });
            this.dom.searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    clearTimeout(this.searchDebounceTimer);
                    const q = this.dom.searchInput.value;
                    if (q !== this.searchState.query) {
                        this.performSearch(q);
                    } else if (e.shiftKey) {
                        this.prevSearchMatch();
                    } else {
                        this.nextSearchMatch();
                    }
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    this.closeSearch();
                }
            });
        }
        if (this.dom.btnSearchPrev) {
            this.dom.btnSearchPrev.addEventListener('click', (e) => {
                e.stopPropagation();
                this.prevSearchMatch();
            });
        }
        if (this.dom.btnSearchNext) {
            this.dom.btnSearchNext.addEventListener('click', (e) => {
                e.stopPropagation();
                this.nextSearchMatch();
            });
        }
        if (this.dom.btnSearchClose) {
            this.dom.btnSearchClose.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closeSearch();
            });
        }
        if (this.dom.btnZoomMenu) {
            this.dom.btnZoomMenu.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleZoomPopover();
            });
            this.dom.btnZoomMenu.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnZoomMenu.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.zoomPopover) {
            ['pointerdown', 'mousedown', 'click', 'touchstart', 'touchend'].forEach(evt => {
                this.dom.zoomPopover.addEventListener(evt, (e) => e.stopPropagation());
            });
        }
        if (this.dom.btnZoomIn) {
            this.dom.btnZoomIn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.zoomByStep(1.2);
            });
        }
        if (this.dom.btnZoomOut) {
            this.dom.btnZoomOut.addEventListener('click', (e) => {
                e.stopPropagation();
                this.zoomByStep(1 / 1.2);
            });
        }
        if (this.dom.btnFitWidth) {
            this.dom.btnFitWidth.addEventListener('click', () => this.fitWidth());
            this.dom.btnFitWidth.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnFitWidth.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.btnFitHeight) {
            this.dom.btnFitHeight.addEventListener('click', () => this.fitHeight());
            this.dom.btnFitHeight.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnFitHeight.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.btnCoverTopbar) {
            this.dom.btnCoverTopbar.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleCoverTopbar();
                this.closePdfOptionsModal();
            });
        }
        if (this.dom.btnSplit) this.dom.btnSplit.addEventListener('click', () => this.toggleSplit());

        window.addEventListener('pointerdown', (e) => {
            if (this.isZoomPopoverOpen()) {
                if (!e.target.closest('#pdf-zoom-popover, #btn-zoom-menu-pdf')) {
                    this.closeZoomPopover();
                }
            }
        });
        if (this.dom.btnFullscreen) {
            this.dom.btnFullscreen.addEventListener('click', () => this.setSplitMode(null));
            this.dom.btnFullscreen.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnFullscreen.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.btnPrev) this.dom.btnPrev.addEventListener('click', () => this.onPrevPage());
        if (this.dom.btnNext) this.dom.btnNext.addEventListener('click', () => this.onNextPage());

        if (this.dom.indicator) this.dom.indicator.addEventListener('click', () => this.openGotoModal());
        if (this.dom.gotoClose) this.dom.gotoClose.addEventListener('click', () => this.dom.gotoModal.classList.add('hidden'));
        if (this.dom.gotoConfirm) this.dom.gotoConfirm.addEventListener('click', () => this.handleGotoPage());

        if (this.dom.commentClose) this.dom.commentClose.addEventListener('click', () => this.closeCommentModal());
        if (this.dom.commentSave) this.dom.commentSave.addEventListener('click', () => this.saveCommentModal());

        if (this.dom.btnCommentSizeMinus) {
            this.dom.btnCommentSizeMinus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeCommentSize(-2);
            });
        }
        if (this.dom.btnCommentSizePlus) {
            this.dom.btnCommentSizePlus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeCommentSize(2);
            });
        }
        if (this.dom.commentSizeControl) {
            this.dom.commentSizeControl.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.commentSizeControl.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.commentSizeInput) {
            this.bindDirectSizeInput(
                this.dom.commentSizeInput,
                () => this.getCommentBaseSize(this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage)),
                (val, pushHist) => this.applyCommentSizePx(val, pushHist),
                () => Math.max(84, Math.round(this.state.pageWidth || 600))
            );
        }
        if (this.dom.highlightSizeControl) {
            this.dom.highlightSizeControl.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.highlightSizeControl.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.btnHlWidthMinus) {
            this.dom.btnHlWidthMinus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeSelectedHighlightSize('width', -4);
            });
        }
        if (this.dom.btnHlWidthPlus) {
            this.dom.btnHlWidthPlus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeSelectedHighlightSize('width', 4);
            });
        }
        if (this.dom.btnHlSelHeightMinus) {
            this.dom.btnHlSelHeightMinus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeSelectedHighlightSize('height', -2);
            });
        }
        if (this.dom.btnHlSelHeightPlus) {
            this.dom.btnHlSelHeightPlus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeSelectedHighlightSize('height', 2);
            });
        }
        if (this.dom.hlWidthInput) {
            this.bindDirectSizeInput(
                this.dom.hlWidthInput,
                () => this.getSelectedHighlightPixelSize('width'),
                (val, pushHist) => this.applySelectedHighlightSizePx('width', val, pushHist),
                () => Math.max(100, Math.round(this.state.pageWidth || 600))
            );
        }
        if (this.dom.hlSelHeightInput) {
            this.bindDirectSizeInput(
                this.dom.hlSelHeightInput,
                () => this.getSelectedHighlightPixelSize('height'),
                (val, pushHist) => this.applySelectedHighlightSizePx('height', val, pushHist),
                () => Math.max(120, Math.round(this.state.pageHeight || 800))
            );
        }

        this.dom.toolBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const tool = btn.getAttribute('data-pdf-tool');
                if (this.state.activeTool === tool) {
                    this.selectTool(null);
                } else {
                    this.selectTool(tool);
                }
            });
        });

        const pdfToolbar = this.dom.container ? this.dom.container.querySelector('.pdf-toolbar') : null;
        if (pdfToolbar) {
            pdfToolbar.addEventListener('pointerdown', (e) => e.stopPropagation());
            pdfToolbar.addEventListener('mousedown', (e) => e.stopPropagation());
        }

        if (this.dom.headerScroll) {
            this.dom.headerScroll.addEventListener('wheel', (e) => {
                if (this.dom.headerScroll.scrollWidth > this.dom.headerScroll.clientWidth) {
                    e.preventDefault();
                    this.dom.headerScroll.scrollLeft += (e.deltaX || e.deltaY);
                }
            }, { passive: false });
        }
        if (this.dom.btnPrev) {
            this.dom.btnPrev.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnPrev.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.btnNext) {
            this.dom.btnNext.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnNext.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.btnSplit) {
            this.dom.btnSplit.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnSplit.addEventListener('mousedown', (e) => e.stopPropagation());
        }

        if (this.dom.overlay) {
            this.dom.overlay.addEventListener('pointerdown', (e) => {
                this.focusViewer(e);
            }, { capture: true });
            this.dom.overlay.addEventListener('pointerup', (e) => {
                // Defer arrow reveal past synthetic click dispatch so WebKit doesn't suppress button clicks
                if (!e.target.closest('.pdf-toolbar, .pdf-header, .pdf-search-bar, .pdf-zoom-popover, .modal-overlay, .pdf-comment-size-control, .pdf-highlight-color-control, .pdf-highlight-height-control, .pdf-highlight-size-control, .pdf-text-style-control')) {
                    setTimeout(() => {
                        if (this.dom.overlay && !this.dom.overlay.classList.contains('hidden')) {
                            this.showNavArrows();
                        }
                    }, 60);
                }
            }, { capture: true, passive: true });
            this.dom.overlay.addEventListener('pointermove', (e) => {
                if (e.pointerType === 'mouse') {
                    this.showNavArrows();
                }
            }, { passive: true });
            this.dom.overlay.addEventListener('wheel', () => {
                this.showNavArrows();
            }, { passive: true });
        }

        this.setupPointerEvents();
        this.setupResizeBoxEvents();
        this.setupHighlightColorEvents();
        this.setupHighlightModeEvents();
        this.setupTextEvents();
        this.setToolbarPosition(this.state.toolbarPosition);
        if (window.flux && window.flux.state) {
            if (window.flux.state.pdfNavMode) {
                this.state.navMode = window.flux.state.pdfNavMode;
            }
            if (Number.isFinite(window.flux.state.pdfEdgeZoneWidth)) {
                this.state.edgeZoneWidthPct = window.flux.state.pdfEdgeZoneWidth;
            }
        }
        this.setNavMode(this.state.navMode);
        this.setEdgeZoneWidth(this.state.edgeZoneWidthPct);
        this.updateSplitIcon();
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }

        if (this.dom.gotoModal) {
            this.dom.gotoModal.addEventListener('click', (e) => {
                if (e.target === this.dom.gotoModal) this.dom.gotoModal.classList.add('hidden');
            });
        }
        if (this.dom.gotoInput) {
            this.dom.gotoInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') this.handleGotoPage();
            });
        }
        if (this.dom.commentModal) {
            this.dom.commentModal.addEventListener('click', (e) => {
                if (e.target === this.dom.commentModal) this.closeCommentModal();
            });
        }

        this._lastPdfViewportWidth = window.innerWidth;
        const syncPdfOrientationLayout = () => {
            // Guard against background App Switcher transitions where iOS reports distorted card sizes
            if (document.hidden || document.visibilityState === 'hidden') return;

            if (this.dom.overlay && !this.dom.overlay.classList.contains('hidden') && this.pdfDoc) {
                const w = window.innerWidth;
                const h = window.innerHeight;
                if (w === 0 || h === 0) return;

                const skipKeyboardFlip = this.shouldSkipAutoFitForKeyboard();

                const isLandscape = w >= h;
                if (this.state.splitMode && !skipKeyboardFlip) {
                    if (isLandscape && (this.state.splitMode === 'top' || this.state.splitMode === 'bottom')) {
                        this._lastPdfViewportWidth = w;
                        this.setSplitMode(this.state.splitMode === 'top' ? 'left' : 'right');
                        return;
                    } else if (!isLandscape && (this.state.splitMode === 'left' || this.state.splitMode === 'right')) {
                        this._lastPdfViewportWidth = w;
                        this.setSplitMode(this.state.splitMode === 'left' ? 'top' : 'bottom');
                        return;
                    }
                }
                this._lastPdfViewportWidth = w;
                const cW = this.dom.container ? this.dom.container.clientWidth : 0;
                const cH = this.dom.container ? this.dom.container.clientHeight : 0;
                const sizeChanged = cW >= 1 && cH >= 1 && (
                    Math.abs(cW - this._lastFittedContainerW) > 1 ||
                    Math.abs(cH - this._lastFittedContainerH) > 1
                );
                const pageChanged = this._lastFittedPage !== this.state.currentPage;
                const dpr = window.devicePixelRatio || 1;
                const canvasEmpty = !this.dom.canvas || this.dom.canvas.width === 0 || this.dom.canvas.height === 0;
                const needsRender = sizeChanged || pageChanged || canvasEmpty ||
                    this.state.lastRenderedDpr !== dpr ||
                    Math.abs(this.state.zoom - (this.state.renderedZoom || this.state.zoom || 1)) > 0.005;
                if (!skipKeyboardFlip && (sizeChanged || pageChanged)) {
                    if (this._pendingRestoreView && !pageChanged) {
                        this.applyNormalizedViewState(this._pendingRestoreView);
                        this._lastFittedContainerW = cW;
                        this._lastFittedContainerH = cH;
                        this._lastFittedPage = this.state.currentPage;
                        this.updateZoomIndicator();
                        this.requestTransformUpdate();
                        this.updateResizeBox();
                        this.scheduleReRender(160);
                    } else {
                        this.fitToViewport(false, true);
                    }
                } else if (needsRender) {
                    this.clampPan();
                    this.updateTransform();
                    this.updateResizeBox();
                    this.scheduleReRender(180);
                } else {
                    this.clampPan();
                    this.updateTransform();
                    this.updateResizeBox();
                }
                this.updateSplitIcon();
                if (this.isZoomPopoverOpen()) this.positionZoomPopover();
            } else {
                this.updateSplitIcon();
            }
        };

        if (typeof ResizeObserver === 'function' && this.dom.container) {
            this._resizeObserver = new ResizeObserver(() => {
                if (document.hidden || document.visibilityState === 'hidden') return;
                if (!this.pdfDoc || !this.isOpen()) return;
                if (this.state.isPinching || this.state.activePointers.size >= 2) return;
                if (this.shouldSkipAutoFitForKeyboard()) return;
                const cW = this.dom.container.clientWidth;
                const cH = this.dom.container.clientHeight;
                if (cW < 1 || cH < 1) return;
                if (
                    Math.abs(cW - this._lastFittedContainerW) > 1 ||
                    Math.abs(cH - this._lastFittedContainerH) > 1 ||
                    this._lastFittedPage !== this.state.currentPage
                ) {
                    if (this._pendingRestoreView && this._lastFittedPage === this.state.currentPage) {
                        this.applyNormalizedViewState(this._pendingRestoreView);
                        this._lastFittedContainerW = cW;
                        this._lastFittedContainerH = cH;
                        this._lastFittedPage = this.state.currentPage;
                        this.updateZoomIndicator();
                        this.requestTransformUpdate();
                        this.updateResizeBox();
                        this.scheduleReRender(160);
                    } else {
                        this.fitToViewport(false, true);
                    }
                    this.updateSplitIcon();
                    if (this.isZoomPopoverOpen()) this.positionZoomPopover();
                }
            });
            this._resizeObserver.observe(this.dom.container);
        }

        this._delayedSyncTimers = [];
        const clearDelayedSync = () => {
            if (!this._delayedSyncTimers.length) return;
            for (let i = 0; i < this._delayedSyncTimers.length; i++) {
                clearTimeout(this._delayedSyncTimers[i]);
            }
            this._delayedSyncTimers = [];
        };

        const delayedSync = () => {
            if (document.hidden || document.visibilityState === 'hidden') return;
            clearDelayedSync();
            syncPdfOrientationLayout();
            this._delayedSyncTimers.push(
                setTimeout(syncPdfOrientationLayout, 100),
                setTimeout(syncPdfOrientationLayout, 300),
                setTimeout(() => {
                    this._delayedSyncTimers = [];
                    syncPdfOrientationLayout();
                }, 500)
            );
        };

        window.addEventListener('resize', () => {
            if (document.hidden || document.visibilityState === 'hidden') return;
            syncPdfOrientationLayout();
        });

        window.addEventListener('orientationchange', delayedSync);

        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', () => {
                if (document.hidden || document.visibilityState === 'hidden') return;
                syncPdfOrientationLayout();
            });
        }

        // Re-synchronize when returning to Flux from another app or unlocking
        document.addEventListener('visibilitychange', () => {
            if (document.hidden || document.visibilityState === 'hidden') {
                clearDelayedSync();
            } else {
                delayedSync();
            }
        });
        window.addEventListener('pageshow', delayedSync);
        window.addEventListener('focus', delayedSync);

        if (window.fluxI18n && typeof window.fluxI18n.onChange === 'function') {
            this._unsubscribeI18n = window.fluxI18n.onChange(() => {
                this.handleLanguageChange();
            });
        }
    }

    handleLanguageChange() {
        this.updateSplitIcon();
        this.ui.updateSplitButtonTitle(this.state.splitMode);
        if (this.isOpen() || this.isOptionsModalOpen()) {
            this.ui.setCoverTopbarUI(this.state.coverTopbar);
        }
        if (this.isGotoModalOpen() && this.pdfDoc && this.dom.gotoRangeText) {
            const totalPages = this.pdfDoc.numPages;
            this.dom.gotoRangeText.textContent = typeof window.t === 'function'
                ? window.t('pdf.goto.range', { max: totalPages })
                : `Enter a number between 1 and ${totalPages}`;
        }
    }

    saveAnnotations() {
        if (!this.elementId || !window.flux) return;
        const newAnnotations = JSON.parse(JSON.stringify(this.state.annotations));
        if (window.flux.project && window.flux.project.boards) {
            window.flux.project.boards.forEach(board => {
                const targetElement = board.elements.find(el => el.id === this.elementId);
                if (targetElement) targetElement.annotations = newAnnotations;
            });
        }
        if (window.flux.whiteboard) {
            const liveElement = window.flux.whiteboard.elements.find(el => el.id === this.elementId);
            if (liveElement) liveElement.annotations = newAnnotations;
        }
        if (this._annotationsDirty) {
            this._annotationsDirty = false;
            if (window.flux.markContentModified) {
                window.flux.markContentModified();
            } else if (window.flux.scheduleAutoSave) {
                window.flux.scheduleAutoSave();
            }
        } else if (window.flux && window.flux.scheduleAutoSave) {
            window.flux.scheduleAutoSave();
        }
    }

    isOpen() {
        return this.ui.isOpen();
    }

    isMinimized() {
        return this.ui.isMinimized();
    }

    isCommentModalOpen() {
        return this.ui.isCommentModalOpen();
    }

    isGotoModalOpen() {
        return this.ui.isGotoModalOpen();
    }

    isOptionsModalOpen() {
        return this.ui.isOptionsModalOpen();
    }

    isAnyModalOpen() {
        return this.ui.isAnyModalOpen();
    }

    selectTool(tool) {
        this.clearAllTouchState();
        if (tool === 'highlighter') tool = 'highlight';
        if (tool === 'move' || tool === 'resize') tool = 'transform';
        this.state.activeTool = tool;
        this.ui.selectToolUI(tool);

        if (tool !== 'select' && window.getSelection) {
            const sel = window.getSelection();
            if (sel && sel.removeAllRanges) sel.removeAllRanges();
        }

        if (tool !== 'transform') {
            this.selectAnnotationForResize(null);
        } else {
            this.updateResizeBox();
        }
        this.updateCommentSizeControl();
        this.updateTextStyleControl();
        this.syncHighlightColorVisibility();
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    captureEditorFocus() {
        const active = document.activeElement;
        if (active && (active.id === 'rich-editor' || (typeof active.closest === 'function' && active.closest('#text-editor-overlay')))) {
            this.lastActiveEditor = active;
        } else {
            this.lastActiveEditor = null;
        }
    }

    async dataUrlToArrayBuffer(data) {
        if (!data) return new ArrayBuffer(0);
        if (data instanceof ArrayBuffer) return data;
        if (data.buffer instanceof ArrayBuffer) return data.buffer;

        if (typeof data === 'string') {
            try {
                const res = await fetch(data);
                return await res.arrayBuffer();
            } catch (err) {
                console.warn("Fetch failed, falling back to manual base64 decode:", err);
                if (data.startsWith('data:')) {
                    const base64Index = data.indexOf('base64,');
                    if (base64Index !== -1) {
                        const base64 = data.substring(base64Index + 7);
                        const binaryStr = atob(base64.replace(/\s/g, ''));
                        const len = binaryStr.length;
                        const bytes = new Uint8Array(len);
                        for (let i = 0; i < len; i++) {
                            bytes[i] = binaryStr.charCodeAt(i);
                        }
                        return bytes.buffer;
                    }
                }
            }
        }
        return new ArrayBuffer(0);
    }

    _captureNormalizedViewMetrics() {
        if (!this.state.pageWidth || !this.state.pageHeight || !this.dom.container) return null;
        const { width: availW, height: availH, topOffset } = this.getAvailableViewportSize();
        if (availW < 1 || availH < 1) return null;
        const curZoom = this.state.zoom || 1;
        const pW = this.state.pageWidth;
        const pH = this.state.pageHeight;
        const fitZoom = this.getFitZoom(true);
        const centerX = (availW / 2 - this.state.panX) / (pW * curZoom);
        const centerY = ((topOffset + availH / 2) - this.state.panY) / (pH * curZoom);
        const visibleWidthNorm = availW / (pW * curZoom);
        const visibleHeightNorm = availH / (pH * curZoom);
        return {
            zoom: curZoom,
            fitZoom,
            relativeZoom: fitZoom > 0 ? curZoom / fitZoom : 1,
            centerX,
            centerY,
            visibleWidthNorm,
            visibleHeightNorm,
            availW: Math.round(availW),
            availH: Math.round(availH)
        };
    }

    _clearRestoreViewGuard() {
        this._pendingRestoreView = null;
        if (this._restoreViewGuardTimer) {
            clearTimeout(this._restoreViewGuardTimer);
            this._restoreViewGuardTimer = null;
        }
    }

    applyNormalizedViewState(restoreState) {
        if (!restoreState || !this.state.pageWidth || !this.state.pageHeight || !this.dom.container) return false;
        const { width: availW, height: availH, topOffset } = this.getAvailableViewportSize();
        if (availW < 1 || availH < 1) return false;

        const pW = this.state.pageWidth;
        const pH = this.state.pageHeight;
        const fitZoom = this.getFitZoom(true);
        const minZ = this.getMinZoom();

        const hasNormalizedCenter = (typeof restoreState.centerX === 'number' && Number.isFinite(restoreState.centerX)) &&
            (typeof restoreState.centerY === 'number' && Number.isFinite(restoreState.centerY));
        const hasSavedAvail = (typeof restoreState.availW === 'number' && restoreState.availW > 0) &&
            (typeof restoreState.availH === 'number' && restoreState.availH > 0);
        const sameViewport = hasSavedAvail &&
            Math.abs(availW - restoreState.availW) < 4 &&
            Math.abs(availH - restoreState.availH) < 4;

        let targetZoom;
        if (sameViewport && typeof restoreState.zoom === 'number' && Number.isFinite(restoreState.zoom) && restoreState.zoom > 0) {
            targetZoom = restoreState.zoom;
        } else if (
            typeof restoreState.visibleWidthNorm === 'number' && restoreState.visibleWidthNorm > 0 &&
            typeof restoreState.visibleHeightNorm === 'number' && restoreState.visibleHeightNorm > 0
        ) {
            if (restoreState.visibleWidthNorm >= 1 && restoreState.visibleHeightNorm >= 1) {
                const relZoom = (typeof restoreState.fitZoom === 'number' && restoreState.fitZoom > 0 && typeof restoreState.zoom === 'number')
                    ? (restoreState.zoom / restoreState.fitZoom)
                    : (typeof restoreState.relativeZoom === 'number' ? restoreState.relativeZoom : 1);
                targetZoom = fitZoom * relZoom;
            } else {
                const seenW = Math.min(1, restoreState.visibleWidthNorm);
                const seenH = Math.min(1, restoreState.visibleHeightNorm);
                const zoomByW = availW / (pW * seenW);
                const zoomByH = availH / (pH * seenH);
                targetZoom = Math.min(zoomByW, zoomByH);
            }
        } else if (typeof restoreState.relativeZoom === 'number' && Number.isFinite(restoreState.relativeZoom) && restoreState.relativeZoom > 0) {
            targetZoom = fitZoom * restoreState.relativeZoom;
        } else if (typeof restoreState.zoom === 'number' && Number.isFinite(restoreState.zoom) && restoreState.zoom > 0) {
            targetZoom = restoreState.zoom;
        } else {
            targetZoom = fitZoom;
        }

        this.state.zoom = Math.max(minZ, Math.min(12, targetZoom));

        if (sameViewport && typeof restoreState.panX === 'number' && typeof restoreState.panY === 'number') {
            this.state.panX = restoreState.panX;
            this.state.panY = restoreState.panY;
        } else if (hasNormalizedCenter) {
            this.state.panX = (availW / 2) - restoreState.centerX * (pW * this.state.zoom);
            this.state.panY = topOffset + (availH / 2) - restoreState.centerY * (pH * this.state.zoom);
        } else {
            this.state.panX = (availW - pW * this.state.zoom) / 2;
            this.state.panY = topOffset + (availH - pH * this.state.zoom) / 2;
        }

        this.clampPan();
        return true;
    }

    getRuntimeState() {
        const isOverlayOpen = this.dom.overlay && !this.dom.overlay.classList.contains('hidden');
        const isMinimized = this.dom.pill && !this.dom.pill.classList.contains('hidden');
        const status = isOverlayOpen ? 'open' : (isMinimized ? 'minimized' : 'closed');
        if (status === 'closed' || !this.elementId) {
            return { status: 'closed' };
        }
        const isCommentOpen = !!(this.dom.commentModal && !this.dom.commentModal.classList.contains('hidden'));
        const isTextOpen = !!(this.dom.textModal && !this.dom.textModal.classList.contains('hidden'));
        const metrics = status === 'minimized' && this._minimizedViewState
            ? this._minimizedViewState
            : (this._captureNormalizedViewMetrics() || {});
        return {
            status,
            elementId: this.elementId,
            currentPage: this.state.currentPage || 1,
            zoom: this.state.zoom || 1,
            panX: this.state.panX || 0,
            panY: this.state.panY || 0,
            fitZoom: metrics.fitZoom,
            relativeZoom: metrics.relativeZoom,
            centerX: metrics.centerX,
            centerY: metrics.centerY,
            visibleWidthNorm: metrics.visibleWidthNorm,
            visibleHeightNorm: metrics.visibleHeightNorm,
            availW: metrics.availW,
            availH: metrics.availH,
            splitMode: this.state.splitMode || null,
            lastSplitMode: this.state.lastSplitMode || null,
            coverTopbar: !!this.state.coverTopbar,
            lastInteracted: this.state.lastInteracted || 'pdf',
            activeTool: this.state.activeTool || null,
            selectedAnnotId: this.state.selectedAnnotId || null,
            highlightColor: this.state.highlightColor || 'yellow',
            highlightMode: this.state.highlightMode || 'rect',
            highlightLineHeight: this.state.highlightLineHeight || 16,
            commentModalOpen: isCommentOpen,
            activeEditingCommentId: this.state.activeEditingCommentId || null,
            pendingCommentCoord: this.state.pendingCommentCoord || null,
            commentDraftText: isCommentOpen && this.dom.commentTextarea ? this.dom.commentTextarea.value : '',
            textModalOpen: isTextOpen,
            activeEditingTextId: this.state.activeEditingTextId || null,
            pendingTextCoord: this.state.pendingTextCoord || null,
            textDraftText: isTextOpen && this.dom.textTextarea ? this.dom.textTextarea.value : '',
            modalTextFontSize: this.state.modalTextFontSize || this.state.defaultTextFontSize || 16,
            modalTextColor: this.state.modalTextColor || this.state.defaultTextColor || '#111827'
        };
    }

    async open(element, restoreState = null) {
        if (!element || (!element.src && !element.assetId)) {
            alert(typeof window.t === 'function' ? window.t('pdf.error.noData') : "This PDF element contains no file data.");
            return;
        }

        // Release any previously open PDF document before opening a new one
        if (this.state.renderTask) {
            try { this.state.renderTask.cancel(); } catch (_) { }
            this.state.renderTask = null;
        }
        if (this.loadingTask) {
            try { this.loadingTask.destroy(); } catch (_) { }
            this.loadingTask = null;
        }
        if (this.pdfDoc) {
            const prevDoc = this.pdfDoc;
            this.pdfDoc = null;
            try { await prevDoc.destroy(); } catch (_) { }
        }

        this.captureEditorFocus();
        if (document.activeElement) document.activeElement.blur();
        if (this.dom.overlay.parentElement !== document.body) {
            document.body.appendChild(this.dom.overlay);
        }

        this.elementId = element.id;
        this.assetId = element.assetId || null;
        this.fileName = element.name || (typeof window.t === 'function' ? window.t('pdf.defaultFileName') : "Document.pdf");
        this.state.annotations = element.annotations ? JSON.parse(JSON.stringify(element.annotations)) : [];
        this.state.undoStack = [];
        this.state.redoStack = [];
        this._annotationsDirty = false;
        this.pageTextCache.clear();
        this.pageSearchCache.clear();
        this.closeSearch();

        this.ui.showOpenState(this.fileName, !restoreState);

        this.ui.hideEdgeHints();
        this.syncHistoryUI();
        this.showNavArrows();
        const initialTool = restoreState && ('activeTool' in restoreState) ? restoreState.activeTool : 'pan';
        this.selectTool(initialTool);
        if (restoreState && restoreState.highlightColor) {
            this.state.highlightColor = restoreState.highlightColor;
            this.updateHighlightColorUI();
        }
        if (restoreState && restoreState.highlightMode) {
            const hm = restoreState.highlightMode;
            this.state.highlightMode = (hm === 'line' || hm === 'text') ? hm : 'rect';
            this.updateHighlightModeUI();
        }
        if (restoreState && restoreState.highlightLineHeight) {
            this.state.highlightLineHeight = Math.max(1, parseInt(restoreState.highlightLineHeight, 10) || 16);
            this.updateHighlightHeightUI();
        }
        this.clearAllTouchState();
        this.updateSplitIcon();

        if (restoreState && restoreState.status === 'open' && restoreState.splitMode) {
            this.setSplitMode(restoreState.splitMode, true);
        } else if (!restoreState) {
            const isMdSplitOpen = window.flux &&
                window.flux.isEditorSplit && window.flux.isEditorSplit() &&
                window.flux.dom.editorOverlay && !window.flux.dom.editorOverlay.classList.contains('hidden');
            if (isMdSplitOpen) {
                const oppositeMode = this.getOppositeSplitMode(window.flux.state.editorSplitMode);
                if (oppositeMode) {
                    this.setSplitMode(oppositeMode, true);
                }
            } else if (this.state.lastSplitMode || this.state.lastClosedSplitMode) {
                let targetSplitMode = this.state.lastSplitMode || this.state.lastClosedSplitMode;
                this.state.lastSplitMode = null;
                const isLandscape = window.innerWidth >= window.innerHeight;
                if (isLandscape && (targetSplitMode === 'top' || targetSplitMode === 'bottom')) {
                    targetSplitMode = targetSplitMode === 'top' ? 'left' : 'right';
                } else if (!isLandscape && (targetSplitMode === 'left' || targetSplitMode === 'right')) {
                    targetSplitMode = targetSplitMode === 'left' ? 'top' : 'bottom';
                }
                this.setSplitMode(targetSplitMode, true);
            }
        }
        this.setCoverTopbar(!!(restoreState && restoreState.coverTopbar), true);

        try {
            if (typeof pdfjsLib === 'undefined') {
                throw new Error(typeof window.t === 'function' ? window.t('pdf.error.pdfjsMissing') : "PDF.js library not loaded");
            }

            let docParams = null;
            let blobAssetFallback = null;

            // Load directly from binary IndexedDB if assetId exists
            if (element.assetId) {
                const db = window.FluxDB || (typeof FluxDB !== 'undefined' ? FluxDB : null);
                if (db) {
                    const asset = await db.getAsset(element.assetId);
                    if (asset) {
                        if (asset instanceof Blob) {
                            blobAssetFallback = asset;
                            if (this.currentBlobUrl) {
                                URL.revokeObjectURL(this.currentBlobUrl);
                            }
                            this.currentBlobUrl = URL.createObjectURL(asset);
                            docParams = {
                                url: this.currentBlobUrl,
                                disableAutoFetch: true,
                                disableStream: false
                            };
                        } else {
                            let arrayBuffer = null;
                            if (asset instanceof ArrayBuffer) {
                                arrayBuffer = asset;
                            } else if (asset && asset.buffer instanceof ArrayBuffer) {
                                arrayBuffer = asset.buffer;
                            } else if (typeof asset === 'string') {
                                arrayBuffer = await this.dataUrlToArrayBuffer(asset);
                            }

                            if (arrayBuffer) {
                                docParams = {
                                    data: new Uint8Array(arrayBuffer)
                                };
                            }
                        }
                    }
                }
            }

            // Fallback for legacy embedded base64 src
            if (!docParams && element.src) {
                const arrayBuffer = await this.dataUrlToArrayBuffer(element.src);
                docParams = {
                    data: new Uint8Array(arrayBuffer)
                };
            }

            if (!docParams) {
                throw new Error(typeof window.t === 'function' ? window.t('pdf.error.dataUnavailable') : "Could not retrieve PDF data from storage.");
            }

            if (window.location.protocol.startsWith('http')) {
                docParams.cMapUrl = new URL('lib/pdfjs/cmaps/', window.location.href).href;
                docParams.cMapPacked = true;
            }

            let loadingTask = pdfjsLib.getDocument(docParams);
            this.loadingTask = loadingTask;
            let loadedDoc;
            try {
                loadedDoc = await loadingTask.promise;
            } catch (blobLoadErr) {
                if (blobAssetFallback && this.elementId === element.id) {
                    const fallbackBuf = await blobAssetFallback.arrayBuffer();
                    const fallbackParams = { data: new Uint8Array(fallbackBuf) };
                    if (docParams.cMapUrl) {
                        fallbackParams.cMapUrl = docParams.cMapUrl;
                        fallbackParams.cMapPacked = true;
                    }
                    loadingTask = pdfjsLib.getDocument(fallbackParams);
                    this.loadingTask = loadingTask;
                    loadedDoc = await loadingTask.promise;
                } else {
                    throw blobLoadErr;
                }
            }
            if (this.loadingTask === loadingTask) this.loadingTask = null;

            // If closed or switched to another document while loading, clean up immediately
            if (this.elementId !== element.id) {
                try { await loadedDoc.destroy(); } catch (_) { }
                return;
            }
            this.pdfDoc = loadedDoc;
            this.state.totalPages = this.pdfDoc.numPages;
            this.state.currentPage = 1;

            // If element has no annotations yet, check if the PDF has embedded LENS_DATA in its metadata
            if (this.state.annotations.length === 0) {
                try {
                    const meta = await this.pdfDoc.getMetadata();
                    if (meta && meta.info && meta.info.Subject && meta.info.Subject.startsWith('LENS_DATA:')) {
                        const parsed = JSON.parse(meta.info.Subject.replace('LENS_DATA:', ''));
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            this.state.annotations = parsed;
                            element.annotations = parsed;
                            this._annotationsDirty = false;
                            this.saveAnnotations();
                        }
                    }
                } catch (metaErr) {
                    console.debug("No embedded metadata annotations found:", metaErr);
                }
            }

            if (restoreState) {
                const targetPage = Math.min(Math.max(1, restoreState.currentPage || 1), this.state.totalPages || 1);
                this.state.currentPage = targetPage;
                const activePage = await this.pdfDoc.getPage(targetPage);
                const unscaled = activePage.getViewport({ scale: 1 });
                this.state.pageWidth = unscaled.width;
                this.state.pageHeight = unscaled.height;

                this._pendingRestoreView = { ...restoreState };
                if (this._restoreViewGuardTimer) clearTimeout(this._restoreViewGuardTimer);
                this._restoreViewGuardTimer = setTimeout(() => {
                    this._restoreViewGuardTimer = null;
                    this._pendingRestoreView = null;
                }, 550);

                if (!this.applyNormalizedViewState(restoreState)) {
                    this.state.zoom = Math.max(this.getMinZoom(), Math.min(12, restoreState.zoom || 1));
                    this.state.panX = typeof restoreState.panX === 'number' ? restoreState.panX : 0;
                    this.state.panY = typeof restoreState.panY === 'number' ? restoreState.panY : 0;
                    this.clampPan();
                }
                this._lastFittedContainerW = this.dom.container ? this.dom.container.clientWidth : 0;
                this._lastFittedContainerH = this.dom.container ? this.dom.container.clientHeight : 0;
                this._lastFittedPage = targetPage;
                this.updateZoomIndicator();
                await this.renderPage(this.state.currentPage);
                this._lastFittedContainerW = this.dom.container ? this.dom.container.clientWidth : 0;
                this._lastFittedContainerH = this.dom.container ? this.dom.container.clientHeight : 0;
                this._lastFittedPage = targetPage;

                if (restoreState.selectedAnnotId) {
                    this.selectAnnotationForResize(restoreState.selectedAnnotId);
                }

                if (restoreState.status === 'minimized') {
                    this.minimize();
                    this.state.lastSplitMode = restoreState.lastSplitMode || null;
                } else {
                    if (this.isSplit()) {
                        if (restoreState.lastInteracted === 'whiteboard') {
                            this.blurSplitFocus();
                        } else {
                            this.focusViewer();
                        }
                    }
                    if (restoreState.commentModalOpen) {
                        this.state.pendingCommentCoord = restoreState.pendingCommentCoord || null;
                        this.openCommentModal(restoreState.activeEditingCommentId || null, restoreState.commentDraftText || '');
                    } else if (restoreState.textModalOpen) {
                        this.state.pendingTextCoord = restoreState.pendingTextCoord || null;
                        this.openTextModal(restoreState.activeEditingTextId || null, {
                            text: restoreState.textDraftText || '',
                            fontSize: restoreState.modalTextFontSize || this.state.defaultTextFontSize || 16,
                            color: restoreState.modalTextColor || this.state.defaultTextColor || '#111827'
                        });
                    }
                }
            } else {
                const firstPage = await this.pdfDoc.getPage(1);
                const unscaled = firstPage.getViewport({ scale: 1 });
                this.state.pageWidth = unscaled.width;
                this.state.pageHeight = unscaled.height;

                this.fitToViewport(false);
                if (this.state.navMode === 'edges') {
                    this.ui.showEdgeHints(this.state.currentPage, this.state.totalPages, 2000);
                }
                setTimeout(() => this.fitToViewport(false), 60);
            }
        } catch (error) {
            this.loadingTask = null;
            if (this.elementId === element.id) {
                console.error('Error loading PDF:', error);
                const msg = error && error.message ? error.message : String(error);
                alert(typeof window.t === 'function' ? window.t('pdf.error.renderFailed', { error: msg }) : ("Could not render PDF: " + msg));
            }
        }
    }

    isSplit() {
        return this.state.splitMode !== null;
    }

    getOppositeSplitMode(mode) {
        if (mode === 'left') return 'right';
        if (mode === 'right') return 'left';
        if (mode === 'top') return 'bottom';
        if (mode === 'bottom') return 'top';
        return null;
    }

    openPdfOptionsModal() {
        if (!this.pdfDoc) return;
        this.ui.openOptionsModal(this.fileName, this.state.coverTopbar, this.state.navMode, this.state.edgeZoneWidthPct);
    }

    closePdfOptionsModal() {
        this.ui.closeOptionsModal();
    }

    toggleCoverTopbar() {
        this.setCoverTopbar(!this.state.coverTopbar);
    }

    setCoverTopbar(enabled, skipLayoutRefresh = false) {
        const active = !!enabled;
        this.state.coverTopbar = active;
        this.ui.setCoverTopbarUI(active);
        if (!skipLayoutRefresh && this.pdfDoc) {
            requestAnimationFrame(() => {
                this.fitToViewport(false, true);
                if (this.isZoomPopoverOpen()) this.positionZoomPopover();
            });
            setTimeout(() => {
                this.fitToViewport(false, true);
                if (this.isZoomPopoverOpen()) this.positionZoomPopover();
            }, 320);
        }
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    toggleSplit() {
        const isLandscape = window.innerWidth >= window.innerHeight;
        if (!this.state.splitMode) {
            this.setSplitMode(isLandscape ? 'left' : 'top');
        } else if (this.state.splitMode === 'left') {
            this.setSplitMode('right');
        } else if (this.state.splitMode === 'right') {
            this.setSplitMode('left');
        } else if (this.state.splitMode === 'top') {
            this.setSplitMode('bottom');
        } else if (this.state.splitMode === 'bottom') {
            this.setSplitMode('top');
        } else {
            this.setSplitMode(null);
        }
    }

    updateSplitIcon() {
        this.ui.updateSplitIcon(this.state.splitMode);
    }

    setToolbarPosition(pos) {
        const valid = pos === 'top' ? 'top' : 'bottom';
        this.state.toolbarPosition = valid;
        this.ui.setToolbarPositionUI(valid);
        if (this.pdfDoc && this.isOpen()) {
            requestAnimationFrame(() => {
                this.fitToViewport(false, true);
            });
        }
    }

    focusViewer(fromPointerEvent = null) {
        this.state.lastInteracted = 'pdf';
        document.querySelectorAll('.editor-overlay.split-focused').forEach(el => el.classList.remove('split-focused'));
        if (this.dom.overlay) {
            if (this.isSplit()) {
                this.ui.setSplitFocused(true);
            }
            const isInteractiveTarget = fromPointerEvent && fromPointerEvent.target && fromPointerEvent.target.closest(
                'input, textarea, select, button, [role="button"], .pdf-toolbar, .pdf-header, .pdf-comment-size-control, .pdf-highlight-color-control, .pdf-highlight-height-control, .pdf-highlight-size-control, .pdf-text-style-control'
            );
            const isTextLayerTarget = fromPointerEvent && fromPointerEvent.target && fromPointerEvent.target.closest('#pdf-text-layer');
            if (isTextLayerTarget) {
                if (document.activeElement && document.activeElement.matches('input, textarea, select, [contenteditable]')) {
                    document.activeElement.blur();
                }
            } else if (!isInteractiveTarget && document.activeElement !== this.dom.overlay) {
                try {
                    this.dom.overlay.focus({ preventScroll: true });
                } catch (_) {
                    this.dom.overlay.focus();
                }
            }
        }
        if (window.flux) window.flux.syncHistoryUI();
    }

    blurSplitFocus() {
        this.state.lastInteracted = 'whiteboard';
        this.ui.setSplitFocused(false);
        if (this.dom.overlay && document.activeElement === this.dom.overlay && typeof this.dom.overlay.blur === 'function') {
            this.dom.overlay.blur();
        }
        if (window.flux) window.flux.syncHistoryUI();
    }

    setSplitMode(mode, skipFit = false) {
        this.state.splitMode = mode;
        this.showNavArrows();

        const isMdOpen = window.flux && window.flux.dom && window.flux.dom.editorOverlay &&
            !window.flux.dom.editorOverlay.classList.contains('hidden');

        if (mode && isMdOpen && window.flux.setEditorSplitMode) {
            const oppositeMode = this.getOppositeSplitMode(mode);
            if (oppositeMode && window.flux.state.editorSplitMode !== oppositeMode) {
                window.flux.setEditorSplitMode(oppositeMode, false);
            }
        }

        this.ui.setSplitModeUI(mode, {
            boardActive: !!(window.flux && window.flux.state.boardActive),
            isMdOpen: !!isMdOpen
        });

        if (!skipFit) {
            requestAnimationFrame(() => {
                if (this.pdfDoc && this.isOpen()) {
                    this.fitToViewport(false, true);
                }
            });
            setTimeout(() => {
                if (this.pdfDoc && this.isOpen()) {
                    this.fitToViewport(false, true);
                }
                if (window.flux && window.flux.whiteboard) {
                    window.flux.whiteboard.render();
                }
                if (this.isZoomPopoverOpen()) this.positionZoomPopover();
            }, 340);
        } else {
            this.clampPan();
            this.updateTransform();
            this.updateResizeBox();
        }
    }

    setNavMode(mode) {
        const valid = mode === 'edges' ? 'edges' : 'arrows';
        this.state.navMode = valid;
        this.ui.setNavModeUI(valid);
        if (valid !== 'edges') {
            this.closeEdgeWidthControl();
        }
        if (valid === 'edges') {
            this.clearNavArrowsTimer();
        } else if (this.isOpen()) {
            this.showNavArrows();
        }
    }

    isEdgeWidthControlOpen() {
        return this.ui.isEdgeWidthControlOpen();
    }

    openEdgeWidthControl() {
        if (this.state.navMode !== 'edges') return;
        if (this.isSearchOpen()) this.closeSearch();
        this.ui.openEdgeWidthControl(this.state.edgeZoneWidthPct);
    }

    closeEdgeWidthControl() {
        if (this.dom.edgeWidthInput && document.activeElement === this.dom.edgeWidthInput) {
            this.dom.edgeWidthInput.blur();
        }
        this.ui.closeEdgeWidthControl();
    }

    applyEdgeZoneWidthPct(val) {
        const parsed = parseInt(val, 10);
        const clamped = Math.min(45, Math.max(5, Number.isFinite(parsed) ? parsed : 15));
        if (window.flux && typeof window.flux.setPdfEdgeZoneWidth === 'function') {
            window.flux.setPdfEdgeZoneWidth(clamped, true);
        } else {
            this.setEdgeZoneWidth(clamped);
            localStorage.setItem('flux-pdf-edge-width-pct', String(clamped));
        }
    }

    changeEdgeZoneWidth(delta) {
        if (this.dom.edgeWidthInput && document.activeElement === this.dom.edgeWidthInput) {
            this.dom.edgeWidthInput.blur();
        }
        const cur = Number.isFinite(this.state.edgeZoneWidthPct) ? this.state.edgeZoneWidthPct : 15;
        const next = Math.min(45, Math.max(5, cur + delta));
        if (next === cur) return;
        this.applyEdgeZoneWidthPct(next);
    }

    setEdgeZoneWidth(pct) {
        const parsed = parseInt(pct, 10);
        const clamped = Math.min(45, Math.max(5, Number.isFinite(parsed) ? parsed : 15));
        this.state.edgeZoneWidthPct = clamped;
        this.ui.setEdgeZoneWidthUI(clamped);
    }

    tryHandleEdgePageTap(e, distDragged) {
        if (this.isEdgeWidthControlOpen()) return false;
        if (this.state.navMode !== 'edges' || !this.pdfDoc || !this.dom.container) return false;
        if (Date.now() - this._lastPinchEndTime < 300) return false;
        if (distDragged >= 8) return false;
        if (e.pointerType === 'mouse' && e.button !== 0) return false;
        const tool = this.state.activeTool;
        if (tool && tool !== 'pan' && tool !== 'select') return false;
        if (e.target && e.target.closest('.pdf-toolbar, .pdf-nav-btn, .pdf-header, .pdf-search-bar, .pdf-zoom-popover, .modal-overlay, .annotation-comment-marker, .pdf-comment-size-control, .pdf-highlight-color-control, .pdf-highlight-height-control, .pdf-highlight-size-control, .pdf-text-style-control')) {
            return false;
        }
        if (tool === 'select' && window.getSelection) {
            if (String(window.getSelection()).trim().length > 0) return false;
        }

        const rect = this.dom.container.getBoundingClientRect();
        const relX = e.clientX - rect.left;
        const pct = Math.min(45, Math.max(5, Number(this.state.edgeZoneWidthPct) || 15));
        const zoneW = rect.width * (pct / 100);
        if (relX <= zoneW) {
            if (this.state.currentPage > 1) {
                this.onPrevPage();
                return true;
            }
        } else if (relX >= rect.width - zoneW) {
            if (this.state.currentPage < this.state.totalPages) {
                this.onNextPage();
                return true;
            }
        }
        return false;
    }

    showNavArrows() {
        if (this.state.navMode === 'edges') return;
        this.ui.showNavArrows(typeof this.navHideDelaySec === 'number' ? this.navHideDelaySec : 3);
    }

    hideNavArrows() {
        this.ui.hideNavArrows(typeof this.navHideDelaySec === 'number' ? this.navHideDelaySec : 3);
    }

    setNavArrowsDelay(sec) {
        const parsed = parseInt(sec, 10);
        this.navHideDelaySec = Math.min(15, Math.max(0, Number.isFinite(parsed) ? parsed : 3));
        if (this.navHideDelaySec <= 0) {
            this.ui.clearNavArrowsTimer();
            if (this.state.navMode !== 'edges' && this.isOpen()) {
                this.ui.showNavArrows(0);
            }
        } else if (this.isOpen() && this.state.navMode !== 'edges') {
            this.showNavArrows();
        }
    }

    scheduleNavArrowsHide() {
        if (this.state.navMode === 'edges') return;
        this.ui.scheduleNavArrowsHide(typeof this.navHideDelaySec === 'number' ? this.navHideDelaySec : 3);
    }

    clearNavArrowsTimer() {
        this.ui.clearNavArrowsTimer();
    }

    async close() {
        this._clearRestoreViewGuard();
        this.clearNavArrowsTimer();
        this.ui.hideEdgeHints();
        this.cancelPendingTransformUpdate();
        this.cancelPendingAnnotationRefresh();
        clearTimeout(this.renderDebounceTimer);
        clearTimeout(this.searchDebounceTimer);
        if (this.state.renderTask) {
            try { this.state.renderTask.cancel(); } catch (_) { }
            this.state.renderTask = null;
        }
        if (this.textRenderTask) {
            try { this.textRenderTask.cancel(); } catch (_) { }
            this.textRenderTask = null;
        }
        if (this.loadingTask) {
            try { this.loadingTask.destroy(); } catch (_) { }
            this.loadingTask = null;
        }

        this.saveAnnotations();
        this.closePdfOptionsModal();
        this.closeEdgeWidthControl();
        this.closeSearch();
        this.closeZoomPopover();
        this.closeHighlightColorPopup();
        this.closeHighlightHeightPopup();
        this.state.lastClosedSplitMode = this.state.splitMode || null;
        this.setCoverTopbar(false, true);
        this.setSplitMode(null);
        this.ui.showClosedState();
        const isMdFullOpen = window.flux && window.flux.dom.editorOverlay && !window.flux.dom.editorOverlay.classList.contains('hidden') && !window.flux.isEditorSplit();
        if (window.flux && window.flux.state.boardActive && !isMdFullOpen) {
            this.dom.bottomToolbar.classList.remove('hidden');
        } else {
            this.dom.bottomToolbar.classList.add('hidden');
        }
        if (window.flux && window.flux.updateEditBar) {
            window.flux.updateEditBar();
        }
        if (window.flux && window.flux.isEditorSplit && window.flux.isEditorSplit()) {
            if (window.flux.syncLiveTextPreview) {
                window.flux.syncLiveTextPreview(true);
            } else if (window.flux.whiteboard) {
                requestAnimationFrame(() => window.flux.whiteboard.render());
            }
        }

        if (this.currentBlobUrl) {
            URL.revokeObjectURL(this.currentBlobUrl);
            this.currentBlobUrl = null;
        }

        if (this._activePage) {
            try { this._activePage.cleanup(); } catch (_) { }
            this._activePage = null;
        }
        const docToDestroy = this.pdfDoc;
        this.pdfDoc = null;
        this._minimizedViewState = null;
        this._lastFittedContainerW = 0;
        this._lastFittedContainerH = 0;
        this._lastFittedPage = 0;
        this.elementId = null;
        this.assetId = null;
        this.state.selectedAnnotId = null;
        this.updateCommentSizeControl();
        this.state.annotations = [];
        this.state.undoStack = [];
        this.state.redoStack = [];
        this.clearAllTouchState();
        this.pageTextCache.clear();
        this.pageSearchCache.clear();

        if (this.dom.textLayer) {
            this.dom.textLayer.innerHTML = '';
        }
        if (this.dom.searchLayer) {
            this.dom.searchLayer.innerHTML = '';
        }
        if (this.dom.annotationLayer) {
            this.dom.annotationLayer.innerHTML = '';
        }
        if (this.offscreenCanvas) {
            this.offscreenCanvas.width = 0;
            this.offscreenCanvas.height = 0;
            this.offscreenCanvas = null;
        }
        if (this.dom.canvas) {
            this.dom.canvas.width = 0;
            this.dom.canvas.height = 0;
        }

        if (docToDestroy) {
            try {
                await docToDestroy.destroy();
            } catch (err) {
                console.warn('Error destroying PDF document:', err);
            }
        }

        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    async minimize() {
        this.clearNavArrowsTimer();
        this.ui.hideEdgeHints();
        this.cancelPendingTransformUpdate();
        this.cancelPendingAnnotationRefresh();
        clearTimeout(this.renderDebounceTimer);
        if (this.state.renderTask) {
            try { this.state.renderTask.cancel(); } catch (_) { }
            this.state.renderTask = null;
        }
        if (this.loadingTask) {
            try { this.loadingTask.destroy(); } catch (_) { }
            this.loadingTask = null;
        }
        this.saveAnnotations();
        this.closePdfOptionsModal();
        this.closeEdgeWidthControl();
        this.closeZoomPopover();
        if (this.state.splitMode) {
            this.state.lastSplitMode = this.state.splitMode;
            this.setSplitMode(null);
        }

        const minMetrics = this._captureNormalizedViewMetrics() || {};
        this._minimizedViewState = {
            currentPage: this.state.currentPage || 1,
            zoom: this.state.zoom || 1,
            panX: this.state.panX || 0,
            panY: this.state.panY || 0,
            fitZoom: minMetrics.fitZoom,
            relativeZoom: minMetrics.relativeZoom,
            centerX: minMetrics.centerX,
            centerY: minMetrics.centerY,
            visibleWidthNorm: minMetrics.visibleWidthNorm,
            visibleHeightNorm: minMetrics.visibleHeightNorm,
            availW: minMetrics.availW,
            availH: minMetrics.availH,
            activeTool: this.state.activeTool || null,
            selectedAnnotId: this.state.selectedAnnotId || null,
            highlightColor: this.state.highlightColor || 'yellow',
            coverTopbar: !!this.state.coverTopbar,
            undoStack: this.state.undoStack.slice(),
            redoStack: this.state.redoStack.slice()
        };

        this.ui.showMinimizedState();
        this._lastFittedContainerW = 0;
        this._lastFittedContainerH = 0;
        this._lastFittedPage = 0;
        const isMdFullOpen = window.flux && window.flux.dom.editorOverlay && !window.flux.dom.editorOverlay.classList.contains('hidden') && !window.flux.isEditorSplit();
        if (window.flux && window.flux.state.boardActive && !isMdFullOpen) {
            this.dom.bottomToolbar.classList.remove('hidden');
        } else {
            this.dom.bottomToolbar.classList.add('hidden');
        }
        if (window.flux && window.flux.updateEditBar) {
            window.flux.updateEditBar();
        }
        if (window.flux && window.flux.isEditorSplit && window.flux.isEditorSplit()) {
            if (window.flux.syncLiveTextPreview) {
                window.flux.syncLiveTextPreview(true);
            } else if (window.flux.whiteboard) {
                requestAnimationFrame(() => window.flux.whiteboard.render());
            }
        }

        if (this.offscreenCanvas) {
            this.offscreenCanvas.width = 0;
            this.offscreenCanvas.height = 0;
            this.offscreenCanvas = null;
        }
        if (this.dom.canvas) {
            this.dom.canvas.width = 0;
            this.dom.canvas.height = 0;
        }

        if (this._activePage) {
            try { this._activePage.cleanup(); } catch (_) { }
            this._activePage = null;
        }

        // Release PDF.js document and worker memory when persisted in IndexedDB
        if (this.assetId && this.pdfDoc) {
            if (this.currentBlobUrl) {
                URL.revokeObjectURL(this.currentBlobUrl);
                this.currentBlobUrl = null;
            }
            const docToDestroy = this.pdfDoc;
            this.pdfDoc = null;
            try { await docToDestroy.destroy(); } catch (_) { }
        }

        if (this.lastActiveEditor) {
            const el = this.lastActiveEditor;
            const start = this.lastCaretStart;
            const end = this.lastCaretEnd;
            const overlay = el.closest('.editor-overlay');
            if (overlay && !overlay.classList.contains('hidden')) {
                setTimeout(() => { el.focus(); el.setSelectionRange(start, end); }, 50);
            }
        }

        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    async restore() {
        this.captureEditorFocus();
        if (document.activeElement) document.activeElement.blur();
        this.ui.showRestoredState();
        this.showNavArrows();

        let targetSplitMode = null;
        const isMdSplitOpen = window.flux &&
            window.flux.isEditorSplit && window.flux.isEditorSplit() &&
            window.flux.dom.editorOverlay && !window.flux.dom.editorOverlay.classList.contains('hidden');

        if (isMdSplitOpen) {
            targetSplitMode = this.getOppositeSplitMode(window.flux.state.editorSplitMode);
            this.state.lastSplitMode = null;
        } else if (this.state.lastSplitMode) {
            targetSplitMode = this.state.lastSplitMode;
            this.state.lastSplitMode = null;
            const isLandscape = window.innerWidth >= window.innerHeight;
            if (isLandscape && (targetSplitMode === 'top' || targetSplitMode === 'bottom')) {
                targetSplitMode = targetSplitMode === 'top' ? 'left' : 'right';
            } else if (!isLandscape && (targetSplitMode === 'left' || targetSplitMode === 'right')) {
                targetSplitMode = targetSplitMode === 'left' ? 'top' : 'bottom';
            }
        }

        if (!this.pdfDoc && this.elementId && window.flux) {
            let targetEl = window.flux.whiteboard
                ? window.flux.whiteboard.elements.find(el => el.id === this.elementId)
                : null;
            if (!targetEl && window.flux.project && Array.isArray(window.flux.project.boards)) {
                for (const board of window.flux.project.boards) {
                    const found = (board.elements || []).find(el => el.id === this.elementId);
                    if (found) { targetEl = found; break; }
                }
            }
            if (targetEl) {
                const minState = this._minimizedViewState || {};
                this._minimizedViewState = null;
                await this.open(targetEl, {
                    status: 'open',
                    currentPage: minState.currentPage || this.state.currentPage || 1,
                    zoom: minState.zoom || this.state.zoom || 1,
                    panX: minState.panX || 0,
                    panY: minState.panY || 0,
                    fitZoom: minState.fitZoom,
                    relativeZoom: minState.relativeZoom,
                    centerX: minState.centerX,
                    centerY: minState.centerY,
                    visibleWidthNorm: minState.visibleWidthNorm,
                    visibleHeightNorm: minState.visibleHeightNorm,
                    availW: minState.availW,
                    availH: minState.availH,
                    splitMode: targetSplitMode,
                    coverTopbar: !!minState.coverTopbar,
                    activeTool: minState.activeTool || null,
                    selectedAnnotId: minState.selectedAnnotId || null,
                    highlightColor: minState.highlightColor || this.state.highlightColor || 'yellow'
                });
                if (Array.isArray(minState.undoStack)) this.state.undoStack = minState.undoStack;
                if (Array.isArray(minState.redoStack)) this.state.redoStack = minState.redoStack;
                this.syncHistoryUI();
                return;
            }
        }

        this._minimizedViewState = null;
        if (targetSplitMode) {
            this.setSplitMode(targetSplitMode);
        } else {
            this.dom.bottomToolbar.classList.add('hidden');
            if (this.pdfDoc) {
                this.clampPan();
                this.updateTransform();
                this.updateResizeBox();
                this.renderPage(this.state.currentPage);
            }
        }
    }

    async renderPage(pageNum) {
        if (!this.pdfDoc) return;
        if (this.state.renderTask) {
            try { this.state.renderTask.cancel(); } catch (e) { }
            this.state.renderTask = null;
        }

        const page = await this.pdfDoc.getPage(pageNum);
        if (this._activePage && this._activePage !== page) {
            try { this._activePage.cleanup(); } catch (_) { }
        }
        this._activePage = page;

        const unscaledViewport = page.getViewport({ scale: 1 });
        this.state.pageWidth = unscaledViewport.width;
        this.state.pageHeight = unscaledViewport.height;

        const dpr = window.devicePixelRatio || 1;
        const currentZoom = this.state.zoom || 1;

        const displayW = Math.max(1, Math.round(this.state.pageWidth * currentZoom));
        const displayH = Math.max(1, Math.round(this.state.pageHeight * currentZoom));

        let pixelW = Math.max(1, Math.round(displayW * dpr));
        let pixelH = Math.max(1, Math.round(displayH * dpr));
        let renderScale = currentZoom * dpr;

        // Cap canvas backing store at 4 MP on mobile/tablet/low-memory devices and 8 MP on desktop
        const isTouchDevice = (navigator.maxTouchPoints && navigator.maxTouchPoints > 1) ||
            /iPad|iPhone|iPod|Android/i.test(navigator.userAgent || '');
        const isMobileOrLowMem = isTouchDevice || window.innerWidth < 1024 ||
            (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4);
        const maxPixels = isMobileOrLowMem ? (4 * 1024 * 1024) : (8 * 1024 * 1024);
        if (pixelW * pixelH > maxPixels) {
            const factor = Math.sqrt(maxPixels / (pixelW * pixelH));
            pixelW = Math.round(pixelW * factor);
            pixelH = Math.round(pixelH * factor);
            renderScale = renderScale * factor;
        }

        const viewport = page.getViewport({ scale: renderScale });

        if (!this.offscreenCanvas) {
            this.offscreenCanvas = document.createElement('canvas');
        }
        const offscreen = this.offscreenCanvas;
        offscreen.width = viewport.width;
        offscreen.height = viewport.height;
        const ctx = offscreen.getContext('2d', { alpha: false });

        const renderTask = page.render({
            canvasContext: ctx,
            viewport: viewport,
            annotationMode: 0
        });
        this.state.renderTask = renderTask;

        try {
            await renderTask.promise;
        } catch (err) {
            if (err && (err.name === 'RenderingCancelledException' || (err.message && err.message.includes('cancelled')))) return;
            console.error('Render error:', err);
            return;
        } finally {
            if (this.state.renderTask === renderTask) this.state.renderTask = null;
        }

        this.dom.canvas.width = viewport.width;
        this.dom.canvas.height = viewport.height;
        this.dom.canvas.style.width = `${displayW}px`;
        this.dom.canvas.style.height = `${displayH}px`;

        this.dom.wrapper.style.width = `${displayW}px`;
        this.dom.wrapper.style.height = `${displayH}px`;

        const visibleCtx = this.dom.canvas.getContext('2d', { alpha: false });
        if (visibleCtx.imageSmoothingEnabled !== undefined) {
            visibleCtx.imageSmoothingEnabled = true;
            visibleCtx.imageSmoothingQuality = 'high';
        }
        visibleCtx.drawImage(offscreen, 0, 0);

        this.state.renderedZoom = currentZoom;
        this.state.lastRenderedDpr = dpr;

        this.dom.indicator.textContent = `${this.state.currentPage} / ${this.state.totalPages}`;
        this.dom.btnPrev.disabled = this.state.currentPage <= 1;
        this.dom.btnNext.disabled = this.state.currentPage >= this.state.totalPages;

        this.updateTransform();
        this.renderAnnotations();
        this.updateResizeBox();
        this.updateZoomIndicator();
        this.renderSearchHighlights();
        this.renderTextLayer(page, currentZoom, displayW, displayH);
    }

    scheduleReRender(delay = 200) {
        clearTimeout(this.renderDebounceTimer);
        if (delay === 0) {
            this.renderPage(this.state.currentPage);
            return;
        }
        this.renderDebounceTimer = setTimeout(() => {
            this.renderPage(this.state.currentPage);
        }, delay);
    }

    shouldSkipAutoFitForKeyboard() {
        const isTouch = (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
            /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
        if (!isTouch) return false;
        const active = document.activeElement;
        const isTyping = !!(active && (
            active.closest('.editor-overlay') ||
            (active.closest('#pdf-search-bar, #pdf-comment-modal, #pdf-goto-modal') &&
                (active.matches('input, textarea, select, [contenteditable]') || active.isContentEditable))
        ));
        if (!document.body.classList.contains('editor-keyboard-open') && !isTyping) {
            return false;
        }
        return !!(this._lastPdfViewportWidth && Math.abs(window.innerWidth - this._lastPdfViewportWidth) < 20);
    }

    getMinZoom() {
        if (!this.state.pageWidth || !this.state.pageHeight || !this.dom.container) return 0.05;
        const { width: cW, height: cH } = this.getAvailableViewportSize();
        if (cW < 1 || cH < 1) return 0.05;
        const padX = Math.min(36, cW * 0.1);
        const padY = Math.min(28, cH * 0.1);
        const fit = Math.min(
            Math.max(1, cW - padX) / this.state.pageWidth,
            Math.max(1, cH - padY) / this.state.pageHeight
        );
        if (!Number.isFinite(fit) || fit <= 0) return 0.05;
        return Math.max(0.0001, Math.min(0.05, fit * 0.5));
    }

    getAvailableViewportSize() {
        const containerW = this.dom.container ? this.dom.container.clientWidth : window.innerWidth;
        const rawH = this.dom.container ? this.dom.container.clientHeight : (window.innerHeight - 80);
        const toolbarEl = this.dom.container ? this.dom.container.querySelector('.pdf-toolbar') : null;
        const toolbarH = (toolbarEl && toolbarEl.offsetHeight) ? toolbarEl.offsetHeight : 52;
        const containerH = Math.max(1, rawH - toolbarH);
        const topOffset = this.state.toolbarPosition === 'top' ? toolbarH : 0;
        return { width: containerW, height: containerH, toolbarHeight: toolbarH, topOffset };
    }

    clampPan() {
        if (!this.state.pageWidth || !this.state.pageHeight) return;
        const { width: cW, height: cH, topOffset } = this.getAvailableViewportSize();
        const pW = this.state.pageWidth * this.state.zoom;
        const pH = this.state.pageHeight * this.state.zoom;

        const marginX = Math.min(60, pW * 0.25);
        const marginY = Math.min(60, pH * 0.25);

        const minX = marginX - pW;
        const maxX = cW - marginX;
        const minY = topOffset + marginY - pH;
        const maxY = topOffset + cH - marginY;

        this.state.panX = Math.max(minX, Math.min(maxX, this.state.panX));
        this.state.panY = Math.max(minY, Math.min(maxY, this.state.panY));
    }

    updateTransform() {
        this.cancelPendingTransformUpdate();
        const dpr = window.devicePixelRatio || 1;
        const snappedX = Math.round(this.state.panX * dpr) / dpr;
        const snappedY = Math.round(this.state.panY * dpr) / dpr;
        const tempScale = this.state.zoom / (this.state.renderedZoom || this.state.zoom || 1);
        if (Math.abs(tempScale - 1) > 0.0005) {
            this.dom.wrapper.style.transform = `translate(${snappedX}px, ${snappedY}px) scale(${tempScale})`;
        } else {
            this.dom.wrapper.style.transform = `translate(${snappedX}px, ${snappedY}px)`;
        }
    }

    requestTransformUpdate() {
        if (this._transformRafPending) return;
        this._transformRafPending = true;
        this._transformRafId = requestAnimationFrame(() => {
            this._transformRafPending = false;
            this._transformRafId = null;
            this.updateTransform();
        });
    }

    cancelPendingTransformUpdate() {
        if (this._transformRafId !== null) {
            cancelAnimationFrame(this._transformRafId);
            this._transformRafId = null;
        }
        this._transformRafPending = false;
    }

    requestAnnotationRefresh() {
        if (this._annotRafPending) return;
        this._annotRafPending = true;
        this._annotRafId = requestAnimationFrame(() => {
            this._annotRafPending = false;
            this._annotRafId = null;
            this.updateResizeBox();
            this.renderAnnotations();
        });
    }

    cancelPendingAnnotationRefresh() {
        if (this._annotRafId !== null) {
            cancelAnimationFrame(this._annotRafId);
            this._annotRafId = null;
        }
        this._annotRafPending = false;
    }

    getFitZoom(allowOverscale = true) {
        if (!this.state.pageWidth || !this.state.pageHeight || !this.dom.container) return 1;
        const { width: containerW, height: containerH } = this.getAvailableViewportSize();
        if (containerW < 1 || containerH < 1) return 1;
        const padX = Math.min(36, containerW * 0.1);
        const padY = Math.min(28, containerH * 0.1);
        const availW = Math.max(1, containerW - padX);
        const availH = Math.max(1, containerH - padY);
        let target = Math.min(availW / this.state.pageWidth, availH / this.state.pageHeight);
        if (!Number.isFinite(target) || target <= 0) return 1;
        if (!allowOverscale && target > 1.25) target = 1.25;
        return Math.max(0.0001, Math.min(target, 12));
    }

    fitToViewport(allowOverscale = true, deferRender = false) {
        if (!this.state.pageWidth || !this.state.pageHeight || !this.dom.container) return;
        const { width: containerW, height: containerH, topOffset } = this.getAvailableViewportSize();
        if (containerW < 1 || containerH < 1) return;
        if (!deferRender) {
            this._clearRestoreViewGuard();
            this.clearAllTouchState();
        }
        const padX = Math.min(36, containerW * 0.1);
        const padY = Math.min(28, containerH * 0.1);
        const availW = Math.max(1, containerW - padX);
        const availH = Math.max(1, containerH - padY);
        const scaleX = availW / this.state.pageWidth;
        const scaleY = availH / this.state.pageHeight;
        let target = Math.min(scaleX, scaleY);
        if (!Number.isFinite(target) || target <= 0) return;
        if (!allowOverscale && target > 1.25) target = 1.25;
        target = Math.min(target, 12);
        this.state.zoom = Math.max(0.0001, target);
        this.state.panX = (containerW - this.state.pageWidth * this.state.zoom) / 2;
        this.state.panY = topOffset + (containerH - this.state.pageHeight * this.state.zoom) / 2;
        this._lastFittedContainerW = containerW;
        this._lastFittedContainerH = this.dom.container.clientHeight || containerH;
        this._lastFittedPage = this.state.currentPage;
        this.clampPan();
        this.updateZoomIndicator();
        if (deferRender) {
            this.requestTransformUpdate();
            this.updateResizeBox();
            this.scheduleReRender(160);
        } else {
            this.renderPage(this.state.currentPage);
        }
    }

    fitWidth() {
        this._clearRestoreViewGuard();
        if (!this.state.pageWidth || !this.state.pageHeight) return;
        this.clearAllTouchState();
        const { width: containerW, height: containerH, topOffset } = this.getAvailableViewportSize();
        const padding = Math.min(36, containerW * 0.1);
        const targetZoom = Math.max(1, containerW - padding) / this.state.pageWidth;
        const minZ = this.getMinZoom();
        this.state.zoom = Math.max(minZ, Math.min(12, targetZoom));
        this.state.panX = (containerW - this.state.pageWidth * this.state.zoom) / 2;
        this.state.panY = topOffset + (containerH - this.state.pageHeight * this.state.zoom) / 2;
        this.clampPan();
        this.updateZoomIndicator();
        this.renderPage(this.state.currentPage);
    }

    fitHeight() {
        this._clearRestoreViewGuard();
        if (!this.state.pageWidth || !this.state.pageHeight) return;
        this.clearAllTouchState();
        const { width: containerW, height: containerH, topOffset } = this.getAvailableViewportSize();
        const padding = Math.min(24, containerH * 0.1);
        const targetZoom = Math.max(1, containerH - padding) / this.state.pageHeight;
        const minZ = this.getMinZoom();
        this.state.zoom = Math.max(minZ, Math.min(12, targetZoom));
        this.state.panX = (containerW - this.state.pageWidth * this.state.zoom) / 2;
        this.state.panY = topOffset + (containerH - this.state.pageHeight * this.state.zoom) / 2;
        this.clampPan();
        this.updateZoomIndicator();
        this.renderPage(this.state.currentPage);
    }

    isZoomPopoverOpen() {
        return this.ui.isZoomPopoverOpen();
    }

    toggleZoomPopover() {
        if (this.isZoomPopoverOpen()) this.closeZoomPopover();
        else this.openZoomPopover();
    }

    openZoomPopover() {
        if (this.isEdgeWidthControlOpen()) this.closeEdgeWidthControl();
        this.ui.openZoomPopoverUI(this.state.zoom, this.getMinZoom());
    }

    closeZoomPopover() {
        this.ui.closeZoomPopoverUI();
    }

    positionZoomPopover() {
        this.ui.positionZoomPopover();
    }

    updateZoomIndicator() {
        this.ui.updateZoomIndicator(this.state.zoom, this.getMinZoom());
    }

    zoomByStep(factor) {
        if (!this.pdfDoc || !this.dom.container) return;
        const rect = this.dom.container.getBoundingClientRect();
        const { height: availH, topOffset } = this.getAvailableViewportSize();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + topOffset + availH / 2;
        this.zoomAtPoint(factor, centerX, centerY);
    }

    zoomAtPoint(factor, clientX, clientY) {
        this._clearRestoreViewGuard();
        const rect = this.dom.container.getBoundingClientRect();
        const currentZoom = this.state.zoom;
        const minZ = this.getMinZoom();
        const newZoom = Math.max(minZ, Math.min(currentZoom * factor, 12));
        if (newZoom === currentZoom) return;

        const mouseX = clientX - rect.left;
        const mouseY = clientY - rect.top;

        this.state.panX = mouseX - (mouseX - this.state.panX) * (newZoom / currentZoom);
        this.state.panY = mouseY - (mouseY - this.state.panY) * (newZoom / currentZoom);
        this.state.zoom = newZoom;
        this.clampPan();
        this.updateZoomIndicator();

        this.requestTransformUpdate();
        this.scheduleReRender(200);
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    onPrevPage() {
        if (!this.pdfDoc) return;
        this._clearRestoreViewGuard();
        this.ui.hideEdgeHints();
        this.showNavArrows();
        this.clearAllTouchState();
        const target = Math.max(1, this.state.currentPage - 1);
        if (target === this.state.currentPage) return;
        this.state.currentPage = target;
        this.state.selectedAnnotId = null;
        this.updateResizeBox();
        this.renderPage(this.state.currentPage);
        this.saveAnnotations();
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    onNextPage() {
        if (!this.pdfDoc) return;
        this._clearRestoreViewGuard();
        this.ui.hideEdgeHints();
        this.showNavArrows();
        this.clearAllTouchState();
        const target = Math.min(this.state.totalPages, this.state.currentPage + 1);
        if (target === this.state.currentPage) return;
        this.state.currentPage = target;
        this.state.selectedAnnotId = null;
        this.updateResizeBox();
        this.renderPage(this.state.currentPage);
        this.saveAnnotations();
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    openGotoModal() {
        if (!this.pdfDoc) return;
        this.ui.openGotoModal(this.state.currentPage, this.pdfDoc.numPages);
    }

    handleGotoPage() {
        const targetPage = parseInt(this.dom.gotoInput.value);
        if (targetPage >= 1 && targetPage <= this.pdfDoc.numPages) {
            this._clearRestoreViewGuard();
            this.ui.closeGotoModal();
            this.showNavArrows();
            if (targetPage !== this.state.currentPage) {
                this.state.currentPage = targetPage;
                this.state.selectedAnnotId = null;
                this.updateResizeBox();
                this.renderPage(targetPage);
                this.saveAnnotations();
                if (window.flux && window.flux.scheduleRuntimeSnapshot) {
                    window.flux.scheduleRuntimeSnapshot(1000);
                }
            }
        } else {
            alert(typeof window.t === 'function'
                ? window.t('pdf.goto.invalid', { max: this.pdfDoc.numPages })
                : `Invalid page. Please enter a number between 1 and ${this.pdfDoc.numPages}`);
        }
    }

    syncHistoryUI() {
        if (window.flux && window.flux.syncHistoryUI) {
            window.flux.syncHistoryUI();
        }
    }

    pushHistoryState() {
        this.state.undoStack.push(JSON.stringify(this.state.annotations));
        if (this.state.undoStack.length > 60) this.state.undoStack.shift();
        this.state.redoStack = [];
        this._annotationsDirty = true;
        this.syncHistoryUI();
    }

    undo() {
        if (this.state.undoStack.length === 0) return;
        this.state.redoStack.push(JSON.stringify(this.state.annotations));
        this.state.annotations = JSON.parse(this.state.undoStack.pop());
        this._annotationsDirty = true;
        this.renderAnnotations();
        this.updateResizeBox();
        this.saveAnnotations();
        this.syncHistoryUI();
    }

    redo() {
        if (this.state.redoStack.length === 0) return;
        this.state.undoStack.push(JSON.stringify(this.state.annotations));
        this.state.annotations = JSON.parse(this.state.redoStack.pop());
        this._annotationsDirty = true;
        this.renderAnnotations();
        this.updateResizeBox();
        this.saveAnnotations();
        this.syncHistoryUI();
    }

    isPointInsideWrapper(clientX, clientY) {
        if (!this.dom.wrapper) return false;
        const rect = this.dom.wrapper.getBoundingClientRect();
        return clientX >= rect.left && clientX <= rect.right &&
            clientY >= rect.top && clientY <= rect.bottom;
    }

    getPageNormalizedCoord(clientX, clientY) {
        const pageRect = this.dom.wrapper.getBoundingClientRect();
        const x = (clientX - pageRect.left) / pageRect.width;
        const y = (clientY - pageRect.top) / pageRect.height;
        return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    }

    getPalmRejectionMode() {
        return (window.flux && window.flux.state && window.flux.state.palmRejectionMode) ||
            localStorage.getItem('flux-palm-rejection-mode') ||
            'auto';
    }

    notifyStylusActivity(isContact = false) {
        if (isContact) {
            this.state.lastPenActivityTime = Date.now();
        }
        if (window.flux && window.flux.whiteboard && typeof window.flux.whiteboard.notifyStylusActivity === 'function') {
            window.flux.whiteboard.notifyStylusActivity(isContact);
        } else {
            try { localStorage.setItem('flux-stylus-detected', 'true'); } catch (_) {}
        }
    }

    isPalmRejectionActiveForHighlight() {
        const mode = this.getPalmRejectionMode();
        if (mode === 'stylus') return true;
        if (mode === 'auto') {
            return !!(
                (window.flux && window.flux.whiteboard && window.flux.whiteboard.config && window.flux.whiteboard.config.stylusDetected) ||
                localStorage.getItem('flux-stylus-detected') === 'true'
            );
        }
        return false;
    }

    isOversizedPalmContact(e) {
        if (this.getPalmRejectionMode() === 'off') return false;
        return (e.width || 0) > 95 || (e.height || 0) > 95;
    }

    abortTentativeTouchHighlight() {
        this.state.isTouchHighlightTentative = false;
        this.state.drawStartNorm = null;
        this.state.isInteracting = false;
        this.clearTextHighlightPreview();
        if (this.dom.selectionBox) this.dom.selectionBox.style.display = 'none';
    }

    clearAllTouchState() {
        this._isTrackpadGesturing = false;
        this._gestureLastScale = 1;
        this.state.activePointers.clear();
        this.state.activePenId = null;
        this.state.pendingTouchPan = null;
        this.state.isTouchHighlightTentative = false;
        this.state.isPinching = false;
        this.state.prevPinchDist = 0;
        this.state.prevPinchMidX = 0;
        this.state.prevPinchMidY = 0;
        this.state.isInteracting = false;
        this.state.isMovingSelected = false;
        this.state.transformPendingDeselect = false;
        this.state.drawStartNorm = null;
        this.clearTextHighlightPreview();
        if (this.dom.selectionBox) this.dom.selectionBox.style.display = 'none';
    }

    handlePointerDown(e) {
        if (!this.pdfDoc) return;
        if (e.target.closest('.pdf-toolbar, .pdf-nav-btn, .pdf-header, .pdf-search-bar, .pdf-zoom-popover, .modal-overlay, .annotation-comment-marker, .pdf-comment-size-control, .pdf-highlight-color-control, .pdf-highlight-height-control, .pdf-highlight-size-control, .pdf-text-style-control')) {
            return;
        }
        this._clearRestoreViewGuard();

        if (e.pointerType === 'pen') {
            this.notifyStylusActivity(true);
            if (this.state.isTouchHighlightTentative) {
                this.abortTentativeTouchHighlight();
            }
            this.state.pendingTouchPan = null;
            this.state.activePenId = e.pointerId;
        } else if (e.pointerType === 'touch') {
            if (this.state.activePenId !== null) return;
        }

        const isOnPage = !!e.target.closest('.pdf-canvas-wrapper');
        const isTextSelectMode = this.state.activeTool === 'select';
        if (!isTextSelectMode) {
            e.preventDefault();
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }
        }

        this.state.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.state.activePointers.size >= 2) {
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }
            clearTimeout(this.renderDebounceTimer);
            this.state.isPinching = true;
            this.state.isInteracting = false;
            this.state.isMovingSelected = false;
            this.state.pendingTouchPan = null;
            this.state.isTouchHighlightTentative = false;
            this.state.transformPendingDeselect = false;
            this.state.highlightToolPendingDeselect = false;
            this.state.drawStartNorm = null;
            this.clearTextHighlightPreview();
            this.dom.selectionBox.style.display = 'none';

            if (this.state.preGestureSelectedAnnotId !== undefined &&
                this.state.selectedAnnotId !== this.state.preGestureSelectedAnnotId) {
                this.selectAnnotationForResize(this.state.preGestureSelectedAnnotId);
            }

            const pts = Array.from(this.state.activePointers.values());
            this.state.prevPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            this.state.prevPinchMidX = (pts[0].x + pts[1].x) / 2;
            this.state.prevPinchMidY = (pts[0].y + pts[1].y) / 2;
            return;
        }

        if (this.state.activePointers.size === 1) {
            this.state.isPinching = false;
            this.state.preGestureSelectedAnnotId = this.state.selectedAnnotId;

            // Palm rejection for touch (and mouse in Stylus Only mode) when Highlighter tool is active
            const isBlockedMouseHighlight = (
                e.pointerType === 'mouse' &&
                e.button === 0 &&
                this.getPalmRejectionMode() === 'stylus'
            );
            if ((e.pointerType === 'touch' || isBlockedMouseHighlight) && this.state.activeTool === 'highlight') {
                if (e.pointerType === 'touch' && this.isOversizedPalmContact(e)) {
                    this.state.activePointers.delete(e.pointerId);
                    this.state.isInteracting = false;
                    return;
                }
                if (isBlockedMouseHighlight || this.isPalmRejectionActiveForHighlight()) {
                    if (e.pointerType === 'touch' && Date.now() - this.state.lastPenActivityTime < 120) {
                        this.state.activePointers.delete(e.pointerId);
                        this.state.isInteracting = false;
                        return;
                    }
                    this.state.pendingTouchPan = {
                        pointerId: e.pointerId,
                        startX: e.clientX,
                        startY: e.clientY,
                        lastX: e.clientX,
                        lastY: e.clientY,
                        activated: false
                    };
                    this.state.isInteracting = true;
                    this.state.pointerDownPos = { x: e.clientX, y: e.clientY };
                    this.state.stageStartPos = { x: this.state.panX, y: this.state.panY };
                    return;
                }
                if (this.getPalmRejectionMode() !== 'off' && (Date.now() - this.state.lastPenActivityTime < 350)) {
                    this.state.activePointers.delete(e.pointerId);
                    this.state.isInteracting = false;
                    return;
                }
                this.state.isTouchHighlightTentative = true;
                this.state.touchHighlightStartTime = Date.now();
            }

            if ((this.state.activeTool === 'highlight' || this.state.activeTool === 'eraser' || this.state.activeTool === 'comment' || this.state.activeTool === 'text') && !isOnPage) {
                this.state.isInteracting = false;
                this.state.isTouchHighlightTentative = false;
                return;
            }

            this.state.isInteracting = true;
            this.state.pointerDownPos = { x: e.clientX, y: e.clientY };
            this.state.stageStartPos = { x: this.state.panX, y: this.state.panY };
            this.state.transformPendingDeselect = false;
            this.state.highlightToolPendingDeselect = false;

            const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
            const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

            if (this.state.activeTool === 'highlight' && this.state.highlightMode === 'text') {
                this.clearTextHighlightPreview();
                this.dom.selectionBox.style.display = 'none';
                this.state.textHighlightStartAnchor = this.findNearestPdfTextAnchor(e.clientX, e.clientY);
            } else if (this.state.activeTool === 'highlight' || this.state.activeTool === 'eraser') {
                const pageCoord = this.getPageNormalizedCoord(e.clientX, e.clientY);
                this.state.drawStartNorm = pageCoord;
                this.dom.selectionBox.className = this.state.activeTool === 'highlight' ? 'highlight-mode' : 'eraser-mode';
                if (this.state.activeTool === 'highlight') {
                    const cfg = this.getHighlightConfig(this.state.highlightColor);
                    this.dom.selectionBox.style.backgroundColor = cfg.rgba;
                    this.dom.selectionBox.style.borderColor = cfg.border;
                } else {
                    this.dom.selectionBox.style.backgroundColor = '';
                    this.dom.selectionBox.style.borderColor = '';
                }
                this.dom.selectionBox.style.display = 'block';
                if (this.state.activeTool === 'highlight' && this.state.highlightMode === 'line') {
                    const lineRect = this.computeLineHighlightNormRect(pageCoord.x, pageCoord.y, pageCoord.x);
                    this.dom.selectionBox.style.left = `${lineRect.x * currentW}px`;
                    this.dom.selectionBox.style.top = `${lineRect.y * currentH}px`;
                    this.dom.selectionBox.style.width = '0px';
                    this.dom.selectionBox.style.height = `${lineRect.height * currentH}px`;
                } else {
                    this.dom.selectionBox.style.left = `${pageCoord.x * currentW}px`;
                    this.dom.selectionBox.style.top = `${pageCoord.y * currentH}px`;
                    this.dom.selectionBox.style.width = '0px';
                    this.dom.selectionBox.style.height = '0px';
                }
            } else if (this.state.activeTool === 'transform') {
                const pageCoord = this.getPageNormalizedCoord(e.clientX, e.clientY);
                const hit = this.findAnnotationAt(pageCoord.x, pageCoord.y);
                if (hit) {
                    this.selectAnnotationForResize(hit.id);
                    this.state.transformPendingDeselect = false;
                    this.startMoveOperation(e, hit);
                } else if (this.state.selectedAnnotId) {
                    this.state.transformPendingDeselect = true;
                    const currentSel = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
                    if (currentSel) this.startMoveOperation(e, currentSel);
                } else {
                    this.state.transformPendingDeselect = true;
                }
            }
        }
    }

    handlePointerMove(e) {
        if (e.pointerType === 'mouse' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
            this._lastMouseClientPos = { x: e.clientX, y: e.clientY };
        }
        if (e.pointerType === 'pen' && e.buttons > 0) {
            this.notifyStylusActivity(true);
        }
        if (e.pointerType === 'touch' && this.state.activePenId !== null) return;
        if (!this.state.activePointers.has(e.pointerId)) return;
        this.state.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.state.activePointers.size >= 2) {
            if (e.cancelable) e.preventDefault();
            const pts = Array.from(this.state.activePointers.values());
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            const midX = (pts[0].x + pts[1].x) / 2;
            const midY = (pts[0].y + pts[1].y) / 2;

            if (this.state.prevPinchDist > 0 && dist > 0) {
                const scaleFactor = dist / this.state.prevPinchDist;
                const minZ = this.getMinZoom();
                const newZoom = Math.max(minZ, Math.min(12, this.state.zoom * scaleFactor));
                const k = newZoom / this.state.zoom;

                const rect = this.dom.container.getBoundingClientRect();
                const vx = midX - rect.left;
                const vy = midY - rect.top;
                const prevVx = this.state.prevPinchMidX - rect.left;
                const prevVy = this.state.prevPinchMidY - rect.top;

                this.state.panX = prevVx - (prevVx - this.state.panX) * k;
                this.state.panY = prevVy - (prevVy - this.state.panY) * k;
                this.state.zoom = newZoom;
                this.state.panX += (vx - prevVx);
                this.state.panY += (vy - prevVy);
                this.clampPan();
                this.updateZoomIndicator();
                this.requestTransformUpdate();
            }

            this.state.prevPinchDist = dist;
            this.state.prevPinchMidX = midX;
            this.state.prevPinchMidY = midY;
            if (window.flux && window.flux.scheduleRuntimeSnapshot) {
                window.flux.scheduleRuntimeSnapshot(1000);
            }
            return;
        }

        if (this.state.isPinching || !this.state.isInteracting) return;

        // Touch pan while Highlighter + Palm Rejection are active
        if (this.state.pendingTouchPan && this.state.pendingTouchPan.pointerId === e.pointerId) {
            if (e.cancelable) e.preventDefault();
            const ptp = this.state.pendingTouchPan;
            const totalDist = Math.hypot(e.clientX - ptp.startX, e.clientY - ptp.startY);
            if (!ptp.activated && totalDist > 10) {
                ptp.activated = true;
            }
            if (ptp.activated) {
                this.state.panX += (e.clientX - ptp.lastX);
                this.state.panY += (e.clientY - ptp.lastY);
                this.clampPan();
                this.requestTransformUpdate();
                if (window.flux && window.flux.scheduleRuntimeSnapshot) {
                    window.flux.scheduleRuntimeSnapshot(1000);
                }
            }
            ptp.lastX = e.clientX;
            ptp.lastY = e.clientY;
            return;
        }

        if (this.state.activeTool === 'select') return;

        e.preventDefault();

        const dx = e.clientX - this.state.pointerDownPos.x;
        const dy = e.clientY - this.state.pointerDownPos.y;

        if (this.state.activeTool === 'transform' && this.state.isMovingSelected) {
            const dist = Math.hypot(dx, dy);
            if (dist > 4) {
                this.state.transformPendingDeselect = false;
                this.handleMovePointerMove(e);
            }
            return;
        }

        if (this.state.activeTool === 'pan') {
            this.state.panX = this.state.stageStartPos.x + dx;
            this.state.panY = this.state.stageStartPos.y + dy;
            this.clampPan();
            this.requestTransformUpdate();
            if (window.flux && window.flux.scheduleRuntimeSnapshot) {
                window.flux.scheduleRuntimeSnapshot(1000);
            }
        } else if (this.state.activeTool === 'highlight' && this.state.highlightMode === 'text') {
            if (!this.state.textHighlightStartAnchor) {
                this.state.textHighlightStartAnchor = this.findNearestPdfTextAnchor(e.clientX, e.clientY);
                return;
            }
            const endAnchor = this.findNearestPdfTextAnchor(e.clientX, e.clientY);
            if (!endAnchor) return;
            const rects = this.computePdfTextHighlightRects(this.state.textHighlightStartAnchor, endAnchor);
            this.state.textHighlightPreviewRects = rects;
            this.renderPdfTextHighlightPreview(rects);
        } else if (this.state.activeTool === 'highlight' || this.state.activeTool === 'eraser') {
            if (!this.state.drawStartNorm) return;
            const currentNorm = this.getPageNormalizedCoord(e.clientX, e.clientY);
            let minX, minY, width, height;
            if (this.state.activeTool === 'highlight' && this.state.highlightMode === 'line') {
                const lineRect = this.computeLineHighlightNormRect(this.state.drawStartNorm.x, this.state.drawStartNorm.y, currentNorm.x);
                minX = lineRect.x;
                minY = lineRect.y;
                width = lineRect.width;
                height = lineRect.height;
            } else {
                minX = Math.min(this.state.drawStartNorm.x, currentNorm.x);
                minY = Math.min(this.state.drawStartNorm.y, currentNorm.y);
                width = Math.abs(currentNorm.x - this.state.drawStartNorm.x);
                height = Math.abs(currentNorm.y - this.state.drawStartNorm.y);
            }

            const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
            const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

            this.dom.selectionBox.style.left = `${minX * currentW}px`;
            this.dom.selectionBox.style.top = `${minY * currentH}px`;
            this.dom.selectionBox.style.width = `${width * currentW}px`;
            this.dom.selectionBox.style.height = `${height * currentH}px`;
        }
    }

    handlePointerUp(e) {
        if (e.pointerType === 'pen' && this.state.activePenId === e.pointerId) {
            this.state.activePenId = null;
            this.state.lastPenActivityTime = Date.now();
        }
        this.state.activePointers.delete(e.pointerId);

        if (this.state.pendingTouchPan && this.state.pendingTouchPan.pointerId === e.pointerId) {
            this.state.pendingTouchPan = null;
            this.state.isInteracting = false;
            return;
        }

        if (e.pointerType === 'touch' && this.state.isTouchHighlightTentative) {
            this.state.isTouchHighlightTentative = false;
        }

        if (this.state.isPinching) {
            if (this.state.activePointers.size === 0) {
                this.state.isPinching = false;
                this._lastPinchEndTime = Date.now();
                this.state.prevPinchDist = 0;
                this.state.isInteracting = false;
                this.state.transformPendingDeselect = false;
                this.state.highlightToolPendingDeselect = false;
                this.dom.selectionBox.style.display = 'none';
                if (Math.abs(this.state.zoom - (this.state.renderedZoom || 1)) > 0.005) {
                    this.renderPage(this.state.currentPage);
                } else {
                    this.updateTransform();
                }
            } else {
                this.state.prevPinchDist = 0;
            }
            return;
        }

        if (!this.state.isInteracting) return;
        this.state.isInteracting = false;

        const distDragged = Math.hypot(e.clientX - this.state.pointerDownPos.x, e.clientY - this.state.pointerDownPos.y);

        if (this.state.activeTool === 'transform') {
            if (this.state.transformPendingDeselect) {
                if (distDragged < 8) {
                    this.selectAnnotationForResize(null);
                }
                this.state.isMovingSelected = false;
                this.state.resizeInitialBounds = null;
                this.state.transformPendingDeselect = false;
            } else if (this.state.isMovingSelected) {
                const selectedAnnot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
                this.finishMoveOperation();
                if (distDragged < 6 && selectedAnnot && selectedAnnot.type === 'text') {
                    const now = Date.now();
                    if (this.state.lastTextTapId === selectedAnnot.id && (now - this.state.lastTextTapTime) < 320) {
                        this.state.lastTextTapId = null;
                        this.state.lastTextTapTime = 0;
                        this.openTextModal(selectedAnnot.id);
                    } else {
                        this.state.lastTextTapId = selectedAnnot.id;
                        this.state.lastTextTapTime = now;
                    }
                }
            }
            return;
        }

        if (this.state.activeTool === 'highlight' && this.state.highlightMode === 'text') {
            if (this.state.textHighlightStartAnchor) {
                const endAnchor = this.findNearestPdfTextAnchor(e.clientX, e.clientY);
                const rects = endAnchor
                    ? this.computePdfTextHighlightRects(this.state.textHighlightStartAnchor, endAnchor)
                    : this.state.textHighlightPreviewRects;
                if (rects && rects.length > 0) {
                    this.pushHistoryState();
                    for (let i = 0; i < rects.length; i++) {
                        const r = rects[i];
                        this.state.annotations.push({
                            id: 'hl_' + Date.now() + '_' + i + '_' + Math.random().toString(36).substr(2, 5),
                            type: 'highlight',
                            highlightMode: 'text',
                            page: this.state.currentPage,
                            x: r.x,
                            y: r.y,
                            width: r.width,
                            height: r.height,
                            color: this.state.highlightColor
                        });
                    }
                    this.renderAnnotations();
                    this.selectAnnotationForResize(null);
                    this.saveAnnotations();
                } else if (distDragged <= 5) {
                    const pageCoord = this.getPageNormalizedCoord(e.clientX, e.clientY);
                    const hit = this.findAnnotationAt(pageCoord.x, pageCoord.y);
                    if (hit && hit.type === 'highlight') {
                        this.selectAnnotationForResize(hit.id);
                    } else {
                        this.selectAnnotationForResize(null);
                    }
                }
            }
            this.clearTextHighlightPreview();
            this.state.drawStartNorm = null;
        } else if (this.state.activeTool === 'highlight') {
            this.dom.selectionBox.style.display = 'none';
            if (distDragged > 5 && this.state.drawStartNorm) {
                const currentNorm = this.getPageNormalizedCoord(e.clientX, e.clientY);
                const isLineMode = this.state.highlightMode === 'line';
                let minX, minY, width, height;

                if (isLineMode) {
                    const lineRect = this.computeLineHighlightNormRect(this.state.drawStartNorm.x, this.state.drawStartNorm.y, currentNorm.x);
                    minX = lineRect.x;
                    minY = lineRect.y;
                    width = lineRect.width;
                    height = lineRect.height;
                } else {
                    minX = Math.min(this.state.drawStartNorm.x, currentNorm.x);
                    minY = Math.min(this.state.drawStartNorm.y, currentNorm.y);
                    width = Math.abs(currentNorm.x - this.state.drawStartNorm.x);
                    height = Math.abs(currentNorm.y - this.state.drawStartNorm.y);
                }

                if (width > 0.0005 && height > 0) {
                    this.pushHistoryState();
                    const newHighlight = {
                        id: 'hl_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
                        type: 'highlight',
                        page: this.state.currentPage,
                        x: minX,
                        y: minY,
                        width: width,
                        height: height,
                        color: this.state.highlightColor
                    };
                    if (isLineMode) {
                        newHighlight.highlightMode = 'line';
                    }
                    this.state.annotations.push(newHighlight);
                    this.renderAnnotations();
                    this.selectAnnotationForResize(newHighlight.id);
                    this.saveAnnotations();
                }
            } else if (distDragged <= 5) {
                const pageCoord = this.getPageNormalizedCoord(e.clientX, e.clientY);
                const hit = this.findAnnotationAt(pageCoord.x, pageCoord.y);
                if (hit && hit.type === 'highlight') {
                    this.selectAnnotationForResize(hit.id);
                } else {
                    this.selectAnnotationForResize(null);
                }
            }
            this.state.drawStartNorm = null;
        } else if (this.state.activeTool === 'eraser') {
            this.dom.selectionBox.style.display = 'none';
            if (distDragged > 5 && this.state.drawStartNorm) {
                const currentNorm = this.getPageNormalizedCoord(e.clientX, e.clientY);
                const minX = Math.min(this.state.drawStartNorm.x, currentNorm.x);
                const minY = Math.min(this.state.drawStartNorm.y, currentNorm.y);
                const width = Math.abs(currentNorm.x - this.state.drawStartNorm.x);
                const height = Math.abs(currentNorm.y - this.state.drawStartNorm.y);
                const eraserRect = { x: minX, y: minY, width, height };

                const prevCount = this.state.annotations.length;
                const pageW = this.state.pageWidth || 600;
                const pageH = this.state.pageHeight || 800;

                const newAnnots = this.state.annotations.filter(ann => {
                    if (ann.page !== this.state.currentPage) return true;
                    let annotRect;
                    if (ann.type === 'highlight' || ann.type === 'text') {
                        annotRect = { x: ann.x, y: ann.y, width: ann.width, height: ann.height };
                    } else if (ann.type === 'comment') {
                        const annSize = ann.width ? ann.width * pageW : (ann.height ? ann.height * pageH : 18);
                        const annW = annSize / pageW;
                        const annH = annSize / pageH;
                        annotRect = { x: ann.x - annW / 2, y: ann.y - annH / 2, width: annW, height: annH };
                    }
                    return !this.rectsIntersect(eraserRect, annotRect);
                });

                if (newAnnots.length < prevCount) {
                    this.pushHistoryState();
                    this.state.annotations = newAnnots;
                    if (this.state.selectedAnnotId && !newAnnots.some(a => a.id === this.state.selectedAnnotId)) {
                        this.state.selectedAnnotId = null;
                        this.updateResizeBox();
                    }
                    this.renderAnnotations();
                    this.saveAnnotations();
                }
            }
            this.state.drawStartNorm = null;
        } else if (this.state.activeTool === 'comment') {
            if (distDragged < 8 && this.isPointInsideWrapper(e.clientX, e.clientY)) {
                const pageCoord = this.getPageNormalizedCoord(e.clientX, e.clientY);
                this.state.pendingCommentCoord = pageCoord;
                this.openCommentModal(null, '');
            }
        } else if (this.state.activeTool === 'text') {
            if (distDragged < 8 && this.isPointInsideWrapper(e.clientX, e.clientY)) {
                const pageCoord = this.getPageNormalizedCoord(e.clientX, e.clientY);
                const hit = this.findAnnotationAt(pageCoord.x, pageCoord.y);
                if (hit && hit.type === 'text') {
                    this.openTextModal(hit.id);
                } else {
                    this.state.pendingTextCoord = pageCoord;
                    this.openTextModal(null);
                }
            }
        } else {
            this.tryHandleEdgePageTap(e, distDragged);
        }
    }

    handlePointerCancel(e) {
        if (e.pointerType === 'pen' && this.state.activePenId === e.pointerId) {
            this.state.activePenId = null;
            this.state.lastPenActivityTime = Date.now();
        }
        if (e.pointerType === 'touch' && this.state.isTouchHighlightTentative) {
            this.abortTentativeTouchHighlight();
        }
        if (this.state.pendingTouchPan && this.state.pendingTouchPan.pointerId === e.pointerId) {
            this.state.pendingTouchPan = null;
        }
        this.state.activePointers.delete(e.pointerId);
        if (this.state.activePointers.size === 0) {
            this.state.isPinching = false;
            this.state.prevPinchDist = 0;
            this.state.isInteracting = false;
            this.state.isMovingSelected = false;
            this.state.transformPendingDeselect = false;
            this.state.highlightToolPendingDeselect = false;
            this.state.drawStartNorm = null;
            this.clearTextHighlightPreview();
            if (this.dom.selectionBox) this.dom.selectionBox.style.display = 'none';
        }
    }

    handleWheel(e) {
        const toolbar = e.target.closest('.pdf-toolbar');
        if (toolbar) {
            if (toolbar.scrollWidth > toolbar.clientWidth) {
                e.preventDefault();
                toolbar.scrollLeft += (e.deltaX || e.deltaY);
            }
            return;
        }

        this._clearRestoreViewGuard();
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) {
            if (this._isTrackpadGesturing || (this._lastGestureEventTime && Date.now() - this._lastGestureEventTime < 120)) {
                return;
            }
            const deltaY = e.deltaMode === 1 ? e.deltaY * 16 : (e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY);
            const zoomFactor = Math.max(0.82, Math.min(1.22, Math.exp(-deltaY * 0.008)));
            this.zoomAtPoint(zoomFactor, e.clientX, e.clientY);
        } else if (e.shiftKey) {
            this.state.panX -= e.deltaY || e.deltaX;
            this.clampPan();
            this.requestTransformUpdate();
            if (window.flux && window.flux.scheduleRuntimeSnapshot) {
                window.flux.scheduleRuntimeSnapshot(1000);
            }
        } else {
            this.state.panX -= e.deltaX;
            this.state.panY -= e.deltaY;
            this.clampPan();
            this.requestTransformUpdate();
            if (window.flux && window.flux.scheduleRuntimeSnapshot) {
                window.flux.scheduleRuntimeSnapshot(1000);
            }
        }
    }

    isTouchScreenGestureActive() {
        if (this.state.isPinching || this.state.activePointers.size > 0) return true;
        return !!(window.__fluxLastTouchTime && (Date.now() - window.__fluxLastTouchTime) < 800);
    }

    getGestureClientPoint(e) {
        if (typeof e.clientX === 'number' && typeof e.clientY === 'number' && (e.clientX !== 0 || e.clientY !== 0)) {
            return { x: e.clientX, y: e.clientY };
        }
        if (this._lastMouseClientPos) {
            return this._lastMouseClientPos;
        }
        const rect = this.dom.container.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }

    handleGestureStart(e) {
        if (!this.pdfDoc) return;
        if (e.target && e.target.closest('.pdf-toolbar, .pdf-header, .modal-overlay')) return;
        this._clearRestoreViewGuard();
        if (e.cancelable) e.preventDefault();
        if (this.isTouchScreenGestureActive()) return;
        this._isTrackpadGesturing = true;
        this._gestureLastScale = (typeof e.scale === 'number' && Number.isFinite(e.scale) && e.scale > 0) ? e.scale : 1;
        this._lastGestureEventTime = Date.now();
    }

    handleGestureChange(e) {
        if (!this.pdfDoc) return;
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
        this.zoomAtPoint(factor, pt.x, pt.y);
    }

    handleGestureEnd(e) {
        if (!this.pdfDoc) return;
        if (e.cancelable) e.preventDefault();
        if (!this._isTrackpadGesturing) return;
        this._isTrackpadGesturing = false;
        this._gestureLastScale = 1;
        this._lastGestureEventTime = Date.now();
        this.scheduleReRender(150);
    }

    setupPointerEvents() {
        this.dom.container.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
        window.addEventListener('pointermove', (e) => this.handlePointerMove(e));
        window.addEventListener('pointerup', (e) => this.handlePointerUp(e));
        window.addEventListener('pointercancel', (e) => this.handlePointerCancel(e));

        this.dom.container.addEventListener('wheel', (e) => this.handleWheel(e), { passive: false });
        this.dom.container.addEventListener('gesturestart', (e) => this.handleGestureStart(e), { passive: false });
        this.dom.container.addEventListener('gesturechange', (e) => this.handleGestureChange(e), { passive: false });
        this.dom.container.addEventListener('gestureend', (e) => this.handleGestureEnd(e), { passive: false });

        this.dom.container.addEventListener('touchend', (e) => {
            if (e.touches && e.touches.length === 0) this.clearAllTouchState();
        }, { passive: true });
        this.dom.container.addEventListener('touchcancel', (e) => {
            if (e.touches && e.touches.length === 0) this.clearAllTouchState();
        }, { passive: true });
        this.dom.container.addEventListener('touchstart', (e) => {
            if (e.touches && e.touches.length === 1 && this.state.activePointers.size > 1) this.clearAllTouchState();
        }, { passive: true });
    }

    setupResizeBoxEvents() {
        if (!this.dom.resizeBox) return;

        this.dom.resizeBox.querySelectorAll('.resize-handle').forEach((handleEl) => {
            handleEl.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (window.getSelection) {
                    const sel = window.getSelection();
                    if (sel && sel.removeAllRanges) sel.removeAllRanges();
                }
                const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
                if (!annot) return;

                this.state.isResizing = true;
                this.state.activeResizeHandle = handleEl.dataset.handle;
                this.state.resizeStartClient = { x: e.clientX, y: e.clientY };
                this.state.hasPushedHistoryForDrag = false;

                const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
                const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

                let left, top, width, height;
                if (annot.type === 'highlight' || annot.type === 'text') {
                    left = annot.x * currentW;
                    top = annot.y * currentH;
                    width = annot.width * currentW;
                    height = annot.height * currentH;
                } else {
                    const curSize = annot.width ? annot.width * currentW : (annot.height ? annot.height * currentH : 18 * (this.state.renderedZoom || this.state.zoom || 1));
                    left = annot.x * currentW - curSize / 2;
                    top = annot.y * currentH - curSize / 2;
                    width = curSize;
                    height = curSize;
                }
                this.state.resizeInitialBounds = { left, top, width, height };

                if (handleEl.setPointerCapture) {
                    try { handleEl.setPointerCapture(e.pointerId); } catch (_) { }
                }
            });

            handleEl.addEventListener('pointermove', (e) => {
                if (!this.state.isResizing) return;
                e.preventDefault();
                e.stopPropagation();
                this.handleResizePointerMove(e);
            });

            handleEl.addEventListener('pointerup', (e) => {
                if (!this.state.isResizing) return;
                e.stopPropagation();
                this.finishResizeOperation();
                if (handleEl.releasePointerCapture) {
                    try { handleEl.releasePointerCapture(e.pointerId); } catch (_) { }
                }
            });

            handleEl.addEventListener('pointercancel', () => {
                if (!this.state.isResizing) return;
                this.finishResizeOperation();
            });
        });

        this.dom.resizeBox.addEventListener('pointerdown', (e) => {
            if (e.target.classList.contains('resize-handle')) return;
            if (this.state.activeTool !== 'transform') return;
            e.preventDefault();
            e.stopPropagation();
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }
            const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
            if (!annot) return;

            this.state.transformPendingDeselect = false;
            this.startMoveOperation(e, annot);

            if (this.dom.resizeBox.setPointerCapture) {
                try { this.dom.resizeBox.setPointerCapture(e.pointerId); } catch (_) { }
            }
        });

        this.dom.resizeBox.addEventListener('dblclick', (e) => {
            if (e.target.classList.contains('resize-handle')) return;
            if (this.state.activeTool !== 'transform') return;
            const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
            if (annot && annot.type === 'text') {
                e.preventDefault();
                e.stopPropagation();
                this.openTextModal(annot.id);
            }
        });

        this.dom.resizeBox.addEventListener('pointermove', (e) => {
            if (!this.state.isMovingSelected) return;
            e.preventDefault();
            e.stopPropagation();
            this.handleMovePointerMove(e);
        });

        this.dom.resizeBox.addEventListener('pointerup', (e) => {
            if (!this.state.isMovingSelected) return;
            e.stopPropagation();
            this.finishMoveOperation();
            if (this.dom.resizeBox.releasePointerCapture) {
                try { this.dom.resizeBox.releasePointerCapture(e.pointerId); } catch (_) { }
            }
        });

        this.dom.resizeBox.addEventListener('pointercancel', () => {
            if (!this.state.isMovingSelected) return;
            this.finishMoveOperation();
        });
    }

    exportAnnotatedPDF() {
        return FluxPdfExporter.exportAnnotatedPDF(this);
    }
}

Object.assign(
    FluxPdfViewer.prototype,
    window.FluxPdfSearch || {},
    window.FluxPdfAnnotations || {}
);

FluxPdfViewer.HIGHLIGHT_COLORS = FluxPdfExporter.HIGHLIGHT_COLORS;
FluxPdfViewer.createCommentAppearanceStream = FluxPdfExporter.createCommentAppearanceStream;
FluxPdfViewer.applyAnnotationsToPdf = FluxPdfExporter.applyAnnotationsToPdf;

window.FluxPdfViewer = FluxPdfViewer;