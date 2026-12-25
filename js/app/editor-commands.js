/**
 * @object FluxAppEditor
 * @description Mixin managing the Markdown/plain-text editor overlay, syntax highlight backdrop,
 * split-screen mode, live canvas text preview, headings index, and formatting commands for FluxApp.
 */
window.FluxAppEditor = {
    routeToEditor(el) {
        if (!el || el.type !== 'text') return;
        this.openMarkdownEditor();
    },

    isMarkdownEditorOpen() {
        return this.editorUI.isMarkdownOpen();
    },

    isEditorOptionsOpen() {
        return this.editorUI.isOptionsOpen();
    },

    setTextAlignmentInEditor(align, skipPreviewRefresh = false) {
        this.state.editingTextAlignment = align;
        this.editorUI.setTextAlignmentUI(align);
        if (!skipPreviewRefresh && this.state.editingElementId) {
            this.scheduleLiveTextPreview(true);
        }
    },

    highlightMarkdown(text, allowBlock = true) {
        return FluxMarkdownParser.highlightMarkdown(text, allowBlock);
    },

    scheduleSafariTextareaReflow() {
        this.editorUI.scheduleSafariTextareaReflow(() => this.state.markdownEditorEnabled && this.state.syntaxHighlightEnabled);
    },

    updateMarkdownHighlight() {
        const isActive = !!(this.state.markdownEditorEnabled && this.state.syntaxHighlightEnabled);
        const val = this.dom.mdInput ? this.dom.mdInput.value : '';
        const highlighted = (isActive && val) ? this.highlightMarkdown(val, true) : '';
        this.editorUI.updateMarkdownHighlight(highlighted, isActive);
    },

    syncMarkdownBackdropScroll() {
        this.editorUI.syncMarkdownBackdropScroll();
    },

    isEditorSplit() {
        return this.state.editorSplitMode !== null;
    },

    isWhiteboardVisibleWithEditor() {
        if (!this.state.boardActive || !this.whiteboard) return false;
        if (!this.dom.editorOverlay || this.dom.editorOverlay.classList.contains('hidden')) return false;
        if (!this.isEditorSplit()) return false;
        const isPdfOpen = this.pdfViewer && this.pdfViewer.dom && this.pdfViewer.dom.overlay &&
            !this.pdfViewer.dom.overlay.classList.contains('hidden');
        return !isPdfOpen;
    },

    syncLiveTextPreview(immediate = true) {
        if (!this.isWhiteboardVisibleWithEditor()) return;
        const elId = this.state.editingElementId;
        if (!elId || !this.dom.mdInput) return;
        const el = this.whiteboard.elements.find(e => e.id === elId);
        if (!el || el.type !== 'text') return;

        if (this.whiteboard.liveEditingElement !== el) {
            this.whiteboard.liveEditingElement = el;
            this.whiteboard.invalidateStaticLayer();
        }

        const nextContent = this.dom.mdInput.value;
        const nextAlign = this.state.editingTextAlignment || 'left';
        const changed = (el._liveContent !== nextContent) || (el._liveTextAlign !== nextAlign) || !!el._liveDirty;
        el._liveContent = nextContent;
        el._liveTextAlign = nextAlign;

        if (immediate) {
            if (this._livePreviewTimer) {
                clearTimeout(this._livePreviewTimer);
                this._livePreviewTimer = null;
            }
            if (changed) {
                this.whiteboard.refreshLiveTextElement(el);
            } else {
                this.whiteboard.requestRender();
            }
        }
    },

    scheduleLiveTextPreview(immediate = false) {
        if (!this.isWhiteboardVisibleWithEditor()) return;
        const elId = this.state.editingElementId;
        if (!elId || !this.dom.mdInput) return;
        const el = this.whiteboard.elements.find(e => e.id === elId);
        if (!el || el.type !== 'text') return;

        el._liveContent = this.dom.mdInput.value;
        el._liveTextAlign = this.state.editingTextAlignment || 'left';

        const isLowDetail = this.whiteboard.view.scale < this.whiteboard.config.lodThreshold;
        if (isLowDetail || !this.whiteboard.isElementInView(el)) {
            if (this._livePreviewTimer) {
                clearTimeout(this._livePreviewTimer);
                this._livePreviewTimer = null;
            }
            el._liveDirty = true;
            return;
        }

        if (immediate) {
            if (this._livePreviewTimer) {
                clearTimeout(this._livePreviewTimer);
                this._livePreviewTimer = null;
            }
            this.whiteboard.refreshLiveTextElement(el);
            return;
        }

        if (this._livePreviewTimer) {
            clearTimeout(this._livePreviewTimer);
        }

        const hasMath = this.state.markdownEditorEnabled && this.whiteboard.contentHasMath(el._liveContent);
        const delay = hasMath ? 180 : 40;
        this._livePreviewTimer = setTimeout(() => {
            this._livePreviewTimer = null;
            if (this.isWhiteboardVisibleWithEditor() && this.state.editingElementId === el.id) {
                this.whiteboard.refreshLiveTextElement(el);
            }
        }, delay);
    },

    getOppositeSplitMode(mode) {
        if (mode === 'left') return 'right';
        if (mode === 'right') return 'left';
        if (mode === 'top') return 'bottom';
        if (mode === 'bottom') return 'top';
        return null;
    },

    toggleEditorSplit() {
        if (this.pdfViewer && this.pdfViewer.isSplit()) {
            if (!this.isEditorSplit()) {
                this.setEditorSplitMode(this.getOppositeSplitMode(this.pdfViewer.state.splitMode));
            } else {
                this.pdfViewer.toggleSplit();
                this.updateEditorSplitIcon();
            }
            return;
        }
        const isLandscape = window.innerWidth >= window.innerHeight;
        if (!this.state.editorSplitMode) {
            this.setEditorSplitMode(isLandscape ? 'left' : 'top');
        } else if (this.state.editorSplitMode === 'left') {
            this.setEditorSplitMode('right');
        } else if (this.state.editorSplitMode === 'right') {
            this.setEditorSplitMode('left');
        } else if (this.state.editorSplitMode === 'top') {
            this.setEditorSplitMode('bottom');
        } else if (this.state.editorSplitMode === 'bottom') {
            this.setEditorSplitMode('top');
        } else {
            this.setEditorSplitMode(null);
        }
    },

    updateEditorSplitIcon() {
        const pdfSplit = (this.pdfViewer && this.pdfViewer.isSplit()) ? this.pdfViewer.state.splitMode : null;
        this.editorUI.updateEditorSplitIcon(this.state.editorSplitMode, pdfSplit);
    },

    setEditorSplitMode(mode, skipBackdropSync = false) {
        this.state.editorSplitMode = mode;
        const isPdfOpen = !!(this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden'));

        this.editorUI.applySplitModeUI(mode, {
            boardActive: this.state.boardActive,
            isPdfOpen
        });

        if (mode && this.state.boardActive && !isPdfOpen) {
            this.updateEditBar();
        }

        this.updateEditorSplitIcon();
        if (mode) {
            this.syncLiveTextPreview(true);
        } else if (this._livePreviewTimer) {
            clearTimeout(this._livePreviewTimer);
            this._livePreviewTimer = null;
        }

        if (!skipBackdropSync) {
            requestAnimationFrame(() => {
                this.syncMarkdownBackdropScroll();
                if (this.whiteboard) this.whiteboard.render();
            });
            setTimeout(() => {
                this.syncMarkdownBackdropScroll();
                if (this.whiteboard) this.whiteboard.render();
            }, 320);
        }
        this.scheduleRuntimeSnapshot(1000);
    },

    scheduleEditorKeyboardSync() {
        this.editorUI.scheduleEditorKeyboardSync();
    },

    updateEditorKeyboardViewport() {
        this.editorUI.updateEditorKeyboardViewport();
    },

    openEditorOptionsModal() {
        this.editorUI.openOptionsModal(this.state.markdownEditorEnabled, this.state.editorCoverTopbar);
    },

    closeEditorOptionsModal() {
        this.editorUI.closeOptionsModal();
    },

    isEditorHeadingsOpen() {
        return this.editorUI.isHeadingsOpen();
    },

    toggleEditorHeadingsPopover() {
        if (!this.state.markdownEditorEnabled) return;
        if (this.isEditorHeadingsOpen()) {
            this.closeEditorHeadingsPopover();
        } else {
            this.openEditorHeadingsPopover();
        }
    },

    openEditorHeadingsPopover() {
        if (!this.state.markdownEditorEnabled) return;
        this.renderEditorHeadingsList();
        this.editorUI.openHeadingsPopover();
    },

    closeEditorHeadingsPopover() {
        this.editorUI.closeHeadingsPopover();
    },

    parseMarkdownHeadings(text) {
        return FluxMarkdownParser.parseMarkdownHeadings(text);
    },

    renderEditorHeadingsList() {
        if (!this.dom.mdInput) return;
        const text = this.dom.mdInput.value || '';
        const headings = this.parseMarkdownHeadings(text);
        const caret = this.dom.mdInput.selectionStart || 0;

        let activeIndex = -1;
        for (let i = 0; i < headings.length; i++) {
            if (headings[i].lineStart <= caret) {
                activeIndex = i;
            } else {
                break;
            }
        }

        this.editorUI.renderHeadingsList(headings, activeIndex, (h) => this.jumpToEditorHeading(h));
    },

    measureTextareaOffsetTop(textarea, charIndex) {
        if (!textarea || !textarea.parentElement) return 0;
        const cs = window.getComputedStyle(textarea);
        const mirror = document.createElement('div');
        mirror.setAttribute('aria-hidden', 'true');

        const props = [
            'boxSizing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
            'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
            'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight',
            'letterSpacing', 'wordSpacing', 'fontVariantLigatures', 'fontKerning',
            'tabSize', 'MozTabSize', 'textAlign', 'whiteSpace', 'wordBreak',
            'overflowWrap', 'wordWrap'
        ];
        props.forEach(p => {
            if (cs[p] !== undefined) mirror.style[p] = cs[p];
        });

        mirror.style.position = 'absolute';
        mirror.style.top = '0';
        mirror.style.left = '-99999px';
        mirror.style.width = `${textarea.clientWidth}px`;
        mirror.style.height = 'auto';
        mirror.style.overflow = 'hidden';
        mirror.style.visibility = 'hidden';
        mirror.style.pointerEvents = 'none';

        const text = textarea.value || '';
        const clampedIdx = Math.max(0, Math.min(text.length, charIndex));
        mirror.appendChild(document.createTextNode(text.slice(0, clampedIdx)));

        const marker = document.createElement('span');
        marker.textContent = '\u200b';
        mirror.appendChild(marker);

        mirror.appendChild(document.createTextNode(text.slice(clampedIdx) || '\u200b'));
        textarea.parentElement.appendChild(mirror);

        let topOffset = 0;
        try {
            const padTop = parseFloat(cs.paddingTop) || 0;
            topOffset = Math.max(0, marker.offsetTop - padTop);
        } finally {
            mirror.remove();
        }
        return topOffset;
    },

    jumpToEditorHeading(heading) {
        const ta = this.dom.mdInput;
        if (!ta || !heading) return;

        const targetPos = Math.max(0, Math.min(ta.value.length, heading.textStart));
        this.closeEditorHeadingsPopover();

        try {
            ta.focus({ preventScroll: true });
        } catch (_) {
            ta.focus();
        }
        ta.setSelectionRange(targetPos, targetPos);

        const applyScroll = () => {
            const rawTop = this.measureTextareaOffsetTop(ta, targetPos);
            const maxScroll = Math.max(0, ta.scrollHeight - ta.clientHeight);
            ta.scrollTop = Math.max(0, Math.min(maxScroll, rawTop));
            this.syncMarkdownBackdropScroll();
        };

        applyScroll();
        this.updateMarkdownToolbarState();
        this.scheduleEditorKeyboardSync();

        requestAnimationFrame(applyScroll);
        setTimeout(applyScroll, 140);
        this.scheduleRuntimeSnapshot(1000);
    },

    toggleEditorCoverTopbar() {
        this.setEditorCoverTopbar(!this.state.editorCoverTopbar, true);
    },

    setEditorCoverTopbar(enabled, persist = true) {
        const active = !!enabled;
        this.state.editorCoverTopbar = active;
        if (persist) {
            localStorage.setItem('flux-editor-cover-topbar', active ? 'true' : 'false');
        }
        this.editorUI.setCoverTopbarUI(active);
        this.scheduleRuntimeSnapshot(1000);
    },

    blurEditorSplitFocus() {
        this.editorUI.blurSplitFocus();
    },

    focusEditorOverlay(overlay) {
        if (this.pdfViewer && this.pdfViewer.blurSplitFocus) {
            this.pdfViewer.blurSplitFocus();
        }
        this.editorUI.focusOverlay(overlay);
    },

    openMarkdownEditor() {
        const el = this.whiteboard.interaction.selectedElements[0];
        if (!el || el.type !== 'text') return;

        // If switching directly to another text block while open, save the previous one first
        if (this.state.editingElementId && this.state.editingElementId !== el.id && this.isMarkdownEditorOpen()) {
            this.saveAndCloseMarkdownEditor();
        }

        this.state.editingElementId = el.id;
        const currentAlign = el.textAlign || 'left';
        this.setTextAlignmentInEditor(currentAlign);

        const isMdEnabled = !!this.state.markdownEditorEnabled;
        const defaultMdPlaceholder = (this.whiteboard && this.whiteboard.constructor.DEFAULT_TEXT_PLACEHOLDER)
            || "# New Text\nType **Markdown** or $LaTeX$ here...";
        const defaultPlainPlaceholder = (this.whiteboard && this.whiteboard.constructor.DEFAULT_PLAIN_PLACEHOLDER)
            || "New Text\nType here...";
        const placeholderText = t(isMdEnabled ? 'editor.mdPlaceholder' : 'editor.plainPlaceholder');
        const isPlaceholder = !el.content || !el.content.trim() ||
            el.content === defaultMdPlaceholder || el.content === defaultPlainPlaceholder ||
            el.content === t('editor.mdPlaceholder') || el.content === t('editor.plainPlaceholder');

        const isPdfSplitOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden') && this.pdfViewer.isSplit();
        if (isPdfSplitOpen) {
            const oppositeMode = this.getOppositeSplitMode(this.pdfViewer.state.splitMode);
            this.setEditorSplitMode(oppositeMode, true);
        } else if (!this.isEditorSplit() && this.state.lastEditorSplitMode) {
            let targetSplitMode = this.state.lastEditorSplitMode;
            const isLandscape = window.innerWidth >= window.innerHeight;
            if (isLandscape && (targetSplitMode === 'top' || targetSplitMode === 'bottom')) {
                targetSplitMode = targetSplitMode === 'top' ? 'left' : 'right';
            } else if (!isLandscape && (targetSplitMode === 'left' || targetSplitMode === 'right')) {
                targetSplitMode = targetSplitMode === 'left' ? 'top' : 'bottom';
            }
            this.setEditorSplitMode(targetSplitMode, true);
        }

        this.setEditorCoverTopbar(this.state.editorCoverTopbar, false);
        this.editorUI.showMarkdownEditor({
            value: isPlaceholder ? '' : el.content,
            placeholder: placeholderText,
            isMdEnabled
        });
        this.focusEditorOverlay(this.dom.editorOverlay);
        this.updateEditorSplitIcon();
        if (this.isEditorSplit() && !isPdfSplitOpen) {
            if (this.state.boardActive) this.dom.toolbar.classList.remove('hidden');
            this.updateEditBar();
        } else {
            this.dom.editBar.classList.add('hidden');
            this.dom.toolbar.classList.add('hidden');
        }
        this.updateMarkdownHighlight();
        this.updateMarkdownToolbarState();
        if (this.whiteboard) {
            this.whiteboard.setLiveEditingElement(el);
        }
        this.syncLiveTextPreview(true);

        setTimeout(() => {
            this.dom.mdInput.focus();
            this.scheduleEditorKeyboardSync();
            this.syncMarkdownBackdropScroll();
            this.updateMarkdownToolbarState();
        }, 100);
        this.scheduleRuntimeSnapshot(1000);
    },

    saveAndCloseMarkdownEditor() {
        if (this._livePreviewTimer) {
            clearTimeout(this._livePreviewTimer);
            this._livePreviewTimer = null;
        }
        const text = this.dom.mdInput.value;
        const elId = this.state.editingElementId;
        const align = this.state.editingTextAlignment || 'left';
        if (elId && this.whiteboard) {
            this.whiteboard.setLiveEditingElement(null);
            const el = this.whiteboard.elements.find(e => e.id === elId);
            if (el) {
                const before = this.whiteboard.cloneCleanElement(el);
                delete el._liveContent;
                delete el._liveTextAlign;
                delete el._liveDirty;
                el.content = text;
                el.textAlign = align;
                if (this.whiteboard.releaseRenderedImage) this.whiteboard.releaseRenderedImage(el);
                else el.renderedImage = null;
                const after = this.whiteboard.cloneCleanElement(el);
                if (before.content !== after.content || before.textAlign !== after.textAlign) {
                    this.whiteboard.recordModify([before], [after]);
                }
                if (this.whiteboard.invalidateStaticLayer) this.whiteboard.invalidateStaticLayer();
                this.whiteboard.render();
            }
        }
        this.state.lastEditorSplitMode = this.state.editorSplitMode || null;
        this.state.editingElementId = null;
        this.editorUI.hideMarkdownEditor();
        this.setEditorSplitMode(null, true);
        this.updateEditorKeyboardViewport();
        const isPdfFullOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden') && !this.pdfViewer.isSplit();
        if (!isPdfFullOpen && this.state.boardActive) {
            this.dom.toolbar.classList.remove('hidden');
        }
        this.updateEditBar();
        this.scheduleAutoSave();
    },

    countLeadingSameChar(str, ch, beforeIdx) {
        let count = 0;
        let idx = beforeIdx - 1;
        while (idx >= 0 && str[idx] === ch) {
            count++;
            idx--;
        }
        return count;
    },

    countTrailingSameChar(str, ch, afterIdx) {
        let count = 0;
        let idx = afterIdx;
        while (idx < str.length && str[idx] === ch) {
            count++;
            idx++;
        }
        return count;
    },

    findUnclosedInlineOpenPos(beforeLine, prefix, suffix) {
        if (!beforeLine) return -1;
        if (prefix !== suffix) {
            const lastOpen = beforeLine.lastIndexOf(prefix);
            const lastClose = beforeLine.lastIndexOf(suffix);
            return lastOpen > lastClose ? lastOpen : -1;
        }

        const isSingleStarOrDollar = (prefix === '*' || prefix === '$');
        const ch = prefix[0];
        let openIdx = -1;
        let i = 0;

        while (i < beforeLine.length) {
            if (beforeLine[i] === '\\') {
                i += 2;
                continue;
            }
            if (isSingleStarOrDollar) {
                if (beforeLine[i] === ch) {
                    let run = 0;
                    while (beforeLine[i + run] === ch) run++;
                    if (run % 2 === 1) {
                        openIdx = openIdx === -1 ? (i + run - 1) : -1;
                    }
                    i += run;
                    continue;
                }
                i++;
            } else if (beforeLine.startsWith(prefix, i)) {
                openIdx = openIdx === -1 ? i : -1;
                i += prefix.length;
            } else {
                i++;
            }
        }
        return openIdx;
    },

    isInlineStyleActive(text, start, end, styleKey) {
        const selected = text.slice(start, end);
        const lineStart = start > 0 ? text.lastIndexOf('\n', start - 1) + 1 : 0;
        const lineEndRaw = text.indexOf('\n', end);
        const lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw;

        if (styleKey === 'bold' || styleKey === 'italic') {
            const ch = '*';
            if (start !== end) {
                let innerLead = 0;
                while (innerLead < selected.length && selected[innerLead] === ch) innerLead++;
                let innerTrail = 0;
                while (innerTrail < selected.length && selected[selected.length - 1 - innerTrail] === ch) innerTrail++;
                if (styleKey === 'bold' && innerLead >= 2 && innerTrail >= 2 && selected.length >= 4) return true;
                if (styleKey === 'italic' && innerLead % 2 === 1 && innerTrail % 2 === 1 && selected.length >= 2) return true;
            }
            const outLeft = this.countLeadingSameChar(text, ch, start);
            const outRight = this.countTrailingSameChar(text, ch, end);
            if (styleKey === 'bold' && outLeft >= 2 && outRight >= 2) return true;
            if (styleKey === 'italic' && outLeft % 2 === 1 && outRight % 2 === 1) return true;
            return false;
        }

        if (styleKey === 'math-inline' || styleKey === 'math-block') {
            const ch = '$';
            if (start !== end) {
                let innerLead = 0;
                while (innerLead < selected.length && selected[innerLead] === ch) innerLead++;
                let innerTrail = 0;
                while (innerTrail < selected.length && selected[selected.length - 1 - innerTrail] === ch) innerTrail++;
                if (styleKey === 'math-block' && innerLead >= 2 && innerTrail >= 2 && selected.length >= 4) return true;
                if (styleKey === 'math-inline' && innerLead % 2 === 1 && innerTrail % 2 === 1 && selected.length >= 2) return true;
            }
            const outLeft = this.countLeadingSameChar(text, ch, start);
            const outRight = this.countTrailingSameChar(text, ch, end);
            if (styleKey === 'math-block' && outLeft >= 2 && outRight >= 2) return true;
            if (styleKey === 'math-inline' && outLeft % 2 === 1 && outRight % 2 === 1) return true;
            return false;
        }

        const pairMap = {
            underline: ['<u>', '</u>'],
            strike: ['~~', '~~'],
            'inline-code': ['`', '`']
        };
        const pair = pairMap[styleKey];
        if (!pair) return false;
        const [prefix, suffix] = pair;

        if (start !== end && selected.startsWith(prefix) && selected.endsWith(suffix) && selected.length >= prefix.length + suffix.length) {
            return true;
        }
        if (start >= prefix.length && end + suffix.length <= text.length) {
            if (text.slice(start - prefix.length, start) === prefix && text.slice(end, end + suffix.length) === suffix) {
                return true;
            }
        }
        if (start === end) {
            const beforeOnLine = text.slice(lineStart, start);
            const afterOnLine = text.slice(start, lineEnd);
            const openIdx = this.findUnclosedInlineOpenPos(beforeOnLine, prefix, suffix);
            const closeIdx = afterOnLine.indexOf(suffix);
            if (openIdx !== -1 && closeIdx !== -1) {
                return true;
            }
        }
        return false;
    },

    toggleInlineFormatting(input, prefix, suffix, styleKey) {
        const text = input.value;
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const selected = text.slice(start, end);
        const isStarOrDollar = (prefix === '*' || prefix === '**' || prefix === '$' || prefix === '$$');
        const markerChar = isStarOrDollar ? prefix[0] : null;
        const markerLen = prefix.length;

        // 1. Collapsed cursor (no selection): start a formatted block, toggle off empty pair, or exit current block
        if (start === end) {
            // 1a. Right inside an empty pair (e.g. **|**, <u>|</u>, $|$) -> remove pair
            if (start >= prefix.length && start + suffix.length <= text.length &&
                text.slice(start - prefix.length, start) === prefix &&
                text.slice(start, start + suffix.length) === suffix) {
                let allowUnwrapEmpty = true;
                if (isStarOrDollar) {
                    const leftCount = this.countLeadingSameChar(text, markerChar, start);
                    const rightCount = this.countTrailingSameChar(text, markerChar, start);
                    if (markerLen === 1) allowUnwrapEmpty = (leftCount % 2 === 1 && rightCount % 2 === 1);
                    else allowUnwrapEmpty = (leftCount >= 2 && rightCount >= 2);
                }
                if (allowUnwrapEmpty) {
                    input.setRangeText('', start - prefix.length, start + suffix.length, 'end');
                    input.setSelectionRange(start - prefix.length, start - prefix.length);
                    return;
                }
            }

            // 1b. Cursor is inside an open inline block on the same line -> jump past closing suffix
            const lineStart = start > 0 ? text.lastIndexOf('\n', start - 1) + 1 : 0;
            const lineEndRaw = text.indexOf('\n', start);
            const lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw;
            const beforeLine = text.slice(lineStart, start);
            const afterLine = text.slice(start, lineEnd);

            const openPos = this.findUnclosedInlineOpenPos(beforeLine, prefix, suffix);
            const closePos = afterLine.indexOf(suffix);
            if (openPos !== -1 && closePos !== -1) {
                let isInside = true;
                if (isStarOrDollar && markerLen === 1) {
                    const rightCount = this.countTrailingSameChar(text, markerChar, start + closePos);
                    if (closePos === 0 && rightCount >= 2 && (rightCount % 2 === 0)) {
                        isInside = false;
                    }
                }
                if (isInside) {
                    const exitPos = start + closePos + suffix.length;
                    input.setSelectionRange(exitPos, exitPos);
                    return;
                }
            }

            // 1c. Start a new formatted block with cursor centered inside
            const spacer = (styleKey === 'math-block') ? '  ' : '';
            const insertion = prefix + spacer + suffix;
            input.setRangeText(insertion, start, end, 'end');
            const caretPos = start + prefix.length + (spacer ? 1 : 0);
            input.setSelectionRange(caretPos, caretPos);
            return;
        }

        // 2. Non-empty selection: check if selected text itself is wrapped
        if (selected.startsWith(prefix) && selected.endsWith(suffix) && selected.length >= prefix.length + suffix.length) {
            let canUnwrapInner = true;
            if (isStarOrDollar) {
                let innerLead = 0;
                while (innerLead < selected.length && selected[innerLead] === markerChar) innerLead++;
                let innerTrail = 0;
                while (innerTrail < selected.length && selected[selected.length - 1 - innerTrail] === markerChar) innerTrail++;
                canUnwrapInner = markerLen === 1
                    ? (innerLead % 2 === 1 && innerTrail % 2 === 1)
                    : (innerLead >= 2 && innerTrail >= 2);
            }
            if (canUnwrapInner) {
                const unwrapped = selected.slice(prefix.length, selected.length - suffix.length);
                input.setRangeText(unwrapped, start, end, 'select');
                input.setSelectionRange(start, start + unwrapped.length);
                return;
            }
        }

        // 3. Check if selection is immediately surrounded by prefix/suffix outside [start, end]
        if (start >= prefix.length && end + suffix.length <= text.length &&
            text.slice(start - prefix.length, start) === prefix &&
            text.slice(end, end + suffix.length) === suffix) {
            let canUnwrapOuter = true;
            if (isStarOrDollar) {
                const outLeft = this.countLeadingSameChar(text, markerChar, start);
                const outRight = this.countTrailingSameChar(text, markerChar, end);
                canUnwrapOuter = markerLen === 1
                    ? (outLeft % 2 === 1 && outRight % 2 === 1)
                    : (outLeft >= 2 && outRight >= 2);
            }
            if (canUnwrapOuter) {
                input.setRangeText(selected, start - prefix.length, end + suffix.length, 'select');
                input.setSelectionRange(start - prefix.length, start - prefix.length + selected.length);
                return;
            }
        }

        // 4. Multi-line inline formatting (wrap/unwrap each non-empty line cleanly while preserving list/quote/heading prefixes)
        if (selected.includes('\n') && styleKey !== 'math-block') {
            const lines = selected.split('\n');
            const contentLines = lines.filter(l => l.trim().length > 0);
            const prefixRegex = /^([ \t]*(?:#{1,6}[ \t]+|[-*+][ \t]+\[[ xX]\][ \t]+|[-*+][ \t]+|\d+\.[ \t]+|>[ \t]+)?)(.*)$/;
            const allWrapped = contentLines.length > 0 && contentLines.every(l => {
                const m = l.match(prefixRegex);
                const body = (m ? m[2] : l).trim();
                return body.startsWith(prefix) && body.endsWith(suffix) && body.length >= prefix.length + suffix.length;
            });

            const transformed = lines.map(l => {
                if (!l.trim()) return l;
                const m = l.match(prefixRegex);
                const lead = m ? m[1] : '';
                const body = m ? m[2] : l;
                if (allWrapped) {
                    const trimmed = body.trim();
                    if (trimmed.startsWith(prefix) && trimmed.endsWith(suffix)) {
                        return lead + trimmed.slice(prefix.length, trimmed.length - suffix.length);
                    }
                    return l;
                }
                return lead + prefix + body + suffix;
            }).join('\n');

            input.setRangeText(transformed, start, end, 'select');
            input.setSelectionRange(start, start + transformed.length);
            return;
        }

        // 5. Block math on multi-line selection
        if (styleKey === 'math-block' && selected.includes('\n')) {
            const trimmed = selected.trim();
            if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) {
                const inner = trimmed.slice(2, -2).replace(/^\n|\n$/g, '');
                input.setRangeText(inner, start, end, 'select');
                input.setSelectionRange(start, start + inner.length);
                return;
            }
            const wrapped = `$$\n${selected}\n$$`;
            input.setRangeText(wrapped, start, end, 'select');
            input.setSelectionRange(start + 3, start + 3 + selected.length);
            return;
        }

        // 6. Standard single-line wrap, keeping inner text selected so formatting can be stacked or toggled
        const wrapped = prefix + selected + suffix;
        input.setRangeText(wrapped, start, end, 'select');
        input.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    },

    getSelectedLineRange(text, selStart, selEnd) {
        const lineStart = selStart > 0 ? text.lastIndexOf('\n', selStart - 1) + 1 : 0;
        const effectiveEnd = (selEnd > selStart && text[selEnd - 1] === '\n') ? selEnd - 1 : selEnd;
        const nextNl = text.indexOf('\n', effectiveEnd);
        const lineEnd = nextNl === -1 ? text.length : nextNl;
        return { lineStart, lineEnd, block: text.slice(lineStart, lineEnd) };
    },

    toggleLineHeading(input, level) {
        const text = input.value;
        const selStart = input.selectionStart;
        const selEnd = input.selectionEnd;
        const { lineStart, lineEnd, block } = this.getSelectedLineRange(text, selStart, selEnd);
        const lines = block.split('\n');
        const targetPrefix = '#'.repeat(level) + ' ';
        const headingRx = /^([ \t]{0,3})(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/;

        const targetLines = lines.length === 1 ? lines : lines.filter(l => l.trim().length > 0);
        const allSameLevel = targetLines.length > 0 && targetLines.every(l => {
            const m = l.match(headingRx);
            return m && m[2].length === level;
        });

        let firstLineDelta = 0;
        const newLines = lines.map((line, idx) => {
            if (lines.length > 1 && line.trim().length === 0) return line;
            const m = line.match(headingRx);
            let nextLine;
            if (allSameLevel) {
                nextLine = m ? (m[1] + (m[3] || '')) : line;
            } else if (m) {
                nextLine = m[1] + targetPrefix + (m[3] || '');
            } else {
                const indentMatch = line.match(/^([ \t]*)(.*)$/);
                nextLine = (indentMatch ? indentMatch[1] : '') + targetPrefix + (indentMatch ? indentMatch[2] : line);
            }
            if (idx === 0) firstLineDelta = nextLine.length - line.length;
            return nextLine;
        });

        const newBlock = newLines.join('\n');
        input.setRangeText(newBlock, lineStart, lineEnd, 'select');
        if (selStart === selEnd) {
            const nextCaret = Math.max(lineStart, selStart + firstLineDelta);
            input.setSelectionRange(nextCaret, nextCaret);
        } else {
            input.setSelectionRange(lineStart, lineStart + newBlock.length);
        }
    },

    toggleLineBlockPrefix(input, mode) {
        const text = input.value;
        const selStart = input.selectionStart;
        const selEnd = input.selectionEnd;
        const { lineStart, lineEnd, block } = this.getSelectedLineRange(text, selStart, selEnd);
        const lines = block.split('\n');

        const taskRx = /^([ \t]*)[-*+][ \t]+\[[ xX]\][ \t]?(.*)$/;
        const bulletRx = /^([ \t]*)[-*+][ \t]+(.*)$/;
        const orderedRx = /^([ \t]*)\d+\.[ \t]+(.*)$/;
        const quoteRx = /^([ \t]*)>[ \t]?(.*)$/;

        const targetLines = lines.length === 1 ? lines : lines.filter(l => l.trim().length > 0);
        const allMatch = targetLines.length > 0 && targetLines.every(l => {
            if (mode === 'task') return taskRx.test(l);
            if (mode === 'list') return bulletRx.test(l) && !taskRx.test(l);
            if (mode === 'ordered-list') return orderedRx.test(l);
            if (mode === 'quote') return quoteRx.test(l);
            return false;
        });

        let firstLineDelta = 0;
        let orderCounter = 1;
        const newLines = lines.map((line, idx) => {
            if (lines.length > 1 && line.trim().length === 0) return line;
            let nextLine = line;

            if (mode === 'quote') {
                const qm = line.match(quoteRx);
                if (allMatch) {
                    nextLine = qm ? (qm[1] + qm[2]) : line;
                } else if (!qm) {
                    const im = line.match(/^([ \t]*)(.*)$/);
                    nextLine = (im ? im[1] : '') + '> ' + (im ? im[2] : line);
                }
            } else {
                const tm = line.match(taskRx);
                const bm = !tm ? line.match(bulletRx) : null;
                const om = (!tm && !bm) ? line.match(orderedRx) : null;
                const matched = tm || bm || om;
                const indent = matched ? matched[1] : (line.match(/^([ \t]*)/)[1] || '');
                const content = matched ? matched[2] : line.slice(indent.length);

                if (allMatch) {
                    nextLine = indent + content;
                } else if (mode === 'list') {
                    nextLine = `${indent}- ${content}`;
                } else if (mode === 'ordered-list') {
                    nextLine = `${indent}${orderCounter++}. ${content}`;
                } else if (mode === 'task') {
                    nextLine = `${indent}- [ ] ${content}`;
                }
            }

            if (idx === 0) firstLineDelta = nextLine.length - line.length;
            return nextLine;
        });

        const newBlock = newLines.join('\n');
        input.setRangeText(newBlock, lineStart, lineEnd, 'select');
        if (selStart === selEnd) {
            const nextCaret = Math.max(lineStart, selStart + firstLineDelta);
            input.setSelectionRange(nextCaret, nextCaret);
        } else {
            input.setSelectionRange(lineStart, lineStart + newBlock.length);
        }
    },

    applyLineIndent(input, direction) {
        const text = input.value;
        const selStart = input.selectionStart;
        const selEnd = input.selectionEnd;
        const { lineStart, lineEnd, block } = this.getSelectedLineRange(text, selStart, selEnd);
        const lines = block.split('\n');

        let firstLineDelta = 0;
        const newLines = lines.map((line, idx) => {
            let nextLine = line;
            if (direction > 0) {
                nextLine = '    ' + line;
            } else {
                if (line.startsWith('\t')) nextLine = line.slice(1);
                else {
                    const m = line.match(/^ {1,4}/);
                    if (m) nextLine = line.slice(m[0].length);
                }
            }
            if (idx === 0) firstLineDelta = nextLine.length - line.length;
            return nextLine;
        });

        const newBlock = newLines.join('\n');
        input.setRangeText(newBlock, lineStart, lineEnd, 'select');
        if (selStart === selEnd) {
            const nextCaret = Math.max(lineStart, selStart + firstLineDelta);
            input.setSelectionRange(nextCaret, nextCaret);
        } else {
            input.setSelectionRange(lineStart, lineStart + newBlock.length);
        }
    },

    toggleCodeBlock(input) {
        const text = input.value;
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const selected = text.slice(start, end);

        if (start !== end) {
            const trimmed = selected.trim();
            if (trimmed.startsWith('```') && trimmed.endsWith('```') && trimmed.length >= 6) {
                const inner = trimmed.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '');
                input.setRangeText(inner, start, end, 'select');
                input.setSelectionRange(start, start + inner.length);
                return;
            }
            const needLeadNl = start > 0 && text[start - 1] !== '\n' ? '\n' : '';
            const needTrailNl = end < text.length && text[end] !== '\n' ? '\n' : '';
            const prefix = `${needLeadNl}\`\`\`\n`;
            const suffix = `\n\`\`\`${needTrailNl}`;
            const replacement = prefix + selected + suffix;
            input.setRangeText(replacement, start, end, 'select');
            input.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
            return;
        }

        const lineStart = start > 0 ? text.lastIndexOf('\n', start - 1) + 1 : 0;
        const isAtLineStart = start === lineStart || text.slice(lineStart, start).trim() === '';
        const prefix = isAtLineStart ? '```\n' : '\n```\n';
        const suffix = '\n```';
        input.setRangeText(prefix + suffix, start, end, 'end');
        const caret = start + prefix.length;
        input.setSelectionRange(caret, caret);
    },

    insertLinkMarkdown(input) {
        const text = input.value;
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const selected = text.slice(start, end);

        if (start === end) {
            const snippet = '[text](https://)';
            input.setRangeText(snippet, start, end, 'select');
            input.setSelectionRange(start + 1, start + 5);
            return;
        }

        const trimmed = selected.trim();
        const linkMatch = trimmed.match(/^\[([^\]\n]*)\]\(([^)\n]*)\)$/);
        if (linkMatch) {
            const label = linkMatch[1];
            input.setRangeText(label, start, end, 'select');
            input.setSelectionRange(start, start + label.length);
            return;
        }

        if (/^(https?:\/\/|www\.)/i.test(trimmed)) {
            const replacement = `[link](${trimmed})`;
            input.setRangeText(replacement, start, end, 'select');
            input.setSelectionRange(start + 1, start + 5);
        } else {
            const replacement = `[${selected}](https://)`;
            input.setRangeText(replacement, start, end, 'select');
            const urlStart = start + selected.length + 3;
            input.setSelectionRange(urlStart, urlStart + 8);
        }
    },

    insertDividerMarkdown(input) {
        const text = input.value;
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const before = text.slice(0, start);
        const after = text.slice(end);

        let prefix = '';
        if (before.length > 0) {
            if (!before.endsWith('\n')) prefix = '\n\n';
            else if (!before.endsWith('\n\n')) prefix = '\n';
        }
        let suffix = '\n';
        if (after.length > 0 && !after.startsWith('\n')) {
            suffix = '\n\n';
        }

        const replacement = `${prefix}---${suffix}`;
        input.setRangeText(replacement, start, end, 'end');
        const caret = start + replacement.length;
        input.setSelectionRange(caret, caret);
    },

    insertTableMarkdown(input) {
        const text = input.value;
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const before = text.slice(0, start);
        const after = text.slice(end);

        let prefix = '';
        if (before.length > 0) {
            if (!before.endsWith('\n')) prefix = '\n\n';
            else if (!before.endsWith('\n\n')) prefix = '\n';
        }
        let suffix = '\n';
        if (after.length > 0 && !after.startsWith('\n')) {
            suffix = '\n\n';
        }

        const tableTemplate =
            '| Header 1 | Header 2 |\n' +
            '| --- | --- |\n' +
            '| Cell 1 | Cell 2 |';

        const replacement = `${prefix}${tableTemplate}${suffix}`;
        input.setRangeText(replacement, start, end, 'select');
        const headerStart = start + prefix.length + 2;
        input.setSelectionRange(headerStart, headerStart + 8);
    },

    updateMarkdownToolbarState() {
        const input = this.dom.mdInput;
        if (!input || !this.dom.mdBtns) return;

        const text = input.value;
        const start = input.selectionStart || 0;
        const end = input.selectionEnd || 0;
        const { block } = this.getSelectedLineRange(text, start, end);
        const lines = block.split('\n');
        const targetLines = lines.length === 1 ? lines : lines.filter(l => l.trim().length > 0);

        const headingRx = /^[ \t]{0,3}(#{1,6})(?:[ \t]|$)/;
        const taskRx = /^[ \t]*[-*+][ \t]+\[[ xX]\](?:[ \t]|$)/;
        const bulletRx = /^[ \t]*[-*+][ \t]+/;
        const orderedRx = /^[ \t]*\d+\.[ \t]+/;
        const quoteRx = /^[ \t]*>(?:[ \t]|$)/;

        const activeMap = {
            bold: this.isInlineStyleActive(text, start, end, 'bold'),
            italic: this.isInlineStyleActive(text, start, end, 'italic'),
            underline: this.isInlineStyleActive(text, start, end, 'underline'),
            strike: this.isInlineStyleActive(text, start, end, 'strike'),
            'inline-code': this.isInlineStyleActive(text, start, end, 'inline-code'),
            'math-inline': this.isInlineStyleActive(text, start, end, 'math-inline'),
            'math-block': this.isInlineStyleActive(text, start, end, 'math-block'),
            h1: targetLines.length > 0 && targetLines.every(l => { const m = l.match(headingRx); return m && m[1].length === 1; }),
            h2: targetLines.length > 0 && targetLines.every(l => { const m = l.match(headingRx); return m && m[1].length === 2; }),
            h3: targetLines.length > 0 && targetLines.every(l => { const m = l.match(headingRx); return m && m[1].length === 3; }),
            task: targetLines.length > 0 && targetLines.every(l => taskRx.test(l)),
            list: targetLines.length > 0 && targetLines.every(l => bulletRx.test(l) && !taskRx.test(l)),
            'ordered-list': targetLines.length > 0 && targetLines.every(l => orderedRx.test(l)),
            quote: targetLines.length > 0 && targetLines.every(l => quoteRx.test(l))
        };

        this.editorUI.updateMarkdownToolbarState(activeMap);
    },

    handleMarkdownButton(type) {
        const input = this.dom.mdInput;
        if (!input) return;

        switch (type) {
            case 'bold':
            case 'asterisk':
                this.toggleInlineFormatting(input, '**', '**', 'bold');
                break;
            case 'italic':
                this.toggleInlineFormatting(input, '*', '*', 'italic');
                break;
            case 'underline':
                this.toggleInlineFormatting(input, '<u>', '</u>', 'underline');
                break;
            case 'strike':
                this.toggleInlineFormatting(input, '~~', '~~', 'strike');
                break;
            case 'inline-code':
                this.toggleInlineFormatting(input, '`', '`', 'inline-code');
                break;
            case 'math-inline':
                this.toggleInlineFormatting(input, '$', '$', 'math-inline');
                break;
            case 'math-block':
                this.toggleInlineFormatting(input, '$$', '$$', 'math-block');
                break;
            case 'h1':
            case 'hash':
                this.toggleLineHeading(input, 1);
                break;
            case 'h2':
                this.toggleLineHeading(input, 2);
                break;
            case 'h3':
                this.toggleLineHeading(input, 3);
                break;
            case 'list':
            case 'ordered-list':
            case 'task':
            case 'quote':
                this.toggleLineBlockPrefix(input, type);
                break;
            case 'indent':
                this.applyLineIndent(input, 1);
                break;
            case 'outdent':
                this.applyLineIndent(input, -1);
                break;
            case 'code':
                this.toggleCodeBlock(input);
                break;
            case 'table':
                this.insertTableMarkdown(input);
                break;
            case 'link':
                this.insertLinkMarkdown(input);
                break;
            case 'hr':
                this.insertDividerMarkdown(input);
                break;
            case 'backslash': {
                const start = input.selectionStart;
                const end = input.selectionEnd;
                const selected = input.value.substring(start, end);
                input.setRangeText('\\' + selected, start, end, 'end');
                const pos = start + 1 + selected.length;
                input.setSelectionRange(pos, pos);
                break;
            }
        }

        input.focus();
        this.updateMarkdownHighlight();
        this.updateMarkdownToolbarState();
        this.scheduleLiveTextPreview();
        this.scheduleRuntimeSnapshot(1000);
    },

    enableTabSupport(textarea) {
        textarea.addEventListener('keydown', (e) => {
            if (e.key === 'Tab') {
                e.preventDefault(); // Impedisce di cambiare elemento (focus)

                const start = textarea.selectionStart;
                const end = textarea.selectionEnd;

                if (textarea === this.dom.mdInput && (e.shiftKey || start !== end)) {
                    this.applyLineIndent(textarea, e.shiftKey ? -1 : 1);
                    this.updateMarkdownHighlight();
                    this.updateMarkdownToolbarState();
                    return;
                }

                // Inserisce 4 spazi (standard per Markdown/LaTeX)
                const tabSpaces = "    ";
                textarea.setRangeText(tabSpaces, start, end, 'end');
                textarea.selectionStart = textarea.selectionEnd = start + tabSpaces.length;
                if (textarea === this.dom.mdInput) {
                    this.updateMarkdownHighlight();
                    this.updateMarkdownToolbarState();
                    this.scheduleLiveTextPreview();
                }
            }
        });
    }
};