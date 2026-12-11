/**
 * @class FluxPdfViewer
 * @description Manages the PDF overlay interface seamlessly integrating Lens functionality.
 * Features:
 * - PDF Rendering using pdf.js (double-buffering for performance)
 * - PDF-Lib for saving annotations to PDF native streams
 * - Highlights and Comments
 * - Infinite Canvas Zoom and Pan
 */
class FluxPdfViewer {
    constructor() {
        this.dom = {
            overlay: document.getElementById('pdf-viewer-overlay'),
            header: document.querySelector('.pdf-header'),
            headerLeft: document.querySelector('.pdf-header-left'),
            windowControls: document.querySelector('.pdf-window-controls'),
            btnCoverTopbar: document.getElementById('btn-cover-topbar-pdf'),
            container: document.querySelector('.pdf-container'),
            wrapper: document.querySelector('.pdf-canvas-wrapper'),

            canvas: document.getElementById('pdf-render-canvas'),
            textLayer: document.getElementById('pdf-text-layer'),
            searchLayer: document.getElementById('pdf-search-layer'),
            annotationLayer: document.getElementById('pdf-annotation-layer'),
            textHighlightPreview: document.getElementById('pdf-text-highlight-preview'),
            selectionBox: document.getElementById('pdf-selection-box'),
            resizeBox: document.getElementById('pdf-resize-box'),

            bottomToolbar: document.getElementById('toolbar'),

            title: document.getElementById('pdf-viewer-title'),
            indicator: document.getElementById('pdf-page-indicator'),
            btnSearch: document.getElementById('btn-search-pdf'),
            searchBar: document.getElementById('pdf-search-bar'),
            searchInput: document.getElementById('pdf-search-input'),
            searchCount: document.getElementById('pdf-search-count'),
            btnSearchPrev: document.getElementById('btn-pdf-search-prev'),
            btnSearchNext: document.getElementById('btn-pdf-search-next'),
            btnSearchClose: document.getElementById('btn-pdf-search-close'),
            btnClose: document.getElementById('btn-close-pdf'),
            btnMinimize: document.getElementById('btn-minimize-pdf'),
            btnExport: document.getElementById('btn-export-pdf'),
            btnZoomMenu: document.getElementById('btn-zoom-menu-pdf'),
            zoomPopover: document.getElementById('pdf-zoom-popover'),
            btnZoomIn: document.getElementById('btn-pdf-zoom-in'),
            btnZoomOut: document.getElementById('btn-pdf-zoom-out'),
            zoomLevel: document.getElementById('pdf-zoom-level'),
            btnFitWidth: document.getElementById('btn-fit-width-pdf'),
            btnFitHeight: document.getElementById('btn-fit-height-pdf'),
            btnSplit: document.getElementById('btn-split-pdf'),
            btnFullscreen: document.getElementById('btn-fullscreen-pdf'),
            btnPrev: document.getElementById('btn-pdf-prev'),
            btnNext: document.getElementById('btn-pdf-next'),
            pill: document.getElementById('pdf-minimized-pill'),
            pillTitle: document.getElementById('pdf-pill-title'),
            toolBtns: document.querySelectorAll('.pdf-tool-btn'),

            commentSizeControl: document.getElementById('pdf-comment-size-control'),
            commentSizeInput: document.getElementById('input-comment-size'),
            btnCommentSizeMinus: document.getElementById('btn-comment-size-minus'),
            btnCommentSizePlus: document.getElementById('btn-comment-size-plus'),

            highlightSizeControl: document.getElementById('pdf-highlight-size-control'),
            hlWidthInput: document.getElementById('input-hl-width'),
            btnHlWidthMinus: document.getElementById('btn-hl-width-minus'),
            btnHlWidthPlus: document.getElementById('btn-hl-width-plus'),
            hlSelHeightInput: document.getElementById('input-hl-sel-height'),
            btnHlSelHeightMinus: document.getElementById('btn-hl-sel-height-minus'),
            btnHlSelHeightPlus: document.getElementById('btn-hl-sel-height-plus'),

            gotoModal: document.getElementById('pdf-goto-modal'),
            gotoInput: document.getElementById('input-goto-page'),
            gotoConfirm: document.getElementById('btn-confirm-goto'),
            gotoClose: document.getElementById('btn-close-goto'),
            gotoRangeText: document.getElementById('goto-page-range'),

            optionsModal: document.getElementById('pdf-options-modal'),
            btnCloseOptions: document.getElementById('btn-close-pdf-options'),
            optionsFilename: document.getElementById('pdf-options-filename'),
            coverTopbarStatus: document.getElementById('pdf-cover-topbar-status'),

            commentModal: document.getElementById('pdf-comment-modal'),
            commentTextarea: document.getElementById('pdf-comment-textarea'),
            commentSave: document.getElementById('btn-save-pdf-comment'),
            commentClose: document.getElementById('btn-close-pdf-comment'),

            highlightModeSection: document.getElementById('pdf-highlight-mode-section'),
            btnHlText: document.getElementById('btn-pdf-hl-text'),
            btnHlLine: document.getElementById('btn-pdf-hl-line'),
            btnHlRect: document.getElementById('btn-pdf-hl-rect'),
            btnHlHeight: document.getElementById('btn-pdf-hl-height'),
            hlHeightBtnLabel: document.getElementById('pdf-hl-height-btn-label'),
            highlightHeightPopup: document.getElementById('pdf-highlight-height-popup'),
            hlHeightInput: document.getElementById('input-hl-height'),
            btnHlHeightMinus: document.getElementById('btn-hl-height-minus'),
            btnHlHeightPlus: document.getElementById('btn-hl-height-plus'),

            highlightColorSection: document.getElementById('pdf-highlight-color-section'),
            btnHighlightColor: document.getElementById('btn-pdf-highlight-color'),
            highlightColorDot: document.getElementById('pdf-highlight-color-dot'),
            highlightColorPopup: document.getElementById('pdf-highlight-color-popup'),
            hlColorOpts: document.querySelectorAll('.pdf-hl-color-opt')
        };

        this.pdfDoc = null;
        this._activePage = null;
        this.loadingTask = null;
        this.elementId = null;
        this.assetId = null;
        this.fileName = "Document.pdf";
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
            activeTool: 'select',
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
            moveToolPendingDeselect: false,
            resizeToolPendingDeselect: false,
            highlightToolPendingDeselect: false,
            hasPushedHistoryForDrag: false,
            activeResizeHandle: null,
            resizeStartClient: { x: 0, y: 0 },
            resizeInitialBounds: null
        };

        const savedNavDelay = parseInt(localStorage.getItem('flux-pdf-nav-delay'), 10);
        this.navHideDelaySec = Number.isFinite(savedNavDelay) ? Math.min(15, Math.max(0, savedNavDelay)) : 3;
        this.renderDebounceTimer = null;
        this.navHideTimer = null;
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
                this.changeCommentSize(-4);
            });
        }
        if (this.dom.btnCommentSizePlus) {
            this.dom.btnCommentSizePlus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeCommentSize(4);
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

        [this.dom.headerLeft, this.dom.windowControls].forEach((scrollTarget) => {
            if (scrollTarget) {
                scrollTarget.addEventListener('wheel', (e) => {
                    if (scrollTarget.scrollWidth > scrollTarget.clientWidth) {
                        e.preventDefault();
                        scrollTarget.scrollLeft += (e.deltaX || e.deltaY);
                    }
                }, { passive: false });
            }
        });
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
                if (!e.target.closest('.pdf-toolbar, .pdf-header, .pdf-search-bar, .pdf-zoom-popover, .modal-overlay, .pdf-comment-size-control, .pdf-highlight-color-control, .pdf-highlight-height-control, .pdf-highlight-size-control')) {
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
        this.setToolbarPosition(this.state.toolbarPosition);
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

                const isTouch = (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
                    /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
                const isTypingInEditor = document.activeElement && document.activeElement.closest('.editor-overlay');
                const skipKeyboardFlip = isTouch &&
                    (document.body.classList.contains('editor-keyboard-open') || isTypingInEditor) &&
                    this._lastPdfViewportWidth &&
                    Math.abs(w - this._lastPdfViewportWidth) < 20;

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
                this.clampPan();
                this.updateTransform();
                this.updateResizeBox();
                this.updateSplitIcon();
                if (this.isZoomPopoverOpen()) this.positionZoomPopover();
                this.scheduleReRender(180);
            } else {
                this.updateSplitIcon();
            }
        };

        const delayedSync = () => {
            syncPdfOrientationLayout();
            setTimeout(syncPdfOrientationLayout, 100);
            setTimeout(syncPdfOrientationLayout, 300);
            setTimeout(syncPdfOrientationLayout, 500);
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
            if (!document.hidden && document.visibilityState === 'visible') {
                delayedSync();
            }
        });
        window.addEventListener('pageshow', delayedSync);
        window.addEventListener('focus', delayedSync);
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
        if (window.flux && window.flux.scheduleAutoSave) {
            window.flux.scheduleAutoSave();
        }
    }

    selectTool(tool) {
        this.clearAllTouchState();
        if (tool === 'highlighter') tool = 'highlight';
        this.state.activeTool = tool;
        this.dom.toolBtns.forEach(btn => {
            const btnTool = btn.getAttribute('data-pdf-tool');
            const isMatch = btnTool === tool || (tool === 'highlight' && btnTool === 'highlighter');
            btn.classList.toggle('active', isMatch);
        });

        if (this.dom.container) {
            this.dom.container.classList.remove('tool-select', 'tool-pan', 'tool-move', 'tool-highlight', 'tool-comment', 'tool-resize', 'tool-eraser');
            if (tool && (tool === 'select' || tool === 'pan' || tool === 'move' || tool === 'highlight' || tool === 'comment' || tool === 'resize' || tool === 'eraser')) {
                this.dom.container.classList.add(`tool-${tool}`);
            }
        }

        if (tool !== 'select' && window.getSelection) {
            const sel = window.getSelection();
            if (sel && sel.removeAllRanges) sel.removeAllRanges();
        }

        if (tool !== 'resize' && tool !== 'move') {
            this.selectAnnotationForResize(null);
        } else {
            this.updateResizeBox();
        }
        this.updateCommentSizeControl();
        this.syncHighlightColorVisibility();
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    setupHighlightColorEvents() {
        if (this.dom.btnHighlightColor) {
            this.dom.btnHighlightColor.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closeHighlightHeightPopup();
                this.toggleHighlightColorPopup();
            });
            this.dom.btnHighlightColor.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnHighlightColor.addEventListener('mousedown', (e) => e.stopPropagation());
        }

        if (this.dom.highlightColorPopup) {
            this.dom.highlightColorPopup.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.highlightColorPopup.addEventListener('mousedown', (e) => e.stopPropagation());
        }

        if (this.dom.hlColorOpts) {
            this.dom.hlColorOpts.forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const color = btn.getAttribute('data-color');
                    if (color) {
                        this.setHighlightColor(color);
                        this.closeHighlightColorPopup();
                    }
                });
            });
        }

        window.addEventListener('click', (e) => {
            if (this.dom.highlightColorPopup && !this.dom.highlightColorPopup.classList.contains('hidden')) {
                if (!e.target.closest('#pdf-highlight-color-popup, #btn-pdf-highlight-color')) {
                    this.closeHighlightColorPopup();
                }
            }
        });

        this.updateHighlightColorUI();
    }

    setupHighlightModeEvents() {
        if (this.dom.btnHlText) {
            this.dom.btnHlText.addEventListener('click', (e) => {
                e.stopPropagation();
                this.setHighlightMode('text');
            });
            this.dom.btnHlText.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnHlText.addEventListener('mousedown', (e) => e.stopPropagation());
        }

        if (this.dom.btnHlLine) {
            this.dom.btnHlLine.addEventListener('click', (e) => {
                e.stopPropagation();
                this.setHighlightMode('line');
            });
            this.dom.btnHlLine.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnHlLine.addEventListener('mousedown', (e) => e.stopPropagation());
        }

        if (this.dom.btnHlRect) {
            this.dom.btnHlRect.addEventListener('click', (e) => {
                e.stopPropagation();
                this.setHighlightMode('rect');
            });
            this.dom.btnHlRect.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnHlRect.addEventListener('mousedown', (e) => e.stopPropagation());
        }

        if (this.dom.btnHlHeight) {
            this.dom.btnHlHeight.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closeHighlightColorPopup();
                this.toggleHighlightHeightPopup();
            });
            this.dom.btnHlHeight.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.btnHlHeight.addEventListener('mousedown', (e) => e.stopPropagation());
        }

        if (this.dom.highlightHeightPopup) {
            this.dom.highlightHeightPopup.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.highlightHeightPopup.addEventListener('mousedown', (e) => e.stopPropagation());
        }

        if (this.dom.btnHlHeightMinus) {
            this.dom.btnHlHeightMinus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeHighlightLineHeight(-1);
            });
        }

        if (this.dom.btnHlHeightPlus) {
            this.dom.btnHlHeightPlus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeHighlightLineHeight(1);
            });
        }

        if (this.dom.hlHeightInput) {
            this.bindDirectSizeInput(
                this.dom.hlHeightInput,
                () => this.state.highlightLineHeight || 16,
                (val, pushHist) => this.applyHighlightLineHeightPx(val, pushHist),
                () => Math.max(120, Math.round(this.state.pageHeight || 800))
            );
        }

        window.addEventListener('click', (e) => {
            if (this.dom.highlightHeightPopup && !this.dom.highlightHeightPopup.classList.contains('hidden')) {
                if (!e.target.closest('#pdf-highlight-height-popup, #btn-pdf-hl-height')) {
                    this.closeHighlightHeightPopup();
                }
            }
        });

        this.updateHighlightModeUI();
        this.updateHighlightHeightUI();
    }

    setHighlightMode(mode) {
        const validMode = (mode === 'line' || mode === 'text') ? mode : 'rect';
        this.state.highlightMode = validMode;
        localStorage.setItem('flux-pdf-highlight-mode', validMode);
        if (validMode !== 'line') {
            this.closeHighlightHeightPopup();
        }
        this.clearTextHighlightPreview();
        this.updateHighlightModeUI();
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    updateHighlightModeUI() {
        const mode = this.state.highlightMode;
        const isLine = mode === 'line';
        const isText = mode === 'text';
        const isRect = !isLine && !isText;
        if (this.dom.btnHlText) this.dom.btnHlText.classList.toggle('active', isText);
        if (this.dom.btnHlLine) this.dom.btnHlLine.classList.toggle('active', isLine);
        if (this.dom.btnHlRect) this.dom.btnHlRect.classList.toggle('active', isRect);
        if (this.dom.btnHlHeight) this.dom.btnHlHeight.classList.toggle('hidden', !isLine);
        if (this.dom.container) {
            this.dom.container.classList.toggle('hl-mode-text', isText);
        }
    }

    changeHighlightLineHeight(delta) {
        if (this.dom.hlHeightInput && document.activeElement === this.dom.hlHeightInput) {
            this.dom.hlHeightInput.blur();
        }
        const cur = this.state.highlightLineHeight || 16;
        const nextVal = delta < 0 ? Math.max(4, cur + delta) : Math.min(120, cur + delta);
        if (nextVal === cur) return;
        this.applyHighlightLineHeightPx(nextVal, true);
    }

    applyHighlightLineHeightPx(val, pushHistory = true) {
        const pageH = this.state.pageHeight || 800;
        const maxPx = Math.max(120, Math.round(pageH));
        const target = Math.min(maxPx, Math.max(1, Math.round(val)));
        this.state.highlightLineHeight = target;
        localStorage.setItem('flux-pdf-highlight-line-height', String(target));

        if (this.state.selectedAnnotId) {
            const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
            if (annot && annot.type === 'highlight' && annot.highlightMode === 'line') {
                const nextNormH = Math.min(1, target / pageH);
                const centerY = annot.y + annot.height / 2;
                if (pushHistory) this.pushHistoryState();
                annot.height = nextNormH;
                annot.y = Math.max(0, Math.min(1 - nextNormH, centerY - nextNormH / 2));
                this.renderAnnotations();
                this.updateResizeBox();
                this.saveAnnotations();
                this.syncHistoryUI();
            }
        }

        this.updateHighlightHeightUI();
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot(1000);
        }
    }

    updateHighlightHeightUI() {
        const val = this.state.highlightLineHeight || 16;
        const label = `${val}px`;
        if (this.dom.hlHeightBtnLabel) this.dom.hlHeightBtnLabel.textContent = label;
        if (this.dom.hlHeightInput && document.activeElement !== this.dom.hlHeightInput) {
            this.dom.hlHeightInput.value = val;
        }
        if (this.dom.btnHlHeightMinus) this.dom.btnHlHeightMinus.disabled = val <= 4;
        if (this.dom.btnHlHeightPlus) this.dom.btnHlHeightPlus.disabled = val >= 120;
    }

    toggleHighlightHeightPopup() {
        if (!this.dom.highlightHeightPopup) return;
        if (this.dom.highlightHeightPopup.classList.contains('hidden')) {
            this.updateHighlightHeightUI();
            this.dom.highlightHeightPopup.classList.remove('hidden');
        } else {
            this.closeHighlightHeightPopup();
        }
    }

    closeHighlightHeightPopup() {
        if (!this.dom.highlightHeightPopup) return;
        this.dom.highlightHeightPopup.classList.add('hidden');
    }

    bindDirectSizeInput(inputEl, getCurrentPx, applyPx, getMaxPx) {
        if (!inputEl) return;

        inputEl.addEventListener('focus', () => {
            this._sizeInputHistory = {
                before: JSON.stringify(this.state.annotations),
                pushed: false
            };
            try { inputEl.select(); } catch (_) {}
        });

        inputEl.addEventListener('input', () => {
            const raw = inputEl.value.trim();
            if (!raw) return;
            const parsed = parseFloat(raw);
            if (!Number.isFinite(parsed) || parsed < 1) return;
            const maxPx = getMaxPx ? getMaxPx() : 4000;
            const target = Math.min(maxPx, Math.max(1, Math.round(parsed)));
            const pushNow = !this._sizeInputHistory.pushed;
            if (pushNow) {
                this._sizeInputHistory.pushed = true;
            }
            applyPx(target, pushNow);
        });

        const commit = () => {
            const raw = inputEl.value.trim();
            const parsed = parseFloat(raw);
            const fallback = getCurrentPx();
            const maxPx = getMaxPx ? getMaxPx() : 4000;
            const target = Number.isFinite(parsed)
                ? Math.min(maxPx, Math.max(1, Math.round(parsed)))
                : fallback;
            const pushNow = !this._sizeInputHistory.pushed && target !== fallback;
            if (pushNow) {
                this._sizeInputHistory.pushed = true;
            }
            if (target !== fallback || !raw) {
                applyPx(target, pushNow);
            }
            inputEl.value = getCurrentPx();
        };

        inputEl.addEventListener('change', commit);
        inputEl.addEventListener('blur', commit);
        inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                commit();
                inputEl.blur();
            }
        });
    }

    computeLineHighlightNormRect(startX, startY, currentX) {
        const pageH = this.state.pageHeight || 800;
        const linePx = Math.max(1, this.state.highlightLineHeight || 16);
        const normH = Math.min(1, linePx / pageH);
        const minX = Math.min(startX, currentX);
        const width = Math.abs(currentX - startX);
        const minY = Math.max(0, Math.min(1 - normH, startY - normH / 2));
        return { x: minX, y: minY, width, height: normH };
    }

    getHighlightConfig(colorKey) {
        return FluxPdfViewer.HIGHLIGHT_COLORS[colorKey] || FluxPdfViewer.HIGHLIGHT_COLORS.yellow;
    }

    getHighlightRgba(colorKey) {
        if (!colorKey) return FluxPdfViewer.HIGHLIGHT_COLORS.yellow.rgba;
        if (FluxPdfViewer.HIGHLIGHT_COLORS[colorKey]) return FluxPdfViewer.HIGHLIGHT_COLORS[colorKey].rgba;
        return colorKey;
    }

    setHighlightColor(colorKey) {
        this.state.highlightColor = colorKey;
        localStorage.setItem('flux-pdf-highlight-color', colorKey);
        this.updateHighlightColorUI();

        // If an existing highlight annotation is currently selected in resize/move mode, update its color
        if (this.state.selectedAnnotId) {
            const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
            if (annot && annot.type === 'highlight') {
                this.pushHistoryState();
                annot.color = colorKey;
                this.renderAnnotations();
                this.saveAnnotations();
            }
        }
    }

    updateHighlightColorUI() {
        const config = this.getHighlightConfig(this.state.highlightColor);
        if (this.dom.highlightColorDot) {
            this.dom.highlightColorDot.style.backgroundColor = config.hex;
        }
        if (this.dom.hlColorOpts) {
            this.dom.hlColorOpts.forEach(btn => {
                const color = btn.getAttribute('data-color');
                btn.classList.toggle('active', color === this.state.highlightColor);
            });
        }
    }

    toggleHighlightColorPopup() {
        if (!this.dom.highlightColorPopup) return;
        if (this.dom.highlightColorPopup.classList.contains('hidden')) {
            this.openHighlightColorPopup();
        } else {
            this.closeHighlightColorPopup();
        }
    }

    openHighlightColorPopup() {
        if (!this.dom.highlightColorPopup) return;
        this.closeHighlightSizeControl();
        this.dom.highlightColorPopup.classList.remove('hidden');
    }

    closeHighlightColorPopup() {
        if (!this.dom.highlightColorPopup) return;
        const wasOpen = !this.dom.highlightColorPopup.classList.contains('hidden');
        this.dom.highlightColorPopup.classList.add('hidden');
        if (wasOpen) {
            this.updateHighlightSizeControl();
        }
    }

    updateHighlightColorPopupPosition() {
        // Position is handled via CSS identical to the comment size controller
    }

    captureEditorFocus() {
        const active = document.activeElement;
        if (active && (active.id === 'md-input' || active.id === 'formula-input')) {
            this.lastActiveEditor = active;
            this.lastCaretStart = active.selectionStart;
            this.lastCaretEnd = active.selectionEnd;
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

    getRuntimeState() {
        const isOverlayOpen = this.dom.overlay && !this.dom.overlay.classList.contains('hidden');
        const isMinimized = this.dom.pill && !this.dom.pill.classList.contains('hidden');
        const status = isOverlayOpen ? 'open' : (isMinimized ? 'minimized' : 'closed');
        if (status === 'closed' || !this.elementId) {
            return { status: 'closed' };
        }
        const isCommentOpen = !!(this.dom.commentModal && !this.dom.commentModal.classList.contains('hidden'));
        return {
            status,
            elementId: this.elementId,
            currentPage: this.state.currentPage || 1,
            zoom: this.state.zoom || 1,
            panX: this.state.panX || 0,
            panY: this.state.panY || 0,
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
            commentDraftText: isCommentOpen && this.dom.commentTextarea ? this.dom.commentTextarea.value : ''
        };
    }

    async open(element, restoreState = null) {
        if (!element || (!element.src && !element.assetId)) {
            alert("This PDF element contains no file data.");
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
        this.fileName = element.name || "Document.pdf";
        this.state.annotations = element.annotations ? JSON.parse(JSON.stringify(element.annotations)) : [];
        this.state.undoStack = [];
        this.state.redoStack = [];
        this.pageTextCache.clear();
        this.pageSearchCache.clear();
        this.closeSearch();

        this.dom.title.textContent = this.fileName;
        if (this.dom.optionsFilename) this.dom.optionsFilename.textContent = this.fileName;
        this.dom.pillTitle.textContent = this.fileName;
        this.dom.pill.setAttribute('title', this.fileName);
        this.dom.overlay.classList.remove('hidden');
        this.dom.overlay.style.display = 'flex';
        this.dom.overlay.style.visibility = 'visible';
        this.dom.overlay.style.opacity = '1';
        this.dom.pill.classList.add('hidden');
        if (!restoreState) {
            this.dom.overlay.focus();
        }

        this.syncHistoryUI();
        this.showNavArrows();
        const initialTool = restoreState && ('activeTool' in restoreState) ? restoreState.activeTool : 'select';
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
            if (typeof pdfjsLib === 'undefined') throw new Error("PDF.js library not loaded");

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
                throw new Error("Could not retrieve PDF data from storage.");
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

                this.state.zoom = Math.max(0.05, Math.min(12, restoreState.zoom || 1));
                this.state.panX = typeof restoreState.panX === 'number' ? restoreState.panX : 0;
                this.state.panY = typeof restoreState.panY === 'number' ? restoreState.panY : 0;
                this.clampPan();
                this.updateZoomIndicator();
                await this.renderPage(this.state.currentPage);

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
                    }
                }
            } else {
                const firstPage = await this.pdfDoc.getPage(1);
                const unscaled = firstPage.getViewport({ scale: 1 });
                this.state.pageWidth = unscaled.width;
                this.state.pageHeight = unscaled.height;

                this.fitToViewport(false);
                setTimeout(() => this.fitToViewport(false), 60);
            }
        } catch (error) {
            this.loadingTask = null;
            if (this.elementId === element.id) {
                console.error('Error loading PDF:', error);
                alert("Could not render PDF: " + (error.message || error));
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
        if (!this.pdfDoc || !this.dom.optionsModal) return;
        if (this.dom.optionsModal.parentElement !== document.body) {
            document.body.appendChild(this.dom.optionsModal);
        }
        if (this.dom.optionsFilename) {
            this.dom.optionsFilename.textContent = this.fileName || 'Document.pdf';
        }
        if (this.dom.btnCoverTopbar) {
            this.dom.btnCoverTopbar.classList.toggle('active', !!this.state.coverTopbar);
        }
        if (this.dom.coverTopbarStatus) {
            this.dom.coverTopbarStatus.textContent = this.state.coverTopbar ? 'On' : 'Off';
        }
        this.dom.optionsModal.classList.remove('hidden');
    }

    closePdfOptionsModal() {
        if (this.dom.optionsModal) {
            this.dom.optionsModal.classList.add('hidden');
        }
    }

    toggleCoverTopbar() {
        this.setCoverTopbar(!this.state.coverTopbar);
    }

    setCoverTopbar(enabled, skipLayoutRefresh = false) {
        const active = !!enabled;
        this.state.coverTopbar = active;
        if (this.dom.overlay) {
            this.dom.overlay.classList.toggle('cover-topbar', active);
        }
        if (this.dom.btnCoverTopbar) {
            this.dom.btnCoverTopbar.classList.toggle('active', active);
        }
        if (this.dom.coverTopbarStatus) {
            this.dom.coverTopbarStatus.textContent = active ? 'On' : 'Off';
        }
        if (!skipLayoutRefresh && this.pdfDoc) {
            requestAnimationFrame(() => {
                this.clampPan();
                this.updateTransform();
                this.updateResizeBox();
                if (this.isZoomPopoverOpen()) this.positionZoomPopover();
            });
            setTimeout(() => {
                this.clampPan();
                this.updateTransform();
                this.updateResizeBox();
                if (this.isZoomPopoverOpen()) this.positionZoomPopover();
                this.scheduleReRender(120);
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
        if (!this.dom.btnSplit) return;
        const isLandscape = window.innerWidth >= window.innerHeight;
        const isVertical = this.state.splitMode
            ? (this.state.splitMode === 'top' || this.state.splitMode === 'bottom')
            : !isLandscape;

        if (isVertical) {
            this.dom.btnSplit.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect width="18" height="18" x="3" y="3" rx="2"/>
                    <path d="M3 12h18"/>
                </svg>`;
        } else {
            this.dom.btnSplit.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect width="18" height="18" x="3" y="3" rx="2"/>
                    <path d="M12 3v18"/>
                </svg>`;
        }
    }

    setToolbarPosition(pos) {
        const valid = pos === 'top' ? 'top' : 'bottom';
        this.state.toolbarPosition = valid;
        if (this.dom.overlay) {
            this.dom.overlay.classList.toggle('pdf-toolbar-top', valid === 'top');
        }
        if (this.pdfDoc && this.dom.overlay && !this.dom.overlay.classList.contains('hidden')) {
            requestAnimationFrame(() => {
                this.clampPan();
                this.updateTransform();
                this.updateResizeBox();
            });
        }
    }

    focusViewer(fromPointerEvent = null) {
        this.state.lastInteracted = 'pdf';
        document.querySelectorAll('.editor-overlay.split-focused').forEach(el => el.classList.remove('split-focused'));
        if (this.dom.overlay) {
            if (this.isSplit()) {
                this.dom.overlay.classList.add('split-focused');
            }
            const isInteractiveTarget = fromPointerEvent && fromPointerEvent.target && fromPointerEvent.target.closest(
                'input, textarea, select, button, [role="button"], .pdf-toolbar, .pdf-header, .pdf-comment-size-control, .pdf-highlight-color-control, .pdf-highlight-height-control, .pdf-highlight-size-control'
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
        if (this.dom.overlay) {
            this.dom.overlay.classList.remove('split-focused');
            if (document.activeElement === this.dom.overlay && typeof this.dom.overlay.blur === 'function') {
                this.dom.overlay.blur();
            }
        }
        if (window.flux) window.flux.syncHistoryUI();
    }

    setSplitMode(mode, skipFit = false) {
        this.state.splitMode = mode;

        document.body.classList.remove('pdf-split-left', 'pdf-split-right', 'pdf-split-top', 'pdf-split-bottom');
        this.dom.overlay.classList.remove('split-left', 'split-right', 'split-top', 'split-bottom', 'split-mode', 'split-focused');

        this.showNavArrows();

        const isMdOpen = window.flux && window.flux.dom && window.flux.dom.editorOverlay &&
            !window.flux.dom.editorOverlay.classList.contains('hidden');
        const isFormulaOpen = window.flux && window.flux.dom && window.flux.dom.formulaOverlay &&
            !window.flux.dom.formulaOverlay.classList.contains('hidden');

        if (mode) {
            if (isMdOpen && window.flux.setEditorSplitMode) {
                const oppositeMode = this.getOppositeSplitMode(mode);
                if (oppositeMode && window.flux.state.editorSplitMode !== oppositeMode) {
                    window.flux.setEditorSplitMode(oppositeMode, false);
                }
            }
            document.querySelectorAll('.editor-overlay.split-focused').forEach(el => el.classList.remove('split-focused'));
            this.dom.overlay.classList.add('split-mode', `split-${mode}`, 'split-focused');
            document.body.classList.add(`pdf-split-${mode}`);

            if (this.dom.btnFullscreen) {
                this.dom.btnFullscreen.classList.remove('hidden');
            }

            if (this.dom.btnSplit) {
                this.dom.btnSplit.classList.add('active');
                let nextTitle = "Switch Half";
                if (mode === 'left') nextTitle = "Switch to Right Half";
                else if (mode === 'right') nextTitle = "Switch to Left Half";
                else if (mode === 'top') nextTitle = "Switch to Bottom Half";
                else if (mode === 'bottom') nextTitle = "Switch to Top Half";
                this.dom.btnSplit.title = nextTitle;
            }

            if (window.flux && window.flux.state.boardActive) {
                if (isMdOpen || isFormulaOpen) {
                    this.dom.bottomToolbar.classList.add('hidden');
                    if (window.flux.dom.editBar) window.flux.dom.editBar.classList.add('hidden');
                } else {
                    this.dom.bottomToolbar.classList.remove('hidden');
                    window.flux.updateEditBar();
                }
            }
        } else {
            if (this.dom.btnFullscreen) {
                this.dom.btnFullscreen.classList.add('hidden');
            }

            if (this.dom.btnSplit) {
                this.dom.btnSplit.classList.remove('active');
                this.dom.btnSplit.title = "Split Screen";
            }

            if (window.flux) {
                this.dom.bottomToolbar.classList.add('hidden');
                window.flux.dom.editBar.classList.add('hidden');
            }
        }

        this.updateSplitIcon();

        if (!skipFit) {
            requestAnimationFrame(() => {
                this.clampPan();
                this.fitToViewport(false);
                this.updateTransform();
                this.updateResizeBox();
            });
            setTimeout(() => {
                this.clampPan();
                this.fitToViewport(false);
                this.updateTransform();
                this.updateResizeBox();
                if (window.flux && window.flux.whiteboard) {
                    window.flux.whiteboard.render();
                }
                if (this.isZoomPopoverOpen()) this.positionZoomPopover();
            }, 120);
        } else {
            this.clampPan();
            this.updateTransform();
            this.updateResizeBox();
        }
    }

    showNavArrows() {
        if (this.dom.btnPrev) this.dom.btnPrev.classList.remove('auto-hidden');
        if (this.dom.btnNext) this.dom.btnNext.classList.remove('auto-hidden');
        this.scheduleNavArrowsHide();
    }

    hideNavArrows() {
        const supportsTrueHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        if (
            supportsTrueHover && (
                (this.dom.btnPrev && this.dom.btnPrev.matches(':hover')) ||
                (this.dom.btnNext && this.dom.btnNext.matches(':hover'))
            )
        ) {
            this.scheduleNavArrowsHide();
            return;
        }
        if (this.dom.btnPrev) this.dom.btnPrev.classList.add('auto-hidden');
        if (this.dom.btnNext) this.dom.btnNext.classList.add('auto-hidden');
    }

    setNavArrowsDelay(sec) {
        const parsed = parseInt(sec, 10);
        this.navHideDelaySec = Math.min(15, Math.max(0, Number.isFinite(parsed) ? parsed : 3));
        if (this.navHideDelaySec <= 0) {
            clearTimeout(this.navHideTimer);
            if (this.dom.btnPrev) this.dom.btnPrev.classList.remove('auto-hidden');
            if (this.dom.btnNext) this.dom.btnNext.classList.remove('auto-hidden');
        } else if (this.dom.overlay && !this.dom.overlay.classList.contains('hidden')) {
            this.showNavArrows();
        }
    }

    scheduleNavArrowsHide() {
        clearTimeout(this.navHideTimer);
        if (!this.dom.overlay || this.dom.overlay.classList.contains('hidden')) return;
        const delaySec = typeof this.navHideDelaySec === 'number' ? this.navHideDelaySec : 3;
        if (delaySec <= 0) return;
        this.navHideTimer = setTimeout(() => {
            this.hideNavArrows();
        }, delaySec * 1000);
    }

    clearNavArrowsTimer() {
        clearTimeout(this.navHideTimer);
        this.navHideTimer = null;
    }

    async close() {
        this.clearNavArrowsTimer();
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
        this.closeSearch();
        this.closeZoomPopover();
        this.closeHighlightColorPopup();
        this.closeHighlightHeightPopup();
        this.state.lastClosedSplitMode = this.state.splitMode || null;
        this.setCoverTopbar(false, true);
        this.setSplitMode(null);
        this.dom.overlay.classList.add('hidden');
        this.dom.overlay.style.display = 'none';
        this.dom.overlay.style.visibility = 'hidden';
        this.dom.overlay.style.opacity = '0';
        this.dom.pill.classList.add('hidden');
        const isMdFullOpen = window.flux && window.flux.dom.editorOverlay && !window.flux.dom.editorOverlay.classList.contains('hidden') && !window.flux.isEditorSplit();
        const isFormulaOpen = window.flux && window.flux.dom.formulaOverlay && !window.flux.dom.formulaOverlay.classList.contains('hidden');
        if (window.flux && window.flux.state.boardActive && !isMdFullOpen && !isFormulaOpen) {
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
        this.closeZoomPopover();
        if (this.state.splitMode) {
            this.state.lastSplitMode = this.state.splitMode;
            this.setSplitMode(null);
        }

        this._minimizedViewState = {
            currentPage: this.state.currentPage || 1,
            zoom: this.state.zoom || 1,
            panX: this.state.panX || 0,
            panY: this.state.panY || 0,
            activeTool: this.state.activeTool || null,
            selectedAnnotId: this.state.selectedAnnotId || null,
            highlightColor: this.state.highlightColor || 'yellow',
            coverTopbar: !!this.state.coverTopbar,
            undoStack: this.state.undoStack.slice(),
            redoStack: this.state.redoStack.slice()
        };

        this.dom.overlay.classList.add('hidden');
        this.dom.overlay.style.display = 'none';
        this.dom.overlay.style.visibility = 'hidden';
        this.dom.overlay.style.opacity = '0';
        this.dom.pill.classList.remove('hidden');
        const isMdFullOpen = window.flux && window.flux.dom.editorOverlay && !window.flux.dom.editorOverlay.classList.contains('hidden') && !window.flux.isEditorSplit();
        const isFormulaOpen = window.flux && window.flux.dom.formulaOverlay && !window.flux.dom.formulaOverlay.classList.contains('hidden');
        if (window.flux && window.flux.state.boardActive && !isMdFullOpen && !isFormulaOpen) {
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
        if (this.dom.overlay.parentElement) document.body.appendChild(this.dom.overlay);
        this.dom.pill.classList.add('hidden');
        this.dom.overlay.classList.remove('hidden');
        this.dom.overlay.style.display = 'flex';
        this.dom.overlay.style.visibility = 'visible';
        this.dom.overlay.style.opacity = '1';
        this.dom.overlay.focus();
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

        const displayW = Math.round(this.state.pageWidth * currentZoom);
        const displayH = Math.round(this.state.pageHeight * currentZoom);

        let pixelW = Math.round(displayW * dpr);
        let pixelH = Math.round(displayH * dpr);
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

    async getPageTextContent(pageNum, pageObj = null) {
        if (this.pageTextCache.has(pageNum)) {
            return this.pageTextCache.get(pageNum);
        }
        if (!this.pdfDoc) return { items: [], styles: {} };
        const page = pageObj || await this.pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        this.pageTextCache.set(pageNum, textContent);
        return textContent;
    }

    async renderTextLayer(page, scale, displayW, displayH) {
        const container = this.dom.textLayer;
        if (!container || typeof pdfjsLib === 'undefined') return;
        if (this.textRenderTask) {
            try { this.textRenderTask.cancel(); } catch (_) { }
            this.textRenderTask = null;
        }

        container.innerHTML = '';
        container.style.width = `${displayW}px`;
        container.style.height = `${displayH}px`;
        container.style.setProperty('--scale-factor', String(scale));

        try {
            const pageNum = page.pageNumber;
            const textContent = await this.getPageTextContent(pageNum, page);
            if (!this.pdfDoc || this.state.currentPage !== pageNum) return;

            const textViewport = page.getViewport({ scale });
            if (typeof pdfjsLib.renderTextLayer === 'function') {
                const textDivs = [];
                const task = pdfjsLib.renderTextLayer({
                    textContentSource: textContent,
                    container,
                    viewport: textViewport,
                    textDivs
                });
                this.textRenderTask = task;
                if (task && task.promise) {
                    await task.promise;
                }
                if (this.textRenderTask === task) {
                    this.textRenderTask = null;
                }
            } else if (typeof pdfjsLib.TextLayer === 'function') {
                const textLayerObj = new pdfjsLib.TextLayer({
                    textContentSource: textContent,
                    container,
                    viewport: textViewport
                });
                this.textRenderTask = textLayerObj;
                await textLayerObj.render();
                if (this.textRenderTask === textLayerObj) {
                    this.textRenderTask = null;
                }
            }
        } catch (err) {
            if (err && (err.name === 'RenderingCancelledException' || (err.message && err.message.includes('cancel')))) {
                return;
            }
            console.warn('PDF text layer render warning:', err);
        }
    }

    isSearchOpen() {
        return !!(this.dom.searchBar && !this.dom.searchBar.classList.contains('hidden'));
    }

    toggleSearch() {
        if (this.isSearchOpen()) this.closeSearch();
        else this.openSearch();
    }

    openSearch() {
        if (!this.dom.searchBar) return;
        this.closeZoomPopover();
        this.dom.searchBar.classList.remove('hidden');
        if (this.dom.btnSearch) this.dom.btnSearch.classList.add('active');
        setTimeout(() => {
            if (this.dom.searchInput) {
                this.dom.searchInput.focus();
                this.dom.searchInput.select();
            }
        }, 40);
    }

    closeSearch() {
        clearTimeout(this.searchDebounceTimer);
        this.searchState.searchToken++;
        this.searchState.query = '';
        this.searchState.matches = [];
        this.searchState.currentIndex = -1;
        if (this.dom.searchBar) this.dom.searchBar.classList.add('hidden');
        if (this.dom.btnSearch) this.dom.btnSearch.classList.remove('active');
        if (this.dom.searchInput) this.dom.searchInput.value = '';
        if (this.dom.searchCount) this.dom.searchCount.textContent = '';
        if (this.dom.btnSearchPrev) this.dom.btnSearchPrev.disabled = true;
        if (this.dom.btnSearchNext) this.dom.btnSearchNext.disabled = true;
        if (this.dom.searchLayer) this.dom.searchLayer.innerHTML = '';
    }

    async getPageSearchIndex(pageNum) {
        if (this.pageSearchCache.has(pageNum)) {
            return this.pageSearchCache.get(pageNum);
        }
        if (!this.pdfDoc) return { fullText: '', segments: [] };

        const page = (this._activePage && this._activePage.pageNumber === pageNum)
            ? this._activePage
            : await this.pdfDoc.getPage(pageNum);
        const textContent = await this.getPageTextContent(pageNum, page);
        const unscaledViewport = page.getViewport({ scale: 1 });
        const pW = unscaledViewport.width || 1;
        const pH = unscaledViewport.height || 1;

        let fullText = '';
        const segments = [];
        const items = textContent.items || [];
        let prevEndX = null;
        let prevBaselineY = null;

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const str = item.str || '';
            if (str.length === 0) {
                if (item.hasEOL && fullText.length > 0 && !/\s$/.test(fullText)) {
                    fullText += ' ';
                }
                continue;
            }

            const tx = pdfjsLib.Util.transform(unscaledViewport.transform, item.transform);
            const baselineX = tx[4];
            const baselineY = tx[5];
            const fontHeight = Math.hypot(tx[2], tx[3]) || item.height || 10;

            if (fullText.length > 0 && !/\s$/.test(fullText) && !/^\s/.test(str)) {
                if (prevBaselineY !== null) {
                    const dy = Math.abs(baselineY - prevBaselineY);
                    const dx = baselineX - prevEndX;
                    if (dy > fontHeight * 0.45 || dx > fontHeight * 0.22) {
                        fullText += ' ';
                    }
                }
            }

            const start = fullText.length;
            fullText += str;
            const end = fullText.length;

            segments.push({
                start,
                end,
                str,
                tx,
                fontHeight,
                itemWidth: item.width || 0,
                pW,
                pH
            });

            const approxWidth = item.width > 0 ? item.width : (str.length * fontHeight * 0.52);
            prevEndX = baselineX + approxWidth;
            prevBaselineY = baselineY;

            if (item.hasEOL && !/\s$/.test(fullText)) {
                fullText += ' ';
            }
        }

        const result = { fullText, segments };
        this.pageSearchCache.set(pageNum, result);
        return result;
    }

    buildMatchBoxes(pageIndex, mStart, mEnd) {
        const boxes = [];
        const segs = pageIndex.segments;
        for (let i = 0; i < segs.length; i++) {
            const seg = segs[i];
            if (seg.end <= mStart) continue;
            if (seg.start >= mEnd) break;

            const subStart = Math.max(0, mStart - seg.start);
            const subEnd = Math.min(seg.str.length, mEnd - seg.start);
            if (subEnd <= subStart) continue;

            const strLen = Math.max(1, seg.str.length);
            const segW = seg.itemWidth > 0 ? seg.itemWidth : (strLen * seg.fontHeight * 0.52);
            const angle = Math.atan2(seg.tx[1], seg.tx[0]);

            if (Math.abs(angle) < 0.05) {
                const left = seg.tx[4] + segW * (subStart / strLen);
                const top = seg.tx[5] - seg.fontHeight * 0.85;
                const width = Math.max(2, segW * ((subEnd - subStart) / strLen));
                const height = Math.max(4, seg.fontHeight * 1.1);
                boxes.push({
                    x: left / seg.pW,
                    y: top / seg.pH,
                    width: width / seg.pW,
                    height: height / seg.pH,
                    angle: 0
                });
            } else {
                const offsetAlong = segW * (subStart / strLen);
                const cos = Math.cos(angle);
                const sin = Math.sin(angle);
                const rx = seg.tx[4] + offsetAlong * cos + (seg.fontHeight * 0.85) * sin;
                const ry = seg.tx[5] + offsetAlong * sin - (seg.fontHeight * 0.85) * cos;
                const rw = Math.max(2, segW * ((subEnd - subStart) / strLen));
                const rh = Math.max(4, seg.fontHeight * 1.1);
                boxes.push({
                    x: rx / seg.pW,
                    y: ry / seg.pH,
                    width: rw / seg.pW,
                    height: rh / seg.pH,
                    angle
                });
            }
        }
        return boxes;
    }

    async performSearch(rawQuery) {
        const query = (rawQuery || '').trim();
        const token = ++this.searchState.searchToken;
        this.searchState.query = rawQuery || '';
        this.searchState.matches = [];
        this.searchState.currentIndex = -1;

        if (!query || !this.pdfDoc) {
            this.updateSearchUI();
            this.renderSearchHighlights();
            return;
        }

        const qLower = query.toLowerCase();
        const qLen = qLower.length;
        const allMatches = [];

        for (let p = 1; p <= this.state.totalPages; p++) {
            if (token !== this.searchState.searchToken || !this.pdfDoc) return;
            const pageIndex = await this.getPageSearchIndex(p);
            if (token !== this.searchState.searchToken || !this.pdfDoc) return;

            const textLower = pageIndex.fullText.toLowerCase();
            let pos = 0;
            while (pos <= textLower.length - qLen) {
                const foundIdx = textLower.indexOf(qLower, pos);
                if (foundIdx === -1) break;
                const boxes = this.buildMatchBoxes(pageIndex, foundIdx, foundIdx + qLen);
                if (boxes.length > 0) {
                    allMatches.push({ page: p, boxes });
                }
                pos = foundIdx + Math.max(1, qLen);
            }
        }

        if (token !== this.searchState.searchToken) return;
        this.searchState.matches = allMatches;

        if (allMatches.length > 0) {
            let startIdx = allMatches.findIndex(m => m.page >= this.state.currentPage);
            if (startIdx === -1) startIdx = 0;
            await this.goToSearchMatch(startIdx);
        } else {
            this.updateSearchUI();
            this.renderSearchHighlights();
        }
    }

    updateSearchUI() {
        const total = this.searchState.matches.length;
        const cur = this.searchState.currentIndex;
        const hasQuery = !!(this.searchState.query && this.searchState.query.trim().length > 0);

        if (this.dom.searchCount) {
            if (!hasQuery) {
                this.dom.searchCount.textContent = '';
            } else if (total === 0) {
                this.dom.searchCount.textContent = '0 / 0';
            } else {
                this.dom.searchCount.textContent = `${cur + 1} / ${total}`;
            }
        }
        if (this.dom.btnSearchPrev) this.dom.btnSearchPrev.disabled = total === 0;
        if (this.dom.btnSearchNext) this.dom.btnSearchNext.disabled = total === 0;
    }

    async nextSearchMatch() {
        const total = this.searchState.matches.length;
        if (total === 0) return;
        const nextIdx = (this.searchState.currentIndex + 1) % total;
        await this.goToSearchMatch(nextIdx);
    }

    async prevSearchMatch() {
        const total = this.searchState.matches.length;
        if (total === 0) return;
        const prevIdx = (this.searchState.currentIndex - 1 + total) % total;
        await this.goToSearchMatch(prevIdx);
    }

    async goToSearchMatch(idx) {
        const matches = this.searchState.matches;
        if (idx < 0 || idx >= matches.length) return;
        this.searchState.currentIndex = idx;
        const match = matches[idx];

        this.updateSearchUI();

        if (match.page !== this.state.currentPage) {
            this.state.currentPage = match.page;
            this.state.selectedAnnotId = null;
            this.updateResizeBox();
            await this.renderPage(match.page);
        } else {
            this.renderSearchHighlights();
        }

        this.scrollToSearchMatch(match);
    }

    scrollToSearchMatch(match) {
        if (!match || !match.boxes || match.boxes.length === 0) return;
        const box = match.boxes[0];
        const { width: cW, height: cH, topOffset } = this.getAvailableViewportSize();
        const matchCenterX = (box.x + box.width / 2) * this.state.pageWidth * this.state.zoom;
        const matchCenterY = (box.y + box.height / 2) * this.state.pageHeight * this.state.zoom;

        this.state.panX = cW / 2 - matchCenterX;
        this.state.panY = topOffset + cH / 2 - matchCenterY;
        this.clampPan();
        this.updateTransform();
    }

    renderSearchHighlights() {
        if (!this.dom.searchLayer) return;
        this.dom.searchLayer.innerHTML = '';

        const matches = this.searchState.matches;
        if (!matches || matches.length === 0) return;

        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);
        if (!currentW || !currentH) return;

        for (let i = 0; i < matches.length; i++) {
            const match = matches[i];
            if (match.page !== this.state.currentPage) continue;
            const isActive = (i === this.searchState.currentIndex);

            for (let b = 0; b < match.boxes.length; b++) {
                const box = match.boxes[b];
                const el = document.createElement('div');
                el.className = `pdf-search-match${isActive ? ' active' : ''}`;
                el.style.left = `${box.x * currentW}px`;
                el.style.top = `${box.y * currentH}px`;
                el.style.width = `${box.width * currentW}px`;
                el.style.height = `${box.height * currentH}px`;
                if (box.angle) {
                    el.style.transform = `rotate(${box.angle}rad)`;
                }
                this.dom.searchLayer.appendChild(el);
            }
        }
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

    getAvailableViewportSize() {
        const containerW = this.dom.container.clientWidth || window.innerWidth;
        const rawH = this.dom.container.clientHeight || (window.innerHeight - 80);
        const toolbarEl = this.dom.container ? this.dom.container.querySelector('.pdf-toolbar') : null;
        const toolbarH = (toolbarEl && toolbarEl.offsetHeight) ? toolbarEl.offsetHeight : 52;
        const containerH = Math.max(100, rawH - toolbarH);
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

    fitToViewport(allowOverscale = true) {
        if (!this.state.pageWidth || !this.state.pageHeight) return;
        this.clearAllTouchState();
        const { width: containerW, height: containerH, topOffset } = this.getAvailableViewportSize();
        const scaleX = (containerW - 36) / this.state.pageWidth;
        const scaleY = (containerH - 28) / this.state.pageHeight;
        let target = Math.min(scaleX, scaleY);
        if (!allowOverscale && target > 1.25) target = 1.25;
        this.state.zoom = Math.max(0.05, target);
        this.state.panX = (containerW - this.state.pageWidth * this.state.zoom) / 2;
        this.state.panY = topOffset + Math.max(10, (containerH - this.state.pageHeight * this.state.zoom) / 2);
        this.clampPan();
        this.updateZoomIndicator();
        this.renderPage(this.state.currentPage);
    }

    fitWidth() {
        if (!this.state.pageWidth || !this.state.pageHeight) return;
        this.clearAllTouchState();
        const { width: containerW, height: containerH, topOffset } = this.getAvailableViewportSize();
        const padding = 36;
        const targetZoom = (containerW - padding) / this.state.pageWidth;
        this.state.zoom = Math.max(0.05, Math.min(12, targetZoom));
        this.state.panX = (containerW - this.state.pageWidth * this.state.zoom) / 2;
        this.state.panY = topOffset + (containerH - this.state.pageHeight * this.state.zoom) / 2;
        this.clampPan();
        this.updateZoomIndicator();
        this.renderPage(this.state.currentPage);
    }

    fitHeight() {
        if (!this.state.pageWidth || !this.state.pageHeight) return;
        this.clearAllTouchState();
        const { width: containerW, height: containerH, topOffset } = this.getAvailableViewportSize();
        const padding = 24;
        const targetZoom = (containerH - padding) / this.state.pageHeight;
        this.state.zoom = Math.max(0.05, Math.min(12, targetZoom));
        this.state.panX = (containerW - this.state.pageWidth * this.state.zoom) / 2;
        this.state.panY = topOffset + Math.max(12, (containerH - this.state.pageHeight * this.state.zoom) / 2);
        this.clampPan();
        this.updateZoomIndicator();
        this.renderPage(this.state.currentPage);
    }

    isZoomPopoverOpen() {
        return !!(this.dom.zoomPopover && !this.dom.zoomPopover.classList.contains('hidden'));
    }

    toggleZoomPopover() {
        if (this.isZoomPopoverOpen()) this.closeZoomPopover();
        else this.openZoomPopover();
    }

    openZoomPopover() {
        if (!this.dom.zoomPopover) return;
        this.updateZoomIndicator();
        this.dom.zoomPopover.classList.remove('hidden');
        if (this.dom.btnZoomMenu) this.dom.btnZoomMenu.classList.add('active');
        this.positionZoomPopover();
    }

    closeZoomPopover() {
        if (!this.dom.zoomPopover) return;
        this.dom.zoomPopover.classList.add('hidden');
        if (this.dom.btnZoomMenu) this.dom.btnZoomMenu.classList.remove('active');
    }

    positionZoomPopover() {
        if (!this.dom.zoomPopover || !this.dom.btnZoomMenu || !this.dom.overlay) return;
        const overlayRect = this.dom.overlay.getBoundingClientRect();
        const btnRect = this.dom.btnZoomMenu.getBoundingClientRect();
        const popW = this.dom.zoomPopover.offsetWidth || 220;

        const top = Math.max(8, (btnRect.bottom - overlayRect.top) + 8);
        let left = (btnRect.right - overlayRect.left) - popW;
        left = Math.max(8, Math.min(left, overlayRect.width - popW - 8));

        this.dom.zoomPopover.style.top = `${top}px`;
        this.dom.zoomPopover.style.left = `${left}px`;
    }

    updateZoomIndicator() {
        const z = this.state.zoom || 1;
        if (this.dom.zoomLevel) {
            this.dom.zoomLevel.textContent = `${Math.round(z * 100)}%`;
        }
        if (this.dom.btnZoomOut) this.dom.btnZoomOut.disabled = z <= 0.055;
        if (this.dom.btnZoomIn) this.dom.btnZoomIn.disabled = z >= 11.95;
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
        const rect = this.dom.container.getBoundingClientRect();
        const currentZoom = this.state.zoom;
        const newZoom = Math.max(0.05, Math.min(currentZoom * factor, 12));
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
        if (this.dom.gotoModal && this.dom.gotoModal.parentElement !== document.body) {
            document.body.appendChild(this.dom.gotoModal);
        }
        this.dom.gotoRangeText.textContent = `Enter a number between 1 and ${this.pdfDoc.numPages}`;
        this.dom.gotoInput.value = this.state.currentPage;
        this.dom.gotoInput.max = this.pdfDoc.numPages;
        this.dom.gotoModal.classList.remove('hidden');
        setTimeout(() => this.dom.gotoInput.select(), 100);
    }

    handleGotoPage() {
        const targetPage = parseInt(this.dom.gotoInput.value);
        if (targetPage >= 1 && targetPage <= this.pdfDoc.numPages) {
            this.dom.gotoModal.classList.add('hidden');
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
            alert(`Invalid page. Please enter a number between 1 and ${this.pdfDoc.numPages}`);
        }
    }

    renderAnnotations() {
        this.dom.annotationLayer.innerHTML = '';
        const currentAnnots = this.state.annotations.filter(a => a.page === this.state.currentPage);
        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

        currentAnnots.forEach(annot => {
            if (annot.type === 'highlight') {
                const el = document.createElement('div');
                el.className = 'annotation-highlight';
                el.style.left = `${annot.x * currentW}px`;
                el.style.top = `${annot.y * currentH}px`;
                el.style.width = `${annot.width * currentW}px`;
                el.style.height = `${annot.height * currentH}px`;
                el.style.backgroundColor = this.getHighlightRgba(annot.color);
                el.dataset.id = annot.id;

                el.addEventListener('click', (e) => {
                    if (Date.now() - this._lastPinchEndTime < 300) return;
                    if (this.state.activeTool === 'resize' || this.state.activeTool === 'move') {
                        e.stopPropagation();
                        this.selectAnnotationForResize(annot.id);
                    }
                });

                this.dom.annotationLayer.appendChild(el);
            } else if (annot.type === 'comment') {
                const marker = document.createElement('div');
                marker.className = 'annotation-comment-marker';

                const curSize = annot.width ? annot.width * currentW : (annot.height ? annot.height * currentH : 28);
                marker.style.left = `${annot.x * currentW}px`;
                marker.style.top = `${annot.y * currentH}px`;
                marker.style.width = `${curSize}px`;
                marker.style.height = `${curSize}px`;
                marker.style.borderRadius = `${curSize / 2}px`;
                marker.title = annot.text || 'Comment';
                marker.dataset.id = annot.id;

                const iconSize = Math.max(3, Math.round(curSize * 0.58));
                marker.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/></svg>`;

                marker.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (Date.now() - this._lastPinchEndTime < 300) return;
                    if (this.state.activeTool === 'resize' || this.state.activeTool === 'move') {
                        this.selectAnnotationForResize(annot.id);
                    } else {
                        this.openCommentModal(annot.id, annot.text);
                    }
                });

                this.dom.annotationLayer.appendChild(marker);
            }
        });
    }

    openCommentModal(annotId, currentText = '') {
        this.state.activeEditingCommentId = annotId;
        this.dom.commentTextarea.value = currentText || '';
        if (this.dom.commentModal && this.dom.commentModal.parentElement !== document.body) {
            document.body.appendChild(this.dom.commentModal);
        }
        this.dom.commentModal.classList.remove('hidden');
        setTimeout(() => this.dom.commentTextarea.focus(), 60);
    }

    closeCommentModal() {
        this.dom.commentModal.classList.add('hidden');
        this.state.activeEditingCommentId = null;
        this.state.pendingCommentCoord = null;
        this.clearAllTouchState();
    }

    saveCommentModal() {
        const text = this.dom.commentTextarea.value.trim();
        this.pushHistoryState();

        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

        if (this.state.activeEditingCommentId) {
            const annot = this.state.annotations.find(a => a.id === this.state.activeEditingCommentId);
            if (annot) annot.text = text;
        } else if (this.state.pendingCommentCoord) {
            const defaultSize = 28;
            const defaultW = defaultSize / (currentW || 600);
            const defaultH = defaultSize / (currentH || 800);
            const newAnnot = {
                id: 'cmt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
                type: 'comment',
                page: this.state.currentPage,
                x: this.state.pendingCommentCoord.x,
                y: this.state.pendingCommentCoord.y,
                width: defaultW,
                height: defaultH,
                text: text
            };
            this.state.annotations.push(newAnnot);
        }
        this.closeCommentModal();
        this.renderAnnotations();
        this.saveAnnotations();
    }

    selectAnnotationForResize(annotId) {
        const changed = this.state.selectedAnnotId !== annotId;
        this.state.selectedAnnotId = annotId;
        if (changed && this.state.activeTool === 'resize') {
            this.closeHighlightColorPopup();
        }
        this.updateResizeBox();
    }

    updateResizeBox() {
        if (!this.dom.resizeBox) return;
        const canShowResizeBox = (
            this.state.activeTool === 'resize' ||
            this.state.activeTool === 'move' ||
            this.state.activeTool === 'highlight'
        );
        if (!canShowResizeBox || !this.state.selectedAnnotId) {
            this.dom.resizeBox.style.display = 'none';
            this.dom.resizeBox.classList.remove('comment-selected', 'move-mode', 'line-selected');
            this.updateCommentSizeControl();
            this.updateHighlightSizeControl();
            this.syncHighlightColorVisibility();
            return;
        }
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || (this.state.activeTool === 'highlight' && annot.type !== 'highlight')) {
            if (this.state.activeTool !== 'highlight') {
                this.state.selectedAnnotId = null;
            }
            this.dom.resizeBox.style.display = 'none';
            this.dom.resizeBox.classList.remove('comment-selected', 'move-mode', 'line-selected');
            this.updateCommentSizeControl();
            this.updateHighlightSizeControl();
            this.syncHighlightColorVisibility();
            return;
        }

        this.dom.resizeBox.classList.toggle('move-mode', this.state.activeTool === 'move');

        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

        let pxLeft, pxTop, pxW, pxH;
        if (annot.type === 'highlight') {
            this.dom.resizeBox.classList.remove('comment-selected');
            this.dom.resizeBox.classList.toggle('line-selected', annot.highlightMode === 'line');
            pxLeft = annot.x * currentW;
            pxTop = annot.y * currentH;
            pxW = annot.width * currentW;
            pxH = annot.height * currentH;
        } else if (annot.type === 'comment') {
            this.dom.resizeBox.classList.add('comment-selected');
            this.dom.resizeBox.classList.remove('line-selected');
            const curSize = annot.width ? annot.width * currentW : (annot.height ? annot.height * currentH : 28);
            pxLeft = annot.x * currentW - curSize / 2;
            pxTop = annot.y * currentH - curSize / 2;
            pxW = curSize;
            pxH = curSize;
        }

        this.dom.resizeBox.style.display = 'block';
        this.dom.resizeBox.style.left = `${pxLeft}px`;
        this.dom.resizeBox.style.top = `${pxTop}px`;
        this.dom.resizeBox.style.width = `${pxW}px`;
        this.dom.resizeBox.style.height = `${pxH}px`;

        this.updateCommentSizeControl();
        this.updateHighlightSizeControl();
        this.syncHighlightColorVisibility();
    }

    syncHighlightColorVisibility() {
        if (!this.dom.highlightColorSection) return;

        const isHighlightTool = this.state.activeTool === 'highlight';
        const isResizeOrMove = this.state.activeTool === 'resize' || this.state.activeTool === 'move';

        let selectedHighlight = null;
        if (isResizeOrMove && this.state.selectedAnnotId) {
            const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
            if (annot && annot.type === 'highlight') {
                selectedHighlight = annot;
            }
        }

        if (this.dom.highlightModeSection) {
            this.dom.highlightModeSection.classList.toggle('hidden', !isHighlightTool);
            if (isHighlightTool) {
                this.updateHighlightModeUI();
                this.updateHighlightHeightUI();
            } else {
                this.closeHighlightHeightPopup();
            }
        }

        if (isHighlightTool) {
            this.dom.highlightColorSection.classList.remove('hidden');
            this.updateHighlightColorUI();
        } else if (selectedHighlight) {
            this.dom.highlightColorSection.classList.remove('hidden');
            this.state.highlightColor = selectedHighlight.color || 'yellow';
            this.updateHighlightColorUI();
            if (this.state.activeTool === 'move') {
                this.openHighlightColorPopup();
            }
        } else {
            this.dom.highlightColorSection.classList.add('hidden');
            this.closeHighlightColorPopup();
        }
    }

    getCommentBaseSize(annot) {
        const pageW = this.state.pageWidth || 600;
        if (annot && annot.width) {
            return Math.max(1, Math.round(annot.width * pageW));
        }
        return 28;
    }

    updateCommentSizeControl() {
        if (!this.dom.commentSizeControl) return;

        if (this.state.activeTool !== 'resize' || !this.state.selectedAnnotId) {
            this.dom.commentSizeControl.classList.add('hidden');
            return;
        }

        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'comment') {
            this.dom.commentSizeControl.classList.add('hidden');
            return;
        }

        const baseSize = this.getCommentBaseSize(annot);
        if (this.dom.commentSizeInput && document.activeElement !== this.dom.commentSizeInput) {
            this.dom.commentSizeInput.value = baseSize;
        }
        if (this.dom.btnCommentSizeMinus) this.dom.btnCommentSizeMinus.disabled = baseSize <= 18;
        if (this.dom.btnCommentSizePlus) this.dom.btnCommentSizePlus.disabled = baseSize >= 84;
        this.dom.commentSizeControl.classList.remove('hidden');
    }

    changeCommentSize(delta) {
        if (this.dom.commentSizeInput && document.activeElement === this.dom.commentSizeInput) {
            this.dom.commentSizeInput.blur();
        }
        if (!this.state.selectedAnnotId) return;
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'comment') return;

        const currentBase = this.getCommentBaseSize(annot);
        const targetBase = delta < 0
            ? Math.max(18, currentBase + delta)
            : Math.min(84, currentBase + delta);

        if (targetBase === currentBase) return;
        this.applyCommentSizePx(targetBase, true);
    }

    applyCommentSizePx(val, pushHistory = true) {
        if (!this.state.selectedAnnotId) return;
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'comment') return;

        const pageW = this.state.pageWidth || 600;
        const pageH = this.state.pageHeight || 800;
        const maxPx = Math.max(84, Math.round(pageW));
        const targetBase = Math.min(maxPx, Math.max(1, Math.round(val)));

        if (pushHistory) {
            this.pushHistoryState();
        }
        annot.width = targetBase / pageW;
        annot.height = targetBase / pageH;

        const halfW = annot.width / 2;
        const halfH = annot.height / 2;
        annot.x = Math.max(halfW, Math.min(1 - halfW, annot.x));
        annot.y = Math.max(halfH, Math.min(1 - halfH, annot.y));

        this.renderAnnotations();
        this.updateResizeBox();
        this.updateCommentSizeControl();
        this.saveAnnotations();
        this.syncHistoryUI();
    }

    getSelectedHighlightPixelSize(axis) {
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'highlight') return axis === 'width' ? 100 : 16;
        const pageDim = axis === 'width' ? (this.state.pageWidth || 600) : (this.state.pageHeight || 800);
        return Math.max(1, Math.round((axis === 'width' ? annot.width : annot.height) * pageDim));
    }

    closeHighlightSizeControl() {
        if (this.dom.highlightSizeControl) {
            this.dom.highlightSizeControl.classList.add('hidden');
        }
    }

    updateHighlightSizeControl() {
        if (!this.dom.highlightSizeControl) return;

        const isColorPopupOpen = this.dom.highlightColorPopup && !this.dom.highlightColorPopup.classList.contains('hidden');
        if (this.state.activeTool !== 'resize' || !this.state.selectedAnnotId || isColorPopupOpen) {
            this.dom.highlightSizeControl.classList.add('hidden');
            return;
        }

        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'highlight') {
            this.dom.highlightSizeControl.classList.add('hidden');
            return;
        }

        const pageW = this.state.pageWidth || 600;
        const pageH = this.state.pageHeight || 800;
        const maxPageW = Math.round(pageW);
        const maxPageH = Math.round(pageH);
        const wPx = Math.max(1, Math.round(annot.width * pageW));
        const hPx = Math.max(1, Math.round(annot.height * pageH));
        const isLine = annot.highlightMode === 'line';
        const minHeightArrow = isLine ? 4 : 14;
        const maxHeightArrow = isLine ? 120 : maxPageH;

        if (this.dom.hlWidthInput && document.activeElement !== this.dom.hlWidthInput) {
            this.dom.hlWidthInput.value = wPx;
        }
        if (this.dom.hlSelHeightInput && document.activeElement !== this.dom.hlSelHeightInput) {
            this.dom.hlSelHeightInput.value = hPx;
        }
        if (this.dom.btnHlWidthMinus) this.dom.btnHlWidthMinus.disabled = wPx <= 14;
        if (this.dom.btnHlWidthPlus) this.dom.btnHlWidthPlus.disabled = wPx >= maxPageW;
        if (this.dom.btnHlSelHeightMinus) this.dom.btnHlSelHeightMinus.disabled = hPx <= minHeightArrow;
        if (this.dom.btnHlSelHeightPlus) this.dom.btnHlSelHeightPlus.disabled = hPx >= maxHeightArrow;

        this.dom.highlightSizeControl.classList.remove('hidden');
    }

    changeSelectedHighlightSize(axis, delta) {
        const activeInput = axis === 'width' ? this.dom.hlWidthInput : this.dom.hlSelHeightInput;
        if (activeInput && document.activeElement === activeInput) {
            activeInput.blur();
        }
        if (!this.state.selectedAnnotId) return;
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'highlight') return;

        const pageW = Math.round(this.state.pageWidth || 600);
        const pageH = Math.round(this.state.pageHeight || 800);
        const isLine = annot.highlightMode === 'line';

        const current = this.getSelectedHighlightPixelSize(axis);
        const minLimit = axis === 'width' ? 14 : (isLine ? 4 : 14);
        const maxLimit = axis === 'width' ? pageW : (isLine ? 120 : pageH);

        const target = delta < 0
            ? Math.max(minLimit, current + delta)
            : Math.min(maxLimit, current + delta);

        if (target === current) return;
        this.applySelectedHighlightSizePx(axis, target, true);
    }

    applySelectedHighlightSizePx(axis, val, pushHistory = true) {
        if (!this.state.selectedAnnotId) return;
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'highlight') return;

        const pageW = this.state.pageWidth || 600;
        const pageH = this.state.pageHeight || 800;
        const maxPx = Math.max(1, Math.round(axis === 'width' ? pageW : pageH));
        const target = Math.min(maxPx, Math.max(1, Math.round(val)));

        if (pushHistory) {
            this.pushHistoryState();
        }

        if (axis === 'width') {
            const nextNormW = Math.min(1, target / pageW);
            annot.width = nextNormW;
            if (annot.x + nextNormW > 1) {
                annot.x = Math.max(0, 1 - nextNormW);
            }
        } else {
            const nextNormH = Math.min(1, target / pageH);
            if (annot.highlightMode === 'line') {
                const centerY = annot.y + annot.height / 2;
                annot.height = nextNormH;
                annot.y = Math.max(0, Math.min(1 - nextNormH, centerY - nextNormH / 2));
                this.state.highlightLineHeight = target;
                localStorage.setItem('flux-pdf-highlight-line-height', String(target));
                this.updateHighlightHeightUI();
            } else {
                annot.height = nextNormH;
                if (annot.y + nextNormH > 1) {
                    annot.y = Math.max(0, 1 - nextNormH);
                }
            }
        }

        this.renderAnnotations();
        this.updateResizeBox();
        this.saveAnnotations();
        this.syncHistoryUI();
    }

    findAnnotationAt(normX, normY) {
        const pageAnnots = this.state.annotations.filter(a => a.page === this.state.currentPage);
        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

        for (let i = pageAnnots.length - 1; i >= 0; i--) {
            const ann = pageAnnots[i];
            if (ann.type === 'highlight') {
                if (normX >= ann.x && normX <= ann.x + ann.width && normY >= ann.y && normY <= ann.y + ann.height) {
                    return ann;
                }
            } else if (ann.type === 'comment') {
                const sizeW = ann.width ? ann.width : (28 / (currentW || 600));
                const sizeH = ann.height ? ann.height : (28 / (currentH || 800));
                const halfW = sizeW / 2;
                const halfH = sizeH / 2;
                if (normX >= ann.x - halfW && normX <= ann.x + halfW && normY >= ann.y - halfH && normY <= ann.y + halfH) {
                    return ann;
                }
            }
        }
        return null;
    }

    startMoveOperation(e, annot) {
        this.state.isMovingSelected = true;
        this.state.resizeStartClient = { x: e.clientX, y: e.clientY };
        this.state.hasPushedHistoryForDrag = false;

        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

        let left, top, width, height;
        if (annot.type === 'highlight') {
            left = annot.x * currentW;
            top = annot.y * currentH;
            width = annot.width * currentW;
            height = annot.height * currentH;
        } else {
            const curSize = annot.width ? annot.width * currentW : (annot.height ? annot.height * currentH : 28);
            left = annot.x * currentW - curSize / 2;
            top = annot.y * currentH - curSize / 2;
            width = curSize;
            height = curSize;
        }
        this.state.resizeInitialBounds = { left, top, width, height };
    }

    handleResizePointerMove(e) {
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || !this.state.resizeInitialBounds) return;

        if (annot.type === 'comment') {
            return;
        }

        if (!this.state.hasPushedHistoryForDrag) {
            this.pushHistoryState();
            this.state.hasPushedHistoryForDrag = true;
        }

        const dx = e.clientX - this.state.resizeStartClient.x;
        const dy = e.clientY - this.state.resizeStartClient.y;
        const b = this.state.resizeInitialBounds;
        const handle = this.state.activeResizeHandle || 'se';

        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

        const minW = 1;
        const minH = 1;

        let newLeft = b.left;
        let newTop = b.top;
        let newRight = b.left + b.width;
        let newBottom = b.top + b.height;

        if (handle.includes('w')) newLeft = Math.max(0, Math.min(b.left + b.width - minW, b.left + dx));
        if (handle.includes('e')) newRight = Math.min(currentW, Math.max(b.left + minW, b.left + b.width + dx));
        if (handle.includes('n')) newTop = Math.max(0, Math.min(b.top + b.height - minH, b.top + dy));
        if (handle.includes('s')) newBottom = Math.min(currentH, Math.max(b.top + minH, b.top + b.height + dy));

        if (handle.includes('w') || handle.includes('e')) {
            const finalLeft = Math.max(0, Math.min(newLeft, currentW - minW));
            const finalW = Math.max(minW, Math.min(currentW - finalLeft, newRight - finalLeft));
            annot.x = finalLeft / currentW;
            annot.width = finalW / currentW;
        }

        if (handle.includes('n') || handle.includes('s')) {
            const finalTop = Math.max(0, Math.min(newTop, currentH - minH));
            const finalH = Math.max(minH, Math.min(currentH - finalTop, newBottom - finalTop));
            annot.y = finalTop / currentH;
            annot.height = finalH / currentH;
        }

        this.requestAnnotationRefresh();
    }

    finishResizeOperation() {
        this.cancelPendingAnnotationRefresh();
        this.state.isResizing = false;
        this.state.activeResizeHandle = null;
        this.state.resizeInitialBounds = null;
        if (this.state.hasPushedHistoryForDrag) {
            this.saveAnnotations();
            this.state.hasPushedHistoryForDrag = false;
        }
        this.updateResizeBox();
        this.renderAnnotations();
    }

    handleMovePointerMove(e) {
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || !this.state.resizeInitialBounds) return;

        if (!this.state.hasPushedHistoryForDrag) {
            this.pushHistoryState();
            this.state.hasPushedHistoryForDrag = true;
        }

        const dx = e.clientX - this.state.resizeStartClient.x;
        const dy = e.clientY - this.state.resizeStartClient.y;
        const b = this.state.resizeInitialBounds;
        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

        const finalLeft = Math.max(0, Math.min(currentW - b.width, b.left + dx));
        const finalTop = Math.max(0, Math.min(currentH - b.height, b.top + dy));

        if (annot.type === 'highlight') {
            annot.x = finalLeft / currentW;
            annot.y = finalTop / currentH;
        } else if (annot.type === 'comment') {
            annot.x = (finalLeft + b.width / 2) / currentW;
            annot.y = (finalTop + b.height / 2) / currentH;
        }

        this.requestAnnotationRefresh();
    }

    finishMoveOperation() {
        this.cancelPendingAnnotationRefresh();
        this.state.isMovingSelected = false;
        this.state.resizeInitialBounds = null;
        if (this.state.hasPushedHistoryForDrag) {
            this.saveAnnotations();
            this.state.hasPushedHistoryForDrag = false;
        }
        this.updateResizeBox();
        this.renderAnnotations();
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
        this.syncHistoryUI();
    }

    undo() {
        if (this.state.undoStack.length === 0) return;
        this.state.redoStack.push(JSON.stringify(this.state.annotations));
        this.state.annotations = JSON.parse(this.state.undoStack.pop());
        this.renderAnnotations();
        this.updateResizeBox();
        this.saveAnnotations();
        this.syncHistoryUI();
    }

    redo() {
        if (this.state.redoStack.length === 0) return;
        this.state.undoStack.push(JSON.stringify(this.state.annotations));
        this.state.annotations = JSON.parse(this.state.redoStack.pop());
        this.renderAnnotations();
        this.updateResizeBox();
        this.saveAnnotations();
        this.syncHistoryUI();
    }

    deleteSelectedAnnotation() {
        if (!this.state.selectedAnnotId) return;
        this.pushHistoryState();
        this.state.annotations = this.state.annotations.filter(a => a.id !== this.state.selectedAnnotId);
        this.state.selectedAnnotId = null;
        this.updateResizeBox();
        this.renderAnnotations();
        this.saveAnnotations();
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

    rectsIntersect(r1, r2) {
        return !(r2.x > r1.x + r1.width || r2.x + r2.width < r1.x || r2.y > r1.y + r1.height || r2.y + r2.height < r1.y);
    }

    clearTextHighlightPreview() {
        this.state.textHighlightStartAnchor = null;
        this.state.textHighlightPreviewRects = [];
        if (this.dom.textHighlightPreview) {
            this.dom.textHighlightPreview.innerHTML = '';
        }
    }

    findNearestPdfTextAnchor(clientX, clientY, maxDistPx = 42) {
        const layer = this.dom.textLayer;
        if (!layer) return null;

        const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT, null);
        const candidates = [];
        let node;
        while ((node = walker.nextNode())) {
            if (!node.nodeValue || node.nodeValue.length === 0) continue;
            const parent = node.parentElement;
            if (!parent) continue;
            const rect = parent.getBoundingClientRect();
            if (rect.width < 0.5 || rect.height < 0.5) continue;

            const dx = clientX < rect.left ? (rect.left - clientX) : (clientX > rect.right ? (clientX - rect.right) : 0);
            const dy = clientY < rect.top ? (rect.top - clientY) : (clientY > rect.bottom ? (clientY - rect.bottom) : 0);
            const dist = Math.hypot(dx, dy);
            if (dist <= maxDistPx) {
                candidates.push({ node, rect, dx, dy, dist });
            }
        }

        if (candidates.length === 0) return null;

        // Prefer text on the same horizontal line band, then smallest distance
        candidates.sort((a, b) => {
            const aOnLine = a.dy <= 3 ? 0 : 1;
            const bOnLine = b.dy <= 3 ? 0 : 1;
            if (aOnLine !== bOnLine) return aOnLine - bOnLine;
            if (Math.abs(a.dy - b.dy) > 3) return a.dy - b.dy;
            return a.dist - b.dist;
        });

        const best = candidates[0];
        const len = best.node.nodeValue.length;
        const range = document.createRange();
        let bestOffset = 0;
        let bestCharDist = Infinity;

        for (let i = 0; i <= len; i++) {
            let cx;
            if (i < len) {
                range.setStart(best.node, i);
                range.setEnd(best.node, i + 1);
                const r = range.getBoundingClientRect();
                if (r.width === 0 && r.height === 0) continue;
                cx = r.left;
                if (clientX >= r.left && clientX <= r.right) {
                    const mid = (r.left + r.right) / 2;
                    bestOffset = clientX <= mid ? i : i + 1;
                    bestCharDist = 0;
                    break;
                }
            } else {
                range.setStart(best.node, Math.max(0, len - 1));
                range.setEnd(best.node, len);
                const r = range.getBoundingClientRect();
                cx = r.right;
            }
            const d = Math.abs(clientX - cx);
            if (d < bestCharDist) {
                bestCharDist = d;
                bestOffset = i;
            }
        }

        return { node: best.node, offset: bestOffset };
    }

    computePdfTextHighlightRects(anchorA, anchorB) {
        if (!anchorA || !anchorB || !this.dom.wrapper) return [];
        const wrapperRect = this.dom.wrapper.getBoundingClientRect();
        if (!wrapperRect.width || !wrapperRect.height) return [];

        const rangeA = document.createRange();
        rangeA.setStart(anchorA.node, anchorA.offset);
        rangeA.collapse(true);

        const rangeB = document.createRange();
        rangeB.setStart(anchorB.node, anchorB.offset);
        rangeB.collapse(true);

        const cmp = rangeA.compareBoundaryPoints(Range.START_TO_START, rangeB);
        if (cmp === 0) return [];

        const start = cmp <= 0 ? anchorA : anchorB;
        const end = cmp <= 0 ? anchorB : anchorA;

        const selRange = document.createRange();
        selRange.setStart(start.node, start.offset);
        selRange.setEnd(end.node, end.offset);

        const rawRects = selRange.getClientRects();
        const normRects = [];
        for (let i = 0; i < rawRects.length; i++) {
            const r = rawRects[i];
            if (r.width < 0.8 || r.height < 0.8) continue;
            if (r.height > wrapperRect.height * 0.35 && r.width > wrapperRect.width * 0.9) continue;

            const nx = Math.max(0, Math.min(1, (r.left - wrapperRect.left) / wrapperRect.width));
            const ny = Math.max(0, Math.min(1, (r.top - wrapperRect.top) / wrapperRect.height));
            const nx2 = Math.max(0, Math.min(1, (r.right - wrapperRect.left) / wrapperRect.width));
            const ny2 = Math.max(0, Math.min(1, (r.bottom - wrapperRect.top) / wrapperRect.height));
            if (nx2 - nx <= 0.0002 || ny2 - ny <= 0.0002) continue;

            normRects.push({
                x: nx,
                y: ny,
                width: nx2 - nx,
                height: ny2 - ny
            });
        }

        if (normRects.length === 0) return [];

        // Group rects onto visual lines and merge contiguous segments on each line
        const lines = [];
        for (let i = 0; i < normRects.length; i++) {
            const cur = normRects[i];
            const curMidY = cur.y + cur.height / 2;
            let placed = false;

            for (let l = 0; l < lines.length; l++) {
                const line = lines[l];
                const lineMidY = line.y + line.height / 2;
                const tolY = Math.max(line.height, cur.height) * 0.55;
                if (Math.abs(curMidY - lineMidY) <= tolY) {
                    line.items.push(cur);
                    const minY = Math.min(line.y, cur.y);
                    const maxY = Math.max(line.y + line.height, cur.y + cur.height);
                    line.y = minY;
                    line.height = maxY - minY;
                    placed = true;
                    break;
                }
            }

            if (!placed) {
                lines.push({ y: cur.y, height: cur.height, items: [cur] });
            }
        }

        const merged = [];
        for (let l = 0; l < lines.length; l++) {
            const items = lines[l].items.sort((a, b) => a.x - b.x);
            let acc = { ...items[0] };
            for (let k = 1; k < items.length; k++) {
                const next = items[k];
                const gap = next.x - (acc.x + acc.width);
                const maxGap = Math.max(acc.height, next.height) * 2.5;
                if (gap <= maxGap) {
                    const minX = Math.min(acc.x, next.x);
                    const minY = Math.min(acc.y, next.y);
                    const maxX = Math.max(acc.x + acc.width, next.x + next.width);
                    const maxY = Math.max(acc.y + acc.height, next.y + next.height);
                    acc = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
                } else {
                    merged.push(acc);
                    acc = { ...next };
                }
            }
            merged.push(acc);
        }

        return merged;
    }

    renderPdfTextHighlightPreview(normRects) {
        if (!this.dom.textHighlightPreview) return;
        this.dom.textHighlightPreview.innerHTML = '';
        if (!normRects || normRects.length === 0) return;

        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);
        const cfg = this.getHighlightConfig(this.state.highlightColor);

        for (let i = 0; i < normRects.length; i++) {
            const r = normRects[i];
            const div = document.createElement('div');
            div.className = 'pdf-text-highlight-preview-rect';
            div.style.left = `${r.x * currentW}px`;
            div.style.top = `${r.y * currentH}px`;
            div.style.width = `${r.width * currentW}px`;
            div.style.height = `${r.height * currentH}px`;
            div.style.backgroundColor = cfg.rgba;
            div.style.borderColor = cfg.border;
            this.dom.textHighlightPreview.appendChild(div);
        }
    }

    clearAllTouchState() {
        this._isTrackpadGesturing = false;
        this._gestureLastScale = 1;
        this.state.activePointers.clear();
        this.state.isPinching = false;
        this.state.prevPinchDist = 0;
        this.state.prevPinchMidX = 0;
        this.state.prevPinchMidY = 0;
        this.state.isInteracting = false;
        this.state.isMovingSelected = false;
        this.state.drawStartNorm = null;
        this.clearTextHighlightPreview();
        if (this.dom.selectionBox) this.dom.selectionBox.style.display = 'none';
    }

    handlePointerDown(e) {
        if (!this.pdfDoc) return;
        if (e.target.closest('.pdf-toolbar, .pdf-nav-btn, .pdf-header, .pdf-search-bar, .pdf-zoom-popover, .modal-overlay, .annotation-comment-marker, .pdf-comment-size-control, .pdf-highlight-color-control')) {
            return;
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
            this.state.moveToolPendingDeselect = false;
            this.state.resizeToolPendingDeselect = false;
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

            if ((this.state.activeTool === 'highlight' || this.state.activeTool === 'eraser' || this.state.activeTool === 'comment') && !isOnPage) {
                this.state.isInteracting = false;
                return;
            }

            this.state.isInteracting = true;
            this.state.pointerDownPos = { x: e.clientX, y: e.clientY };
            this.state.stageStartPos = { x: this.state.panX, y: this.state.panY };
            this.state.moveToolPendingDeselect = false;
            this.state.resizeToolPendingDeselect = false;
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
            } else if (this.state.activeTool === 'resize') {
                const pageCoord = this.getPageNormalizedCoord(e.clientX, e.clientY);
                const hit = this.findAnnotationAt(pageCoord.x, pageCoord.y);
                if (hit) {
                    this.selectAnnotationForResize(hit.id);
                    this.state.resizeToolPendingDeselect = false;
                } else {
                    this.state.resizeToolPendingDeselect = true;
                }
            } else if (this.state.activeTool === 'move') {
                const pageCoord = this.getPageNormalizedCoord(e.clientX, e.clientY);
                const hit = this.findAnnotationAt(pageCoord.x, pageCoord.y);
                if (hit) {
                    this.selectAnnotationForResize(hit.id);
                    this.state.moveToolPendingDeselect = false;
                    this.startMoveOperation(e, hit);
                } else if (this.state.selectedAnnotId) {
                    this.state.moveToolPendingDeselect = true;
                    const currentSel = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
                    if (currentSel) this.startMoveOperation(e, currentSel);
                }
            }
        }
    }

    handlePointerMove(e) {
        if (e.pointerType === 'mouse' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
            this._lastMouseClientPos = { x: e.clientX, y: e.clientY };
        }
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
                const newZoom = Math.max(0.05, Math.min(12, this.state.zoom * scaleFactor));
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
        if (this.state.activeTool === 'select') return;

        e.preventDefault();

        const dx = e.clientX - this.state.pointerDownPos.x;
        const dy = e.clientY - this.state.pointerDownPos.y;

        if (this.state.activeTool === 'move' && this.state.isMovingSelected) {
            const dist = Math.hypot(dx, dy);
            if (dist > 4) {
                this.state.moveToolPendingDeselect = false;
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
        this.state.activePointers.delete(e.pointerId);

        if (this.state.isPinching) {
            if (this.state.activePointers.size === 0) {
                this.state.isPinching = false;
                this._lastPinchEndTime = Date.now();
                this.state.prevPinchDist = 0;
                this.state.isInteracting = false;
                this.state.resizeToolPendingDeselect = false;
                this.state.moveToolPendingDeselect = false;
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

        if (this.state.activeTool === 'resize') {
            if (this.state.resizeToolPendingDeselect && distDragged < 8) {
                this.selectAnnotationForResize(null);
            }
            this.state.resizeToolPendingDeselect = false;
            return;
        }

        if (this.state.activeTool === 'move') {
            if (this.state.moveToolPendingDeselect) {
                if (distDragged < 8) {
                    this.selectAnnotationForResize(null);
                }
                this.state.isMovingSelected = false;
                this.state.resizeInitialBounds = null;
                this.state.moveToolPendingDeselect = false;
            } else if (this.state.isMovingSelected) {
                this.finishMoveOperation();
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
                const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
                const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

                const newAnnots = this.state.annotations.filter(ann => {
                    if (ann.page !== this.state.currentPage) return true;
                    let annotRect;
                    if (ann.type === 'highlight') {
                        annotRect = { x: ann.x, y: ann.y, width: ann.width, height: ann.height };
                    } else if (ann.type === 'comment') {
                        const annSize = ann.width ? ann.width * currentW : (ann.height ? ann.height * currentH : 28);
                        const annW = annSize / currentW;
                        const annH = annSize / currentH;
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
        }
    }

    handlePointerCancel(e) {
        this.state.activePointers.delete(e.pointerId);
        if (this.state.activePointers.size === 0) {
            this.state.isPinching = false;
            this.state.prevPinchDist = 0;
            this.state.isInteracting = false;
            this.state.isMovingSelected = false;
            this.state.moveToolPendingDeselect = false;
            this.state.resizeToolPendingDeselect = false;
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
                if (annot.type === 'highlight') {
                    left = annot.x * currentW;
                    top = annot.y * currentH;
                    width = annot.width * currentW;
                    height = annot.height * currentH;
                } else {
                    const curSize = annot.width ? annot.width * currentW : (annot.height ? annot.height * currentH : 28);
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
            if (this.state.activeTool !== 'move') return;
            e.preventDefault();
            e.stopPropagation();
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }
            const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
            if (!annot) return;

            this.state.moveToolPendingDeselect = false;
            this.startMoveOperation(e, annot);

            if (this.dom.resizeBox.setPointerCapture) {
                try { this.dom.resizeBox.setPointerCapture(e.pointerId); } catch (_) { }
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

    static HIGHLIGHT_COLORS = {
        yellow: { hex: '#facc15', rgba: 'rgba(250, 204, 21, 0.45)', border: '#ca8a04', name: 'Giallo', pdfRgb: [0.98, 0.80, 0.08] },
        green: { hex: '#2ed573', rgba: 'rgba(46, 213, 115, 0.45)', border: '#26af5f', name: 'Verde', pdfRgb: [0.18, 0.84, 0.45] },
        fuchsia: { hex: '#fd79a8', rgba: 'rgba(253, 121, 168, 0.45)', border: '#e84393', name: 'Fucsia', pdfRgb: [0.99, 0.47, 0.66] },
        orange: { hex: '#ffa502', rgba: 'rgba(255, 165, 2, 0.45)', border: '#e67e22', name: 'Arancione', pdfRgb: [1.0, 0.65, 0.01] },
        blue: { hex: '#00d2ff', rgba: 'rgba(0, 210, 255, 0.45)', border: '#0097e6', name: 'Azzurro', pdfRgb: [0.0, 0.82, 1.0] }
    };

    static createCommentAppearanceStream(pdfDoc, w, h) {
        const r = Math.min(w, h) / 2;
        const cx = w / 2;
        const cy = h / 2;
        const k = r * 0.55228475;

        const ops = [
            'q',
            '0.008 0.518 0.780 rg',
            '0.008 0.518 0.780 RG',
            '1 w',
            `${cx} ${cy + r} m`,
            `${(cx + k).toFixed(2)} ${cy + r} ${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${cx + r} ${cy} c`,
            `${cx + r} ${(cy - k).toFixed(2)} ${(cx + k).toFixed(2)} ${cy - r} ${cx} ${cy - r} c`,
            `${(cx - k).toFixed(2)} ${cy - r} ${cx - r} ${(cy - k).toFixed(2)} ${cx - r} ${cy} c`,
            `${cx - r} ${(cy + k).toFixed(2)} ${(cx - k).toFixed(2)} ${cy + r} ${cx} ${cy + r} c`,
            'B',
            '1 1 1 rg',
            '1 1 1 RG',
            `${Math.max(1, r * 0.14).toFixed(2)} w`,
            '1 J 1 j',
            `${(cx - r * 0.42).toFixed(2)} ${(cy - r * 0.22).toFixed(2)} m`,
            `${(cx - r * 0.48).toFixed(2)} ${(cy - r * 0.50).toFixed(2)} l`,
            `${(cx - r * 0.20).toFixed(2)} ${(cy - r * 0.38).toFixed(2)} l`,
            `${(cx + r * 0.44).toFixed(2)} ${(cy - r * 0.38).toFixed(2)} l`,
            `${(cx + r * 0.44).toFixed(2)} ${(cy + r * 0.38).toFixed(2)} l`,
            `${(cx - r * 0.42).toFixed(2)} ${(cy + r * 0.38).toFixed(2)} l`,
            'h',
            'B',
            '0.008 0.518 0.780 RG',
            `${Math.max(1, r * 0.12).toFixed(2)} w`,
            `${(cx - r * 0.22).toFixed(2)} ${(cy + r * 0.12).toFixed(2)} m ${(cx + r * 0.24).toFixed(2)} ${(cy + r * 0.12).toFixed(2)} l S`,
            `${(cx - r * 0.22).toFixed(2)} ${(cy - r * 0.12).toFixed(2)} m ${(cx + r * 0.10).toFixed(2)} ${(cy - r * 0.12).toFixed(2)} l S`,
            'Q'
        ].join('\n');

        const stream = pdfDoc.context.stream(ops, {
            Type: 'XObject',
            Subtype: 'Form',
            FormType: 1,
            BBox: [0, 0, w, h],
            Resources: {}
        });
        return pdfDoc.context.register(stream);
    }

    static async applyAnnotationsToPdf(pdfBytes, annotations, fileName = "Document.pdf") {
        if (!window.PDFLib || !pdfBytes) return pdfBytes;
        if (!annotations || annotations.length === 0) return pdfBytes;

        let bytes = pdfBytes;
        if (bytes instanceof Blob) {
            bytes = await bytes.arrayBuffer();
        }

        const { PDFDocument, PDFName, PDFString, PDFHexString } = window.PDFLib;
        const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const pages = pdfDoc.getPages();

        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const dateStr = `D:${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;

        const getOrCreateAnnotsArray = (pdfPage) => {
            const annotsRaw = pdfPage.node.get(PDFName.of('Annots'));
            let annotsArray = annotsRaw ? pdfDoc.context.lookup(annotsRaw) : null;
            if (!annotsArray || typeof annotsArray.push !== 'function') {
                annotsArray = pdfDoc.context.obj([]);
                pdfPage.node.set(PDFName.of('Annots'), annotsArray);
            }
            return annotsArray;
        };

        for (let p = 0; p < pages.length; p++) {
            const pageIndex = p + 1;
            const pdfPage = pages[p];
            const { width: pW, height: pH } = pdfPage.getSize();
            const pageAnnots = annotations.filter(a => a.page === pageIndex);

            for (const ann of pageAnnots) {
                if (ann.type === 'highlight') {
                    const rectX = ann.x * pW;
                    const rectY = pH - (ann.y + ann.height) * pH;
                    const rectW = ann.width * pW;
                    const rectH = ann.height * pH;

                    const colorConf = FluxPdfViewer.HIGHLIGHT_COLORS[ann.color] || FluxPdfViewer.HIGHLIGHT_COLORS.yellow;
                    const rgbColor = colorConf.pdfRgb || [0.98, 0.80, 0.08];

                    const annotDict = pdfDoc.context.obj({
                        Type: 'Annot',
                        Subtype: 'Highlight',
                        Rect: [rectX, rectY, rectX + rectW, rectY + rectH],
                        QuadPoints: [
                            rectX, rectY + rectH,
                            rectX + rectW, rectY + rectH,
                            rectX, rectY,
                            rectX + rectW, rectY
                        ],
                        C: rgbColor,
                        CA: 0.45,
                        F: 4,
                        LensAnnot: true
                    });
                    const annotRef = pdfDoc.context.register(annotDict);
                    const existingAnnots = getOrCreateAnnotsArray(pdfPage);
                    existingAnnots.push(annotRef);

                } else if (ann.type === 'comment') {
                    const ptX = ann.x * pW;
                    const ptY = pH - ann.y * pH;
                    const curSize = Math.max(1, ann.width ? ann.width * pW : (ann.height ? ann.height * pH : 24));
                    const halfSize = curSize / 2;
                    const rect = [ptX - halfSize, ptY - halfSize, ptX + halfSize, ptY + halfSize];

                    const apStreamRef = FluxPdfViewer.createCommentAppearanceStream(pdfDoc, curSize, curSize);
                    const commentText = ann.text || '';
                    const contentsString = PDFHexString.fromText(commentText);

                    const textAnnot = pdfDoc.context.obj({
                        Type: 'Annot',
                        Subtype: 'Text',
                        Rect: rect,
                        Contents: contentsString,
                        T: PDFString.of('Lens Comment'),
                        M: PDFString.of(dateStr),
                        Name: PDFName.of('Comment'),
                        C: [0.01, 0.52, 0.78],
                        F: 4,
                        AP: pdfDoc.context.obj({
                            N: apStreamRef
                        }),
                        LensAnnot: true
                    });
                    const textRef = pdfDoc.context.register(textAnnot);

                    const popupW = 180;
                    const popupH = 80;
                    const popupRect = [
                        Math.min(pW - popupW - 10, ptX + halfSize + 4),
                        Math.max(10, ptY - popupH / 2),
                        Math.min(pW - 10, ptX + halfSize + 4 + popupW),
                        Math.max(10, ptY - popupH / 2) + popupH
                    ];

                    const popupAnnot = pdfDoc.context.obj({
                        Type: 'Annot',
                        Subtype: 'Popup',
                        Rect: popupRect,
                        Parent: textRef,
                        Open: false,
                        LensAnnot: true
                    });
                    const popupRef = pdfDoc.context.register(popupAnnot);
                    textAnnot.set(PDFName.of('Popup'), popupRef);

                    const existingAnnots = getOrCreateAnnotsArray(pdfPage);
                    existingAnnots.push(textRef);
                    existingAnnots.push(popupRef);
                }
            }
        }

        pdfDoc.setSubject('LENS_DATA:' + JSON.stringify(annotations));
        return await pdfDoc.save();
    }

    async exportAnnotatedPDF() {
        if (!window.PDFLib) {
            alert('PDF-Lib library is not available. Please verify your connection.');
            return;
        }

        try {
            let bytes = null;

            // Read fresh binary data directly from IndexedDB on demand at export time
            if (this.assetId) {
                const db = window.FluxDB || (typeof FluxDB !== 'undefined' ? FluxDB : null);
                if (db) {
                    const asset = await db.getAsset(this.assetId);
                    if (asset instanceof Blob) {
                        bytes = await asset.arrayBuffer();
                    } else if (asset instanceof ArrayBuffer) {
                        bytes = asset;
                    } else if (asset && asset.buffer instanceof ArrayBuffer) {
                        bytes = asset.buffer;
                    } else if (typeof asset === 'string') {
                        bytes = await this.dataUrlToArrayBuffer(asset);
                    }
                }
            }

            // Fallback for legacy embedded PDFs without an IndexedDB assetId
            if ((!bytes || bytes.byteLength === 0) && this.elementId && window.flux) {
                let targetEl = window.flux.whiteboard
                    ? window.flux.whiteboard.elements.find(el => el.id === this.elementId)
                    : null;
                if (!targetEl && window.flux.project && Array.isArray(window.flux.project.boards)) {
                    for (const board of window.flux.project.boards) {
                        const found = (board.elements || []).find(el => el.id === this.elementId);
                        if (found) { targetEl = found; break; }
                    }
                }
                if (targetEl && targetEl.src) {
                    bytes = await this.dataUrlToArrayBuffer(targetEl.src);
                }
            }

            if (bytes instanceof Blob) {
                bytes = await bytes.arrayBuffer();
            }

            if (!bytes || bytes.byteLength === 0) {
                throw new Error("Could not retrieve valid PDF binary data.");
            }

            const savedBytes = await FluxPdfViewer.applyAnnotationsToPdf(bytes, this.state.annotations, this.fileName);

            const blob = new Blob([savedBytes], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = (this.fileName || 'Document').replace(/\.pdf$/i, '') + '_annotated.pdf';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 2000);
        } catch (err) {
            console.error('Export error:', err);
            alert('Failed to export annotated PDF: ' + (err.message || err));
        }
    }
}

window.FluxPdfViewer = FluxPdfViewer;
