/**
 * @class FluxPdfUI
 * @description UI Presentation Adapter for FluxPdfViewer.
 * Encapsulates PDF viewer DOM references, header/toolbar/popover/modal chrome,
 * navigation arrow auto-hide, split-screen classes, resize overlay box, and
 * annotation DOM rendering.
 */
class FluxPdfUI {
    constructor() {
        this.dom = this.cacheDOM();
        this.navHideTimer = null;
        this.edgeHintTimer = null;
        this.edgeHintHideClassTimer = null;
    }

    cacheDOM() {
        return {
            overlay: document.getElementById('pdf-viewer-overlay'),
            header: document.querySelector('.pdf-header'),
            headerScroll: document.querySelector('.pdf-header-scroll'),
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
            edgeHintLeft: document.getElementById('pdf-edge-hint-left'),
            edgeHintRight: document.getElementById('pdf-edge-hint-right'),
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

            edgeWidthControl: document.getElementById('pdf-edge-width-control'),
            btnEdgeWidthMinus: document.getElementById('btn-pdf-edge-minus'),
            btnEdgeWidthPlus: document.getElementById('btn-pdf-edge-plus'),
            edgeWidthInput: document.getElementById('input-pdf-edge-width'),
            btnEdgeWidthDone: document.getElementById('btn-pdf-edge-done'),

            gotoModal: document.getElementById('pdf-goto-modal'),
            gotoInput: document.getElementById('input-goto-page'),
            gotoConfirm: document.getElementById('btn-confirm-goto'),
            gotoClose: document.getElementById('btn-close-goto'),
            gotoRangeText: document.getElementById('goto-page-range'),

            optionsModal: document.getElementById('pdf-options-modal'),
            btnCloseOptions: document.getElementById('btn-close-pdf-options'),
            optionsFilename: document.getElementById('pdf-options-filename'),
            coverTopbarStatus: document.getElementById('pdf-cover-topbar-status'),
            btnAdjustEdgeZone: document.getElementById('btn-adjust-edge-zone-pdf'),
            edgeZoneOptionStatus: document.getElementById('pdf-edge-zone-option-status'),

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
            hlColorOpts: document.querySelectorAll('.pdf-hl-color-opt'),

            textStyleControl: document.getElementById('pdf-text-style-control'),
            textSizeInput: document.getElementById('input-pdf-text-size'),
            btnTextSizeMinus: document.getElementById('btn-pdf-text-size-minus'),
            btnTextSizePlus: document.getElementById('btn-pdf-text-size-plus'),
            textColorOpts: document.querySelectorAll('.pdf-text-color-opt'),
            btnTextEdit: document.getElementById('btn-pdf-text-edit'),

            textModal: document.getElementById('pdf-text-modal'),
            btnCloseTextModal: document.getElementById('btn-close-pdf-text'),
            btnModalTextSizeMinus: document.getElementById('btn-pdf-modal-text-size-minus'),
            modalTextSizeInput: document.getElementById('input-pdf-modal-text-size'),
            btnModalTextSizePlus: document.getElementById('btn-pdf-modal-text-size-plus'),
            modalTextColorOpts: document.querySelectorAll('.pdf-modal-text-color-opt'),
            textTextarea: document.getElementById('pdf-text-textarea'),
            btnDeleteText: document.getElementById('btn-delete-pdf-text'),
            btnSaveText: document.getElementById('btn-save-pdf-text')
        };
    }

    isOpen() {
        return !!(this.dom.overlay && !this.dom.overlay.classList.contains('hidden'));
    }

    isMinimized() {
        return !!(this.dom.pill && !this.dom.pill.classList.contains('hidden'));
    }

    isCommentModalOpen() {
        return !!(this.dom.commentModal && !this.dom.commentModal.classList.contains('hidden'));
    }

    isGotoModalOpen() {
        return !!(this.dom.gotoModal && !this.dom.gotoModal.classList.contains('hidden'));
    }

    isOptionsModalOpen() {
        return !!(this.dom.optionsModal && !this.dom.optionsModal.classList.contains('hidden'));
    }

    isTextModalOpen() {
        return !!(this.dom.textModal && !this.dom.textModal.classList.contains('hidden'));
    }

    isAnyModalOpen() {
        return this.isCommentModalOpen() || this.isTextModalOpen() || this.isGotoModalOpen() || this.isOptionsModalOpen();
    }

    isSearchOpen() {
        return !!(this.dom.searchBar && !this.dom.searchBar.classList.contains('hidden'));
    }

    isZoomPopoverOpen() {
        return !!(this.dom.zoomPopover && !this.dom.zoomPopover.classList.contains('hidden'));
    }

    isEdgeWidthControlOpen() {
        return !!(this.dom.edgeWidthControl && !this.dom.edgeWidthControl.classList.contains('hidden'));
    }

    showOpenState(fileName, focusOverlay = true) {
        if (this.dom.overlay.parentElement !== document.body) {
            document.body.appendChild(this.dom.overlay);
        }
        if (this.dom.title) this.dom.title.textContent = fileName;
        if (this.dom.optionsFilename) this.dom.optionsFilename.textContent = fileName;
        if (this.dom.pillTitle) this.dom.pillTitle.textContent = fileName;
        if (this.dom.pill) this.dom.pill.setAttribute('title', fileName);

        this.dom.overlay.classList.remove('hidden');
        this.dom.overlay.style.display = 'flex';
        this.dom.overlay.style.visibility = 'visible';
        this.dom.overlay.style.opacity = '1';
        this.dom.pill.classList.add('hidden');
        if (focusOverlay) {
            this.dom.overlay.focus();
        }
    }

    showClosedState() {
        this.hideEdgeHints();
        this.dom.overlay.classList.add('hidden');
        this.dom.overlay.style.display = 'none';
        this.dom.overlay.style.visibility = 'hidden';
        this.dom.overlay.style.opacity = '0';
        this.dom.pill.classList.add('hidden');
    }

    showMinimizedState() {
        this.hideEdgeHints();
        this.dom.overlay.classList.add('hidden');
        this.dom.overlay.style.display = 'none';
        this.dom.overlay.style.visibility = 'hidden';
        this.dom.overlay.style.opacity = '0';
        this.dom.pill.classList.remove('hidden');
    }

    showRestoredState() {
        if (this.dom.overlay.parentElement) document.body.appendChild(this.dom.overlay);
        this.dom.pill.classList.add('hidden');
        this.dom.overlay.classList.remove('hidden');
        this.dom.overlay.style.display = 'flex';
        this.dom.overlay.style.visibility = 'visible';
        this.dom.overlay.style.opacity = '1';
        this.dom.overlay.focus();
    }

    selectToolUI(tool) {
        this.dom.toolBtns.forEach(btn => {
            const btnTool = btn.getAttribute('data-pdf-tool');
            const isMatch = btnTool === tool || (tool === 'highlight' && btnTool === 'highlighter');
            btn.classList.toggle('active', isMatch);
        });

        if (this.dom.container) {
            const toolClasses = ['tool-select', 'tool-pan', 'tool-transform', 'tool-highlight', 'tool-comment', 'tool-text', 'tool-resize', 'tool-move', 'tool-eraser'];
            this.dom.container.classList.remove(...toolClasses);
            if (tool && toolClasses.includes(`tool-${tool}`)) {
                this.dom.container.classList.add(`tool-${tool}`);
            }
        }
    }

    setToolbarPositionUI(valid) {
        if (this.dom.overlay) {
            this.dom.overlay.classList.toggle('pdf-toolbar-top', valid === 'top');
        }
    }

    setCoverTopbarUI(active) {
        if (this.dom.overlay) {
            this.dom.overlay.classList.toggle('cover-topbar', active);
        }
        if (this.dom.btnCoverTopbar) {
            this.dom.btnCoverTopbar.classList.toggle('active', active);
        }
        if (this.dom.coverTopbarStatus) {
            this.dom.coverTopbarStatus.textContent = typeof window.t === 'function'
                ? window.t(active ? 'common.on' : 'common.off')
                : (active ? 'On' : 'Off');
        }
    }

    updateSplitButtonTitle(mode) {
        if (!this.dom.btnSplit) return;
        const tr = typeof window.t === 'function' ? window.t : null;
        if (mode) {
            let nextTitle = tr ? tr('split.switchHalf') : "Switch Half";
            if (mode === 'left') nextTitle = tr ? tr('split.switchRight') : "Switch to Right Half";
            else if (mode === 'right') nextTitle = tr ? tr('split.switchLeft') : "Switch to Left Half";
            else if (mode === 'top') nextTitle = tr ? tr('split.switchBottom') : "Switch to Bottom Half";
            else if (mode === 'bottom') nextTitle = tr ? tr('split.switchTop') : "Switch to Top Half";
            this.dom.btnSplit.title = nextTitle;
        } else {
            this.dom.btnSplit.title = tr ? tr('pdf.splitScreen') : "Split Screen";
        }
    }

    updateSplitIcon(splitMode) {
        if (!this.dom.btnSplit) return;
        const isLandscape = window.innerWidth >= window.innerHeight;
        const isVertical = splitMode
            ? (splitMode === 'top' || splitMode === 'bottom')
            : !isLandscape;

        if (window.fluxUI) {
            this.dom.btnSplit.innerHTML = window.fluxUI.icon(isVertical ? 'splitVertical' : 'splitHorizontal');
        }
    }

    setSplitModeUI(mode, { boardActive = false, isMdOpen = false } = {}) {
        document.body.classList.remove('pdf-split-left', 'pdf-split-right', 'pdf-split-top', 'pdf-split-bottom');
        this.dom.overlay.classList.remove('split-left', 'split-right', 'split-top', 'split-bottom', 'split-mode', 'split-focused');

        if (mode) {
            document.querySelectorAll('.editor-overlay.split-focused').forEach(el => el.classList.remove('split-focused'));
            this.dom.overlay.classList.add('split-mode', `split-${mode}`, 'split-focused');
            document.body.classList.add(`pdf-split-${mode}`);

            if (this.dom.btnFullscreen) {
                this.dom.btnFullscreen.classList.remove('hidden');
            }

            if (this.dom.btnSplit) {
                this.dom.btnSplit.classList.add('active');
                this.updateSplitButtonTitle(mode);
            }

            if (boardActive) {
                if (isMdOpen) {
                    this.dom.bottomToolbar.classList.add('hidden');
                    if (window.flux && window.flux.dom.editBar) window.flux.dom.editBar.classList.add('hidden');
                } else {
                    this.dom.bottomToolbar.classList.remove('hidden');
                    if (window.flux) window.flux.updateEditBar();
                }
            }
        } else {
            if (this.dom.btnFullscreen) {
                this.dom.btnFullscreen.classList.add('hidden');
            }

            if (this.dom.btnSplit) {
                this.dom.btnSplit.classList.remove('active');
                this.updateSplitButtonTitle(null);
            }

            if (window.flux) {
                this.dom.bottomToolbar.classList.add('hidden');
                window.flux.dom.editBar.classList.add('hidden');
            }
        }

        this.updateSplitIcon(mode);
    }

    setSplitFocused(focused) {
        if (!this.dom.overlay) return;
        this.dom.overlay.classList.toggle('split-focused', !!focused);
    }

    // --- NAVIGATION ARROWS ---

    showNavArrows(delaySec) {
        if (this.dom.btnPrev) this.dom.btnPrev.classList.remove('auto-hidden');
        if (this.dom.btnNext) this.dom.btnNext.classList.remove('auto-hidden');
        this.scheduleNavArrowsHide(delaySec);
    }

    hideNavArrows(delaySec) {
        const supportsTrueHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        if (
            supportsTrueHover && (
                (this.dom.btnPrev && this.dom.btnPrev.matches(':hover')) ||
                (this.dom.btnNext && this.dom.btnNext.matches(':hover'))
            )
        ) {
            this.scheduleNavArrowsHide(delaySec);
            return;
        }
        if (this.dom.btnPrev) this.dom.btnPrev.classList.add('auto-hidden');
        if (this.dom.btnNext) this.dom.btnNext.classList.add('auto-hidden');
    }

    scheduleNavArrowsHide(delaySec = 3) {
        clearTimeout(this.navHideTimer);
        if (!this.dom.overlay || this.dom.overlay.classList.contains('hidden')) return;
        if (delaySec <= 0) return;
        this.navHideTimer = setTimeout(() => {
            this.hideNavArrows(delaySec);
        }, delaySec * 1000);
    }

    clearNavArrowsTimer() {
        clearTimeout(this.navHideTimer);
        this.navHideTimer = null;
    }

    // --- EDGE TAP NAVIGATION ---

    setNavModeUI(mode) {
        if (this.dom.overlay) {
            this.dom.overlay.classList.toggle('pdf-nav-edges', mode === 'edges');
        }
        if (mode !== 'edges') {
            this.hideEdgeHints();
        }
    }

    setEdgeZoneWidthUI(pct) {
        const safePct = Math.min(45, Math.max(5, Number(pct) || 15));
        if (this.dom.overlay) {
            this.dom.overlay.style.setProperty('--pdf-edge-zone-width', `${safePct}%`);
        }
        this.updateEdgeWidthControlUI(safePct);
    }

    updateEdgeWidthControlUI(pct) {
        const safePct = Math.min(45, Math.max(5, Number(pct) || 15));
        if (this.dom.edgeWidthInput && document.activeElement !== this.dom.edgeWidthInput) {
            this.dom.edgeWidthInput.value = safePct;
        }
        if (this.dom.btnEdgeWidthMinus) {
            this.dom.btnEdgeWidthMinus.disabled = safePct <= 5;
        }
        if (this.dom.btnEdgeWidthPlus) {
            this.dom.btnEdgeWidthPlus.disabled = safePct >= 45;
        }
        if (this.dom.edgeZoneOptionStatus) {
            this.dom.edgeZoneOptionStatus.textContent = `${safePct}%`;
        }
    }

    openEdgeWidthControl(pct) {
        this.closeZoomPopoverUI();
        this.closeSearchUI();
        this.closeHighlightColorPopup();
        this.closeHighlightHeightPopup();
        this.closeHighlightSizeControl();
        this.updateCommentSizeControlUI(false, 18);
        this.updateTextStyleControlUI(false);
        this.clearEdgeHintTimer();
        this.updateEdgeWidthControlUI(pct);

        if (this.dom.edgeWidthControl) {
            this.dom.edgeWidthControl.classList.remove('hidden');
        }
        if (this.dom.overlay) {
            this.dom.overlay.classList.add('edge-adjusting');
        }
        [this.dom.edgeHintLeft, this.dom.edgeHintRight].forEach(el => {
            if (!el) return;
            el.classList.remove('hidden', 'is-disabled');
            el.classList.add('visible');
        });
    }

    closeEdgeWidthControl() {
        if (this.dom.edgeWidthControl) {
            this.dom.edgeWidthControl.classList.add('hidden');
        }
        if (this.dom.overlay) {
            this.dom.overlay.classList.remove('edge-adjusting');
        }
        this.hideEdgeHints();
    }

    clearEdgeHintTimer() {
        clearTimeout(this.edgeHintTimer);
        this.edgeHintTimer = null;
        clearTimeout(this.edgeHintHideClassTimer);
        this.edgeHintHideClassTimer = null;
    }

    hideEdgeHints() {
        this.clearEdgeHintTimer();
        [this.dom.edgeHintLeft, this.dom.edgeHintRight].forEach(el => {
            if (!el) return;
            el.classList.remove('visible', 'is-disabled');
            el.classList.add('hidden');
        });
    }

    showEdgeHints(currentPage, totalPages, durationMs = 2000) {
        if (this.isEdgeWidthControlOpen()) return;
        this.clearEdgeHintTimer();
        if (!this.dom.edgeHintLeft && !this.dom.edgeHintRight) return;
        if (!totalPages || totalPages <= 1) {
            this.hideEdgeHints();
            return;
        }

        if (this.dom.edgeHintLeft) {
            this.dom.edgeHintLeft.classList.toggle('is-disabled', currentPage <= 1);
            this.dom.edgeHintLeft.classList.remove('hidden');
        }
        if (this.dom.edgeHintRight) {
            this.dom.edgeHintRight.classList.toggle('is-disabled', currentPage >= totalPages);
            this.dom.edgeHintRight.classList.remove('hidden');
        }

        if (this.dom.edgeHintLeft) void this.dom.edgeHintLeft.offsetWidth;
        else if (this.dom.edgeHintRight) void this.dom.edgeHintRight.offsetWidth;

        if (this.dom.edgeHintLeft) this.dom.edgeHintLeft.classList.add('visible');
        if (this.dom.edgeHintRight) this.dom.edgeHintRight.classList.add('visible');

        const activeTimer = setTimeout(() => {
            if (this.edgeHintTimer !== activeTimer) return;
            this.edgeHintTimer = null;
            if (this.dom.edgeHintLeft) this.dom.edgeHintLeft.classList.remove('visible');
            if (this.dom.edgeHintRight) this.dom.edgeHintRight.classList.remove('visible');

            const hideTimer = setTimeout(() => {
                if (this.edgeHintHideClassTimer !== hideTimer) return;
                this.edgeHintHideClassTimer = null;
                [this.dom.edgeHintLeft, this.dom.edgeHintRight].forEach(el => {
                    if (!el) return;
                    el.classList.remove('is-disabled');
                    el.classList.add('hidden');
                });
            }, 300);
            this.edgeHintHideClassTimer = hideTimer;
        }, durationMs);
        this.edgeHintTimer = activeTimer;
    }

    // --- MODALS & POPOVERS ---

    openOptionsModal(fileName, coverTopbar, navMode = 'arrows', edgeZoneWidthPct = 15) {
        if (!this.dom.optionsModal) return;
        if (this.dom.optionsModal.parentElement !== document.body) {
            document.body.appendChild(this.dom.optionsModal);
        }
        if (this.dom.optionsFilename) {
            this.dom.optionsFilename.textContent = fileName || (typeof window.t === 'function' ? window.t('pdf.defaultFileName') : 'Document.pdf');
        }
        if (this.dom.btnCoverTopbar) {
            this.dom.btnCoverTopbar.classList.toggle('active', !!coverTopbar);
        }
        if (this.dom.coverTopbarStatus) {
            this.dom.coverTopbarStatus.textContent = typeof window.t === 'function'
                ? window.t(coverTopbar ? 'common.on' : 'common.off')
                : (coverTopbar ? 'On' : 'Off');
        }
        if (this.dom.btnAdjustEdgeZone) {
            this.dom.btnAdjustEdgeZone.classList.toggle('hidden', navMode !== 'edges');
        }
        if (this.dom.edgeZoneOptionStatus) {
            const safePct = Math.min(45, Math.max(5, Number(edgeZoneWidthPct) || 15));
            this.dom.edgeZoneOptionStatus.textContent = `${safePct}%`;
        }
        this.dom.optionsModal.classList.remove('hidden');
    }

    closeOptionsModal() {
        if (this.dom.optionsModal) {
            this.dom.optionsModal.classList.add('hidden');
        }
    }

    openGotoModal(currentPage, totalPages) {
        if (this.dom.gotoModal && this.dom.gotoModal.parentElement !== document.body) {
            document.body.appendChild(this.dom.gotoModal);
        }
        this.dom.gotoRangeText.textContent = typeof window.t === 'function'
            ? window.t('pdf.goto.range', { max: totalPages })
            : `Enter a number between 1 and ${totalPages}`;
        this.dom.gotoInput.value = currentPage;
        this.dom.gotoInput.max = totalPages;
        this.dom.gotoModal.classList.remove('hidden');
        setTimeout(() => this.dom.gotoInput.select(), 100);
    }

    closeGotoModal() {
        if (this.dom.gotoModal) {
            this.dom.gotoModal.classList.add('hidden');
        }
    }

    openCommentModal(text) {
        this.dom.commentTextarea.value = text || '';
        if (this.dom.commentModal && this.dom.commentModal.parentElement !== document.body) {
            document.body.appendChild(this.dom.commentModal);
        }
        this.dom.commentModal.classList.remove('hidden');
        setTimeout(() => this.dom.commentTextarea.focus(), 60);
    }

    closeCommentModal() {
        if (this.dom.commentModal) {
            this.dom.commentModal.classList.add('hidden');
        }
    }

    openTextModal({ text = '', fontSize = 16, color = '#111827', isExisting = false } = {}) {
        if (!this.dom.textModal) return;
        if (this.dom.textModal.parentElement !== document.body) {
            document.body.appendChild(this.dom.textModal);
        }
        if (this.dom.textTextarea) {
            this.dom.textTextarea.value = text || '';
        }
        this.updateModalTextStyleUI({ fontSize, color });
        if (this.dom.btnDeleteText) {
            this.dom.btnDeleteText.classList.toggle('hidden', !isExisting);
        }
        this.dom.textModal.classList.remove('hidden');
        setTimeout(() => {
            if (this.dom.textTextarea) this.dom.textTextarea.focus();
        }, 60);
    }

    closeTextModal() {
        if (this.dom.textModal) {
            this.dom.textModal.classList.add('hidden');
        }
    }

    updateTextStyleControlUI(visible, { fontSize = 16, color = '#111827' } = {}) {
        if (!this.dom.textStyleControl) return;
        if (!visible) {
            this.dom.textStyleControl.classList.add('hidden');
            return;
        }
        const safeSize = Math.min(96, Math.max(8, Math.round(fontSize || 16)));
        const safeColor = String(color || '#111827').toLowerCase();
        if (this.dom.textSizeInput && document.activeElement !== this.dom.textSizeInput) {
            this.dom.textSizeInput.value = safeSize;
        }
        if (this.dom.btnTextSizeMinus) this.dom.btnTextSizeMinus.disabled = safeSize <= 8;
        if (this.dom.btnTextSizePlus) this.dom.btnTextSizePlus.disabled = safeSize >= 96;
        if (this.dom.textColorOpts) {
            this.dom.textColorOpts.forEach(btn => {
                const c = (btn.getAttribute('data-text-color') || '').toLowerCase();
                btn.classList.toggle('active', c === safeColor);
            });
        }
        this.dom.textStyleControl.classList.remove('hidden');
    }

    updateModalTextStyleUI({ fontSize = 16, color = '#111827' } = {}) {
        const safeSize = Math.min(96, Math.max(8, Math.round(fontSize || 16)));
        const safeColor = String(color || '#111827').toLowerCase();
        if (this.dom.modalTextSizeInput && document.activeElement !== this.dom.modalTextSizeInput) {
            this.dom.modalTextSizeInput.value = safeSize;
        }
        if (this.dom.btnModalTextSizeMinus) this.dom.btnModalTextSizeMinus.disabled = safeSize <= 8;
        if (this.dom.btnModalTextSizePlus) this.dom.btnModalTextSizePlus.disabled = safeSize >= 96;
        if (this.dom.modalTextColorOpts) {
            this.dom.modalTextColorOpts.forEach(btn => {
                const c = (btn.getAttribute('data-text-color') || '').toLowerCase();
                btn.classList.toggle('active', c === safeColor);
            });
        }
    }

    openSearchUI() {
        if (!this.dom.searchBar) return;
        this.closeZoomPopoverUI();
        this.dom.searchBar.classList.remove('hidden');
        if (this.dom.btnSearch) this.dom.btnSearch.classList.add('active');
        setTimeout(() => {
            if (this.dom.searchInput) {
                this.dom.searchInput.focus();
                this.dom.searchInput.select();
            }
        }, 40);
    }

    closeSearchUI() {
        if (this.dom.searchBar) this.dom.searchBar.classList.add('hidden');
        if (this.dom.btnSearch) this.dom.btnSearch.classList.remove('active');
        if (this.dom.searchInput) this.dom.searchInput.value = '';
        if (this.dom.searchCount) this.dom.searchCount.textContent = '';
        if (this.dom.btnSearchPrev) this.dom.btnSearchPrev.disabled = true;
        if (this.dom.btnSearchNext) this.dom.btnSearchNext.disabled = true;
        if (this.dom.searchLayer) this.dom.searchLayer.innerHTML = '';
    }

    updateSearchUI(query, total, cur) {
        const hasQuery = !!(query && query.trim().length > 0);
        if (this.dom.searchCount) {
            if (!hasQuery) this.dom.searchCount.textContent = '';
            else if (total === 0) this.dom.searchCount.textContent = '0 / 0';
            else this.dom.searchCount.textContent = `${cur + 1} / ${total}`;
        }
        if (this.dom.btnSearchPrev) this.dom.btnSearchPrev.disabled = total === 0;
        if (this.dom.btnSearchNext) this.dom.btnSearchNext.disabled = total === 0;
    }

    renderSearchHighlights(matches, currentPage, currentIndex, currentW, currentH) {
        if (!this.dom.searchLayer) return;
        this.dom.searchLayer.innerHTML = '';
        if (!matches || matches.length === 0 || !currentW || !currentH) return;

        for (let i = 0; i < matches.length; i++) {
            const match = matches[i];
            if (match.page !== currentPage) continue;
            const isActive = (i === currentIndex);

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

    openZoomPopoverUI(zoom, minZoom = 0.05) {
        if (!this.dom.zoomPopover) return;
        this.updateZoomIndicator(zoom, minZoom);
        this.dom.zoomPopover.classList.remove('hidden');
        if (this.dom.btnZoomMenu) this.dom.btnZoomMenu.classList.add('active');
        this.positionZoomPopover();
    }

    closeZoomPopoverUI() {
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

    updateZoomIndicator(zoom) {
        const z = zoom || 1;
        if (this.dom.zoomLevel) {
            this.dom.zoomLevel.textContent = `${Math.round(z * 100)}%`;
        }
        if (this.dom.btnZoomOut) this.dom.btnZoomOut.disabled = z <= 0.055;
        if (this.dom.btnZoomIn) this.dom.btnZoomIn.disabled = z >= 11.95;
    }

    // --- HIGHLIGHTER & ANNOTATION CONTROLS ---

    updateHighlightModeUI(mode) {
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

    updateHighlightHeightUI(val) {
        const safeVal = val || 16;
        if (this.dom.hlHeightBtnLabel) this.dom.hlHeightBtnLabel.textContent = `${safeVal}px`;
        if (this.dom.hlHeightInput && document.activeElement !== this.dom.hlHeightInput) {
            this.dom.hlHeightInput.value = safeVal;
        }
        if (this.dom.btnHlHeightMinus) this.dom.btnHlHeightMinus.disabled = safeVal <= 4;
        if (this.dom.btnHlHeightPlus) this.dom.btnHlHeightPlus.disabled = safeVal >= 120;
    }

    openHighlightHeightPopup(val) {
        if (!this.dom.highlightHeightPopup) return;
        this.updateHighlightHeightUI(val);
        this.dom.highlightHeightPopup.classList.remove('hidden');
    }

    closeHighlightHeightPopup() {
        if (!this.dom.highlightHeightPopup) return;
        this.dom.highlightHeightPopup.classList.add('hidden');
    }

    updateHighlightColorUI(colorKey, config) {
        if (this.dom.highlightColorDot && config) {
            this.dom.highlightColorDot.style.backgroundColor = config.hex;
        }
        if (this.dom.hlColorOpts) {
            this.dom.hlColorOpts.forEach(btn => {
                const color = btn.getAttribute('data-color');
                btn.classList.toggle('active', color === colorKey);
            });
        }
    }

    openHighlightColorPopup() {
        if (!this.dom.highlightColorPopup) return;
        this.closeHighlightSizeControl();
        this.dom.highlightColorPopup.classList.remove('hidden');
    }

    closeHighlightColorPopup() {
        if (!this.dom.highlightColorPopup) return false;
        const wasOpen = !this.dom.highlightColorPopup.classList.contains('hidden');
        this.dom.highlightColorPopup.classList.add('hidden');
        return wasOpen;
    }

    closeHighlightSizeControl() {
        if (this.dom.highlightSizeControl) {
            this.dom.highlightSizeControl.classList.add('hidden');
        }
    }

    updateCommentSizeControlUI(visible, baseSize) {
        if (!this.dom.commentSizeControl) return;
        if (!visible) {
            this.dom.commentSizeControl.classList.add('hidden');
            return;
        }
        if (this.dom.commentSizeInput && document.activeElement !== this.dom.commentSizeInput) {
            this.dom.commentSizeInput.value = baseSize;
        }
        if (this.dom.btnCommentSizeMinus) this.dom.btnCommentSizeMinus.disabled = baseSize <= 4;
        if (this.dom.btnCommentSizePlus) this.dom.btnCommentSizePlus.disabled = baseSize >= 84;
        this.dom.commentSizeControl.classList.remove('hidden');
    }

    updateHighlightSizeControlUI(visible, { wPx, hPx, maxPageW, maxPageH, isLine } = {}) {
        if (!this.dom.highlightSizeControl) return;
        if (!visible) {
            this.dom.highlightSizeControl.classList.add('hidden');
            return;
        }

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

    updateResizeBoxUI(annot, activeTool, currentW, currentH, renderedZoom = 1) {
        if (!this.dom.resizeBox) return;
        if (!annot) {
            this.dom.resizeBox.style.display = 'none';
            this.dom.resizeBox.classList.remove('comment-selected', 'move-mode', 'transform-mode', 'line-selected', 'text-selected');
            return;
        }

        this.dom.resizeBox.classList.remove('move-mode');
        this.dom.resizeBox.classList.toggle('transform-mode', activeTool === 'transform');

        let pxLeft, pxTop, pxW, pxH;
        if (annot.type === 'highlight') {
            this.dom.resizeBox.classList.remove('comment-selected', 'text-selected');
            this.dom.resizeBox.classList.toggle('line-selected', annot.highlightMode === 'line');
            pxLeft = annot.x * currentW;
            pxTop = annot.y * currentH;
            pxW = annot.width * currentW;
            pxH = annot.height * currentH;
        } else if (annot.type === 'text') {
            this.dom.resizeBox.classList.remove('comment-selected', 'line-selected');
            this.dom.resizeBox.classList.add('text-selected');
            pxLeft = annot.x * currentW;
            pxTop = annot.y * currentH;
            pxW = annot.width * currentW;
            pxH = annot.height * currentH;
        } else if (annot.type === 'comment') {
            this.dom.resizeBox.classList.add('comment-selected');
            this.dom.resizeBox.classList.remove('line-selected', 'text-selected');
            const curSize = annot.width ? annot.width * currentW : (annot.height ? annot.height * currentH : 18 * (renderedZoom || 1));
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
    }

    renderAnnotations(currentAnnots, currentW, currentH, getRgbaFn, handlers, renderedZoom = 1) {
        if (!this.dom.annotationLayer) return;
        this.dom.annotationLayer.innerHTML = '';

        currentAnnots.forEach(annot => {
            if (annot.type === 'highlight') {
                const el = document.createElement('div');
                el.className = 'annotation-highlight';
                el.style.left = `${annot.x * currentW}px`;
                el.style.top = `${annot.y * currentH}px`;
                el.style.width = `${annot.width * currentW}px`;
                el.style.height = `${annot.height * currentH}px`;
                el.style.backgroundColor = getRgbaFn(annot.color);
                el.dataset.id = annot.id;

                el.addEventListener('click', (e) => handlers.onHighlightClick(e, annot));
                this.dom.annotationLayer.appendChild(el);
            } else if (annot.type === 'text') {
                const scale = renderedZoom || 1;
                const baseW = currentW / scale;
                const baseH = currentH / scale;
                const el = document.createElement('div');
                el.className = 'annotation-text';
                el.style.left = `${annot.x * currentW}px`;
                el.style.top = `${annot.y * currentH}px`;
                el.style.width = `${annot.width * baseW}px`;
                el.style.height = `${annot.height * baseH}px`;
                el.style.fontSize = `${annot.fontSize || 16}px`;
                el.style.transform = Math.abs(scale - 1) > 0.0001 ? `scale(${scale})` : '';
                el.style.color = annot.color || '#111827';
                el.textContent = annot.text || '';
                el.dataset.id = annot.id;

                el.addEventListener('click', (e) => {
                    if (handlers.onTextClick) handlers.onTextClick(e, annot);
                });
                this.dom.annotationLayer.appendChild(el);
            } else if (annot.type === 'comment') {
                const curSize = annot.width ? annot.width * currentW : (annot.height ? annot.height * currentH : 18 * (renderedZoom || 1));
                const marker = window.fluxUI
                    ? window.fluxUI.createTemplate('pdfCommentMarker', { annot, size: curSize })
                    : document.createElement('div');
                if (!window.fluxUI) {
                    marker.className = 'annotation-comment-marker';
                    marker.style.width = `${curSize}px`;
                    marker.style.height = `${curSize}px`;
                    marker.style.borderRadius = `${curSize / 2}px`;
                    marker.dataset.id = annot.id;
                }
                marker.title = annot.text || (typeof window.t === 'function' ? window.t('pdf.comment.defaultTitle') : 'Comment');
                marker.style.left = `${annot.x * currentW}px`;
                marker.style.top = `${annot.y * currentH}px`;

                marker.addEventListener('click', (e) => handlers.onCommentClick(e, annot));
                this.dom.annotationLayer.appendChild(marker);
            }
        });
    }
}

window.FluxPdfUI = FluxPdfUI;