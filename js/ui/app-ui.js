/**
 * @class FluxAppUI
 * @description Core UI Adapter / View Presenter for Flux Workspace.
 * Isolates DOM lookups, shell visibility, animations, toast notifications,
 * contextual edit-bar rendering, settings UI syncing, and modal presentation
 * from FluxApp's workspace, project, and persistence logic.
 */
class FluxAppUI {
    constructor(app) {
        this.app = app;
        this.dom = this.cacheDOM();
        this._entranceTimer = null;
        this._switchTimer = null;
        this._toastTimer = null;
        this._lastEditBarContextKey = null;
    }

    cacheDOM() {
        const byRole = (role, fallback) => window.fluxUI
            ? window.fluxUI.byRole(role, fallback)
            : document.querySelector(fallback);

        return {
            splash: byRole('splash', '#splash-screen'),
            app: byRole('app', '#app'),
            menu: byRole('home-menu', '#home-menu'),
            mainTitle: byRole('main-title', '#main-title'),
            menuContent: byRole('menu-content', '#menu-content'),
            canvas: byRole('canvas', '#flux-canvas'),
            toolbar: byRole('toolbar', '#toolbar'),
            editBar: byRole('edit-bar', '#edit-bar'),

            // Buttons
            btnContinue: document.getElementById('btn-continue'),
            btnNew: document.getElementById('btn-new-board'),
            btnOpenFs: document.getElementById('btn-open-fs'),
            btnOpen: document.getElementById('btn-open-file'),
            btnSettings: document.getElementById('btn-settings-toggle'),
            topNav: document.querySelector('.top-nav'),
            btnTopNavToggle: document.getElementById('btn-top-nav-toggle'),
            btnHome: document.getElementById('btn-home'),
            btnGeminiToggle: document.getElementById('btn-gemini-toggle'),
            btnSave: document.getElementById('btn-save-project'),
            btnGlobalCopy: document.getElementById('btn-global-copy'),
            btnGlobalPaste: document.getElementById('btn-global-paste'),

            // Library UI
            libNav: document.querySelector('.top-left-nav'),
            btnLibToggle: document.getElementById('btn-library-toggle'),
            libPopup: document.getElementById('library-popup'),
            libBoardList: document.getElementById('library-board-list'),
            btnLibNewBoard: document.getElementById('btn-lib-new-board'),

            // Library Mode Switching
            btnLibTabBoards: document.getElementById('btn-lib-tab-boards'),
            btnLibTabScenes: document.getElementById('btn-lib-tab-scenes'),
            btnLibTabPdfs: document.getElementById('btn-lib-tab-pdfs'),
            btnLibTabTimers: document.getElementById('btn-lib-tab-timers'),
            libViewBoards: document.getElementById('lib-view-boards'),
            libViewScenes: document.getElementById('lib-view-scenes'),
            libViewPdfs: document.getElementById('lib-view-pdfs'),
            libViewTimers: document.getElementById('lib-view-timers'),
            libSceneList: document.getElementById('library-scene-list'),
            libPdfList: document.getElementById('library-pdf-list'),
            libFooterBoards: document.getElementById('lib-footer-boards'),
            libFooterScenes: document.getElementById('lib-footer-scenes'),
            libFooterTimers: document.getElementById('lib-footer-timers'),
            btnLibNewScene: document.getElementById('btn-lib-new-scene'),
            libTitle: document.getElementById('library-title'),

            // Update Modal
            updateModal: document.getElementById('update-modal'),
            btnCloseUpdateModal: document.getElementById('btn-close-update-modal'),
            btnUpdateLater: document.getElementById('btn-update-later'),
            btnUpdateConfirm: document.getElementById('btn-update-confirm'),

            // External Link Confirm Modal
            linkConfirmModal: document.getElementById('link-confirm-modal'),
            linkConfirmUrl: document.getElementById('link-confirm-url'),
            btnCloseLinkModal: document.getElementById('btn-close-link-modal'),
            btnCancelOpenLink: document.getElementById('btn-cancel-open-link'),
            btnConfirmOpenLink: document.getElementById('btn-confirm-open-link'),

            // Modals & Tools
            btnCloseSettings: document.getElementById('btn-close-settings'),
            btnSettingsBack: document.getElementById('btn-settings-back'),
            settingsTitle: document.getElementById('settings-modal-title'),
            settingsScrollArea: document.getElementById('settings-scroll-area'),
            settingsPageHome: document.getElementById('settings-page-home'),
            settingsPageDetail: document.getElementById('settings-page-detail'),
            settingsCategoryBtns: document.querySelectorAll('.settings-category-btn'),
            settingsSections: document.querySelectorAll('#settings-page-detail .setting-section'),
            btnHardReset: document.getElementById('btn-hard-reset'),
            btnSoftUpdate: document.getElementById('btn-soft-update'),
            toolBtns: document.querySelectorAll('.bottom-toolbar .tool-btn'),

            settingsModal: document.getElementById('settings-modal'),
            colorModal: document.getElementById('color-modal'),
            colorModalTitle: document.getElementById('color-modal-title'),
            strokeModal: document.getElementById('stroke-modal'),
            shapesModal: document.getElementById('shapes-modal'),
            imageModal: document.getElementById('image-modal'),
            btnCloseImage: document.getElementById('btn-close-image'),
            btnImageClipboard: document.getElementById('btn-image-clipboard'),
            btnImageFile: document.getElementById('btn-image-file'),

            // Markdown / Plain Text Editor
            editorOverlay: document.getElementById('markdown-editor-overlay'),
            editorTitle: document.getElementById('editor-overlay-title'),
            mdInput: document.getElementById('md-input'),
            mdHighlightBackdrop: document.getElementById('md-highlight-backdrop'),
            editorOptionsModal: document.getElementById('editor-options-modal'),
            editorOptionsTitle: document.getElementById('editor-options-title'),
            btnCloseEditorOptions: document.getElementById('btn-close-editor-options'),
            editorCoverTopbarStatus: document.getElementById('editor-cover-topbar-status'),
            btnCoverTopbarEditor: document.getElementById('btn-cover-topbar-editor'),
            btnEditorHeadings: document.getElementById('btn-editor-headings'),
            editorHeadingsPopover: document.getElementById('editor-headings-popover'),
            editorHeadingsCount: document.getElementById('editor-headings-count'),
            editorHeadingsList: document.getElementById('editor-headings-list'),
            btnSplitEditor: document.getElementById('btn-split-editor'),
            btnFullscreenEditor: document.getElementById('btn-fullscreen-editor'),
            btnCloseEditor: document.getElementById('btn-close-editor'),
            mdBtns: document.querySelectorAll('.md-btn'),

            // Formula Editor
            formulaOverlay: document.getElementById('formula-editor-overlay'),
            formulaInput: document.getElementById('formula-input'),
            btnCloseFormula: document.getElementById('btn-close-formula'),
            latexBtns: document.querySelectorAll('.latex-btn'),

            // Property Controls
            btnCloseColor: document.getElementById('btn-close-color'),
            btnCloseStroke: document.getElementById('btn-close-stroke'),
            btnCloseShapes: document.getElementById('btn-close-shapes'),

            themeModeBtns: document.querySelectorAll('.theme-mode-btn'),
            langModeBtns: document.querySelectorAll('.lang-mode-btn'),
            uiStyleGroup: document.getElementById('ui-style-group'),
            btnOpenUiStyle: document.getElementById('btn-open-ui-style'),
            uiStyleCurrentLabel: document.getElementById('ui-style-current-label'),
            uiStyleSelector: document.getElementById('ui-style-selector'),
            topBarLayoutBtns: document.querySelectorAll('.top-bar-layout-btn'),
            topMarginToggle: document.getElementById('top-margin-toggle'),
            topMarginControls: document.getElementById('top-margin-controls'),
            topMarginValue: document.getElementById('top-margin-value'),
            topMarginSlider: document.getElementById('input-top-margin-slider'),
            topMarginNumber: document.getElementById('input-top-margin-number'),
            btnTopMarginMinus: document.getElementById('btn-top-margin-minus'),
            btnTopMarginPlus: document.getElementById('btn-top-margin-plus'),
            topMarginModeBtns: document.querySelectorAll('.margin-mode-btn'),
            geminiBtnToggle: document.getElementById('gemini-btn-toggle'),
            gridToggle: document.getElementById('grid-toggle'),
            gridSettingsControls: document.getElementById('grid-settings-controls'),
            gridStyleBtns: document.querySelectorAll('.grid-style-btn'),
            gridSpacingLabel: document.getElementById('grid-spacing-label'),
            gridSpacingValue: document.getElementById('grid-spacing-value'),
            gridSpacingDesc: document.getElementById('grid-spacing-desc'),
            gridSpacingSlider: document.getElementById('input-grid-spacing-slider'),
            gridSpacingNumber: document.getElementById('input-grid-spacing-number'),
            btnGridSpacingMinus: document.getElementById('btn-grid-spacing-minus'),
            btnGridSpacingPlus: document.getElementById('btn-grid-spacing-plus'),
            gridOpacityLabel: document.getElementById('grid-opacity-label'),
            gridOpacityValue: document.getElementById('grid-opacity-value'),
            gridOpacitySlider: document.getElementById('input-grid-opacity-slider'),
            gridOpacityNumber: document.getElementById('input-grid-opacity-number'),
            btnGridOpacityMinus: document.getElementById('btn-grid-opacity-minus'),
            btnGridOpacityPlus: document.getElementById('btn-grid-opacity-plus'),
            measurementUnitValue: document.getElementById('measurement-unit-value'),
            unitModeBtns: document.querySelectorAll('.unit-mode-btn'),
            longPressSelectToggle: document.getElementById('long-press-select-toggle'),
            longPressDelayControls: document.getElementById('long-press-delay-controls'),
            longPressDelayValue: document.getElementById('long-press-delay-value'),
            longPressDelaySlider: document.getElementById('input-long-press-delay-slider'),
            longPressDelayNumber: document.getElementById('input-long-press-delay-number'),
            btnLongPressDelayMinus: document.getElementById('btn-long-press-delay-minus'),
            btnLongPressDelayPlus: document.getElementById('btn-long-press-delay-plus'),
            longPressIndicatorBtns: document.querySelectorAll('.lp-indicator-btn'),
            holdStraightenToggle: document.getElementById('hold-straighten-toggle'),
            holdStraightenDelayControls: document.getElementById('hold-straighten-delay-controls'),
            holdStraightenDelayValue: document.getElementById('hold-straighten-delay-value'),
            holdStraightenDelaySlider: document.getElementById('input-hold-straighten-delay-slider'),
            holdStraightenDelayNumber: document.getElementById('input-hold-straighten-delay-number'),
            btnHoldStraightenDelayMinus: document.getElementById('btn-hold-straighten-delay-minus'),
            btnHoldStraightenDelayPlus: document.getElementById('btn-hold-straighten-delay-plus'),
            rememberColorsToggle: document.getElementById('remember-element-colors-toggle'),
            pdfNavModeBtns: document.querySelectorAll('.pdf-nav-mode-btn'),
            pdfNavArrowsControls: document.getElementById('pdf-nav-arrows-controls'),
            pdfEdgeZoneControls: document.getElementById('pdf-edge-zone-controls'),
            pdfEdgeWidthValue: document.getElementById('pdf-edge-width-value'),
            pdfEdgeWidthSlider: document.getElementById('input-pdf-edge-width-slider'),
            pdfEdgeWidthNumber: document.getElementById('input-pdf-edge-width-number'),
            btnPdfEdgeWidthMinus: document.getElementById('btn-pdf-edge-width-minus'),
            btnPdfEdgeWidthPlus: document.getElementById('btn-pdf-edge-width-plus'),
            pdfNavDelayValue: document.getElementById('pdf-nav-delay-value'),
            pdfNavDelaySlider: document.getElementById('input-pdf-nav-delay-slider'),
            pdfNavDelayNumber: document.getElementById('input-pdf-nav-delay-number'),
            btnPdfNavDelayMinus: document.getElementById('btn-pdf-nav-delay-minus'),
            btnPdfNavDelayPlus: document.getElementById('btn-pdf-nav-delay-plus'),
            pdfToolbarPosBtns: document.querySelectorAll('.pdf-toolbar-pos-btn'),
            markdownEditorToggle: document.getElementById('markdown-editor-toggle'),
            syntaxHighlightGroup: document.getElementById('syntax-highlight-row-group'),
            syntaxHighlightToggle: document.getElementById('syntax-highlight-toggle'),
            blockGridToggle: document.getElementById('block-grid-toggle'),
            lodSlider: document.getElementById('input-lod-threshold'),
            lodValueDisplay: document.getElementById('lod-value'),
            fileInput: document.getElementById('file-input'),
            imageInput: document.getElementById('image-input'),
            pdfInput: document.getElementById('pdf-input'),

            btnColorPicker: document.getElementById('btn-color-picker'),
            btnFillPicker: document.getElementById('btn-fill-picker'),
            btnStrokePicker: document.getElementById('btn-stroke-picker'),
            colorDots: document.querySelectorAll('#color-modal .color-dot'),
            colorOptEmpty: document.getElementById('color-opt-empty'),
            colorPagesScroller: document.getElementById('color-pages-scroller'),
            colorPageDots: document.querySelectorAll('#color-modal .color-page-dot'),
            colorOpacitySection: document.getElementById('color-opacity-section'),
            colorOpacitySlider: document.getElementById('input-color-opacity-slider'),
            colorOpacityValue: document.getElementById('color-opacity-value'),
            colorSpectrumPad: document.getElementById('color-spectrum-pad'),
            colorSpectrumThumb: document.getElementById('color-spectrum-thumb'),
            colorHueBar: document.getElementById('color-hue-bar'),
            colorHueThumb: document.getElementById('color-hue-thumb'),
            colorCustomPreview: document.getElementById('color-custom-preview'),
            inputCustomHex: document.getElementById('input-custom-hex'),
            btnApplyCustomColor: document.getElementById('btn-apply-custom-color'),
            shapeOptBtns: document.querySelectorAll('.shape-opt-btn'),

            strokeSlider: document.getElementById('input-stroke-slider'),
            strokeNumber: document.getElementById('input-stroke-number'),
            btnStrokeMinus: document.getElementById('btn-stroke-minus'),
            btnStrokePlus: document.getElementById('btn-stroke-plus'),

            // Contextual Edit Bar Subgroups
            groupTextActions: document.getElementById('group-text-actions'),
            dividerTextActions: document.getElementById('divider-text-actions'),
            dividerStroke: document.getElementById('divider-stroke'),
            groupStroke: document.getElementById('group-stroke'),
            dividerStyle: document.getElementById('divider-style'),
            groupStyle: document.getElementById('group-style'),
            dividerArrows: document.getElementById('divider-arrows'),
            groupArrows: document.getElementById('group-arrows'),
            dividerPenType: document.getElementById('divider-pen-type'),
            groupPenType: document.getElementById('group-pen-type'),
            dividerHlMode: document.getElementById('divider-highlighter-mode'),
            groupHlMode: document.getElementById('group-highlighter-mode'),
            dividerPenEraser: document.getElementById('divider-pen-eraser'),
            groupPenEraser: document.getElementById('group-pen-eraser'),
            dividerPenPos: document.getElementById('divider-pen-pos'),
            groupPenPos: document.getElementById('group-pen-pos'),
            dividerLineSnap: document.getElementById('divider-line-snap'),
            groupLineSnap: document.getElementById('group-line-snap'),

            btnEditText: document.getElementById('btn-edit-text'),
            btnTextSizeUp: document.getElementById('btn-text-size-up'),
            btnTextSizeDown: document.getElementById('btn-text-size-down'),
            btnAlignLeft: document.getElementById('btn-text-align-left'),
            btnAlignCenter: document.getElementById('btn-text-align-center'),
            btnAlignRight: document.getElementById('btn-text-align-right'),
            mdAlignBtns: document.querySelectorAll('.md-align-btn'),

            styleBtns: document.querySelectorAll('[data-style]'),
            arrowBtns: document.querySelectorAll('[data-arrow]'),
            btnLineSnap: document.getElementById('btn-line-snap'),
            btnLineEndpointSnap: document.getElementById('btn-line-endpoint-snap'),
            btnPenType: document.getElementById('btn-pen-type'),
            penTypeModal: document.getElementById('pen-type-modal'),
            btnClosePenType: document.getElementById('btn-close-pen-type'),
            penTypeBtns: document.querySelectorAll('.pen-type-opt-btn'),
            wbHlModeBtns: document.querySelectorAll('[data-wb-hl-mode]'),
            btnPenEraser: document.getElementById('btn-pen-eraser'),
            btnPenToolbarPos: document.getElementById('btn-pen-toolbar-pos'),
            penPositionModal: document.getElementById('pen-position-modal'),
            btnClosePenPos: document.getElementById('btn-close-pen-pos'),
            penPosBtns: document.querySelectorAll('.pen-pos-opt-btn'),
            boardOptionsModal: document.getElementById('board-options-modal'),
            boardOptionsTitle: document.getElementById('board-options-title'),
            btnCloseBoardOptions: document.getElementById('btn-close-board-options'),
            boardGridBtns: document.querySelectorAll('#board-options-modal .board-grid-btn'),
            btnBoardOptRename: document.getElementById('btn-board-opt-rename'),
            btnBoardOptDelete: document.getElementById('btn-board-opt-delete'),
            palmModeBtns: document.querySelectorAll('.palm-mode-btn'),
            btnLock: document.getElementById('btn-lock'),
            btnDuplicate: document.getElementById('btn-duplicate'),
            btnDelete: document.getElementById('btn-delete'),
            btnUndo: document.getElementById('btn-undo'),
            btnRedo: document.getElementById('btn-redo')
        };
    }

    // --- STARTUP & WORKSPACE SHELL TRANSITIONS ---

    async revealApplication(skipHomeAnimation = false) {
        this.dom.app.classList.remove('hidden');
        this.dom.app.classList.add('visible');

        if (skipHomeAnimation) {
            this.dom.mainTitle.classList.remove('initial-center');
            this.dom.mainTitle.classList.add('fade-in');
            this.dom.menuContent.classList.remove('invisible');
            this.dom.menuContent.classList.add('fade-in');
            this.dom.splash.classList.add('fast-fade-out');
            requestAnimationFrame(() => {
                this.dom.splash.classList.add('fade-out');
            });
            return;
        }

        await new Promise(r => setTimeout(r, 500));
        this.dom.mainTitle.classList.add('fade-in');
        await new Promise(r => setTimeout(r, 800));
        this.dom.splash.classList.add('fade-out');
        await new Promise(r => setTimeout(r, 600));
        this.dom.mainTitle.classList.remove('initial-center');
        await new Promise(r => setTimeout(r, 400));
        this.dom.menuContent.classList.remove('invisible');
        this.dom.menuContent.classList.add('fade-in');
    }

    showBoardShell() {
        if (this.app && this.app.fsUI) {
            if (typeof this.app.fsUI.closeItemMenu === 'function') this.app.fsUI.closeItemMenu();
            if (typeof this.app.fsUI.closeNameModal === 'function') this.app.fsUI.closeNameModal();
            if (typeof this.app.fsUI.closePickerModal === 'function') this.app.fsUI.closePickerModal();
            if (typeof this.app.fsUI.closeModal === 'function') this.app.fsUI.closeModal();
        }
        this.dom.menu.classList.add('hidden');
        this.dom.canvas.classList.remove('hidden');
        this.dom.toolbar.classList.remove('hidden');
        this.dom.btnHome.classList.remove('hidden');
        this.dom.btnSave.classList.remove('hidden');
        this.dom.libNav.classList.remove('hidden');
        document.body.classList.add('board-active');
        this.closeTopNavMenu();
    }

    showHomeShell() {
        document.body.classList.remove('board-active');
        this.closeTopNavMenu();
        this.dom.canvas.classList.add('hidden');
        this.dom.toolbar.classList.add('hidden');
        this.dom.editBar.classList.add('hidden');
        this.dom.btnHome.classList.add('hidden');
        if (this.dom.btnGeminiToggle) this.dom.btnGeminiToggle.classList.add('hidden');
        this.dom.btnSave.classList.add('hidden');
        this.dom.libNav.classList.add('hidden');
        this.dom.menu.classList.remove('hidden');
        if (this.app && this.app.fsUI && typeof this.app.fsUI.render === 'function') {
            this.app.fsUI.render();
        }
    }

    toggleTopNavMenu(forceState) {
        if (!this.dom.topNav) return;
        this.dom.libPopup.classList.add('hidden');
        const shouldExpand = (typeof forceState === 'boolean')
            ? forceState
            : !this.dom.topNav.classList.contains('expanded');
        this.dom.topNav.classList.toggle('expanded', shouldExpand);
    }

    closeTopNavMenu() {
        if (this.dom.topNav && this.dom.topNav.classList.contains('expanded')) {
            this.dom.topNav.classList.remove('expanded');
        }
    }

    syncGeminiButtonVisibility(boardActive, enabled) {
        if (!this.dom.btnGeminiToggle) return;
        const shouldShow = !!(boardActive && enabled);
        this.dom.btnGeminiToggle.classList.toggle('hidden', !shouldShow);
    }

    setHistoryButtonsState(canUndo, canRedo) {
        if (this.dom.btnUndo) this.dom.btnUndo.disabled = !canUndo;
        if (this.dom.btnRedo) this.dom.btnRedo.disabled = !canRedo;
    }

    syncSelectedToolUI(finalTool) {
        if (this.dom.toolBtns) {
            this.dom.toolBtns.forEach(btn => btn.classList.toggle('active', btn.getAttribute('data-tool') === finalTool));
        }
    }

    // --- BOARD ENTRANCE / SWITCH ANIMATIONS ---

    clearBoardEntranceAnimations() {
        document.body.classList.remove('board-entrance-pending');
        if (this._entranceTimer) {
            clearTimeout(this._entranceTimer);
            this._entranceTimer = null;
        }
        if (this._switchTimer) {
            clearTimeout(this._switchTimer);
            this._switchTimer = null;
        }

        [this.dom.canvas, this.dom.toolbar, this.dom.editBar, this.dom.libNav, this.dom.topNav].forEach(el => {
            if (el) el.classList.remove('board-entering', 'board-switching');
        });
        if (this.dom.toolBtns) {
            this.dom.toolBtns.forEach(btn => {
                btn.style.removeProperty('--tool-delay');
            });
        }
        if (this.dom.editBar) {
            this.dom.editBar.querySelectorAll('.tool-btn, .color-dot').forEach(item => {
                item.style.removeProperty('--tool-delay');
            });
        }
    }

    playBoardEntranceSequence() {
        this.clearBoardEntranceAnimations();

        const hasVisibleToolbar = this.dom.toolbar && !this.dom.toolbar.classList.contains('hidden');
        const hasVisibleEditBar = this.dom.editBar && !this.dom.editBar.classList.contains('hidden');

        if (hasVisibleToolbar && this.dom.toolBtns) {
            let visibleIdx = 0;
            this.dom.toolBtns.forEach((btn) => {
                if (!btn.classList.contains('hidden')) {
                    btn.style.setProperty('--tool-delay', `${540 + visibleIdx * 34}ms`);
                    visibleIdx++;
                }
            });
        }

        if (hasVisibleEditBar) {
            const editItems = Array.from(this.dom.editBar.querySelectorAll('.tool-btn, .color-dot')).filter(item => {
                const group = item.closest('.edit-group');
                if (group && getComputedStyle(group).display === 'none') return false;
                return getComputedStyle(item).display !== 'none';
            });
            editItems.forEach((item, idx) => {
                item.style.setProperty('--tool-delay', `${540 + idx * 34}ms`);
            });
        }

        if (this.dom.canvas) void this.dom.canvas.offsetWidth;
        if (hasVisibleToolbar) void this.dom.toolbar.offsetWidth;
        if (hasVisibleEditBar) void this.dom.editBar.offsetWidth;
        if (this.dom.libNav) void this.dom.libNav.offsetWidth;
        if (this.dom.topNav) void this.dom.topNav.offsetWidth;

        if (this.dom.canvas) this.dom.canvas.classList.add('board-entering');
        if (hasVisibleToolbar) this.dom.toolbar.classList.add('board-entering');
        if (hasVisibleEditBar) this.dom.editBar.classList.add('board-entering');
        if (this.dom.libNav) this.dom.libNav.classList.add('board-entering');
        if (this.dom.topNav) this.dom.topNav.classList.add('board-entering');

        this._entranceTimer = setTimeout(() => {
            if (this.dom.canvas) this.dom.canvas.classList.remove('board-entering');
            if (this.dom.toolbar) this.dom.toolbar.classList.remove('board-entering');
            if (this.dom.editBar) this.dom.editBar.classList.remove('board-entering');
            if (this.dom.libNav) this.dom.libNav.classList.remove('board-entering');
            if (this.dom.topNav) this.dom.topNav.classList.remove('board-entering');
            if (this.dom.toolBtns) {
                this.dom.toolBtns.forEach(btn => btn.style.removeProperty('--tool-delay'));
            }
            if (this.dom.editBar) {
                this.dom.editBar.querySelectorAll('.tool-btn, .color-dot').forEach(item => {
                    item.style.removeProperty('--tool-delay');
                });
            }
            this._entranceTimer = null;
        }, 1880);
    }

    playBoardSwitchAnimation() {
        if (!this.dom.canvas || this.dom.canvas.classList.contains('board-entering')) return;
        if (this._switchTimer) {
            clearTimeout(this._switchTimer);
            this._switchTimer = null;
        }
        this.dom.canvas.classList.remove('board-switching');
        void this.dom.canvas.offsetWidth;
        this.dom.canvas.classList.add('board-switching');

        this._switchTimer = setTimeout(() => {
            if (this.dom.canvas) this.dom.canvas.classList.remove('board-switching');
            this._switchTimer = null;
        }, 420);
    }

    // --- TOAST NOTIFICATIONS & MODALS ---

    showToast(message) {
        let toast = document.getElementById('flux-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'flux-toast';
            toast.className = 'flux-toast';
            document.body.appendChild(toast);
        }
        toast.textContent = message;
        toast.classList.remove('show');
        void toast.offsetWidth;
        toast.classList.add('show');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
            toast.classList.remove('show');
        }, 2200);
    }

    showSettingsHome() {
        if (this.dom.settingsPageHome) this.dom.settingsPageHome.classList.remove('hidden');
        if (this.dom.settingsPageDetail) this.dom.settingsPageDetail.classList.add('hidden');
        if (this.dom.btnSettingsBack) this.dom.btnSettingsBack.classList.add('hidden');
        if (this.dom.settingsTitle) this.dom.settingsTitle.textContent = t('settings.title');
        if (this.dom.settingsSections) {
            this.dom.settingsSections.forEach(sec => sec.classList.add('hidden'));
        }
        if (this.dom.settingsScrollArea) this.dom.settingsScrollArea.scrollTop = 0;
    }

    openSettingsSection(sectionKey, title) {
        if (this.dom.settingsPageHome) this.dom.settingsPageHome.classList.add('hidden');
        if (this.dom.settingsPageDetail) this.dom.settingsPageDetail.classList.remove('hidden');
        if (this.dom.btnSettingsBack) this.dom.btnSettingsBack.classList.remove('hidden');
        if (this.dom.settingsTitle) this.dom.settingsTitle.textContent = title || t('settings.title');
        if (this.dom.settingsSections) {
            this.dom.settingsSections.forEach(sec => {
                sec.classList.toggle('hidden', sec.getAttribute('data-settings-section') !== sectionKey);
            });
        }
        if (this.dom.settingsScrollArea) this.dom.settingsScrollArea.scrollTop = 0;
    }

    showUpdateModal() {
        if (this.dom.updateModal) {
            this.dom.updateModal.classList.remove('hidden');
        }
    }

    dismissUpdateModal() {
        if (this.dom.updateModal) {
            this.dom.updateModal.classList.add('hidden');
        }
    }

    openLinkConfirmModal(url) {
        if (this.dom.linkConfirmUrl) {
            this.dom.linkConfirmUrl.textContent = url || '';
        }
        if (this.dom.linkConfirmModal) {
            this.dom.linkConfirmModal.classList.remove('hidden');
        }
    }

    closeLinkConfirmModal() {
        if (this.dom.linkConfirmModal) {
            this.dom.linkConfirmModal.classList.add('hidden');
        }
    }

    openBoardOptionsModal(boardName, gridOverride) {
        if (this.dom.boardOptionsTitle) {
            this.dom.boardOptionsTitle.textContent = boardName || t('library.boardOptions');
        }
        this.syncBoardGridButtons(gridOverride);
        if (this.dom.boardOptionsModal) {
            this.dom.boardOptionsModal.classList.remove('hidden');
        }
    }

    closeBoardOptionsModal() {
        if (this.dom.boardOptionsModal) {
            this.dom.boardOptionsModal.classList.add('hidden');
        }
    }

    syncBoardGridButtons(gridOverride) {
        const active = (gridOverride === 'none' || gridOverride === 'dots' || gridOverride === 'squares' || gridOverride === 'lines')
            ? gridOverride
            : 'default';
        if (this.dom.boardGridBtns) {
            this.dom.boardGridBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-board-grid') === active);
            });
        }
    }

    // --- SETTINGS UI SYNC ---

    syncThemeModeButtons(mode) {
        if (this.dom.themeModeBtns) {
            this.dom.themeModeBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-theme-mode') === mode);
            });
        }
    }

    syncLanguageModeButtons(mode) {
        if (this.dom.langModeBtns) {
            this.dom.langModeBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-lang-mode') === mode);
            });
        }
    }

    renderUIStyleSelector() {
        if (!this.dom.uiStyleGroup || !this.dom.uiStyleSelector || !window.fluxTheme) return;
        const styles = window.fluxTheme.getRegisteredStyles();
        if (styles.length <= 1) {
            this.dom.uiStyleGroup.classList.add('hidden');
            return;
        }
        this.dom.uiStyleGroup.classList.remove('hidden');
        this.dom.uiStyleSelector.innerHTML = '';
        const activeStyle = window.fluxTheme.getActiveStyle();
        const isLight = !!window.fluxTheme.isLight;

        styles.forEach(style => {
            const btn = window.fluxUI
                ? window.fluxUI.createTemplate('uiStyleButton', {
                    style,
                    isActive: !!(activeStyle && activeStyle.id === style.id),
                    isLight
                })
                : document.createElement('button');
            if (!window.fluxUI) {
                btn.type = 'button';
                btn.className = `ui-style-card${activeStyle && activeStyle.id === style.id ? ' active' : ''}`;
                btn.setAttribute('data-ui-style', style.id);
                btn.textContent = style.label;
                if (style.description) btn.title = style.description;
            }
            btn.addEventListener('click', () => {
                window.fluxTheme.setStyle(style.id, true);
            });
            this.dom.uiStyleSelector.appendChild(btn);
        });

        this.syncUIStyleLauncher(activeStyle, isLight);
    }

    syncUIStyleLauncher(activeStyle) {
        if (!activeStyle) return;
        if (this.dom.uiStyleCurrentLabel) {
            const preset = window.fluxUILoader ? window.fluxUILoader.getPreset(activeStyle.id) : null;
            this.dom.uiStyleCurrentLabel.textContent = (preset && preset.labelKey)
                ? t(preset.labelKey)
                : activeStyle.label;
        }
    }

    syncUIStyleButtons() {
        if (!this.dom.uiStyleSelector || !window.fluxTheme) return;
        const activeStyle = window.fluxTheme.getActiveStyle();
        const activeId = activeStyle ? activeStyle.id : 'default';
        const isLight = !!window.fluxTheme.isLight;
        this.dom.uiStyleSelector.querySelectorAll('[data-ui-style]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-ui-style') === activeId);
        });
        this.syncUIStyleLauncher(activeStyle, isLight);
    }

    setTopBarLayoutUI(validLayout) {
        document.body.classList.toggle('top-bars-swapped', validLayout === 'swapped');
        if (this.dom.topBarLayoutBtns) {
            this.dom.topBarLayoutBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-top-bar-layout') === validLayout);
            });
        }
    }

    setTopMarginEnabledUI(enabled) {
        document.body.classList.toggle('top-margin-active', !!enabled);
        if (this.dom.topMarginControls) {
            this.dom.topMarginControls.classList.toggle('hidden', !enabled);
        }
    }

    setTopMarginModeUI(validMode) {
        document.body.classList.remove('margin-mode-portrait', 'margin-mode-landscape', 'margin-mode-both');
        document.body.classList.add(`margin-mode-${validMode}`);
        if (this.dom.topMarginModeBtns) {
            this.dom.topMarginModeBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-mode') === validMode);
            });
        }
    }

    setTopMarginValueUI(num) {
        document.documentElement.style.setProperty('--custom-top-offset', `${num}px`);
        if (this.dom.topMarginNumber) this.dom.topMarginNumber.value = num;
        if (this.dom.topMarginSlider) this.dom.topMarginSlider.value = num;
        if (this.dom.topMarginValue) this.dom.topMarginValue.textContent = `${num}px`;
    }

    setGridEnabledUI(isEnabled) {
        if (this.dom.gridToggle) this.dom.gridToggle.checked = isEnabled;
        if (this.dom.gridSettingsControls) {
            this.dom.gridSettingsControls.classList.toggle('hidden', !isEnabled);
        }
    }

    setGridStyleUI(validStyle, spacing, opacity) {
        if (this.dom.gridStyleBtns) {
            this.dom.gridStyleBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-grid-style') === validStyle);
            });
        }
        const meta = {
            dots: {
                label: t('settings.board.dotSpacing'),
                desc: t('settings.board.dotSpacingDesc'),
                visLabel: t('settings.board.dotVisibility')
            },
            squares: {
                label: t('settings.board.squareSize'),
                desc: t('settings.board.squareSizeDesc'),
                visLabel: t('settings.board.squareVisibility')
            },
            lines: {
                label: t('settings.board.lineSpacing'),
                desc: t('settings.board.lineSpacingDesc'),
                visLabel: t('settings.board.lineVisibility')
            }
        }[validStyle];

        if (this.dom.gridSpacingLabel) this.dom.gridSpacingLabel.textContent = meta.label;
        if (this.dom.gridSpacingDesc) this.dom.gridSpacingDesc.textContent = meta.desc;
        if (this.dom.gridSpacingNumber) this.dom.gridSpacingNumber.value = spacing;
        if (this.dom.gridSpacingSlider) this.dom.gridSpacingSlider.value = spacing;
        if (this.dom.gridSpacingValue) this.dom.gridSpacingValue.textContent = `${spacing}px`;

        const resolvedOpacity = (opacity !== undefined && opacity !== null) ? opacity : 10;
        if (this.dom.gridOpacityLabel) this.dom.gridOpacityLabel.textContent = meta.visLabel;
        if (this.dom.gridOpacityNumber) this.dom.gridOpacityNumber.value = resolvedOpacity;
        if (this.dom.gridOpacitySlider) this.dom.gridOpacitySlider.value = resolvedOpacity;
        if (this.dom.gridOpacityValue) this.dom.gridOpacityValue.textContent = `${resolvedOpacity}%`;
    }

    setGridSpacingUI(num) {
        if (this.dom.gridSpacingNumber) this.dom.gridSpacingNumber.value = num;
        if (this.dom.gridSpacingSlider) this.dom.gridSpacingSlider.value = num;
        if (this.dom.gridSpacingValue) this.dom.gridSpacingValue.textContent = `${num}px`;
    }

    setGridOpacityUI(num) {
        if (this.dom.gridOpacityNumber) this.dom.gridOpacityNumber.value = num;
        if (this.dom.gridOpacitySlider) this.dom.gridOpacitySlider.value = num;
        if (this.dom.gridOpacityValue) this.dom.gridOpacityValue.textContent = `${num}%`;
    }

    setMeasurementUnitUI(valid, unitMap) {
        if (this.dom.unitModeBtns) {
            this.dom.unitModeBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-unit') === valid);
            });
        }
        if (this.dom.measurementUnitValue && unitMap && unitMap[valid]) {
            const unitKey = `settings.board.unitName.${valid}`;
            const localizedName = t(unitKey);
            const displayName = (localizedName && localizedName !== unitKey) ? localizedName : unitMap[valid].name;
            this.dom.measurementUnitValue.textContent = `${displayName} (${unitMap[valid].label})`;
        }
    }

    setLongPressSelectUI(isEnabled) {
        if (this.dom.longPressSelectToggle) this.dom.longPressSelectToggle.checked = isEnabled;
        if (this.dom.longPressDelayControls) {
            this.dom.longPressDelayControls.classList.toggle('hidden', !isEnabled);
        }
        const selectToolBtn = document.querySelector('.bottom-toolbar .tool-btn[data-tool="select"]');
        if (selectToolBtn) {
            selectToolBtn.classList.toggle('hidden', isEnabled);
        }
    }

    setLongPressDelayUI(snapped) {
        if (this.dom.longPressDelayNumber) this.dom.longPressDelayNumber.value = snapped;
        if (this.dom.longPressDelaySlider) this.dom.longPressDelaySlider.value = snapped;
        if (this.dom.longPressDelayValue) this.dom.longPressDelayValue.textContent = `${snapped}ms`;
    }

    setLongPressIndicatorUI(valid) {
        if (this.dom.longPressIndicatorBtns) {
            this.dom.longPressIndicatorBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-lp-indicator') === valid);
            });
        }
    }

    setHoldStraightenUI(isEnabled) {
        if (this.dom.holdStraightenToggle) this.dom.holdStraightenToggle.checked = isEnabled;
        if (this.dom.holdStraightenDelayControls) {
            this.dom.holdStraightenDelayControls.classList.toggle('hidden', !isEnabled);
        }
    }

    setHoldStraightenDelayUI(snapped) {
        if (this.dom.holdStraightenDelayNumber) this.dom.holdStraightenDelayNumber.value = snapped;
        if (this.dom.holdStraightenDelaySlider) this.dom.holdStraightenDelaySlider.value = snapped;
        if (this.dom.holdStraightenDelayValue) this.dom.holdStraightenDelayValue.textContent = `${snapped}ms`;
    }

    setRememberColorsUI(isEnabled) {
        if (this.dom.rememberColorsToggle) {
            this.dom.rememberColorsToggle.checked = !!isEnabled;
        }
    }

    setPdfNavModeUI(mode) {
        if (this.dom.pdfNavModeBtns) {
            this.dom.pdfNavModeBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-pdf-nav-mode') === mode);
            });
        }
        if (this.dom.pdfNavArrowsControls) {
            this.dom.pdfNavArrowsControls.classList.toggle('hidden', mode === 'edges');
        }
        if (this.dom.pdfEdgeZoneControls) {
            this.dom.pdfEdgeZoneControls.classList.toggle('hidden', mode !== 'edges');
        }
    }

    setPdfEdgeWidthUI(clamped) {
        if (this.dom.pdfEdgeWidthNumber) this.dom.pdfEdgeWidthNumber.value = clamped;
        if (this.dom.pdfEdgeWidthSlider) this.dom.pdfEdgeWidthSlider.value = clamped;
        if (this.dom.pdfEdgeWidthValue) this.dom.pdfEdgeWidthValue.textContent = `${clamped}px`;
    }

    setPdfNavDelayUI(clamped) {
        if (this.dom.pdfNavDelayNumber) this.dom.pdfNavDelayNumber.value = clamped;
        if (this.dom.pdfNavDelaySlider) this.dom.pdfNavDelaySlider.value = clamped;
        if (this.dom.pdfNavDelayValue) {
            this.dom.pdfNavDelayValue.textContent = clamped === 0 ? t('settings.pdf.alwaysVisible') : `${clamped}s`;
        }
    }

    setPdfToolbarPositionUI(valid) {
        if (this.dom.pdfToolbarPosBtns) {
            this.dom.pdfToolbarPosBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-pdf-toolbar-pos') === valid);
            });
        }
    }

    setMarkdownEditorUI(isEnabled, placeholderText) {
        if (this.dom.markdownEditorToggle) this.dom.markdownEditorToggle.checked = isEnabled;
        if (this.dom.syntaxHighlightGroup) this.dom.syntaxHighlightGroup.classList.toggle('hidden', !isEnabled);
        if (this.dom.editorOverlay) this.dom.editorOverlay.classList.toggle('plain-text-mode', !isEnabled);
        const editorTitle = t(isEnabled ? 'editor.markdownTitle' : 'editor.textTitle');
        if (this.dom.editorTitle) this.dom.editorTitle.textContent = editorTitle;
        if (this.dom.editorOptionsTitle) this.dom.editorOptionsTitle.textContent = editorTitle;
        if (this.dom.mdInput && placeholderText) {
            this.dom.mdInput.placeholder = placeholderText;
        }
    }

    setSyntaxHighlightUI(isEnabled) {
        if (this.dom.syntaxHighlightToggle) this.dom.syntaxHighlightToggle.checked = isEnabled;
        document.body.classList.toggle('syntax-highlight-off', !isEnabled);
    }

    setPalmRejectionUI(valid) {
        if (this.dom.palmModeBtns) {
            this.dom.palmModeBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-palm-mode') === valid);
            });
        }
    }

    setPenTypeUI(valid) {
        if (this.dom.penTypeBtns) {
            this.dom.penTypeBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-pen-type') === valid);
            });
        }
        if (this.dom.btnPenType) {
            const iconKey = valid === 'highlighter' ? 'highlighter' : 'pen';
            if (window.fluxUI) this.dom.btnPenType.innerHTML = window.fluxUI.icon(iconKey);
            this.dom.btnPenType.title = t(valid === 'highlighter' ? 'edit.penTypeHighlighter' : 'edit.penTypePen');
        }
    }

    setHighlighterModeUI(valid) {
        if (this.dom.wbHlModeBtns) {
            this.dom.wbHlModeBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-wb-hl-mode') === valid);
            });
        }
    }

    syncPenPositionModalUI(activePos) {
        if (this.dom.penPosBtns) {
            this.dom.penPosBtns.forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-pen-pos') === activePos);
            });
        }
    }

    // --- STROKE, COLOR & CONTEXTUAL EDIT BAR UI ---

    syncStrokeUI(v, min = 1, max = 50) {
        const label = `${v}px`;
        if (this.dom.btnStrokePicker && this.dom.btnStrokePicker.textContent.trim() !== label) {
            this.dom.btnStrokePicker.innerHTML = `<span style="pointer-events: none;">${label}</span>`;
        }
        if (this.dom.strokeSlider) {
            this.dom.strokeSlider.min = min;
            this.dom.strokeSlider.max = max;
            this.dom.strokeSlider.value = v;
        }
        if (this.dom.strokeNumber) {
            this.dom.strokeNumber.min = min;
            this.dom.strokeNumber.max = max;
            this.dom.strokeNumber.value = v;
        }
    }

    syncPickerButtonAppearance(btn, c, isA) {
        if (!btn) return;
        if (c === 'transparent') {
            btn.className = 'color-dot transparent';
            btn.style.background = '';
        } else if (isA || c === 'auto' || !c) {
            btn.className = 'color-dot auto';
            btn.style.background = '';
        } else {
            btn.className = 'color-dot';
            btn.style.background = c;
        }
    }

    scrollToColorPage(pageIdx = 0, smooth = false) {
        const scroller = this.dom.colorPagesScroller;
        if (!scroller) return;
        const pageH = scroller.clientHeight || 204;
        const targetTop = Math.max(0, pageIdx * pageH);
        if (smooth && typeof scroller.scrollTo === 'function') {
            scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
        } else {
            scroller.scrollTop = targetTop;
        }
        if (this.dom.colorPageDots) {
            this.dom.colorPageDots.forEach((dot, idx) => {
                dot.classList.toggle('active', idx === pageIdx);
            });
        }
    }

    syncColorPageDots() {
        const scroller = this.dom.colorPagesScroller;
        if (!scroller || !this.dom.colorPageDots) return;
        const pageH = scroller.clientHeight || 204;
        const activeIdx = Math.round(scroller.scrollTop / Math.max(1, pageH));
        this.dom.colorPageDots.forEach((dot, idx) => {
            dot.classList.toggle('active', idx === activeIdx);
        });
    }

    updateSpectrumUI(h, s, v, hex, skipHexInput = false) {
        const pureHueCss = `hsl(${Math.round(h)}, 100%, 50%)`;

        if (this.dom.colorSpectrumPad) {
            this.dom.colorSpectrumPad.style.backgroundColor = pureHueCss;
        }
        if (this.dom.colorSpectrumThumb) {
            this.dom.colorSpectrumThumb.style.left = `${(s * 100).toFixed(2)}%`;
            this.dom.colorSpectrumThumb.style.top = `${((1 - v) * 100).toFixed(2)}%`;
        }
        if (this.dom.colorHueThumb) {
            this.dom.colorHueThumb.style.left = `${((h / 360) * 100).toFixed(2)}%`;
            this.dom.colorHueThumb.style.background = pureHueCss;
        }
        if (this.dom.colorCustomPreview) {
            this.dom.colorCustomPreview.style.background = hex;
        }
        if (!skipHexInput && this.dom.inputCustomHex) {
            this.dom.inputCustomHex.value = hex;
        }
    }

    syncColorModalSelectionUI({ mode, isMixed, targetAuto, targetColor, opacityPct, isMixedOpacity }) {
        if (this.dom.colorOpacitySection) {
            this.dom.colorOpacitySection.classList.toggle('hidden', mode !== 'stroke');
        }
        if (this.dom.colorOpacitySlider) {
            this.dom.colorOpacitySlider.value = opacityPct;
        }
        if (this.dom.colorOpacityValue) {
            this.dom.colorOpacityValue.textContent = isMixedOpacity ? t('common.mixed') : `${opacityPct}%`;
        }

        if (this.dom.colorDots) {
            this.dom.colorDots.forEach(dot => {
                const dotColor = (dot.getAttribute('data-color') || '').toLowerCase();
                const isActive = !isMixed && (
                    (targetAuto && dotColor === 'auto') ||
                    (!targetAuto && targetColor && dotColor === targetColor)
                );
                dot.classList.toggle('active', !!isActive);
            });
        }
    }

    closeColorModal() {
        if (this.dom.colorModal) {
            this.dom.colorModal.classList.add('hidden');
        }
    }

    hideEditBar() {
        if (this.dom.editBar) {
            this.dom.editBar.classList.add('hidden');
        }
    }

    updateEditBarForSelection(sel, ctxKey, pos) {
        const editBar = this.dom.editBar;
        if (!editBar) return;

        const wasHidden = editBar.classList.contains('hidden');
        const contextChanged = this._lastEditBarContextKey !== ctxKey;
        this._lastEditBarContextKey = ctxKey;
        const scrollContainer = editBar.querySelector('.toolbar-scroll-container');

        editBar.classList.remove('pen-pos-top', 'pen-pos-bottom', 'pen-pos-left', 'pen-pos-right');
        editBar.classList.add(`pen-pos-${pos}`);
        editBar.classList.remove('hidden');

        if ((wasHidden || contextChanged) && scrollContainer) {
            scrollContainer.scrollLeft = 0;
            scrollContainer.scrollTop = 0;
        }

        const len = sel.length;
        const isSingle = len === 1;
        let allLocked = len > 0;
        let allText = len > 0;
        let allLines = len > 0;
        let allPdf = len > 0;
        let allHighlights = len > 0;
        let allLineHighlights = len > 0;

        const shapes = [];
        const strokeElements = [];
        const colorable = [];

        let firstAlign = null;
        let sameAlign = true;

        let allArrowStart = len > 0;
        let allArrowEnd = len > 0;
        let allSnapAngle = len > 0;
        let allSnapEndpoints = len > 0;

        let firstSw = null;
        let sameSw = true;
        let firstStyle = null;
        let sameStyle = true;

        let firstH = null;
        let sameH = true;

        let firstShape = null;
        let firstFillNorm = null;
        let allSameAutoFill = true;
        let allSameFill = true;

        let firstColorEl = null;
        let firstColorNorm = null;
        let allSameAutoColor = true;
        let allSameColor = true;

        for (let i = 0; i < len; i++) {
            const el = sel[i];
            const type = el.type;

            if (!el.locked) allLocked = false;

            if (type === 'text') {
                const align = el.textAlign || 'left';
                if (firstAlign === null) firstAlign = align;
                else if (align !== firstAlign) sameAlign = false;
            } else {
                allText = false;
            }

            if (type === 'line') {
                if (!el.arrowStart) allArrowStart = false;
                if (!el.arrowEnd) allArrowEnd = false;
                if (!el.snapAngle) allSnapAngle = false;
                if (!el.snapEndpoints) allSnapEndpoints = false;
            } else {
                allLines = false;
            }

            if (type !== 'pdf') allPdf = false;

            if (type === 'highlight') {
                if (el.highlightMode === 'line') {
                    const hVal = Math.min(120, Math.max(4, Math.round(el.height || 24)));
                    if (firstH === null) firstH = hVal;
                    else if (hVal !== firstH) sameH = false;
                } else {
                    allLineHighlights = false;
                }
            } else {
                allHighlights = false;
                allLineHighlights = false;
            }

            if (type === 'shape') {
                shapes.push(el);
                const isAF = !!el.isAutoFill;
                const fillNorm = (el.fillColor || 'transparent').toLowerCase();
                if (firstShape === null) {
                    firstShape = el;
                    firstFillNorm = fillNorm;
                    if (!isAF) allSameAutoFill = false;
                    if (isAF) allSameFill = false;
                } else {
                    if (!isAF) allSameAutoFill = false;
                    if (isAF || fillNorm !== firstFillNorm) allSameFill = false;
                }
            }

            if (type === 'line' || type === 'pen' || type === 'shape') {
                strokeElements.push(el);
                const sw = type === 'shape' ? (el.strokeWidth || 3) : (el.strokeWidth || el.width || 3);
                const st = el.dashStyle || 'solid';
                if (firstSw === null) {
                    firstSw = sw;
                    firstStyle = st;
                } else {
                    if (sw !== firstSw) sameSw = false;
                    if (st !== firstStyle) sameStyle = false;
                }
            }

            if (type !== 'image') {
                colorable.push(el);
                const isAC = !!el.isAutoColor || (type === 'pdf' && el.isAutoColor === undefined && !el.color);
                const colorNorm = (el.color || '').toLowerCase();
                if (firstColorEl === null) {
                    firstColorEl = el;
                    firstColorNorm = colorNorm;
                    if (!isAC) allSameAutoColor = false;
                    if (isAC) allSameColor = false;
                } else {
                    if (!isAC) allSameAutoColor = false;
                    if (isAC || colorNorm !== firstColorNorm) allSameColor = false;
                }
            }
        }

        const hasShapes = shapes.length > 0;
        const hasStroke = strokeElements.length > 0;
        if (!hasShapes) {
            allSameAutoFill = false;
            allSameFill = false;
        }
        if (colorable.length === 0) {
            allSameAutoColor = false;
            allSameColor = false;
        }

        if (this.dom.btnLock) {
            this.dom.btnLock.classList.toggle('active', allLocked);
            this.dom.btnLock.title = t(allLocked ? 'edit.unlock' : 'edit.lock');
            if (window.fluxUI) {
                this.dom.btnLock.innerHTML = window.fluxUI.icon(allLocked ? 'lock' : 'unlock');
            }
        }

        if (this.dom.dividerTextActions) this.dom.dividerTextActions.style.display = allText ? 'block' : 'none';
        if (this.dom.groupTextActions) this.dom.groupTextActions.style.display = allText ? 'flex' : 'none';
        if (this.dom.btnEditText) {
            this.dom.btnEditText.style.display = (isSingle && allText) ? 'flex' : 'none';
        }

        if (allText) {
            if (this.dom.btnAlignLeft) this.dom.btnAlignLeft.classList.toggle('active', sameAlign && firstAlign === 'left');
            if (this.dom.btnAlignCenter) this.dom.btnAlignCenter.classList.toggle('active', sameAlign && firstAlign === 'center');
            if (this.dom.btnAlignRight) this.dom.btnAlignRight.classList.toggle('active', sameAlign && firstAlign === 'right');
        }

        if (this.dom.dividerStroke) this.dom.dividerStroke.style.display = (hasStroke || allLineHighlights) ? 'block' : 'none';
        if (this.dom.groupStroke) this.dom.groupStroke.style.display = (hasStroke || allLineHighlights) ? 'flex' : 'none';
        if (this.dom.dividerStyle) this.dom.dividerStyle.style.display = hasStroke ? 'block' : 'none';
        if (this.dom.groupStyle) this.dom.groupStyle.style.display = hasStroke ? 'flex' : 'none';
        if (this.dom.dividerArrows) this.dom.dividerArrows.style.display = allLines ? 'block' : 'none';
        if (this.dom.groupArrows) this.dom.groupArrows.style.display = allLines ? 'flex' : 'none';

        if (allLines) {
            this.dom.arrowBtns.forEach(b => {
                const t = b.getAttribute('data-arrow');
                if (t === 'start') b.classList.toggle('active', allArrowStart);
                if (t === 'end') b.classList.toggle('active', allArrowEnd);
            });
        } else {
            this.dom.arrowBtns.forEach(b => b.classList.remove('active'));
        }

        if (this.dom.dividerPenType) this.dom.dividerPenType.style.display = 'none';
        if (this.dom.groupPenType) this.dom.groupPenType.style.display = 'none';
        if (this.dom.dividerHlMode) this.dom.dividerHlMode.style.display = 'none';
        if (this.dom.groupHlMode) this.dom.groupHlMode.style.display = 'none';
        if (this.dom.dividerPenEraser) this.dom.dividerPenEraser.style.display = 'none';
        if (this.dom.groupPenEraser) this.dom.groupPenEraser.style.display = 'none';

        if (this.dom.dividerPenPos) this.dom.dividerPenPos.style.display = 'block';
        if (this.dom.groupPenPos) this.dom.groupPenPos.style.display = 'flex';

        if (this.dom.dividerLineSnap) this.dom.dividerLineSnap.style.display = allLines ? 'block' : 'none';
        if (this.dom.groupLineSnap) this.dom.groupLineSnap.style.display = allLines ? 'flex' : 'none';
        if (allLines && this.dom.btnLineSnap) {
            this.dom.btnLineSnap.classList.toggle('active', allSnapAngle);
        }
        if (allLines && this.dom.btnLineEndpointSnap) {
            this.dom.btnLineEndpointSnap.classList.toggle('active', allSnapEndpoints);
        }

        if (this.dom.btnFillPicker) this.dom.btnFillPicker.style.display = hasShapes ? 'flex' : 'none';
        if (this.dom.colorOptEmpty) this.dom.colorOptEmpty.style.display = hasShapes ? 'flex' : 'none';

        if (hasStroke) {
            if (this.dom.btnStrokePicker) this.dom.btnStrokePicker.title = t('edit.changeThickness');
            if (sameSw) {
                this.syncStrokeUI(firstSw, 1, 50);
            } else {
                if (this.dom.btnStrokePicker && this.dom.btnStrokePicker.textContent.trim() !== '—') {
                    this.dom.btnStrokePicker.innerHTML = `<span style="pointer-events: none;">—</span>`;
                }
                if (this.dom.strokeSlider) {
                    this.dom.strokeSlider.min = 1;
                    this.dom.strokeSlider.max = 50;
                    this.dom.strokeSlider.value = firstSw;
                }
                if (this.dom.strokeNumber) {
                    this.dom.strokeNumber.min = 1;
                    this.dom.strokeNumber.max = 50;
                    this.dom.strokeNumber.value = firstSw;
                }
            }

            this.dom.styleBtns.forEach(b => b.classList.toggle('active', sameStyle && b.getAttribute('data-style') === firstStyle));
        } else if (allLineHighlights) {
            if (this.dom.btnStrokePicker) this.dom.btnStrokePicker.title = t('edit.changeHeight');
            if (sameH) {
                this.syncStrokeUI(firstH, 4, 120);
            } else {
                if (this.dom.btnStrokePicker && this.dom.btnStrokePicker.textContent.trim() !== '—') {
                    this.dom.btnStrokePicker.innerHTML = `<span style="pointer-events: none;">—</span>`;
                }
                if (this.dom.strokeSlider) {
                    this.dom.strokeSlider.min = 4;
                    this.dom.strokeSlider.max = 120;
                    this.dom.strokeSlider.value = firstH;
                }
                if (this.dom.strokeNumber) {
                    this.dom.strokeNumber.min = 4;
                    this.dom.strokeNumber.max = 120;
                    this.dom.strokeNumber.value = firstH;
                }
            }
        }

        if (hasShapes && this.dom.btnFillPicker) {
            if (allSameAutoFill) {
                this.syncPickerButtonAppearance(this.dom.btnFillPicker, firstShape.fillColor, true);
            } else if (allSameFill) {
                this.syncPickerButtonAppearance(this.dom.btnFillPicker, firstShape.fillColor || 'transparent', false);
            } else {
                this.dom.btnFillPicker.className = 'color-dot mixed';
                this.dom.btnFillPicker.style.background = '';
            }
        }

        const colorGroup = this.dom.btnColorPicker ? this.dom.btnColorPicker.parentElement : null;
        if (colorable.length > 0 && this.dom.btnColorPicker) {
            if (colorGroup) colorGroup.style.display = 'flex';
            this.dom.btnColorPicker.style.display = 'flex';
            this.dom.btnColorPicker.title = t(allPdf ? 'edit.borderColor' : (allHighlights ? 'edit.highlightColor' : 'edit.color'));
            if (allSameAutoColor) {
                this.syncPickerButtonAppearance(this.dom.btnColorPicker, firstColorEl.color, true);
            } else if (allSameColor) {
                this.syncPickerButtonAppearance(this.dom.btnColorPicker, firstColorEl.color, false);
            } else {
                this.dom.btnColorPicker.className = 'color-dot mixed';
                this.dom.btnColorPicker.style.background = '';
            }
        } else if (this.dom.btnColorPicker) {
            this.dom.btnColorPicker.style.display = 'none';
            if (colorGroup && !hasShapes) {
                colorGroup.style.display = 'none';
            }
        }

        const hasAnyBeforeActions = (colorable.length > 0 || hasShapes || allText || hasStroke || allLineHighlights || allLines);
        const actionsParent = this.dom.btnDuplicate ? this.dom.btnDuplicate.parentElement : (this.dom.btnLock ? this.dom.btnLock.parentElement : null);
        if (actionsParent) {
            actionsParent.style.display = 'flex';
            if (actionsParent.previousElementSibling && actionsParent.previousElementSibling.classList.contains('toolbar-divider')) {
                actionsParent.previousElementSibling.style.display = hasAnyBeforeActions ? 'block' : 'none';
            }
        }
    }

    updateEditBarForDrawing(state, pos) {
        const editBar = this.dom.editBar;
        if (!editBar) return;

        const wasHidden = editBar.classList.contains('hidden');
        const contextChanged = this._lastEditBarContextKey !== 'drawing';
        this._lastEditBarContextKey = 'drawing';
        const scrollContainer = editBar.querySelector('.toolbar-scroll-container');

        editBar.classList.remove('pen-pos-top', 'pen-pos-bottom', 'pen-pos-left', 'pen-pos-right');
        editBar.classList.add(`pen-pos-${pos}`);
        editBar.classList.remove('hidden');

        if ((wasHidden || contextChanged) && scrollContainer) {
            scrollContainer.scrollLeft = 0;
            scrollContainer.scrollTop = 0;
        }

        const colorGroup = this.dom.btnColorPicker ? this.dom.btnColorPicker.parentElement : null;
        if (colorGroup) colorGroup.style.display = 'flex';

        if (this.dom.dividerTextActions) this.dom.dividerTextActions.style.display = 'none';
        if (this.dom.groupTextActions) this.dom.groupTextActions.style.display = 'none';

        const isHighlighter = state.penType === 'highlighter';
        const hlMode = state.highlighterMode || 'rect';
        const showHeightControl = !isHighlighter || hlMode === 'line';

        if (this.dom.dividerStroke) this.dom.dividerStroke.style.display = showHeightControl ? 'block' : 'none';
        if (this.dom.groupStroke) this.dom.groupStroke.style.display = showHeightControl ? 'flex' : 'none';
        if (isHighlighter) {
            this.syncStrokeUI(state.highlighterHeight || 24, 4, 120);
            if (this.dom.btnStrokePicker) this.dom.btnStrokePicker.title = t('edit.changeHeight');
        } else {
            this.syncStrokeUI(state.penWidth || 3, 1, 50);
            if (this.dom.btnStrokePicker) this.dom.btnStrokePicker.title = t('edit.changeThickness');
        }

        if (this.dom.dividerPenType) this.dom.dividerPenType.style.display = 'block';
        if (this.dom.groupPenType) this.dom.groupPenType.style.display = 'flex';

        if (isHighlighter) {
            if (this.dom.dividerStyle) this.dom.dividerStyle.style.display = 'none';
            if (this.dom.groupStyle) this.dom.groupStyle.style.display = 'none';
            if (this.dom.dividerHlMode) this.dom.dividerHlMode.style.display = 'block';
            if (this.dom.groupHlMode) this.dom.groupHlMode.style.display = 'flex';
            if (this.dom.wbHlModeBtns) {
                this.dom.wbHlModeBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-wb-hl-mode') === hlMode));
            }
        } else {
            if (this.dom.dividerStyle) this.dom.dividerStyle.style.display = 'block';
            if (this.dom.groupStyle) this.dom.groupStyle.style.display = 'flex';
            const currentStyle = state.penDashStyle || 'solid';
            this.dom.styleBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-style') === currentStyle));
            if (this.dom.dividerHlMode) this.dom.dividerHlMode.style.display = 'none';
            if (this.dom.groupHlMode) this.dom.groupHlMode.style.display = 'none';
        }

        if (this.dom.dividerArrows) this.dom.dividerArrows.style.display = 'none';
        if (this.dom.groupArrows) this.dom.groupArrows.style.display = 'none';
        this.dom.arrowBtns.forEach(b => b.classList.remove('active'));

        if (this.dom.dividerLineSnap) this.dom.dividerLineSnap.style.display = 'none';
        if (this.dom.groupLineSnap) this.dom.groupLineSnap.style.display = 'none';

        if (this.dom.dividerPenEraser) this.dom.dividerPenEraser.style.display = 'block';
        if (this.dom.groupPenEraser) this.dom.groupPenEraser.style.display = 'flex';
        if (this.dom.btnPenEraser) {
            const eraserOn = !!state.penEraserActive;
            this.dom.btnPenEraser.classList.toggle('active', eraserOn);
            this.dom.btnPenEraser.title = eraserOn
                ? t(isHighlighter ? 'edit.eraserActiveHighlighter' : 'edit.eraserActivePen')
                : t('edit.eraser');
        }

        if (this.dom.dividerPenPos) this.dom.dividerPenPos.style.display = 'block';
        if (this.dom.groupPenPos) this.dom.groupPenPos.style.display = 'flex';

        if (this.dom.btnFillPicker) this.dom.btnFillPicker.style.display = 'none';
        if (this.dom.colorOptEmpty) this.dom.colorOptEmpty.style.display = 'none';

        if (this.dom.btnColorPicker) {
            this.dom.btnColorPicker.style.display = 'flex';
            this.dom.btnColorPicker.title = t(isHighlighter ? 'edit.highlighterColor' : 'edit.color');
            if (isHighlighter) {
                this.syncPickerButtonAppearance(this.dom.btnColorPicker, state.highlighterColor, state.highlighterIsAuto);
            } else {
                this.syncPickerButtonAppearance(this.dom.btnColorPicker, state.penColor, state.penIsAuto);
            }
        }

        if (this.dom.btnEditText) this.dom.btnEditText.style.display = 'flex';
        const actionsParent = this.dom.btnDuplicate ? this.dom.btnDuplicate.parentElement : (this.dom.btnLock ? this.dom.btnLock.parentElement : null);
        if (actionsParent) {
            actionsParent.style.display = 'none';
            if (actionsParent.previousElementSibling && actionsParent.previousElementSibling.classList.contains('toolbar-divider')) {
                actionsParent.previousElementSibling.style.display = 'none';
            }
        }
    }
}

window.FluxAppUI = FluxAppUI;