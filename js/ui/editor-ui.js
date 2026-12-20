/**
 * @class FluxEditorUI
 * @description UI Presentation Adapter for Markdown & LaTeX Equation Editors.
 * Isolates overlay visibility, split-screen layout classes, keyboard viewport
 * calculations, syntax highlight backdrop syncing, headings popover, and
 * editor toolbar UI state from FluxApp's text/formula domain logic.
 */
class FluxEditorUI {
    constructor(dom) {
        this.dom = dom;
        this._safariReflowRaf = null;
        this._fixedViewportProbe = null;
        this._kbSyncTimers = [];
        this._lastIsMdEnabled = true;
        this._lastCoverTopbar = false;
        this._lastEditorSplitMode = null;
        const ua = navigator.userAgent || '';
        this.isWebKitBrowser = (/AppleWebKit/i.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox|FxiOS/i.test(ua))
            || /iPad|iPhone|iPod/i.test(ua)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

        if (window.fluxI18n && typeof window.fluxI18n.onChange === 'function') {
            this._unsubscribeI18n = window.fluxI18n.onChange(() => {
                this.handleLanguageChange();
            });
        }
    }

    handleLanguageChange() {
        const pdfSplit = (window.flux && window.flux.pdfViewer && window.flux.pdfViewer.state)
            ? window.flux.pdfViewer.state.splitMode
            : null;
        this.updateEditorSplitIcon(this._lastEditorSplitMode, pdfSplit);
        this.updateSplitButtonTitle(this._lastEditorSplitMode);

        const isMd = (window.flux && window.flux.state && typeof window.flux.state.markdownEditorEnabled === 'boolean')
            ? window.flux.state.markdownEditorEnabled
            : this._lastIsMdEnabled;
        const tr = typeof window.t === 'function' ? window.t : null;

        if (this.isMarkdownOpen()) {
            if (this.dom.editorTitle) {
                this.dom.editorTitle.textContent = tr
                    ? tr(isMd ? 'editor.markdownTitle' : 'editor.textTitle')
                    : (isMd ? 'Markdown Editor' : 'Text Editor');
            }
            if (this.dom.mdInput && tr) {
                this.dom.mdInput.placeholder = tr(isMd ? 'editor.mdPlaceholder' : 'editor.plainPlaceholder');
            }
            this.setCoverTopbarUI(this._lastCoverTopbar);
        }

        if (this.isOptionsOpen()) {
            if (this.dom.editorOptionsTitle) {
                this.dom.editorOptionsTitle.textContent = tr
                    ? tr(isMd ? 'editor.markdownTitle' : 'editor.textTitle')
                    : (isMd ? 'Markdown Editor' : 'Text Editor');
            }
            if (this.dom.editorCoverTopbarStatus) {
                this.dom.editorCoverTopbarStatus.textContent = tr
                    ? tr(this._lastCoverTopbar ? 'common.on' : 'common.off')
                    : (this._lastCoverTopbar ? 'On' : 'Off');
            }
        }

        if (this.isHeadingsOpen() && this.dom.editorHeadingsList) {
            const emptyEl = this.dom.editorHeadingsList.querySelector('.editor-headings-empty');
            if (emptyEl) {
                emptyEl.textContent = tr ? tr('editor.noHeadings') : 'No headings (H1–H3) found';
            }
        }
    }

    isMarkdownOpen() {
        return !!(this.dom.editorOverlay && !this.dom.editorOverlay.classList.contains('hidden'));
    }

    isFormulaOpen() {
        return !!(this.dom.formulaOverlay && !this.dom.formulaOverlay.classList.contains('hidden'));
    }

    isOptionsOpen() {
        return !!(this.dom.editorOptionsModal && !this.dom.editorOptionsModal.classList.contains('hidden'));
    }

    isHeadingsOpen() {
        return !!(this.dom.editorHeadingsPopover && !this.dom.editorHeadingsPopover.classList.contains('hidden'));
    }

    setTextAlignmentUI(align) {
        if (this.dom.mdInput) {
            this.dom.mdInput.style.textAlign = align;
        }
        if (this.dom.mdHighlightBackdrop) {
            this.dom.mdHighlightBackdrop.style.textAlign = align;
        }
        if (this.dom.mdAlignBtns) {
            this.dom.mdAlignBtns.forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-align') === align);
            });
        }
    }

    scheduleSafariTextareaReflow(shouldRunFn) {
        if (this._safariReflowRaf) {
            cancelAnimationFrame(this._safariReflowRaf);
        }
        this._safariReflowRaf = requestAnimationFrame(() => {
            this._safariReflowRaf = null;
            const ta = this.dom.mdInput;
            if (!ta || (shouldRunFn && !shouldRunFn())) return;
            if (this.dom.editorOverlay && this.dom.editorOverlay.classList.contains('hidden')) return;
            ta.style.setProperty('letter-spacing', '-0.001px', 'important');
            void ta.offsetHeight;
            ta.style.removeProperty('letter-spacing');
            this.syncMarkdownBackdropScroll();
        });
    }

    updateMarkdownHighlight(highlightedHtml, isHighlightActive) {
        if (!this.dom.mdInput || !this.dom.mdHighlightBackdrop) return;
        if (!isHighlightActive) {
            if (this.dom.mdHighlightBackdrop.innerHTML !== '') {
                this.dom.mdHighlightBackdrop.innerHTML = '';
            }
            return;
        }
        this.dom.mdHighlightBackdrop.innerHTML = highlightedHtml || '';
        this.syncMarkdownBackdropScroll();
        if (this.isWebKitBrowser) {
            this.scheduleSafariTextareaReflow(() => isHighlightActive);
        } else {
            requestAnimationFrame(() => this.syncMarkdownBackdropScroll());
        }
    }

    syncMarkdownBackdropScroll() {
        const ta = this.dom.mdInput;
        const bd = this.dom.mdHighlightBackdrop;
        if (!ta || !bd) return;
        if (ta.clientWidth > 0 && ta.clientHeight > 0) {
            bd.style.width = `${ta.clientWidth}px`;
            bd.style.height = `${ta.clientHeight}px`;
        }
        bd.scrollTop = ta.scrollTop;
        bd.scrollLeft = ta.scrollLeft;
    }

    updateMarkdownToolbarState(activeMap) {
        if (!this.dom.mdBtns) return;
        this.dom.mdBtns.forEach(btn => {
            if (btn.classList.contains('md-align-btn')) return;
            const key = btn.getAttribute('data-md');
            btn.classList.toggle('active', !!activeMap[key]);
        });
    }

    updateSplitButtonTitle(mode) {
        if (!this.dom.btnSplitEditor) return;
        const tr = typeof window.t === 'function' ? window.t : null;
        if (mode) {
            let nextTitle = tr ? tr('split.switchHalf') : "Switch Half";
            if (mode === 'left') nextTitle = tr ? tr('split.switchRight') : "Switch to Right Half";
            else if (mode === 'right') nextTitle = tr ? tr('split.switchLeft') : "Switch to Left Half";
            else if (mode === 'top') nextTitle = tr ? tr('split.switchBottom') : "Switch to Bottom Half";
            else if (mode === 'bottom') nextTitle = tr ? tr('split.switchTop') : "Switch to Top Half";
            this.dom.btnSplitEditor.title = nextTitle;
        } else {
            this.dom.btnSplitEditor.title = tr ? tr('editor.splitScreen') : "Split Screen";
        }
    }

    updateEditorSplitIcon(editorSplitMode, pdfSplitMode) {
        if (!this.dom.btnSplitEditor) return;
        const isLandscape = window.innerWidth >= window.innerHeight;
        const activeMode = editorSplitMode || pdfSplitMode || null;
        const isVertical = activeMode
            ? (activeMode === 'top' || activeMode === 'bottom')
            : !isLandscape;

        if (window.fluxUI) {
            this.dom.btnSplitEditor.innerHTML = window.fluxUI.icon(isVertical ? 'splitVertical' : 'splitHorizontal');
        }
    }

    applySplitModeUI(mode, { boardActive, isPdfOpen }) {
        this._lastEditorSplitMode = mode || null;
        document.body.classList.remove('editor-split-left', 'editor-split-right', 'editor-split-top', 'editor-split-bottom');
        if (this.dom.editorOverlay) {
            this.dom.editorOverlay.classList.remove('split-left', 'split-right', 'split-top', 'split-bottom', 'split-mode', 'split-focused');
        }

        if (mode && this.dom.editorOverlay) {
            this.dom.editorOverlay.classList.add('split-mode', `split-${mode}`, 'split-focused');
            document.body.classList.add(`editor-split-${mode}`);

            if (this.dom.btnFullscreenEditor) {
                this.dom.btnFullscreenEditor.classList.remove('hidden');
            }
            if (this.dom.btnSplitEditor) {
                this.dom.btnSplitEditor.classList.add('active');
                this.updateSplitButtonTitle(mode);
            }

            if (boardActive && this.dom.toolbar) {
                if (isPdfOpen) {
                    this.dom.toolbar.classList.add('hidden');
                    if (this.dom.editBar) this.dom.editBar.classList.add('hidden');
                } else {
                    this.dom.toolbar.classList.remove('hidden');
                }
            }
        } else {
            if (this.dom.btnFullscreenEditor) {
                this.dom.btnFullscreenEditor.classList.add('hidden');
            }
            if (this.dom.btnSplitEditor) {
                this.dom.btnSplitEditor.classList.remove('active');
                this.updateSplitButtonTitle(null);
            }

            if (this.isMarkdownOpen()) {
                if (this.dom.toolbar) this.dom.toolbar.classList.add('hidden');
                if (this.dom.editBar) this.dom.editBar.classList.add('hidden');
            }
        }
    }

    getFixedViewportRect() {
        if (!this._fixedViewportProbe && document.body) {
            const probe = document.createElement('div');
            probe.setAttribute('aria-hidden', 'true');
            probe.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;pointer-events:none;visibility:hidden;z-index:-1;';
            document.body.appendChild(probe);
            this._fixedViewportProbe = probe;
        }
        return this._fixedViewportProbe ? this._fixedViewportProbe.getBoundingClientRect() : null;
    }

    scheduleEditorKeyboardSync() {
        if (this._kbSyncTimers && this._kbSyncTimers.length) {
            this._kbSyncTimers.forEach(t => clearTimeout(t));
        }
        this._kbSyncTimers = [];
        this.updateEditorKeyboardViewport();
        [60, 160, 320, 520, 750].forEach(delay => {
            this._kbSyncTimers.push(setTimeout(() => this.updateEditorKeyboardViewport(), delay));
        });
    }

    updateEditorKeyboardViewport() {
        const isMdOpen = this.isMarkdownOpen();
        const isFormulaOpen = this.isFormulaOpen();

        if ((!isMdOpen && !isFormulaOpen) || !window.visualViewport) {
            document.documentElement.style.setProperty('--kb-inset', '0px');
            document.documentElement.style.setProperty('--kb-top-offset', '0px');
            document.body.classList.remove('editor-keyboard-open');
            return;
        }

        if (window.scrollX !== 0 || window.scrollY !== 0) {
            window.scrollTo(0, 0);
        }

        const vv = window.visualViewport;
        const fixedRect = this.getFixedViewportRect();
        const layoutBottom = (fixedRect && fixedRect.height > 0)
            ? fixedRect.bottom
            : (document.documentElement.clientHeight || window.innerHeight || vv.height);
        const layoutTop = fixedRect ? fixedRect.top : 0;
        const layoutHeight = (fixedRect && fixedRect.height > 0)
            ? fixedRect.height
            : (document.documentElement.clientHeight || window.innerHeight || vv.height);

        const rawInset = Math.max(0, Math.round(layoutBottom - (vv.offsetTop + vv.height)));
        const rawTopOffset = Math.max(0, Math.round(vv.offsetTop - layoutTop));
        const vvHeightDiff = Math.max(0, Math.round(layoutHeight - vv.height));
        const isUnzoomed = !vv.scale || Math.abs(vv.scale - 1) < 0.05;

        const isKeyboardOpen = rawInset > 20 || (isUnzoomed && vvHeightDiff > 80);
        const kbInset = isKeyboardOpen ? (rawInset > 1 ? rawInset : 0) : 0;
        const kbTopOffset = isKeyboardOpen ? rawTopOffset : 0;

        document.documentElement.style.setProperty('--kb-inset', `${kbInset}px`);
        document.documentElement.style.setProperty('--kb-top-offset', `${kbTopOffset}px`);
        document.body.classList.toggle('editor-keyboard-open', isKeyboardOpen);

        if (isMdOpen) {
            requestAnimationFrame(() => this.syncMarkdownBackdropScroll());
        }
    }

    openOptionsModal(isMdEnabled, coverTopbar) {
        if (!this.dom.editorOptionsModal) return;
        this._lastIsMdEnabled = !!isMdEnabled;
        this._lastCoverTopbar = !!coverTopbar;
        if (this.dom.editorOptionsModal.parentElement !== document.body) {
            document.body.appendChild(this.dom.editorOptionsModal);
        }
        if (this.dom.editorOptionsTitle) {
            this.dom.editorOptionsTitle.textContent = typeof window.t === 'function'
                ? window.t(isMdEnabled ? 'editor.markdownTitle' : 'editor.textTitle')
                : (isMdEnabled ? 'Markdown Editor' : 'Text Editor');
        }
        if (this.dom.btnCoverTopbarEditor) {
            this.dom.btnCoverTopbarEditor.classList.toggle('active', !!coverTopbar);
        }
        if (this.dom.editorCoverTopbarStatus) {
            this.dom.editorCoverTopbarStatus.textContent = typeof window.t === 'function'
                ? window.t(coverTopbar ? 'common.on' : 'common.off')
                : (coverTopbar ? 'On' : 'Off');
        }
        this.dom.editorOptionsModal.classList.remove('hidden');
    }

    closeOptionsModal() {
        if (this.dom.editorOptionsModal) {
            this.dom.editorOptionsModal.classList.add('hidden');
        }
    }

    openHeadingsPopover() {
        if (!this.dom.editorHeadingsPopover) return;
        this.dom.editorHeadingsPopover.classList.remove('hidden');
        if (this.dom.btnEditorHeadings) {
            this.dom.btnEditorHeadings.classList.add('active');
        }
    }

    closeHeadingsPopover() {
        if (this.dom.editorHeadingsPopover) {
            this.dom.editorHeadingsPopover.classList.add('hidden');
        }
        if (this.dom.btnEditorHeadings) {
            this.dom.btnEditorHeadings.classList.remove('active');
        }
    }

    renderHeadingsList(headings, activeIndex, onSelect) {
        if (!this.dom.editorHeadingsList) return;

        if (this.dom.editorHeadingsCount) {
            this.dom.editorHeadingsCount.textContent = headings.length > 0 ? String(headings.length) : '';
        }

        this.dom.editorHeadingsList.innerHTML = '';
        if (headings.length === 0) {
            const emptyMsg = typeof window.t === 'function' ? window.t('editor.noHeadings') : 'No headings (H1–H3) found';
            const emptyEl = window.fluxUI
                ? window.fluxUI.createTemplate('emptyState', { message: emptyMsg, className: 'editor-headings-empty' })
                : null;
            if (emptyEl) this.dom.editorHeadingsList.appendChild(emptyEl);
            else {
                const div = document.createElement('div');
                div.className = 'editor-headings-empty';
                div.textContent = emptyMsg;
                this.dom.editorHeadingsList.appendChild(div);
            }
            return;
        }

        headings.forEach((h, idx) => {
            const btn = window.fluxUI.createTemplate('editorHeadingItem', {
                heading: h,
                isActive: idx === activeIndex
            });
            btn.addEventListener('mousedown', (e) => e.preventDefault());
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                onSelect(h);
            });
            this.dom.editorHeadingsList.appendChild(btn);
        });
    }

    setCoverTopbarUI(active) {
        this._lastCoverTopbar = !!active;
        if (this.dom.editorOverlay) {
            this.dom.editorOverlay.classList.toggle('cover-topbar', active);
        }
        if (this.dom.btnCoverTopbarEditor) {
            this.dom.btnCoverTopbarEditor.classList.toggle('active', active);
        }
        if (this.dom.editorCoverTopbarStatus) {
            this.dom.editorCoverTopbarStatus.textContent = typeof window.t === 'function'
                ? window.t(active ? 'common.on' : 'common.off')
                : (active ? 'On' : 'Off');
        }
        this.updateEditorKeyboardViewport();
        requestAnimationFrame(() => this.syncMarkdownBackdropScroll());
        setTimeout(() => this.syncMarkdownBackdropScroll(), 320);
    }

    blurSplitFocus() {
        if (this.dom.editorOverlay) {
            this.dom.editorOverlay.classList.remove('split-focused');
        }
        if (this.dom.formulaOverlay) {
            this.dom.formulaOverlay.classList.remove('split-focused');
        }
        const active = document.activeElement;
        if (active && (
            active === this.dom.mdInput ||
            active === this.dom.formulaInput ||
            (typeof active.closest === 'function' && active.closest('.editor-overlay'))
        )) {
            active.blur();
        }
    }

    focusOverlay(overlay) {
        [this.dom.editorOverlay, this.dom.formulaOverlay].forEach(ov => {
            if (ov) ov.classList.toggle('split-focused', ov === overlay);
        });
    }

    showMarkdownEditor({ value, placeholder, isMdEnabled }) {
        if (!this.dom.editorOverlay || !this.dom.mdInput) return;
        this._lastIsMdEnabled = !!isMdEnabled;
        this.dom.mdInput.value = value;
        this.dom.mdInput.placeholder = placeholder;
        this.dom.mdInput.scrollTop = 0;
        if (this.dom.editorTitle) {
            this.dom.editorTitle.textContent = typeof window.t === 'function'
                ? window.t(isMdEnabled ? 'editor.markdownTitle' : 'editor.textTitle')
                : (isMdEnabled ? 'Markdown Editor' : 'Text Editor');
        }
        this.closeHeadingsPopover();
        this.dom.editorOverlay.classList.toggle('plain-text-mode', !isMdEnabled);
        if (this.dom.editorOverlay.parentElement !== document.body) {
            document.body.appendChild(this.dom.editorOverlay);
        }
        this.dom.editorOverlay.classList.remove('hidden');
        this.focusOverlay(this.dom.editorOverlay);
    }

    hideMarkdownEditor() {
        this.closeOptionsModal();
        this.closeHeadingsPopover();
        if (this.dom.editorOverlay) {
            this.dom.editorOverlay.classList.remove('split-focused');
            this.dom.editorOverlay.classList.add('hidden');
        }
    }

    showFormulaEditor(content) {
        if (!this.dom.formulaOverlay || !this.dom.formulaInput) return;
        this.dom.formulaInput.value = content;
        if (this.dom.formulaOverlay.parentElement !== document.body) {
            document.body.appendChild(this.dom.formulaOverlay);
        }
        this.dom.formulaOverlay.classList.remove('hidden');
        this.focusOverlay(this.dom.formulaOverlay);
        if (this.dom.editBar) this.dom.editBar.classList.add('hidden');
        if (this.dom.toolbar) this.dom.toolbar.classList.add('hidden');
    }

    hideFormulaEditor() {
        if (this.dom.formulaOverlay) {
            this.dom.formulaOverlay.classList.remove('split-focused');
            this.dom.formulaOverlay.classList.add('hidden');
        }
        this.updateEditorKeyboardViewport();
    }
}

window.FluxEditorUI = FluxEditorUI;