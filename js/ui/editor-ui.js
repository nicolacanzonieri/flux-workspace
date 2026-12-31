/**
 * @class FluxEditorUI
 * @description UI Presentation Adapter for the Unified WYSIWYG Text Editor.
 * Isolates overlay visibility, split-screen layout classes, keyboard viewport
 * calculations, headings popover, formula/link popovers, contextual table bar,
 * and editor toolbar UI state from FluxApp's editing logic.
 */
class FluxEditorUI {
    constructor(dom) {
        this.dom = dom;
        this._kbSyncTimers = [];
        this._lastCoverTopbar = false;
        this._lastEditorSplitMode = null;
        this._lastKbInset = 0;
        this._lastKbTopOffset = 0;
        this._lastKbOpen = false;
        this._lastScrollerHeight = 0;
        this._caretScrollRaf = null;
        this._scrollerResizeObserver = null;

        this._zoomDom = {
            btnZoom: document.getElementById('btn-editor-zoom'),
            popover: document.getElementById('editor-zoom-popover'),
            btnIn: document.getElementById('btn-editor-zoom-in'),
            btnOut: document.getElementById('btn-editor-zoom-out'),
            btnReset: document.getElementById('btn-editor-zoom-reset'),
            level: document.getElementById('editor-zoom-level')
        };

        const savedZoom = parseInt(localStorage.getItem('flux-editor-zoom-pct'), 10);
        this._editorZoomPct = Number.isFinite(savedZoom)
            ? Math.min(250, Math.max(60, Math.round(savedZoom / 10) * 10))
            : 100;
        this.applyEditorZoom(this._editorZoomPct, false);
        this.bindZoomEvents();
        this.bindScrollerResizeObserver();

        if (window.fluxI18n && typeof window.fluxI18n.onChange === 'function') {
            this._unsubscribeI18n = window.fluxI18n.onChange(() => {
                this.handleLanguageChange();
            });
        }
    }

    bindZoomEvents() {
        const z = this._zoomDom;
        if (z.btnZoom) {
            z.btnZoom.addEventListener('mousedown', (e) => e.preventDefault());
            z.btnZoom.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleZoomPopover();
            });
        }
        if (z.popover) {
            ['pointerdown', 'mousedown', 'click'].forEach(evt => {
                z.popover.addEventListener(evt, (e) => e.stopPropagation());
            });
        }
        if (z.btnOut) {
            z.btnOut.addEventListener('mousedown', (e) => e.preventDefault());
            z.btnOut.addEventListener('click', () => this.stepEditorZoom(-10));
        }
        if (z.btnIn) {
            z.btnIn.addEventListener('mousedown', (e) => e.preventDefault());
            z.btnIn.addEventListener('click', () => this.stepEditorZoom(10));
        }
        if (z.btnReset) {
            z.btnReset.addEventListener('mousedown', (e) => e.preventDefault());
            z.btnReset.addEventListener('click', () => this.applyEditorZoom(100, true));
        }

        window.addEventListener('pointerdown', (e) => {
            if (this.isZoomPopoverOpen() && !e.target.closest('#editor-zoom-popover, #btn-editor-zoom')) {
                this.closeZoomPopover();
            }
        });

        const repositionIfOpen = () => {
            if (this.isZoomPopoverOpen()) {
                this.positionZoomPopover();
            }
        };
        window.addEventListener('resize', repositionIfOpen);
        window.addEventListener('orientationchange', repositionIfOpen);
    }

    bindScrollerResizeObserver() {
        const scroller = this.dom && this.dom.richEditorScroller;
        if (typeof ResizeObserver === 'undefined' || !scroller) return;
        this._scrollerResizeObserver = new ResizeObserver(() => {
            if (!this.dom.richEditorScroller) return;
            const nextH = this.dom.richEditorScroller.clientHeight;
            const prevH = this._lastScrollerHeight;
            this._lastScrollerHeight = nextH;
            if (!this.isEditorOpen() || prevH <= 0 || nextH <= 0) return;
            if (Math.abs(nextH - prevH) >= 2) {
                this.scheduleScrollCaretIntoView();
            }
        });
        this._scrollerResizeObserver.observe(scroller);
    }

    getCaretViewportRect(editorEl, range) {
        if (!editorEl || !range || !editorEl.contains(range.startContainer)) return null;

        const isUsableRect = (r) => r && (r.height > 0 || r.width > 0);

        const rects = range.getClientRects ? range.getClientRects() : null;
        if (rects && rects.length > 0) {
            const targetRect = rects[rects.length - 1];
            if (targetRect && targetRect.height > 0) return targetRect;
        }

        const bounding = range.getBoundingClientRect ? range.getBoundingClientRect() : null;
        if (bounding && bounding.height > 0) return bounding;

        const sc = range.startContainer;
        const so = range.startOffset;

        if (sc.nodeType === Node.TEXT_NODE) {
            const len = sc.nodeValue ? sc.nodeValue.length : 0;
            if (len > 0) {
                try {
                    const probe = document.createRange();
                    const start = Math.max(0, Math.min(len - 1, so > 0 ? so - 1 : 0));
                    const end = Math.min(len, start + 1);
                    probe.setStart(sc, start);
                    probe.setEnd(sc, end);
                    const pRect = probe.getBoundingClientRect();
                    if (pRect && pRect.height > 0) return pRect;
                } catch (_) {}
            }
            if (sc.previousSibling && sc.previousSibling.nodeType === Node.ELEMENT_NODE) {
                const prevRect = sc.previousSibling.getBoundingClientRect();
                if (isUsableRect(prevRect)) return prevRect;
            }
            if (sc.nextSibling && sc.nextSibling.nodeType === Node.ELEMENT_NODE) {
                const nextRect = sc.nextSibling.getBoundingClientRect();
                if (isUsableRect(nextRect)) return nextRect;
            }
        } else if (sc.nodeType === Node.ELEMENT_NODE && sc.childNodes.length > 0) {
            const idx = Math.min(Math.max(0, so), sc.childNodes.length - 1);
            const child = sc.childNodes[idx] || sc.childNodes[Math.max(0, idx - 1)];
            if (child) {
                if (child.nodeType === Node.ELEMENT_NODE) {
                    const cRect = child.getBoundingClientRect();
                    if (isUsableRect(cRect)) return cRect;
                } else if (child.nodeType === Node.TEXT_NODE && child.nodeValue.length > 0) {
                    try {
                        const probe = document.createRange();
                        probe.selectNodeContents(child);
                        const cRect = probe.getBoundingClientRect();
                        if (isUsableRect(cRect)) return cRect;
                    } catch (_) {}
                }
            }
        }

        const baseEl = sc.nodeType === Node.ELEMENT_NODE ? sc : sc.parentElement;
        const block = (baseEl && typeof baseEl.closest === 'function')
            ? baseEl.closest('p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote')
            : null;
        const targetEl = (block && editorEl.contains(block)) ? block : (baseEl && editorEl.contains(baseEl) ? baseEl : null);
        if (targetEl) {
            const bRect = targetEl.getBoundingClientRect();
            if (bRect && bRect.height > 0) {
                const isContainer = /^(pre|blockquote|li)$/i.test(targetEl.tagName);
                if (isContainer && bRect.height > 60) {
                    return {
                        top: bRect.top,
                        bottom: bRect.top + 32,
                        height: 32,
                        left: bRect.left,
                        right: bRect.right
                    };
                }
                return bRect;
            }
        }
        return null;
    }

    scheduleScrollCaretIntoView() {
        if (this._caretScrollRaf) return;
        this._caretScrollRaf = requestAnimationFrame(() => {
            this._caretScrollRaf = null;
            this.scrollCaretIntoView();
        });
    }

    scrollCaretIntoView() {
        if (!this.isEditorOpen()) return;
        const ed = this.dom.richEditor;
        const scroller = this.dom.richEditorScroller;
        if (!ed || !scroller) return;

        const active = document.activeElement;
        if (!active || (active !== ed && !ed.contains(active))) return;

        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        if (!ed.contains(range.startContainer)) return;

        let measureRange = range;
        if (!range.collapsed) {
            try {
                measureRange = document.createRange();
                measureRange.setStart(sel.focusNode || range.endContainer, sel.focusNode ? sel.focusOffset : range.endOffset);
                measureRange.collapse(true);
            } catch (_) {
                measureRange = range;
            }
        }

        const caretRect = this.getCaretViewportRect(ed, measureRange);
        if (!caretRect) return;

        const scrollerRect = scroller.getBoundingClientRect();
        if (!scrollerRect || scrollerRect.height <= 0) return;

        const topMargin = 20;
        let bottomMargin = 28;
        if (this.dom.editorTableBar && !this.dom.editorTableBar.classList.contains('hidden')) {
            const barRect = this.dom.editorTableBar.getBoundingClientRect();
            if (barRect && barRect.height > 0) {
                bottomMargin = Math.max(bottomMargin, barRect.height + 24);
            }
        }

        const visibleTop = scrollerRect.top + topMargin;
        const visibleBottom = scrollerRect.bottom - bottomMargin;
        if (visibleBottom <= visibleTop) {
            const caretCenter = (caretRect.top + caretRect.bottom) / 2;
            const scrollerCenter = (scrollerRect.top + scrollerRect.bottom) / 2;
            const delta = caretCenter - scrollerCenter;
            if (Math.abs(delta) > 1) {
                scroller.scrollTop += delta;
            }
            return;
        }

        if (caretRect.bottom > visibleBottom) {
            scroller.scrollTop += Math.ceil(caretRect.bottom - visibleBottom);
        } else if (caretRect.top < visibleTop) {
            scroller.scrollTop -= Math.ceil(visibleTop - caretRect.top);
        }
    }

    isZoomPopoverOpen() {
        return !!(this._zoomDom.popover && !this._zoomDom.popover.classList.contains('hidden'));
    }

    toggleZoomPopover() {
        if (this.isZoomPopoverOpen()) {
            this.closeZoomPopover();
        } else {
            this.openZoomPopover();
        }
    }

    openZoomPopover() {
        if (!this._zoomDom.popover) return;
        this.closeHeadingsPopover();
        this.closeMathPopover();
        this.closeLinkPopover();
        this._zoomDom.popover.classList.remove('hidden');
        if (this._zoomDom.btnZoom) {
            this._zoomDom.btnZoom.classList.add('active');
        }
        this.applyEditorZoom(this._editorZoomPct, false);
        this.positionZoomPopover();
    }

    closeZoomPopover() {
        if (this._zoomDom.popover) {
            this._zoomDom.popover.classList.add('hidden');
        }
        if (this._zoomDom.btnZoom) {
            this._zoomDom.btnZoom.classList.remove('active');
        }
    }

    positionZoomPopover() {
        const z = this._zoomDom;
        const overlay = this.dom.editorOverlay;
        if (!z.popover || !z.btnZoom || !overlay) return;

        const overlayRect = overlay.getBoundingClientRect();
        const btnRect = z.btnZoom.getBoundingClientRect();
        const popWidth = z.popover.offsetWidth || 184;
        const margin = 8;

        let left = (btnRect.right - overlayRect.left) - popWidth;
        const maxLeft = Math.max(margin, overlayRect.width - popWidth - margin);
        left = Math.max(margin, Math.min(maxLeft, left));

        const top = (btnRect.bottom - overlayRect.top) + 8;

        z.popover.style.left = `${Math.round(left)}px`;
        z.popover.style.top = `${Math.round(top)}px`;
        z.popover.style.right = 'auto';
    }

    stepEditorZoom(delta) {
        this.applyEditorZoom(this._editorZoomPct + delta, true);
    }

    applyEditorZoom(pct, persist = true) {
        const parsed = parseInt(pct, 10);
        const val = Number.isFinite(parsed)
            ? Math.min(250, Math.max(60, Math.round(parsed / 10) * 10))
            : 100;
        this._editorZoomPct = val;

        if (persist) {
            try {
                localStorage.setItem('flux-editor-zoom-pct', String(val));
            } catch (_) {}
        }

        if (this.dom.richEditor) {
            this.dom.richEditor.style.setProperty('--editor-zoom-scale', String(val / 100));
        }

        const z = this._zoomDom;
        if (z.level) z.level.textContent = `${val}%`;
        if (z.btnOut) z.btnOut.disabled = val <= 60;
        if (z.btnIn) z.btnIn.disabled = val >= 250;
    }

    handleLanguageChange() {
        const pdfSplit = (window.flux && window.flux.pdfViewer && window.flux.pdfViewer.state)
            ? window.flux.pdfViewer.state.splitMode
            : null;
        this.updateEditorSplitIcon(this._lastEditorSplitMode, pdfSplit);
        this.updateSplitButtonTitle(this._lastEditorSplitMode);

        const tr = typeof window.t === 'function' ? window.t : null;

        if (this.isEditorOpen()) {
            if (this.dom.editorTitle) {
                this.dom.editorTitle.textContent = tr ? tr('editor.title') : 'Text Editor';
            }
            if (this.dom.richEditor && tr) {
                this.dom.richEditor.setAttribute('data-placeholder', tr('editor.placeholder'));
            }
            this.setCoverTopbarUI(this._lastCoverTopbar);
        }

        if (this.isOptionsOpen()) {
            if (this.dom.editorOptionsTitle) {
                this.dom.editorOptionsTitle.textContent = tr ? tr('editor.title') : 'Text Editor';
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

    isEditorOpen() {
        return !!(this.dom.editorOverlay && !this.dom.editorOverlay.classList.contains('hidden'));
    }

    // Backwards-friendly alias
    isMarkdownOpen() {
        return this.isEditorOpen();
    }

    isOptionsOpen() {
        return !!(this.dom.editorOptionsModal && !this.dom.editorOptionsModal.classList.contains('hidden'));
    }

    isHeadingsOpen() {
        return !!(this.dom.editorHeadingsPopover && !this.dom.editorHeadingsPopover.classList.contains('hidden'));
    }

    isMathPopoverOpen() {
        return !!(this.dom.editorMathPopover && !this.dom.editorMathPopover.classList.contains('hidden'));
    }

    isLinkPopoverOpen() {
        return !!(this.dom.editorLinkPopover && !this.dom.editorLinkPopover.classList.contains('hidden'));
    }

    setTextAlignmentUI(align) {
        if (this.dom.richEditor) {
            this.dom.richEditor.style.textAlign = align;
        }
        if (this.dom.mdAlignBtns) {
            this.dom.mdAlignBtns.forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-align') === align);
            });
        }
    }

    updateToolbarState(activeMap) {
        if (!this.dom.mdBtns) return;
        this.dom.mdBtns.forEach(btn => {
            if (btn.classList.contains('md-align-btn')) return;
            const key = btn.getAttribute('data-md');
            btn.classList.toggle('active', !!activeMap[key]);
        });
    }

    _syncBottomOverlayPadding() {
        if (!this.dom.editorOverlay) return;
        const hasTableBar = !!(this.dom.editorTableBar && !this.dom.editorTableBar.classList.contains('hidden'));
        const hasInlinePopover = this.isMathPopoverOpen() || this.isLinkPopoverOpen();
        this.dom.editorOverlay.classList.toggle('has-table-bar', hasTableBar && !hasInlinePopover);
        this.dom.editorOverlay.classList.toggle('has-inline-popover', hasInlinePopover);
    }

    updateTableBarState(visible, activeAlign = 'left') {
        if (!this.dom.editorTableBar) return;
        this.dom.editorTableBar.classList.toggle('hidden', !visible);
        if (visible) {
            this.dom.editorTableBar.querySelectorAll('[data-table-op^="align-"]').forEach(btn => {
                const op = btn.getAttribute('data-table-op');
                btn.classList.toggle('active', op === `align-${activeAlign}`);
            });
        }
        this._syncBottomOverlayPadding();
    }

    openMathPopover({ tex, displayMode, isNew }) {
        if (!this.dom.editorMathPopover) return;
        this.closeZoomPopover();
        this.closeHeadingsPopover();
        this.closeLinkPopover();
        if (this.dom.editorMathInput) {
            this.dom.editorMathInput.value = tex || '';
        }
        this.setMathModeUI(displayMode);
        this.updateMathPreview(tex || '', displayMode);
        if (this.dom.btnMathDelete) {
            this.dom.btnMathDelete.style.display = isNew ? 'none' : '';
        }
        this.dom.editorMathPopover.classList.remove('hidden');
        this._syncBottomOverlayPadding();
        requestAnimationFrame(() => {
            if (this.dom.editorMathInput) {
                this.dom.editorMathInput.focus();
                const len = this.dom.editorMathInput.value.length;
                this.dom.editorMathInput.setSelectionRange(len, len);
            }
        });
    }

    closeMathPopover() {
        if (this.dom.editorMathPopover) {
            this.dom.editorMathPopover.classList.add('hidden');
        }
        this._syncBottomOverlayPadding();
    }

    setMathModeUI(displayMode) {
        if (this.dom.btnMathModeInline) {
            this.dom.btnMathModeInline.classList.toggle('active', !displayMode);
        }
        if (this.dom.btnMathModeBlock) {
            this.dom.btnMathModeBlock.classList.toggle('active', !!displayMode);
        }
    }

    updateMathPreview(tex, displayMode) {
        if (!this.dom.editorMathPreview) return;
        if (window.FluxRichEditorCodec) {
            this.dom.editorMathPreview.innerHTML = window.FluxRichEditorCodec.renderKatex(tex, displayMode);
        } else {
            this.dom.editorMathPreview.textContent = tex || '';
        }
    }

    openLinkPopover({ text, url, isExisting }) {
        if (!this.dom.editorLinkPopover) return;
        this.closeZoomPopover();
        this.closeHeadingsPopover();
        this.closeMathPopover();
        if (this.dom.editorLinkText) {
            this.dom.editorLinkText.value = text || '';
        }
        if (this.dom.editorLinkUrl) {
            this.dom.editorLinkUrl.value = url || 'https://';
        }
        if (this.dom.btnLinkRemove) {
            this.dom.btnLinkRemove.style.display = isExisting ? '' : 'none';
        }
        if (this.dom.btnLinkOpen) {
            this.dom.btnLinkOpen.style.display = isExisting ? '' : 'none';
        }
        this.dom.editorLinkPopover.classList.remove('hidden');
        this._syncBottomOverlayPadding();
        requestAnimationFrame(() => {
            const target = (!text && this.dom.editorLinkText) ? this.dom.editorLinkText : this.dom.editorLinkUrl;
            if (target) {
                target.focus();
                target.select();
            }
        });
    }

    closeLinkPopover() {
        if (this.dom.editorLinkPopover) {
            this.dom.editorLinkPopover.classList.add('hidden');
        }
        this._syncBottomOverlayPadding();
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

            if (this.isEditorOpen()) {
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
        const isOpen = this.isEditorOpen();

        if (!isOpen || !window.visualViewport) {
            document.documentElement.style.setProperty('--kb-inset', '0px');
            document.documentElement.style.setProperty('--kb-top-offset', '0px');
            document.body.classList.remove('editor-keyboard-open');
            this._lastKbInset = 0;
            this._lastKbTopOffset = 0;
            this._lastKbOpen = false;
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

        const changed = (
            kbInset !== this._lastKbInset ||
            kbTopOffset !== this._lastKbTopOffset ||
            isKeyboardOpen !== this._lastKbOpen
        );
        this._lastKbInset = kbInset;
        this._lastKbTopOffset = kbTopOffset;
        this._lastKbOpen = isKeyboardOpen;

        document.documentElement.style.setProperty('--kb-inset', `${kbInset}px`);
        document.documentElement.style.setProperty('--kb-top-offset', `${kbTopOffset}px`);
        document.body.classList.toggle('editor-keyboard-open', isKeyboardOpen);

        if (changed) {
            this.scheduleScrollCaretIntoView();
        }
    }

    openOptionsModal(coverTopbar) {
        if (!this.dom.editorOptionsModal) return;
        this._lastCoverTopbar = !!coverTopbar;
        if (this.dom.editorOptionsModal.parentElement !== document.body) {
            document.body.appendChild(this.dom.editorOptionsModal);
        }
        if (this.dom.editorOptionsTitle) {
            this.dom.editorOptionsTitle.textContent = typeof window.t === 'function'
                ? window.t('editor.title')
                : 'Text Editor';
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
        this.closeZoomPopover();
        this.closeMathPopover();
        this.closeLinkPopover();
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
        document.body.classList.toggle('editor-cover-topbar', !!active && this.isEditorOpen());
        if (this.dom.btnCoverTopbarEditor) {
            this.dom.btnCoverTopbarEditor.classList.toggle('active', active);
        }
        if (this.dom.editorCoverTopbarStatus) {
            this.dom.editorCoverTopbarStatus.textContent = typeof window.t === 'function'
                ? window.t(active ? 'common.on' : 'common.off')
                : (active ? 'On' : 'Off');
        }
        this.updateEditorKeyboardViewport();
    }

    blurSplitFocus() {
        if (this.dom.editorOverlay) {
            this.dom.editorOverlay.classList.remove('split-focused');
        }
        const active = document.activeElement;
        if (active && (
            active === this.dom.richEditor ||
            (typeof active.closest === 'function' && active.closest('.editor-overlay'))
        )) {
            active.blur();
        }
    }

    focusOverlay(overlay) {
        if (this.dom.editorOverlay) {
            this.dom.editorOverlay.classList.toggle('split-focused', this.dom.editorOverlay === overlay);
        }
    }

    showEditor({ html, placeholder }) {
        if (!this.dom.editorOverlay || !this.dom.richEditor) return;
        this.dom.richEditor.innerHTML = html || '<p><br></p>';
        if (placeholder) {
            this.dom.richEditor.setAttribute('data-placeholder', placeholder);
        }
        if (this.dom.richEditorScroller) {
            this.dom.richEditorScroller.scrollTop = 0;
        }
        if (this.dom.editorTitle) {
            this.dom.editorTitle.textContent = typeof window.t === 'function'
                ? window.t('editor.title')
                : 'Text Editor';
        }
        this.closeZoomPopover();
        this.closeHeadingsPopover();
        this.closeMathPopover();
        this.closeLinkPopover();
        this.updateTableBarState(false);
        if (this.dom.editorOverlay.parentElement !== document.body) {
            document.body.appendChild(this.dom.editorOverlay);
        }
        this.dom.editorOverlay.classList.remove('hidden');
        document.body.classList.toggle('editor-cover-topbar', !!this._lastCoverTopbar);
        this.focusOverlay(this.dom.editorOverlay);
        this._lastScrollerHeight = this.dom.richEditorScroller ? this.dom.richEditorScroller.clientHeight : 0;
    }

    hideEditor() {
        if (this._caretScrollRaf) {
            cancelAnimationFrame(this._caretScrollRaf);
            this._caretScrollRaf = null;
        }
        this._lastKbInset = 0;
        this._lastKbTopOffset = 0;
        this._lastKbOpen = false;
        this._lastScrollerHeight = 0;
        this.closeOptionsModal();
        this.closeZoomPopover();
        this.closeHeadingsPopover();
        this.closeMathPopover();
        this.closeLinkPopover();
        this.updateTableBarState(false);
        document.body.classList.remove('editor-cover-topbar');
        if (this.dom.editorOverlay) {
            this.dom.editorOverlay.classList.remove('split-focused');
            this.dom.editorOverlay.classList.add('hidden');
        }
    }
}

window.FluxEditorUI = FluxEditorUI;
