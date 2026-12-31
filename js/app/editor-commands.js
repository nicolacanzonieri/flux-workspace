/**
 * @object FluxAppEditor
 * @description Mixin managing the unified WYSIWYG rich text editor overlay (Word-like
 * live formatting with full Markdown + LaTeX parity), smart undo/redo, live canvas preview,
 * split-screen mode, headings index, formula/link popovers, and contextual table editing.
 */
window.FluxAppEditor = {
    _reUndoStack: [],
    _reRedoStack: [],
    _reMaxHistory: 60,
    _reLastSnapTime: 0,
    _reLastSnapWasForced: false,
    _reSavedRange: null,
    _reEditingMathNode: null,
    _reMathDisplayMode: false,
    _reMathIsNew: false,
    _reEditingLinkNode: null,
    _reToolbarRaf: null,
    _reLiveContentCache: '',
    _reIsApplyingHistory: false,
    _rePhysicalShiftDown: false,
    _reLastTabHandledAt: 0,
    _rePendingTabFromBeforeInput: false,
    _reExitInlineCode: null,
    _reExitInlineCodeSnapshot: null,
    _reRestoredCaretEl: null,
    _reRestoredCaretCleanup: null,
    _rePrevScrollerPosition: null,

    routeToEditor(el) {
        if (!el || el.type !== 'text') return;
        this.openEditor();
    },

    isMarkdownEditorOpen() {
        return this.editorUI ? this.editorUI.isEditorOpen() : false;
    },

    isEditorOpen() {
        return this.editorUI ? this.editorUI.isEditorOpen() : false;
    },

    isEditorOptionsOpen() {
        return this.editorUI ? this.editorUI.isOptionsOpen() : false;
    },

    _getRichEditor() {
        return this.dom && this.dom.richEditor ? this.dom.richEditor : null;
    },

    _serializeEditorContent() {
        const ed = this._getRichEditor();
        if (!ed || !window.FluxRichEditorCodec) return '';
        return window.FluxRichEditorCodec.domToMarkdown(ed);
    },

    _updateEmptyState() {
        const ed = this._getRichEditor();
        if (!ed) return;
        const hasSpecial = !!ed.querySelector('.re-math-inline, .re-math-block, .re-hr-block, .re-table-wrap, pre, ul, ol, blockquote');
        const txt = (ed.textContent || '').replace(/\u200B/g, '').trim();
        ed.classList.toggle('is-empty', !hasSpecial && txt.length === 0);
    },

    // --- SELECTION PATH HELPERS (detached-DOM-safe for undo/redo & snapshots) ---

    _getSelectionRange() {
        const ed = this._getRichEditor();
        if (!ed) return null;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return null;
        const range = sel.getRangeAt(0);
        if (!ed.contains(range.commonAncestorContainer)) return null;
        return range;
    },

    _saveEditorSelection() {
        const range = this._getSelectionRange();
        if (range) {
            this._reSavedRange = range.cloneRange();
        }
    },

    _restoreEditorSelection() {
        const ed = this._getRichEditor();
        if (!ed) return false;
        if (this._reSavedRange && ed.contains(this._reSavedRange.startContainer) && ed.contains(this._reSavedRange.endContainer)) {
            try {
                ed.focus({ preventScroll: true });
            } catch (_) {
                ed.focus();
            }
            const sel = window.getSelection();
            if (sel) {
                sel.removeAllRanges();
                sel.addRange(this._reSavedRange);
                return true;
            }
        }
        return false;
    },

    _nodeToPath(root, targetNode) {
        const path = [];
        let cur = targetNode;
        while (cur && cur !== root) {
            const parent = cur.parentNode;
            if (!parent) return null;
            const idx = Array.prototype.indexOf.call(parent.childNodes, cur);
            if (idx === -1) return null;
            path.unshift(idx);
            cur = parent;
        }
        return cur === root ? path : null;
    },

    _pathToNode(root, path) {
        if (!Array.isArray(path)) return null;
        let cur = root;
        for (let i = 0; i < path.length; i++) {
            if (!cur || !cur.childNodes || path[i] < 0 || path[i] >= cur.childNodes.length) {
                return null;
            }
            cur = cur.childNodes[path[i]];
        }
        return cur;
    },

    _captureCaretState() {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range) return null;
        const startPath = this._nodeToPath(ed, range.startContainer);
        const endPath = this._nodeToPath(ed, range.endContainer);
        if (!startPath || !endPath) return null;
        return {
            startPath,
            startOffset: range.startOffset,
            endPath,
            endOffset: range.endOffset
        };
    },

    _restoreCaretState(caret) {
        const ed = this._getRichEditor();
        if (!ed || !caret) return;
        const startNode = this._pathToNode(ed, caret.startPath);
        const endNode = this._pathToNode(ed, caret.endPath);
        if (!startNode || !endNode) return;
        try {
            const clampOffset = (node, off) => {
                if (node.nodeType === Node.TEXT_NODE) return Math.max(0, Math.min(node.nodeValue.length, off));
                return Math.max(0, Math.min(node.childNodes.length, off));
            };
            const range = document.createRange();
            range.setStart(startNode, clampOffset(startNode, caret.startOffset));
            range.setEnd(endNode, clampOffset(endNode, caret.endOffset));
            const sel = window.getSelection();
            if (sel) {
                sel.removeAllRanges();
                sel.addRange(range);
            }
        } catch (_) {}
    },

    // --- CANONICAL CROSS-DEVICE CARET & SCROLL ANCHORS ---

    _getCanonicalEditorBlocks(ed) {
        if (!ed) return [];
        return Array.from(ed.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, pre, td, th, .re-math-block, .re-hr-block'));
    },

    _getCanonicalBlockRoot(block) {
        if (!block) return null;
        if (block.tagName && block.tagName.toLowerCase() === 'li') {
            return block.querySelector(':scope > .re-task-text') || block;
        }
        return block;
    },

    _isCanonicalSkippedNode(node, block, root) {
        if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
        const cls = node.classList;
        if (cls && (cls.contains('re-task-check-wrap') || cls.contains('re-task-checkbox'))) return true;
        if (root === block && block.tagName && block.tagName.toLowerCase() === 'li') {
            const t = node.tagName ? node.tagName.toLowerCase() : '';
            if (t === 'ul' || t === 'ol') return true;
        }
        return false;
    },

    _isCanonicalMathInline(node) {
        return !!(node && node.nodeType === Node.ELEMENT_NODE && node.classList && node.classList.contains('re-math-inline'));
    },

    _isLoneCanonicalBr(br, block) {
        if (!br || !br.tagName || br.tagName.toLowerCase() !== 'br') return false;
        if (block && block.tagName && block.tagName.toLowerCase() === 'pre') return false;
        const parent = br.parentElement;
        if (!parent) return true;
        const hasOther = Array.from(parent.childNodes).some(ch => {
            if (ch === br) return false;
            if (ch.nodeType === Node.TEXT_NODE) return (ch.nodeValue || '').replace(/\u200B/g, '').length > 0;
            if (ch.nodeType === Node.ELEMENT_NODE) {
                const t = ch.tagName ? ch.tagName.toLowerCase() : '';
                if (t === 'ul' || t === 'ol') return false;
                if (ch.classList && ch.classList.contains('re-task-check-wrap')) return false;
                return true;
            }
            return false;
        });
        return !hasOther;
    },

    _findCanonicalBlockForNode(node, blocks, ed) {
        if (!node || !ed || !blocks.length) return -1;
        let cur = node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
        while (cur && cur !== ed) {
            const idx = blocks.indexOf(cur);
            if (idx !== -1) return idx;
            cur = cur.parentNode;
        }
        return -1;
    },

    _measureOffsetInCanonicalBlock(block, targetContainer, targetOffset) {
        if (!block) return 0;
        if (block.classList && (block.classList.contains('re-math-block') || block.classList.contains('re-hr-block'))) {
            return 0;
        }
        const root = this._getCanonicalBlockRoot(block);
        if (!root) return 0;

        let count = 0;
        let found = false;

        const walk = (node) => {
            if (found) return;

            if (node.nodeType === Node.TEXT_NODE) {
                const val = node.nodeValue || '';
                if (node === targetContainer) {
                    const limit = Math.max(0, Math.min(val.length, targetOffset));
                    for (let i = 0; i < limit; i++) {
                        if (val[i] !== '\u200B') count++;
                    }
                    found = true;
                    return;
                }
                for (let i = 0; i < val.length; i++) {
                    if (val[i] !== '\u200B') count++;
                }
                return;
            }

            if (node.nodeType !== Node.ELEMENT_NODE) return;
            if (this._isCanonicalSkippedNode(node, block, root)) return;

            if (this._isCanonicalMathInline(node)) {
                if (node === targetContainer || node.contains(targetContainer)) {
                    found = true;
                    return;
                }
                count += 1;
                return;
            }

            const tag = node.tagName ? node.tagName.toLowerCase() : '';
            if (tag === 'br') {
                if (node === targetContainer) {
                    found = true;
                    return;
                }
                if (!this._isLoneCanonicalBr(node, block)) {
                    count += 1;
                }
                return;
            }

            const children = node.childNodes;
            if (node === targetContainer) {
                const limit = Math.max(0, Math.min(children.length, targetOffset));
                for (let i = 0; i < limit; i++) {
                    walk(children[i]);
                    if (found) return;
                }
                found = true;
                return;
            }

            for (let i = 0; i < children.length; i++) {
                walk(children[i]);
                if (found) return;
            }
        };

        walk(root);
        return count;
    },

    _resolveOffsetInCanonicalBlock(block, targetOffset) {
        if (!block) return null;
        if (block.classList && (block.classList.contains('re-math-block') || block.classList.contains('re-hr-block'))) {
            return null;
        }
        const root = this._getCanonicalBlockRoot(block);
        if (!root) return null;

        const want = Math.max(0, Number.isFinite(targetOffset) ? Math.floor(targetOffset) : 0);
        let pos = 0;
        let resolved = null;
        let lastValid = null;

        const getChildIndex = (el) => (el && el.parentNode) ? Array.prototype.indexOf.call(el.parentNode.childNodes, el) : 0;

        const walk = (node) => {
            if (resolved) return;

            if (node.nodeType === Node.TEXT_NODE) {
                const val = node.nodeValue || '';
                for (let i = 0; i < val.length; i++) {
                    if (val[i] === '\u200B') continue;
                    if (pos === want) {
                        resolved = { node, offset: i };
                        return;
                    }
                    pos++;
                }
                lastValid = { node, offset: val.length };
                if (pos === want && val.replace(/\u200B/g, '').length > 0) {
                    resolved = { node, offset: val.length };
                }
                return;
            }

            if (node.nodeType !== Node.ELEMENT_NODE) return;
            if (this._isCanonicalSkippedNode(node, block, root)) return;

            if (this._isCanonicalMathInline(node)) {
                const p = node.parentNode;
                const idx = getChildIndex(node);
                if (pos === want) {
                    resolved = { node: p, offset: idx };
                    return;
                }
                pos++;
                const after = { node: p, offset: idx + 1 };
                lastValid = after;
                if (pos === want) {
                    resolved = after;
                }
                return;
            }

            const tag = node.tagName ? node.tagName.toLowerCase() : '';
            if (tag === 'br') {
                const p = node.parentNode;
                const idx = getChildIndex(node);
                if (this._isLoneCanonicalBr(node, block)) {
                    lastValid = { node: p, offset: 0 };
                    if (pos === want) {
                        resolved = { node: p, offset: 0 };
                    }
                    return;
                }
                if (pos === want) {
                    resolved = { node: p, offset: idx };
                    return;
                }
                pos++;
                lastValid = { node: p, offset: idx + 1 };
                if (pos === want) {
                    resolved = lastValid;
                }
                return;
            }

            const children = node.childNodes;
            for (let i = 0; i < children.length; i++) {
                walk(children[i]);
                if (resolved) return;
            }
        };

        walk(root);

        if (resolved) return resolved;
        if (lastValid) return lastValid;
        return { node: root, offset: 0 };
    },

    _captureCanonicalCaret() {
        const ed = this._getRichEditor();
        if (!ed) return null;
        let range = this._getSelectionRange();
        if (!range && this._reSavedRange && ed.contains(this._reSavedRange.startContainer) && ed.contains(this._reSavedRange.endContainer)) {
            range = this._reSavedRange;
        }
        if (!range) return null;

        const blocks = this._getCanonicalEditorBlocks(ed);
        if (blocks.length === 0) return null;

        const mapEndpoint = (container, offset) => {
            if (container === ed) {
                const child = ed.children[Math.min(Math.max(0, offset), ed.children.length - 1)] || ed.firstElementChild;
                const idx = child ? blocks.indexOf(child) : 0;
                return { blockIndex: Math.max(0, idx), offset: 0 };
            }
            const bIdx = this._findCanonicalBlockForNode(container, blocks, ed);
            if (bIdx === -1) return { blockIndex: 0, offset: 0 };
            const block = blocks[bIdx];
            const charOff = this._measureOffsetInCanonicalBlock(block, container, offset);
            return { blockIndex: bIdx, offset: charOff };
        };

        const start = mapEndpoint(range.startContainer, range.startOffset);
        const end = range.collapsed ? { ...start } : mapEndpoint(range.endContainer, range.endOffset);
        return {
            startBlockIndex: start.blockIndex,
            startOffset: start.offset,
            endBlockIndex: end.blockIndex,
            endOffset: end.offset
        };
    },

    _restoreCanonicalCaret(caret) {
        const ed = this._getRichEditor();
        if (!ed || !caret) return false;
        const blocks = this._getCanonicalEditorBlocks(ed);
        if (blocks.length === 0) return false;

        const resolveEndpoint = (bIdx, off) => {
            const clampedIdx = Math.max(0, Math.min(blocks.length - 1, Number.isFinite(bIdx) ? bIdx : 0));
            const block = blocks[clampedIdx];
            return this._resolveOffsetInCanonicalBlock(block, off);
        };

        const startPos = resolveEndpoint(caret.startBlockIndex, caret.startOffset);
        const endPos = (caret.endBlockIndex === caret.startBlockIndex && caret.endOffset === caret.startOffset)
            ? startPos
            : resolveEndpoint(caret.endBlockIndex, caret.endOffset);

        if (!startPos || !endPos) return false;

        try {
            const range = document.createRange();
            range.setStart(startPos.node, startPos.offset);
            range.setEnd(endPos.node, endPos.offset);
            const sel = window.getSelection();
            if (sel) {
                sel.removeAllRanges();
                sel.addRange(range);
            }
            this._reSavedRange = range.cloneRange();
            return true;
        } catch (_) {
            return false;
        }
    },

    _getCaretClientRect(range, ed) {
        if (!range || !ed || !ed.contains(range.startContainer)) return null;

        const isValidRect = (r) => !!(
            r && r.height > 0 &&
            !(r.left === 0 && r.top === 0 && r.right === 0 && r.bottom === 0)
        );

        try {
            if (range.getClientRects) {
                const rects = range.getClientRects();
                if (rects && rects.length > 0 && isValidRect(rects[0])) {
                    return { left: rects[0].left, top: rects[0].top, height: rects[0].height };
                }
            }
            const direct = range.getBoundingClientRect();
            if (isValidRect(direct)) {
                return { left: direct.left, top: direct.top, height: direct.height };
            }
        } catch (_) {}

        // WebKit (iPadOS) & Blink (Android) can return empty rects for collapsed carets
        // when unfocused or near atoms/line ends; probe adjacent characters without mutating DOM.
        const sc = range.startContainer;
        const off = range.startOffset;

        if (sc.nodeType === Node.TEXT_NODE) {
            const val = sc.nodeValue || '';
            const len = val.length;

            if (off < len) {
                try {
                    const pr = document.createRange();
                    pr.setStart(sc, off);
                    pr.setEnd(sc, Math.min(len, off + 1));
                    const r = pr.getBoundingClientRect();
                    if (isValidRect(r)) return { left: r.left, top: r.top, height: r.height };
                } catch (_) {}
            }
            if (off > 0) {
                try {
                    const pr = document.createRange();
                    pr.setStart(sc, Math.max(0, off - 1));
                    pr.setEnd(sc, off);
                    const r = pr.getBoundingClientRect();
                    if (isValidRect(r)) return { left: r.right, top: r.top, height: r.height };
                } catch (_) {}
            }

            // ZWSP-only anchor adjacent to an inline math chip or formatted span
            const prevSib = sc.previousSibling;
            if (prevSib && prevSib.nodeType === Node.ELEMENT_NODE) {
                try {
                    const r = prevSib.getBoundingClientRect();
                    if (isValidRect(r)) return { left: r.right, top: r.top, height: r.height };
                } catch (_) {}
            }
            const nextSib = sc.nextSibling;
            if (nextSib && nextSib.nodeType === Node.ELEMENT_NODE && nextSib.tagName !== 'BR') {
                try {
                    const r = nextSib.getBoundingClientRect();
                    if (isValidRect(r)) return { left: r.left, top: r.top, height: r.height };
                } catch (_) {}
            }
        } else if (sc.nodeType === Node.ELEMENT_NODE) {
            const afterNode = sc.childNodes[off];
            if (afterNode && afterNode.nodeType === Node.ELEMENT_NODE && afterNode.tagName !== 'BR') {
                try {
                    const r = afterNode.getBoundingClientRect();
                    if (isValidRect(r)) return { left: r.left, top: r.top, height: r.height };
                } catch (_) {}
            }
            const beforeNode = off > 0 ? sc.childNodes[off - 1] : null;
            if (beforeNode && beforeNode.nodeType === Node.ELEMENT_NODE && beforeNode.tagName !== 'BR') {
                try {
                    const r = beforeNode.getBoundingClientRect();
                    if (isValidRect(r)) return { left: r.right, top: r.top, height: r.height };
                } catch (_) {}
            }
        }

        // Empty block fallback (e.g. <p><br></p>, <li><br></li>)
        const baseEl = sc.nodeType === Node.TEXT_NODE ? sc.parentElement : sc;
        const block = (baseEl && typeof baseEl.closest === 'function')
            ? baseEl.closest('p, h1, h2, h3, h4, h5, h6, li, pre, td, th, .re-task-text')
            : null;
        const target = (block && ed.contains(block)) ? block : ed;
        try {
            const bRect = target.getBoundingClientRect();
            const styles = window.getComputedStyle(target);
            const fontSize = parseFloat(styles.fontSize) || 16;
            const parsedLh = parseFloat(styles.lineHeight);
            const lineHeight = Number.isFinite(parsedLh) ? parsedLh : fontSize * 1.45;
            const padL = parseFloat(styles.paddingLeft) || 0;
            const padR = parseFloat(styles.paddingRight) || 0;
            const padT = parseFloat(styles.paddingTop) || 0;
            const align = styles.textAlign || 'left';
            let x = bRect.left + padL;
            if (align === 'center') {
                x = bRect.left + (bRect.width + padL - padR) / 2;
            } else if (align === 'right' || align === 'end') {
                x = bRect.right - padR;
            }
            const height = Math.max(fontSize, Math.min(lineHeight, bRect.height > 0 ? bRect.height : lineHeight));
            if (isValidRect(bRect)) {
                return { left: x, top: bRect.top + padT, height };
            }
        } catch (_) {}

        return null;
    },

    _clearRestoredCaretIndicator() {
        if (typeof this._reRestoredCaretCleanup === 'function') {
            this._reRestoredCaretCleanup();
            this._reRestoredCaretCleanup = null;
        }
        if (this._reRestoredCaretEl) {
            if (this._reRestoredCaretEl.parentNode) {
                this._reRestoredCaretEl.remove();
            }
            this._reRestoredCaretEl = null;
        }
        if (this._rePrevScrollerPosition !== null && this.dom && this.dom.richEditorScroller) {
            this.dom.richEditorScroller.style.position = this._rePrevScrollerPosition;
            this._rePrevScrollerPosition = null;
        }
    },

    _positionRestoredCaretIndicator() {
        const el = this._reRestoredCaretEl;
        const ed = this._getRichEditor();
        const scroller = this.dom && this.dom.richEditorScroller;
        if (!el || !ed || !scroller) return false;

        const range = (this._getSelectionRange && this._getSelectionRange()) || this._reSavedRange;
        if (!range || !range.collapsed || !ed.contains(range.startContainer)) {
            this._clearRestoredCaretIndicator();
            return false;
        }

        const cRect = this._getCaretClientRect(range, ed);
        if (!cRect) return false;

        const scrollerRect = scroller.getBoundingClientRect();
        const docX = (cRect.left - scrollerRect.left - scroller.clientLeft) + scroller.scrollLeft;
        const docY = (cRect.top - scrollerRect.top - scroller.clientTop) + scroller.scrollTop;
        const h = Math.max(12, Math.round(cRect.height));

        el.style.left = `${Math.round(docX)}px`;
        el.style.top = `${Math.round(docY)}px`;
        el.style.height = `${h}px`;
        return true;
    },

    _showRestoredCaretIndicator() {
        const ed = this._getRichEditor();
        const scroller = this.dom && this.dom.richEditorScroller;
        if (!ed || !scroller) return false;

        // If native caret is already active, never show a duplicate indicator
        if (document.activeElement === ed) {
            this._clearRestoredCaretIndicator();
            return false;
        }

        const range = (this._getSelectionRange && this._getSelectionRange()) || this._reSavedRange;
        if (!range || !range.collapsed || !ed.contains(range.startContainer)) {
            this._clearRestoredCaretIndicator();
            return false;
        }

        if (!this._reRestoredCaretEl || !this._reRestoredCaretEl.isConnected) {
            this._clearRestoredCaretIndicator();

            if (window.getComputedStyle(scroller).position === 'static') {
                this._rePrevScrollerPosition = scroller.style.position;
                scroller.style.position = 'relative';
            }

            const indicator = document.createElement('div');
            indicator.id = 're-restored-caret';
            indicator.setAttribute('aria-hidden', 'true');
            indicator.style.cssText = 'position:absolute;width:2px;border-radius:1px;background:var(--accent-color,#00d2ff);pointer-events:none;z-index:5;';
            scroller.appendChild(indicator);
            this._reRestoredCaretEl = indicator;

            if (typeof indicator.animate === 'function') {
                try {
                    indicator.animate(
                        [
                            { opacity: 1, offset: 0 },
                            { opacity: 1, offset: 0.45 },
                            { opacity: 0, offset: 0.55 },
                            { opacity: 0, offset: 0.95 },
                            { opacity: 1, offset: 1 }
                        ],
                        { duration: 1060, iterations: Infinity }
                    );
                } catch (_) {}
            }

            const dismiss = () => this._clearRestoredCaretIndicator();
            const reposition = () => this._positionRestoredCaretIndicator();
            ed.addEventListener('focus', dismiss, { once: true });
            ed.addEventListener('pointerdown', dismiss, { once: true });
            ed.addEventListener('touchstart', dismiss, { once: true, passive: true });
            ed.addEventListener('keydown', dismiss, { once: true });
            ed.addEventListener('input', dismiss, { once: true });
            window.addEventListener('resize', reposition);
            window.addEventListener('orientationchange', reposition);

            this._reRestoredCaretCleanup = () => {
                ed.removeEventListener('focus', dismiss);
                ed.removeEventListener('pointerdown', dismiss);
                ed.removeEventListener('touchstart', dismiss);
                ed.removeEventListener('keydown', dismiss);
                ed.removeEventListener('input', dismiss);
                window.removeEventListener('resize', reposition);
                window.removeEventListener('orientationchange', reposition);
            };
        }

        return this._positionRestoredCaretIndicator();
    },

    _captureEditorScrollAnchor() {
        const ed = this._getRichEditor();
        const scroller = this.dom && this.dom.richEditorScroller;
        if (!ed || !scroller) return null;

        const scrollTop = scroller.scrollTop || 0;
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const scrollRatio = maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0;
        const scrollerRect = scroller.getBoundingClientRect();
        const viewportW = scroller.clientWidth || window.innerWidth;
        const viewportH = scroller.clientHeight || window.innerHeight;

        let caretInViewRatio = null;
        let range = this._getSelectionRange();
        if (!range && this._reSavedRange && ed.contains(this._reSavedRange.startContainer)) {
            range = this._reSavedRange;
        }
        if (range && scrollerRect.height > 0) {
            const cRect = this._getCaretClientRect(range, ed);
            if (cRect && cRect.height > 0) {
                const relTop = cRect.top - scrollerRect.top;
                if (relTop >= -4 && relTop <= scrollerRect.height + 4) {
                    caretInViewRatio = Math.max(0, Math.min(1, relTop / scrollerRect.height));
                }
            }
        }

        const blocks = this._getCanonicalEditorBlocks(ed);
        let anchorBlockIndex = 0;
        let anchorBlockProgress = 0;
        if (scrollerRect.height > 0 && blocks.length > 0) {
            for (let i = 0; i < blocks.length; i++) {
                const bRect = blocks[i].getBoundingClientRect();
                if (bRect.bottom > scrollerRect.top + 1) {
                    anchorBlockIndex = i;
                    const bH = Math.max(1, bRect.height);
                    anchorBlockProgress = Math.max(0, Math.min(1, (scrollerRect.top - bRect.top) / bH));
                    break;
                }
            }
        }

        return {
            scrollTop: Math.round(scrollTop),
            scrollRatio,
            caretInViewRatio,
            anchorBlockIndex,
            anchorBlockProgress,
            viewportW: Math.round(viewportW),
            viewportH: Math.round(viewportH),
            zoomPct: this.editorUI && typeof this.editorUI.getEditorZoom === 'function'
                ? this.editorUI.getEditorZoom()
                : 100
        };
    },

    _restoreEditorScrollAnchor(scroll) {
        const ed = this._getRichEditor();
        const scroller = this.dom && this.dom.richEditorScroller;
        if (!ed || !scroller || !scroll) return;

        const curW = scroller.clientWidth || window.innerWidth;
        const curH = scroller.clientHeight || window.innerHeight;
        const curZoom = (this.editorUI && typeof this.editorUI.getEditorZoom === 'function')
            ? this.editorUI.getEditorZoom()
            : 100;

        if (
            typeof scroll.scrollTop === 'number' &&
            scroll.scrollTop === 0 &&
            (scroll.anchorBlockIndex || 0) === 0 &&
            (scroll.anchorBlockProgress || 0) === 0
        ) {
            scroller.scrollTop = 0;
            return;
        }

        const sameViewport = typeof scroll.viewportW === 'number' && typeof scroll.viewportH === 'number' &&
            Math.abs(curW - scroll.viewportW) < 4 &&
            Math.abs(curH - scroll.viewportH) < 4 &&
            (typeof scroll.zoomPct !== 'number' || scroll.zoomPct === curZoom);

        if (sameViewport && typeof scroll.scrollTop === 'number') {
            scroller.scrollTop = Math.max(0, scroll.scrollTop);
            return;
        }

        const scrollerRect = scroller.getBoundingClientRect();
        if (typeof scroll.caretInViewRatio === 'number' && scrollerRect.height > 0) {
            const range = this._getSelectionRange() || this._reSavedRange;
            if (range && ed.contains(range.startContainer)) {
                const cRect = this._getCaretClientRect(range, ed);
                if (cRect && cRect.height > 0) {
                    const caretDocY = (cRect.top - scrollerRect.top) + scroller.scrollTop;
                    const targetTop = caretDocY - scroller.clientHeight * scroll.caretInViewRatio;
                    scroller.scrollTop = Math.max(0, targetTop);
                    return;
                }
            }
        }

        const blocks = this._getCanonicalEditorBlocks(ed);
        if (
            typeof scroll.anchorBlockIndex === 'number' &&
            scroll.anchorBlockIndex >= 0 &&
            scroll.anchorBlockIndex < blocks.length &&
            scrollerRect.height > 0
        ) {
            const bRect = blocks[scroll.anchorBlockIndex].getBoundingClientRect();
            const blockDocY = (bRect.top - scrollerRect.top) + scroller.scrollTop;
            const progress = typeof scroll.anchorBlockProgress === 'number' ? scroll.anchorBlockProgress : 0;
            scroller.scrollTop = Math.max(0, blockDocY + bRect.height * progress);
            return;
        }

        if (typeof scroll.scrollRatio === 'number') {
            const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
            scroller.scrollTop = Math.max(0, Math.round(maxScroll * scroll.scrollRatio));
        }
    },

    _placeCaret(target, atEnd = false) {
        if (!target) return;
        const range = document.createRange();
        if (target.nodeType === Node.TEXT_NODE) {
            const off = atEnd ? target.nodeValue.length : 0;
            range.setStart(target, off);
            range.collapse(true);
        } else if (
            target.childNodes.length === 1 &&
            target.firstChild.nodeType === Node.ELEMENT_NODE &&
            target.firstChild.tagName === 'BR'
        ) {
            range.setStart(target, 0);
            range.collapse(true);
        } else {
            range.selectNodeContents(target);
            range.collapse(!atEnd);
        }
        const sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
        }
    },

    _saveLiveRangeOffsets() {
        const r = this._getSelectionRange();
        if (!r) return null;
        return {
            startContainer: r.startContainer,
            startOffset: r.startOffset,
            endContainer: r.endContainer,
            endOffset: r.endOffset,
            collapsed: r.collapsed
        };
    },

    _restoreLiveRangeOffsets(saved) {
        const ed = this._getRichEditor();
        if (!ed || !saved) return false;
        if (!ed.contains(saved.startContainer) || !ed.contains(saved.endContainer)) return false;
        try {
            const clamp = (node, off) => {
                if (node.nodeType === Node.TEXT_NODE) {
                    return Math.max(0, Math.min(node.nodeValue.length, off));
                }
                if (
                    node.childNodes.length === 1 &&
                    node.firstChild.nodeType === Node.ELEMENT_NODE &&
                    node.firstChild.tagName === 'BR'
                ) {
                    return 0;
                }
                return Math.max(0, Math.min(node.childNodes.length, off));
            };
            const nr = document.createRange();
            nr.setStart(saved.startContainer, clamp(saved.startContainer, saved.startOffset));
            if (saved.collapsed) {
                nr.collapse(true);
            } else {
                nr.setEnd(saved.endContainer, clamp(saved.endContainer, saved.endOffset));
            }
            const sel = window.getSelection();
            if (sel) {
                sel.removeAllRanges();
                sel.addRange(nr);
                return true;
            }
        } catch (_) {}
        return false;
    },

    _isTabKeyEvent(e) {
        if (!e) return false;
        return e.key === 'Tab' || e.key === '\t' || e.code === 'Tab' || e.keyCode === 9 || e.which === 9;
    },

    _isTouchOrMobileContext() {
        const hasTouch = (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
            /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
        const hasCoarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        return !!(hasTouch || hasCoarse);
    },

    _resolveTabDirection(e) {
        if (!e || !e.shiftKey) return 1;
        // On non-touch desktop environments trust e.shiftKey directly.
        if (!this._isTouchOrMobileContext()) return -1;
        // On mobile/touch devices, autocapitalize="sentences" or latched soft-keyboard Shift
        // can emit e.shiftKey === true on Tab without any physical Shift keydown.
        // Only treat Tab as outdent (Shift+Tab) when a genuine physical Shift key is held.
        return this._rePhysicalShiftDown ? -1 : 1;
    },

    _consumeInsertedTabChar() {
        const range = this._getSelectionRange();
        if (!range || !range.collapsed) return false;
        const sc = range.startContainer;
        if (sc.nodeType === Node.TEXT_NODE) {
            const off = range.startOffset;
            if (off > 0 && sc.nodeValue[off - 1] === '\t') {
                const nextVal = sc.nodeValue.slice(0, off - 1) + sc.nodeValue.slice(off);
                if (!nextVal && sc.parentNode) {
                    const parent = sc.parentNode;
                    const idx = Array.prototype.indexOf.call(parent.childNodes, sc);
                    sc.remove();
                    const nr = document.createRange();
                    nr.setStart(parent, Math.min(idx, parent.childNodes.length));
                    nr.collapse(true);
                    const sel = window.getSelection();
                    if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                } else {
                    sc.nodeValue = nextVal;
                    const nr = document.createRange();
                    nr.setStart(sc, off - 1);
                    nr.collapse(true);
                    const sel = window.getSelection();
                    if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                }
                return true;
            }
        } else if (sc.nodeType === Node.ELEMENT_NODE && range.startOffset > 0) {
            const prev = sc.childNodes[range.startOffset - 1];
            if (prev && prev.nodeType === Node.TEXT_NODE && prev.nodeValue.endsWith('\t')) {
                prev.nodeValue = prev.nodeValue.slice(0, -1);
                if (!prev.nodeValue) {
                    prev.remove();
                    const nr = document.createRange();
                    nr.setStart(sc, Math.min(range.startOffset - 1, sc.childNodes.length));
                    nr.collapse(true);
                    const sel = window.getSelection();
                    if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                } else {
                    this._placeCaret(prev, true);
                }
                return true;
            }
        }
        return false;
    },

    _placeCaretAfter(node) {
        if (!node || !node.parentNode) return;
        const range = document.createRange();
        range.setStartAfter(node);
        range.collapse(true);
        const sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
        }
    },

    _removeLonePlaceholderBr(container) {
        if (!container || container.nodeType !== Node.ELEMENT_NODE) return false;
        const children = Array.from(container.childNodes).filter(n => {
            if (n.nodeType === Node.TEXT_NODE) return n.nodeValue.length > 0;
            if (n.nodeType === Node.ELEMENT_NODE) {
                const t = n.tagName.toLowerCase();
                return t !== 'ul' && t !== 'ol';
            }
            return false;
        });
        if (children.length === 1 && children[0].nodeType === Node.ELEMENT_NODE && children[0].tagName === 'BR') {
            children[0].remove();
            return true;
        }
        return false;
    },

    _placeCaretAfterInlineAtom(node) {
        if (!node || !node.parentNode) return;
        const next = node.nextSibling;
        if (next && next.nodeType === Node.TEXT_NODE) {
            if (/^\u200B+$/.test(next.nodeValue || '')) {
                this._placeCaret(next, true);
            } else {
                this._placeCaret(next, false);
            }
            return;
        }
        const zw = document.createTextNode('\u200B');
        node.after(zw);
        this._placeCaret(zw, true);
    },

    _isBlockVisuallyEmpty(el) {
        if (!el) return true;
        return (el.textContent || '').replace(/\u200B/g, '') === '' &&
            !el.querySelector('.re-math-inline, .re-math-block, .re-hr-block, .re-table-wrap');
    },

    _mergeContentIntoBlockEnd(targetBlock, sourceBlock) {
        if (!targetBlock || !sourceBlock) return;
        this._removeLonePlaceholderBr(targetBlock);
        const joinNode = targetBlock.lastChild;
        const joinOffset = (joinNode && joinNode.nodeType === Node.TEXT_NODE) ? joinNode.nodeValue.length : 0;
        const sourceIsEmpty = this._isBlockVisuallyEmpty(sourceBlock);

        const frag = document.createDocumentFragment();
        while (sourceBlock.firstChild) {
            const ch = sourceBlock.firstChild;
            if (sourceIsEmpty && ch.nodeType === Node.ELEMENT_NODE && ch.tagName === 'BR') {
                ch.remove();
                continue;
            }
            frag.appendChild(ch);
        }
        targetBlock.appendChild(frag);
        sourceBlock.remove();

        if (!targetBlock.firstChild) {
            targetBlock.appendChild(document.createElement('br'));
            this._placeCaret(targetBlock, false);
            return;
        }

        const nr = document.createRange();
        if (joinNode && targetBlock.contains(joinNode)) {
            if (joinNode.nodeType === Node.TEXT_NODE) {
                nr.setStart(joinNode, joinOffset);
            } else {
                nr.setStartAfter(joinNode);
            }
        } else {
            nr.setStart(targetBlock, 0);
        }
        nr.collapse(true);
        const sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(nr);
        }
    },

    _prependContentIntoBlockStart(sourceBlock, targetBlock) {
        if (!sourceBlock || !targetBlock) return;
        this._removeLonePlaceholderBr(targetBlock);
        const sourceIsEmpty = this._isBlockVisuallyEmpty(sourceBlock);

        const frag = document.createDocumentFragment();
        let lastMoved = null;
        while (sourceBlock.firstChild) {
            const ch = sourceBlock.firstChild;
            if (sourceIsEmpty && ch.nodeType === Node.ELEMENT_NODE && ch.tagName === 'BR') {
                ch.remove();
                continue;
            }
            frag.appendChild(ch);
            lastMoved = ch;
        }
        const lastMovedOffset = (lastMoved && lastMoved.nodeType === Node.TEXT_NODE)
            ? lastMoved.nodeValue.length
            : 0;

        targetBlock.insertBefore(frag, targetBlock.firstChild);
        sourceBlock.remove();

        if (!targetBlock.firstChild) {
            targetBlock.appendChild(document.createElement('br'));
            this._placeCaret(targetBlock, false);
            return;
        }

        const nr = document.createRange();
        if (lastMoved && targetBlock.contains(lastMoved)) {
            if (lastMoved.nodeType === Node.TEXT_NODE) {
                nr.setStart(lastMoved, lastMovedOffset);
            } else {
                nr.setStartAfter(lastMoved);
            }
        } else {
            nr.setStart(targetBlock, 0);
        }
        nr.collapse(true);
        const sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(nr);
        }
    },

    _isLineVisuallyBlank(el) {
        if (!el) return true;
        return (el.textContent || '').replace(/[\u200B\u00A0\s]/g, '') === '' &&
            !el.querySelector('.re-math-inline, .re-math-block, .re-hr-block, .re-table-wrap');
    },

    _handleHeadingBackspace(e, curBlock) {
        if (!curBlock) return false;
        e.preventDefault();
        const prevEl = curBlock.previousElementSibling;
        const parentEl = curBlock.parentElement;
        const inBlockquote = !!(parentEl && parentEl.tagName && parentEl.tagName.toLowerCase() === 'blockquote');

        if (!prevEl && !inBlockquote) {
            return true;
        }

        this._pushEditorUndoSnapshot(true);

        if (prevEl) {
            const prevTag = prevEl.tagName ? prevEl.tagName.toLowerCase() : '';

            if ((prevTag === 'p' || prevTag === 'div' || /^h[1-6]$/.test(prevTag)) && this._isLineVisuallyBlank(prevEl)) {
                prevEl.remove();
                this._placeCaret(curBlock, false);
                this._afterEditorMutation(true, true);
                return true;
            }

            if (prevEl.classList.contains('re-hr-block') || prevEl.classList.contains('re-math-block')) {
                prevEl.remove();
                this._ensureRootNormalized();
                this._placeCaret(curBlock, false);
                this._afterEditorMutation(true, true);
                return true;
            }

            if (prevTag === 'p' || prevTag === 'div' || /^h[1-6]$/.test(prevTag)) {
                if (this._isBlockVisuallyEmpty(curBlock)) {
                    curBlock.remove();
                    this._placeCaret(prevEl, true);
                } else {
                    // Preserve heading formatting when merging with the line above
                    this._prependContentIntoBlockStart(prevEl, curBlock);
                }
                this._ensureRootNormalized();
                this._afterEditorMutation(true, true);
                return true;
            }

            if (prevTag === 'ul' || prevTag === 'ol') {
                const lis = prevEl.querySelectorAll('li');
                const lastLi = lis.length > 0 ? lis[lis.length - 1] : null;
                if (lastLi) {
                    const contentEl = this._getListItemContentEl(lastLi);
                    if (this._isLineVisuallyBlank(contentEl)) {
                        const pList = lastLi.parentElement;
                        lastLi.remove();
                        if (pList && pList.children.length === 0) {
                            const gp = pList.parentElement;
                            pList.remove();
                            if (gp && (gp.tagName.toLowerCase() === 'ul' || gp.tagName.toLowerCase() === 'ol') && gp.children.length === 0) {
                                gp.remove();
                            }
                        }
                        if (!prevEl.querySelector('li')) prevEl.remove();
                        this._placeCaret(curBlock, false);
                    } else if (this._isBlockVisuallyEmpty(curBlock)) {
                        curBlock.remove();
                        this._placeCaret(contentEl, true);
                    } else {
                        this._mergeContentIntoBlockEnd(contentEl, curBlock);
                    }
                    this._ensureRootNormalized();
                    this._afterEditorMutation(true, true);
                    return true;
                }
            }

            if (prevTag === 'blockquote') {
                const innerBlocks = prevEl.querySelectorAll('p, h1, h2, h3, h4, h5, h6');
                const lastInner = innerBlocks.length > 0 ? innerBlocks[innerBlocks.length - 1] : null;
                if (lastInner) {
                    if (this._isLineVisuallyBlank(lastInner)) {
                        lastInner.remove();
                        if (prevEl.children.length === 0) prevEl.remove();
                        this._placeCaret(curBlock, false);
                    } else if (this._isBlockVisuallyEmpty(curBlock)) {
                        curBlock.remove();
                        this._placeCaret(lastInner, true);
                    } else {
                        this._mergeContentIntoBlockEnd(lastInner, curBlock);
                    }
                    this._ensureRootNormalized();
                    this._afterEditorMutation(true, true);
                    return true;
                }
            }

            if (prevTag === 'pre') {
                const codeEl = prevEl.querySelector('code') || prevEl;
                if (!(codeEl.textContent || '').replace(/\u200B/g, '')) {
                    prevEl.remove();
                    this._placeCaret(curBlock, false);
                } else {
                    this._placeCaret(codeEl, true);
                }
                this._ensureRootNormalized();
                this._afterEditorMutation(true, true);
                return true;
            }

            if (prevEl.classList.contains('re-table-wrap')) {
                const cells = prevEl.querySelectorAll('td, th');
                if (cells.length > 0) {
                    this._placeCaret(cells[cells.length - 1], true);
                }
                return true;
            }
        }

        // Heading is first child inside a blockquote: unwrap out while preserving heading
        if (inBlockquote) {
            parentEl.before(curBlock);
            if (parentEl.children.length === 0) parentEl.remove();
            this._placeCaret(curBlock, false);
            this._afterEditorMutation(true, true);
            return true;
        }

        // True first line of the document: do nothing and keep the heading intact
        return true;
    },

    _removeInlineAtomAndPlaceCaret(atomNode, trailingZwNode = null) {
        if (!atomNode || !atomNode.parentNode) return;
        const parent = atomNode.parentNode;
        const prev = atomNode.previousSibling;
        if (trailingZwNode && trailingZwNode.parentNode) {
            trailingZwNode.remove();
        }
        const next = atomNode.nextSibling;
        atomNode.remove();

        this._ensureRootNormalized();

        const block = parent.isConnected ? parent : this._getRichEditor()?.firstElementChild;
        if (!block) return;

        if (this._isBlockVisuallyEmpty(block)) {
            Array.from(block.childNodes).forEach(ch => {
                if (ch.nodeType === Node.TEXT_NODE && /^\u200B+$/.test(ch.nodeValue || '')) {
                    ch.remove();
                }
            });
            if (!block.querySelector('br')) {
                block.appendChild(document.createElement('br'));
            }
            this._placeCaret(block, false);
            return;
        }

        if (prev && prev.parentNode === block) {
            if (prev.nodeType === Node.TEXT_NODE) {
                this._placeCaret(prev, true);
            } else {
                this._placeCaretAfter(prev);
            }
        } else if (next && next.parentNode === block) {
            if (next.nodeType === Node.TEXT_NODE) {
                this._placeCaret(next, false);
            } else {
                const nr = document.createRange();
                nr.setStartBefore(next);
                nr.collapse(true);
                const sel = window.getSelection();
                if (sel) {
                    sel.removeAllRanges();
                    sel.addRange(nr);
                }
            }
        } else {
            this._placeCaret(block, false);
        }
    },

    _isAtBlockTextEnd(textNode) {
        let sib = textNode ? textNode.nextSibling : null;
        while (sib) {
            if (sib.nodeType === Node.TEXT_NODE && sib.nodeValue.replace(/\u200B/g, '').length > 0) return false;
            if (sib.nodeType === Node.ELEMENT_NODE) {
                if (sib.tagName === 'BR') break;
                if ((sib.textContent || '').replace(/\u200B/g, '').length > 0 || sib.querySelector?.('.re-math-inline')) return false;
            }
            sib = sib.nextSibling;
        }
        return true;
    },

    _insertEmptyParagraphAfter(node) {
        if (!node || !node.parentNode) return null;
        const np = document.createElement('p');
        np.appendChild(document.createElement('br'));
        node.after(np);
        return np;
    },

    _getTopLevelBlock(node) {
        const ed = this._getRichEditor();
        if (!ed || !node) return null;
        let cur = node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
        if (cur === ed) return null;
        while (cur && cur.parentNode && cur.parentNode !== ed) {
            cur = cur.parentNode;
        }
        return (cur && cur.parentNode === ed) ? cur : null;
    },

    _getClosestBlock(node) {
        const ed = this._getRichEditor();
        if (!ed || !node) return null;
        let cur = node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
        while (cur && cur !== ed) {
            const tag = cur.tagName ? cur.tagName.toLowerCase() : '';
            if (tag === 'p' || tag === 'li' || tag === 'pre' || tag === 'td' || tag === 'th' || /^h[1-6]$/.test(tag)) {
                return cur;
            }
            cur = cur.parentNode;
        }
        return null;
    },

    _getSelectedTopBlocks() {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range) return [];

        const blocks = [];
        const children = Array.from(ed.childNodes);
        for (let i = 0; i < children.length; i++) {
            const ch = children[i];
            if (range.intersectsNode(ch)) {
                blocks.push(ch);
            }
        }
        if (blocks.length === 0) {
            const top = this._getTopLevelBlock(range.startContainer);
            if (top) blocks.push(top);
        }
        return blocks;
    },

    _getCurrentTableCell(node = null) {
        const ed = this._getRichEditor();
        if (!ed) return null;
        const target = node || (this._getSelectionRange() ? this._getSelectionRange().startContainer : null);
        if (!target) return null;
        const el = target.nodeType === Node.TEXT_NODE ? target.parentNode : target;
        const cell = (el && typeof el.closest === 'function') ? el.closest('td, th') : null;
        return (cell && ed.contains(cell)) ? cell : null;
    },

    _getCurrentCodeBlock(node = null) {
        const ed = this._getRichEditor();
        if (!ed) return null;
        const target = node || (this._getSelectionRange() ? this._getSelectionRange().startContainer : null);
        if (!target) return null;
        const el = target.nodeType === Node.TEXT_NODE ? target.parentNode : target;
        const pre = (el && typeof el.closest === 'function') ? el.closest('pre') : null;
        return (pre && ed.contains(pre)) ? pre : null;
    },

    _getCurrentInlineCode(range = null) {
        const ed = this._getRichEditor();
        const r = range || this._getSelectionRange();
        if (!ed || !r || this._getCurrentCodeBlock(r.startContainer)) return null;
        const el = r.startContainer.nodeType === Node.TEXT_NODE ? r.startContainer.parentNode : r.startContainer;
        const code = (el && typeof el.closest === 'function') ? el.closest('code') : null;
        return (code && ed.contains(code)) ? code : null;
    },

    _isNonEditableNode(node) {
        if (!node) return false;
        const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
        return !!(el && typeof el.closest === 'function' && el.closest('[contenteditable="false"]'));
    },

    _normalizeCurrentCaret() {
        const ed = this._getRichEditor();
        const sel = window.getSelection();
        if (!ed || !sel || sel.rangeCount === 0) return;
        const r = sel.getRangeAt(0);
        if (!ed.contains(r.startContainer)) return;
        if (r.startContainer === ed) {
            const target = ed.children[Math.min(r.startOffset, Math.max(0, ed.children.length - 1))] || ed.firstElementChild;
            if (target) this._placeCaret(target, false);
        }
    },

    _getListItemContentEl(li) {
        if (!li) return null;
        return li.querySelector(':scope > .re-task-text') || li;
    },

    _getListItemEditableRange(li) {
        const contentEl = this._getListItemContentEl(li);
        if (!contentEl) return null;
        const r = document.createRange();
        const nested = contentEl.querySelector(':scope > ul, :scope > ol');
        if (nested) {
            r.setStart(contentEl, 0);
            r.setEndBefore(nested);
        } else {
            r.selectNodeContents(contentEl);
        }
        return r;
    },

    _ensureListItemEditableContent(li) {
        const contentEl = this._getListItemContentEl(li);
        if (!contentEl) return null;
        const hasOwnVisible = Array.from(contentEl.childNodes).some(ch => {
            if (ch.nodeType === Node.TEXT_NODE) return ch.nodeValue.replace(/\u200B/g, '').length > 0;
            if (ch.nodeType === Node.ELEMENT_NODE) {
                const ct = ch.tagName.toLowerCase();
                if (ct === 'ul' || ct === 'ol' || ct === 'br') return false;
                return (ch.textContent || '').replace(/\u200B/g, '').length > 0 || !!ch.querySelector('.re-math-inline');
            }
            return false;
        });
        if (!hasOwnVisible) {
            Array.from(contentEl.childNodes).forEach(ch => {
                if (ch.nodeType === Node.ELEMENT_NODE) {
                    const ct = ch.tagName.toLowerCase();
                    if (ct !== 'ul' && ct !== 'ol' && ct !== 'br') {
                        ch.remove();
                    }
                } else if (ch.nodeType === Node.TEXT_NODE) {
                    ch.remove();
                }
            });
            if (!contentEl.querySelector(':scope > br')) {
                const br = document.createElement('br');
                const nested = contentEl.querySelector(':scope > ul, :scope > ol');
                if (nested) contentEl.insertBefore(br, nested);
                else contentEl.appendChild(br);
            }
        }
        return contentEl;
    },

    _clampRangeToListItem(range, li) {
        const bounds = this._getListItemEditableRange(li);
        if (!range || !bounds) return range;
        const clamped = range.cloneRange();
        if (clamped.compareBoundaryPoints(Range.START_TO_START, bounds) < 0) {
            clamped.setStart(bounds.startContainer, bounds.startOffset);
        }
        if (clamped.compareBoundaryPoints(Range.END_TO_END, bounds) > 0) {
            clamped.setEnd(bounds.endContainer, bounds.endOffset);
        }
        return clamped;
    },

    _getSingleListItemForSelection(range) {
        const ed = this._getRichEditor();
        if (!ed || !range) return null;

        const getLi = (node) => {
            const el = node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
            const li = (el && typeof el.closest === 'function') ? el.closest('li') : null;
            return (li && ed.contains(li)) ? li : null;
        };

        let startLi = getLi(range.startContainer);
        let endLi = getLi(range.endContainer);

        // Handle browsers (Safari/Chrome) pushing range start onto <ul>/<ol> right before endLi
        if (!startLi && endLi && range.startContainer.nodeType === Node.ELEMENT_NODE) {
            const st = range.startContainer.tagName.toLowerCase();
            if ((st === 'ul' || st === 'ol') && range.startContainer.childNodes[range.startOffset] === endLi) {
                startLi = endLi;
            }
        }

        // Handle browsers pushing range end onto <ul>/<ol> right after startLi or start of next sibling <li>
        if (startLi && !endLi && range.endContainer.nodeType === Node.ELEMENT_NODE) {
            const et = range.endContainer.tagName.toLowerCase();
            if ((et === 'ul' || et === 'ol') && range.endOffset > 0 && range.endContainer.childNodes[range.endOffset - 1] === startLi) {
                endLi = startLi;
            }
        }
        if (startLi && endLi && startLi !== endLi && startLi.parentElement === endLi.parentElement && startLi.nextElementSibling === endLi) {
            const endBounds = this._getListItemEditableRange(endLi);
            if (endBounds) {
                try {
                    const check = document.createRange();
                    check.setStart(endBounds.startContainer, endBounds.startOffset);
                    check.setEnd(range.endContainer, range.endOffset);
                    if (!check.toString().replace(/\u200B/g, '') && !check.cloneContents().querySelector('.re-math-inline')) {
                        endLi = startLi;
                    }
                } catch (_) {}
            }
        }

        if (!startLi || startLi !== endLi) return null;

        // Do not treat selections spanning into a nested sublist as a single-item line selection
        const nestedLists = startLi.querySelectorAll(':scope > ul, :scope > ol');
        for (let i = 0; i < nestedLists.length; i++) {
            const startOfNested = document.createRange();
            startOfNested.setStartBefore(nestedLists[i]);
            startOfNested.collapse(true);
            if (range.compareBoundaryPoints(Range.END_TO_END, startOfNested) > 0) {
                return null;
            }
        }

        return startLi;
    },

    _replaceSelectionInListItem(li, range, insertText = null) {
        const clamped = this._clampRangeToListItem(range, li);
        if (!clamped) return false;

        clamped.deleteContents();

        const contentEl = this._getListItemContentEl(li);
        if (insertText) {
            // Remove lone placeholder <br> before inserting replacement text
            if (contentEl.childNodes.length === 1 && contentEl.firstChild.nodeName === 'BR') {
                contentEl.firstChild.remove();
                clamped.setStart(contentEl, 0);
                clamped.collapse(true);
            }
            let textToInsert = insertText;
            if (textToInsert.endsWith(' ')) {
                const afterR = document.createRange();
                afterR.setStart(clamped.startContainer, clamped.startOffset);
                const nested = contentEl.querySelector(':scope > ul, :scope > ol');
                if (nested) afterR.setEndBefore(nested);
                else afterR.setEnd(contentEl, contentEl.childNodes.length);
                const trailing = afterR.toString().replace(/\u200B/g, '');
                if (!trailing || /^\s/.test(trailing)) {
                    textToInsert = textToInsert.slice(0, -1) + '\u00A0';
                }
            }
            const tn = document.createTextNode(textToInsert);
            clamped.insertNode(tn);
            this._placeCaret(tn, true);
        } else {
            this._ensureListItemEditableContent(li);
            const firstNested = contentEl.querySelector(':scope > ul, :scope > ol');
            const isNowEmpty = contentEl.childNodes.length === 1 && contentEl.firstChild.nodeName === 'BR';
            if (isNowEmpty) {
                this._placeCaret(contentEl, false);
            } else if (clamped.startContainer && contentEl.contains(clamped.startContainer)) {
                try {
                    const nr = document.createRange();
                    const off = clamped.startContainer.nodeType === Node.TEXT_NODE
                        ? Math.min(clamped.startOffset, clamped.startContainer.nodeValue.length)
                        : Math.min(clamped.startOffset, clamped.startContainer.childNodes.length);
                    nr.setStart(clamped.startContainer, off);
                    nr.collapse(true);
                    const sel = window.getSelection();
                    if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                } catch (_) {
                    if (firstNested) {
                        const nr = document.createRange();
                        nr.setStartBefore(firstNested);
                        nr.collapse(true);
                        const sel = window.getSelection();
                        if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                    } else {
                        this._placeCaret(contentEl, false);
                    }
                }
            } else if (firstNested) {
                const nr = document.createRange();
                nr.setStartBefore(firstNested);
                nr.collapse(true);
                const sel = window.getSelection();
                if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
            } else {
                this._placeCaret(contentEl, false);
            }
        }
        return true;
    },

    _handleListItemBackwardSelect(e, li, granularity) {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || typeof sel.modify !== 'function') return false;
        const bounds = this._getListItemEditableRange(li);
        const contentEl = this._getListItemContentEl(li);
        if (!bounds || !contentEl) return false;

        const origAnchorNode = sel.anchorNode;
        const origAnchorOffset = sel.anchorOffset;
        const origRange = sel.getRangeAt(0).cloneRange();

        e.preventDefault();
        sel.modify('extend', 'backward', granularity);
        if (sel.rangeCount === 0) return true;

        const nextRange = sel.getRangeAt(0);
        if (nextRange.compareBoundaryPoints(Range.START_TO_START, bounds) < 0 || !contentEl.contains(nextRange.startContainer)) {
            const safeAnchorNode = (origAnchorNode && contentEl.contains(origAnchorNode)) ? origAnchorNode : origRange.endContainer;
            const safeAnchorOffset = (origAnchorNode && contentEl.contains(origAnchorNode)) ? origAnchorOffset : origRange.endOffset;
            try {
                if (typeof sel.setBaseAndExtent === 'function' && contentEl.contains(safeAnchorNode)) {
                    sel.setBaseAndExtent(safeAnchorNode, safeAnchorOffset, bounds.startContainer, bounds.startOffset);
                } else {
                    sel.removeAllRanges();
                    sel.addRange(this._clampRangeToListItem(nextRange, li));
                }
            } catch (_) {
                sel.removeAllRanges();
                sel.addRange(this._clampRangeToListItem(nextRange, li));
            }
        }
        this.scheduleEditorToolbarUpdate();
        return true;
    },

    _handleListItemBackwardDelete(e, li, granularity) {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || typeof sel.modify !== 'function') return false;
        const origRange = sel.getRangeAt(0).cloneRange();
        const bounds = this._getListItemEditableRange(li);
        if (!bounds) return false;

        if (origRange.compareBoundaryPoints(Range.START_TO_START, bounds) <= 0) {
            e.preventDefault();
            return true;
        }

        e.preventDefault();
        sel.modify('extend', 'backward', granularity);
        if (sel.rangeCount === 0) return true;
        const delRange = this._clampRangeToListItem(sel.getRangeAt(0), li);
        if (delRange.compareBoundaryPoints(Range.END_TO_END, origRange) > 0) {
            delRange.setEnd(origRange.endContainer, origRange.endOffset);
        }
        if (delRange.collapsed) {
            sel.removeAllRanges();
            sel.addRange(origRange);
            return true;
        }
        this._pushEditorUndoSnapshot(true);
        this._replaceSelectionInListItem(li, delRange, null);
        this._ensureRootNormalized();
        this._afterEditorMutation(true);
        return true;
    },

    _getSelectedListItems(range) {
        const ed = this._getRichEditor();
        if (!ed || !range) return [];
        const startEl = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
        const endEl = range.endContainer.nodeType === Node.TEXT_NODE ? range.endContainer.parentNode : range.endContainer;
        const startLi = (startEl && typeof startEl.closest === 'function') ? startEl.closest('li') : null;
        const endLi = (endEl && typeof endEl.closest === 'function') ? endEl.closest('li') : null;

        if (range.collapsed) {
            return (startLi && ed.contains(startLi)) ? [startLi] : [];
        }
        if (startLi && endLi && startLi === endLi && ed.contains(startLi)) {
            return [startLi];
        }

        const candidates = Array.from(ed.querySelectorAll('li')).filter(li => {
            if (!range.intersectsNode(li)) return false;
            if (li === endLi && li !== startLi) {
                const contentEl = li.querySelector(':scope > .re-task-text') || li;
                if (contentEl.contains(range.endContainer)) {
                    const checkR = document.createRange();
                    checkR.selectNodeContents(contentEl);
                    checkR.setEnd(range.endContainer, range.endOffset);
                    if (!checkR.toString().replace(/\u200B/g, '') && !checkR.cloneContents().querySelector('.re-math-inline')) {
                        return false;
                    }
                }
            }
            return true;
        });

        const candidateSet = new Set(candidates);
        return candidates.filter(li => {
            let p = li.parentElement;
            while (p && p !== ed) {
                if (candidateSet.has(p)) return false;
                p = p.parentElement;
            }
            return true;
        });
    },

    _isCodeOrMathBlock(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
        return (el.tagName && el.tagName.toLowerCase() === 'pre') ||
            el.classList.contains('re-math-block');
    },

    _isNonTextBlock(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
        return (el.tagName && el.tagName.toLowerCase() === 'pre') ||
            el.classList.contains('re-math-block') ||
            el.classList.contains('re-hr-block') ||
            el.classList.contains('re-table-wrap');
    },

    _ensureEditableBeforeBlocks(container) {
        if (!container) return;
        const children = Array.from(container.children);
        for (let i = 0; i < children.length; i++) {
            const ch = children[i];
            if (this._isCodeOrMathBlock(ch)) {
                const prev = ch.previousElementSibling;
                if (!prev || this._isNonTextBlock(prev)) {
                    const p = document.createElement('p');
                    p.appendChild(document.createElement('br'));
                    container.insertBefore(p, ch);
                }
            }
        }
    },

    _ensureRootNormalized() {
        const ed = this._getRichEditor();
        if (!ed) return;

        // Wrap any bare text/inline nodes sitting directly under #rich-editor into <p>
        const blockTags = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'div', 'table', 'hr']);
        const toWrap = [];
        const children = Array.from(ed.childNodes);
        for (let i = 0; i < children.length; i++) {
            const ch = children[i];
            const isBlock = ch.nodeType === Node.ELEMENT_NODE && blockTags.has(ch.tagName.toLowerCase());
            if (!isBlock) {
                if (ch.nodeType === Node.TEXT_NODE && !ch.nodeValue) {
                    ch.remove();
                    continue;
                }
                toWrap.push(ch);
            } else if (toWrap.length > 0) {
                const p = document.createElement('p');
                ed.insertBefore(p, toWrap[0]);
                toWrap.forEach(n => p.appendChild(n));
                if (p.childNodes.length === 0) p.appendChild(document.createElement('br'));
                toWrap.length = 0;
            }
        }
        if (toWrap.length > 0) {
            const p = document.createElement('p');
            ed.insertBefore(p, toWrap[0]);
            toWrap.forEach(n => p.appendChild(n));
            if (p.childNodes.length === 0) p.appendChild(document.createElement('br'));
        }

        // Convert bare <hr> directly inside root
        Array.from(ed.children).forEach(ch => {
            if (ch.tagName && ch.tagName.toLowerCase() === 'hr' && window.FluxRichEditorCodec) {
                ed.replaceChild(window.FluxRichEditorCodec.createHrBlock(document), ch);
            }
        });

        // Always keep at least one editable paragraph
        if (ed.childNodes.length === 0) {
            const p = document.createElement('p');
            p.appendChild(document.createElement('br'));
            ed.appendChild(p);
        }

        // Ensure leading paragraph before non-editable initial blocks so user can always type above
        const first = ed.firstElementChild;
        if (first && (first.classList.contains('re-hr-block') || first.classList.contains('re-math-block') || first.classList.contains('re-table-wrap'))) {
            const p = document.createElement('p');
            p.appendChild(document.createElement('br'));
            ed.insertBefore(p, first);
        }

        // Ensure trailing paragraph after terminal blocks so user is never trapped
        const last = ed.lastElementChild;
        if (last && (last.tagName.toLowerCase() === 'pre' || last.tagName.toLowerCase() === 'blockquote' || last.classList.contains('re-hr-block') || last.classList.contains('re-math-block') || last.classList.contains('re-table-wrap'))) {
            const p = document.createElement('p');
            p.appendChild(document.createElement('br'));
            ed.appendChild(p);
        }

        // Ensure an editable paragraph before any leading or consecutive code/math block
        this._ensureEditableBeforeBlocks(ed);
        ed.querySelectorAll('blockquote').forEach(bq => this._ensureEditableBeforeBlocks(bq));

        // Never leave the caret stranded directly on #rich-editor itself
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && document.activeElement === ed) {
            const r = sel.getRangeAt(0);
            if (r.startContainer === ed && ed.firstElementChild) {
                const target = ed.children[Math.min(r.startOffset, ed.children.length - 1)] || ed.firstElementChild;
                this._placeCaret(target, false);
            }
        }

        this._updateEmptyState();
    },

    // --- UNDO / REDO ---

    _resetEditorHistory() {
        const ed = this._getRichEditor();
        this._reUndoStack = [];
        this._reRedoStack = [];
        this._reLastSnapTime = 0;
        this._reLastSnapWasForced = true;
        if (ed) {
            this._reUndoStack.push({
                html: ed.innerHTML,
                align: this.state.editingTextAlignment || 'left',
                caret: this._captureCaretState()
            });
        }
    },

    _pushEditorUndoSnapshot(force = false) {
        if (this._reIsApplyingHistory) return;
        const ed = this._getRichEditor();
        if (!ed) return;
        const now = Date.now();
        const html = ed.innerHTML;
        const align = this.state.editingTextAlignment || 'left';
        const top = this._reUndoStack[this._reUndoStack.length - 1];

        if (top && top.html === html && top.align === align) {
            if (force) this._reLastSnapWasForced = true;
            return;
        }

        const shouldCoalesce = !force && !this._reLastSnapWasForced &&
            top && this._reLastSnapTime > 0 && (now - this._reLastSnapTime) < 420 &&
            this._reUndoStack.length > 0;

        if (shouldCoalesce) {
            this._reUndoStack[this._reUndoStack.length - 1] = {
                html,
                align,
                caret: this._captureCaretState()
            };
            this._reRedoStack = [];
            return;
        }

        const wasForcedBoundary = this._reLastSnapWasForced;
        this._reUndoStack.push({
            html,
            align,
            caret: this._captureCaretState()
        });
        if (this._reUndoStack.length > this._reMaxHistory) {
            this._reUndoStack.shift();
        }
        this._reRedoStack = [];
        if (force) {
            this._reLastSnapWasForced = true;
            this._reLastSnapTime = now;
        } else if (wasForcedBoundary) {
            this._reLastSnapWasForced = false;
            this._reLastSnapTime = 0;
        } else {
            this._reLastSnapWasForced = false;
            this._reLastSnapTime = now;
        }
    },

    _dismissPopoversForHistory() {
        if (this._reEditingMathNode) {
            this._reEditingMathNode.classList.remove('is-editing');
        }
        this._reEditingMathNode = null;
        this._reMathIsNew = false;
        this._reEditingLinkNode = null;
        if (this.editorUI) {
            if (typeof this.editorUI.closeMathPopover === 'function') this.editorUI.closeMathPopover();
            if (typeof this.editorUI.closeLinkPopover === 'function') this.editorUI.closeLinkPopover();
        }
    },

    undoInEditor() {
        if (this._reUndoStack.length <= 1) return false;
        const ed = this._getRichEditor();
        if (!ed) return false;
        this._reIsApplyingHistory = true;
        this._dismissPopoversForHistory();
        this.clearInlineCodeExitState();
        try {
            const current = this._reUndoStack.pop();
            this._reRedoStack.push(current);
            const prev = this._reUndoStack[this._reUndoStack.length - 1];
            ed.innerHTML = prev.html;
            this.setTextAlignmentInEditor(prev.align || 'left', true);
            this._updateEmptyState();
            this._restoreCaretState(prev.caret);
            this._reLastSnapWasForced = true;
            this._reLastSnapTime = 0;
            this._afterEditorMutation(false);
        } finally {
            this._reIsApplyingHistory = false;
        }
        return true;
    },

    redoInEditor() {
        if (this._reRedoStack.length === 0) return false;
        const ed = this._getRichEditor();
        if (!ed) return false;
        this._reIsApplyingHistory = true;
        this._dismissPopoversForHistory();
        this.clearInlineCodeExitState();
        try {
            const next = this._reRedoStack.pop();
            this._reUndoStack.push(next);
            ed.innerHTML = next.html;
            this.setTextAlignmentInEditor(next.align || 'left', true);
            this._updateEmptyState();
            this._restoreCaretState(next.caret);
            this._reLastSnapWasForced = true;
            this._reLastSnapTime = 0;
            this._afterEditorMutation(false);
        } finally {
            this._reIsApplyingHistory = false;
        }
        return true;
    },

    _afterEditorMutation(recordUndo = true, forceUndo = false) {
        this._updateEmptyState();
        if (recordUndo) {
            this._pushEditorUndoSnapshot(forceUndo);
        }
        this.scheduleEditorToolbarUpdate();
        if (this.isEditorHeadingsOpen()) {
            this.renderEditorHeadingsList();
        }
        this.scheduleLiveTextPreview();
        this.scheduleRuntimeSnapshot(1000);
    },

    // --- ALIGNMENT, SPLIT, OPTIONS, KEYBOARD ---

    setTextAlignmentInEditor(align, skipPreviewRefresh = false) {
        const valid = (align === 'center' || align === 'right') ? align : 'left';
        this.state.editingTextAlignment = valid;
        this.editorUI.setTextAlignmentUI(valid);
        if (!skipPreviewRefresh && this.state.editingElementId) {
            this._pushEditorUndoSnapshot(true);
            this.scheduleLiveTextPreview(true);
            this.scheduleRuntimeSnapshot(1000);
        }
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
        if (!elId || !this._getRichEditor()) return;
        const el = this.whiteboard.elements.find(e => e.id === elId);
        if (!el || el.type !== 'text') return;

        if (this.whiteboard.liveEditingElement !== el) {
            this.whiteboard.liveEditingElement = el;
            this.whiteboard.invalidateStaticLayer();
        }

        const nextContent = this._serializeEditorContent();
        this._reLiveContentCache = nextContent;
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
        if (!elId || !this._getRichEditor()) return;
        const el = this.whiteboard.elements.find(e => e.id === elId);
        if (!el || el.type !== 'text') return;

        const isLowDetail = this.whiteboard.view.scale < this.whiteboard.config.lodThreshold;
        if (isLowDetail || !this.whiteboard.isElementInView(el)) {
            if (this._livePreviewTimer) {
                clearTimeout(this._livePreviewTimer);
                this._livePreviewTimer = null;
            }
            el._liveContent = this._serializeEditorContent();
            el._liveTextAlign = this.state.editingTextAlignment || 'left';
            el._liveDirty = true;
            return;
        }

        if (immediate) {
            if (this._livePreviewTimer) {
                clearTimeout(this._livePreviewTimer);
                this._livePreviewTimer = null;
            }
            this.syncLiveTextPreview(true);
            return;
        }

        if (this._livePreviewTimer) {
            clearTimeout(this._livePreviewTimer);
        }

        const hasMath = !!this._getRichEditor().querySelector('.re-math-inline, .re-math-block');
        const delay = hasMath ? 220 : 80;
        this._livePreviewTimer = setTimeout(() => {
            this._livePreviewTimer = null;
            if (this.isWhiteboardVisibleWithEditor() && this.state.editingElementId === el.id) {
                el._liveContent = this._serializeEditorContent();
                el._liveTextAlign = this.state.editingTextAlignment || 'left';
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

    setEditorSplitMode(mode) {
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

        requestAnimationFrame(() => {
            if (this.whiteboard) this.whiteboard.render();
        });
        setTimeout(() => {
            if (this.whiteboard) this.whiteboard.render();
        }, 280);
        this.scheduleRuntimeSnapshot(1000);
    },

    scheduleEditorKeyboardSync() {
        this.editorUI.scheduleEditorKeyboardSync();
    },

    updateEditorKeyboardViewport() {
        this.editorUI.updateEditorKeyboardViewport();
    },

    openEditorOptionsModal() {
        this.editorUI.openOptionsModal(this.state.editorCoverTopbar);
    },

    closeEditorOptionsModal() {
        this.editorUI.closeOptionsModal();
    },

    // --- HEADINGS INDEX ---

    isEditorHeadingsOpen() {
        return this.editorUI.isHeadingsOpen();
    },

    toggleEditorHeadingsPopover() {
        if (this.isEditorHeadingsOpen()) {
            this.closeEditorHeadingsPopover();
        } else {
            this.openEditorHeadingsPopover();
        }
    },

    openEditorHeadingsPopover() {
        if (this._reEditingMathNode) {
            this._reEditingMathNode.classList.remove('is-editing');
            this._reEditingMathNode = null;
        }
        this._reMathIsNew = false;
        this.renderEditorHeadingsList();
        this.editorUI.openHeadingsPopover();
    },

    closeEditorHeadingsPopover() {
        this.editorUI.closeHeadingsPopover();
    },

    renderEditorHeadingsList() {
        const ed = this._getRichEditor();
        if (!ed || !window.FluxRichEditorCodec) return;
        const headings = window.FluxRichEditorCodec.parseHeadingsFromDom(ed);
        const range = this._getSelectionRange();
        let activeIndex = -1;
        if (range) {
            const curEl = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
            for (let i = 0; i < headings.length; i++) {
                const pos = headings[i].element.compareDocumentPosition(curEl);
                if (headings[i].element.contains(curEl) || (pos & Node.DOCUMENT_POSITION_FOLLOWING)) {
                    activeIndex = i;
                } else {
                    break;
                }
            }
        }
        this.editorUI.renderHeadingsList(headings, activeIndex, (h) => this.jumpToEditorHeading(h));
    },

    jumpToEditorHeading(heading) {
        if (!heading || !heading.element) return;
        this.closeEditorHeadingsPopover();
        const el = heading.element;
        const ed = this._getRichEditor();
        if (ed) {
            try {
                ed.focus({ preventScroll: true });
            } catch (_) {
                ed.focus();
            }
        }
        this._placeCaret(el, false);
        try {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (_) {
            el.scrollIntoView(true);
        }
        this.scheduleEditorToolbarUpdate();
        this.scheduleEditorKeyboardSync();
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

    // --- OPEN / SAVE & CLOSE ---

    openEditor(options = {}) {
        const el = this.whiteboard.interaction.selectedElements[0];
        if (!el || el.type !== 'text') return;
        const skipAutoFocus = !!(options && options.skipAutoFocus);

        if (this.state.editingElementId && this.state.editingElementId !== el.id && this.isEditorOpen()) {
            this.saveAndCloseEditor();
        }

        this._clearRestoredCaretIndicator();
        this._reSavedRange = null;
        this._reLastTabHandledAt = 0;
        this._rePendingTabFromBeforeInput = false;
        this.clearInlineCodeExitState();
        this.state.editingElementId = el.id;
        const currentAlign = el.textAlign || 'left';
        this.setTextAlignmentInEditor(currentAlign, true);

        const defaultPlaceholder = (this.whiteboard && this.whiteboard.constructor.DEFAULT_TEXT_PLACEHOLDER)
            || "# New Text\nType **Markdown** or $LaTeX$ here...";
        const defaultPlainPlaceholder = (this.whiteboard && this.whiteboard.constructor.DEFAULT_PLAIN_PLACEHOLDER)
            || "New Text\nType here...";
        const isPlaceholder = !el.content || !el.content.trim() ||
            el.content === defaultPlaceholder || el.content === defaultPlainPlaceholder ||
            (this.whiteboard && typeof this.whiteboard.isDefaultPlaceholderContent === 'function' && this.whiteboard.isDefaultPlaceholderContent(el.content));

        const isPdfSplitOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden') && this.pdfViewer.isSplit();
        if (isPdfSplitOpen) {
            const oppositeMode = this.getOppositeSplitMode(this.pdfViewer.state.splitMode);
            this.setEditorSplitMode(oppositeMode);
        } else if (!this.isEditorSplit() && this.state.lastEditorSplitMode) {
            let targetSplitMode = this.state.lastEditorSplitMode;
            const isLandscape = window.innerWidth >= window.innerHeight;
            if (isLandscape && (targetSplitMode === 'top' || targetSplitMode === 'bottom')) {
                targetSplitMode = targetSplitMode === 'top' ? 'left' : 'right';
            } else if (!isLandscape && (targetSplitMode === 'left' || targetSplitMode === 'right')) {
                targetSplitMode = targetSplitMode === 'left' ? 'top' : 'bottom';
            }
            this.setEditorSplitMode(targetSplitMode);
        }

        this.setEditorCoverTopbar(this.state.editorCoverTopbar, false);
        const initialContent = isPlaceholder ? '' : el.content;
        const initialHtml = window.FluxRichEditorCodec
            ? window.FluxRichEditorCodec.markdownToHtml(initialContent)
            : '<p><br></p>';

        this.editorUI.showEditor({
            html: initialHtml,
            placeholder: t('editor.placeholder')
        });

        this._ensureRootNormalized();
        this._resetEditorHistory();
        this._reLiveContentCache = initialContent;
        this.focusEditorOverlay(this.dom.editorOverlay);
        this.updateEditorSplitIcon();

        if (this.isEditorSplit() && !isPdfSplitOpen) {
            if (this.state.boardActive) this.dom.toolbar.classList.remove('hidden');
            this.updateEditBar();
        } else {
            this.dom.editBar.classList.add('hidden');
            this.dom.toolbar.classList.add('hidden');
        }

        if (this.whiteboard) {
            this.whiteboard.setLiveEditingElement(el);
        }
        this.syncLiveTextPreview(true);
        this.updateEditorToolbarState();

        if (!skipAutoFocus) {
            setTimeout(() => {
                const ed = this._getRichEditor();
                if (ed && !this.editorUI.isMathPopoverOpen() && !this.editorUI.isLinkPopoverOpen()) {
                    try {
                        ed.focus({ preventScroll: true });
                    } catch (_) {
                        ed.focus();
                    }
                    if (ed.firstChild) {
                        this._placeCaret(ed.firstChild, false);
                    }
                }
                this.scheduleEditorKeyboardSync();
                this.updateEditorToolbarState();
            }, 80);
        }
        this.scheduleRuntimeSnapshot(1000);
    },

    // Backwards-compatible aliases
    openMarkdownEditor() { this.openEditor(); },
    saveAndCloseMarkdownEditor() { this.saveAndCloseEditor(); },

    saveAndCloseEditor() {
        // Apply any open math popover edits before closing
        if (this.editorUI && this.editorUI.isMathPopoverOpen()) {
            this.applyMathPopover(false);
        }
        if (this.editorUI && this.editorUI.isLinkPopoverOpen()) {
            this.closeLinkPopover();
        }
        if (this._livePreviewTimer) {
            clearTimeout(this._livePreviewTimer);
            this._livePreviewTimer = null;
        }
        const text = this._serializeEditorContent();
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
        this._clearRestoredCaretIndicator();
        this._reUndoStack = [];
        this._reRedoStack = [];
        this._reSavedRange = null;
        this._reLastTabHandledAt = 0;
        this._rePendingTabFromBeforeInput = false;
        this.clearInlineCodeExitState();
        this._reEditingMathNode = null;
        this._reEditingLinkNode = null;
        this.state.lastEditorSplitMode = this.state.editorSplitMode || null;
        this.state.editingElementId = null;
        this.editorUI.hideEditor();
        this.setEditorSplitMode(null);
        this.updateEditorKeyboardViewport();
        const isPdfFullOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden') && !this.pdfViewer.isSplit();
        if (!isPdfFullOpen && this.state.boardActive) {
            this.dom.toolbar.classList.remove('hidden');
        }
        this.updateEditBar();
        this.scheduleAutoSave();
    },

    // --- FORMULA (LaTeX) POPOVER ---

    _extractSelectionText(range) {
        if (!range || range.collapsed) return '';
        const frag = range.cloneContents();
        if (frag.querySelector && frag.querySelector('.re-math-inline, .re-math-block') && window.FluxRichEditorCodec) {
            const tmp = document.createElement('div');
            tmp.appendChild(frag);
            return window.FluxRichEditorCodec.domToMarkdown(tmp);
        }
        return range.toString();
    },

    openMathPopoverForNode(mathNode) {
        if (!mathNode) return;
        if (this._reEditingMathNode && this._reEditingMathNode !== mathNode) {
            this._reEditingMathNode.classList.remove('is-editing');
        }
        this._saveEditorSelection();
        this._reEditingMathNode = mathNode;
        this._reMathIsNew = false;
        this._reMathDisplayMode = mathNode.classList.contains('re-math-block');
        const tex = mathNode.getAttribute('data-tex') || '';
        mathNode.classList.add('is-editing');
        this.editorUI.openMathPopover({
            tex,
            displayMode: this._reMathDisplayMode,
            isNew: false
        });
    },

    openMathPopoverForNew(displayMode) {
        if (this._getCurrentCodeBlock()) return;
        this._saveEditorSelection();
        let initialTex = '';
        const range = this._getSelectionRange();
        if (range && !range.collapsed) {
            initialTex = range.toString().trim();
        }
        this._reEditingMathNode = null;
        this._reMathIsNew = true;
        this._reMathDisplayMode = !!displayMode;
        this.editorUI.openMathPopover({
            tex: initialTex,
            displayMode: this._reMathDisplayMode,
            isNew: true
        });
    },

    setMathPopoverMode(displayMode) {
        const refNode = this._reEditingMathNode || (this._reSavedRange ? this._reSavedRange.startContainer : null);
        const inTableCell = !!(refNode && this._getCurrentTableCell(refNode));
        this._reMathDisplayMode = inTableCell ? false : !!displayMode;
        this.editorUI.setMathModeUI(this._reMathDisplayMode);
        const tex = this.dom.editorMathInput ? this.dom.editorMathInput.value : '';
        this.editorUI.updateMathPreview(tex, this._reMathDisplayMode);
        if (this.dom.editorMathInput) this.dom.editorMathInput.focus();
    },

    insertBackslashInMathInput() {
        const inp = this.dom.editorMathInput;
        if (!inp) return;
        const s = inp.selectionStart || 0;
        const e = inp.selectionEnd || 0;
        inp.setRangeText('\\', s, e, 'end');
        inp.focus();
        this.editorUI.updateMathPreview(inp.value, this._reMathDisplayMode);
    },

    applyMathPopover(refocusEditor = true) {
        const ed = this._getRichEditor();
        const inp = this.dom.editorMathInput;
        if (!ed || !inp || !window.FluxRichEditorCodec) {
            this.closeMathPopover();
            return;
        }
        const tex = inp.value.trim();
        const existingNode = this._reEditingMathNode;
        const isNew = this._reMathIsNew;
        const inTableCell = !!(existingNode && this._getCurrentTableCell(existingNode)) ||
            !!(isNew && this._reSavedRange && this._getCurrentTableCell(this._reSavedRange.startContainer));
        const displayMode = inTableCell ? false : !!this._reMathDisplayMode;

        if (existingNode) existingNode.classList.remove('is-editing');
        this.editorUI.closeMathPopover();
        this._reEditingMathNode = null;
        this._reMathIsNew = false;

        if (!tex) {
            if (existingNode && existingNode.parentNode && ed.contains(existingNode)) {
                this._pushEditorUndoSnapshot(true);
                const parent = existingNode.parentNode;
                const next = existingNode.nextSibling;
                const prev = existingNode.previousSibling;
                existingNode.remove();
                if (parent !== ed && parent.childNodes.length === 0 &&
                    parent.tagName && /^(p|h[1-6]|li|td|th|span)$/.test(parent.tagName.toLowerCase())) {
                    parent.appendChild(document.createElement('br'));
                }
                this._ensureRootNormalized();
                if (refocusEditor) {
                    try { ed.focus({ preventScroll: true }); } catch (_) { ed.focus(); }
                    if (next && ed.contains(next) && !this._isNonEditableNode(next)) {
                        this._placeCaret(next, false);
                    } else if (prev && ed.contains(prev) && !this._isNonEditableNode(prev)) {
                        this._placeCaret(prev, true);
                    } else if (parent && ed.contains(parent) && parent !== ed && !this._isNonEditableNode(parent)) {
                        this._placeCaret(parent, false);
                    } else if (ed.firstChild) {
                        this._placeCaret(ed.firstChild, false);
                    }
                }
                this._afterEditorMutation(true, true);
            } else if (refocusEditor) {
                this._restoreEditorSelection();
            }
            return;
        }

        this._pushEditorUndoSnapshot(true);
        const newNode = window.FluxRichEditorCodec.createMathNode(tex, displayMode, document);

        if (!isNew && existingNode && existingNode.parentNode && ed.contains(existingNode)) {
            if (refocusEditor) {
                try { ed.focus({ preventScroll: true }); } catch (_) { ed.focus(); }
            }
            const wasBlock = existingNode.classList.contains('re-math-block');
            if (wasBlock === displayMode) {
                existingNode.replaceWith(newNode);
                if (refocusEditor) {
                    if (displayMode) this._placeCaretAfter(newNode);
                    else this._placeCaretAfterInlineAtom(newNode);
                }
            } else if (displayMode) {
                // Convert inline -> block safely by splitting enclosing block at existingNode
                const closestP = existingNode.closest('p, h1, h2, h3, h4, h5, h6');
                const closestLi = existingNode.closest('li');
                let afterFocusNode = null;

                if (closestLi && ed.contains(closestLi)) {
                    const parentList = closestLi.parentElement;
                    const textWrap = closestLi.querySelector(':scope > .re-task-text') || closestLi;
                    const nestedLists = Array.from(closestLi.children).filter(
                        c => c.tagName && (c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol')
                    );
                    nestedLists.forEach(nl => nl.remove());

                    const beforeRange = document.createRange();
                    beforeRange.setStart(textWrap, 0);
                    beforeRange.setEndBefore(existingNode);
                    const beforeFrag = beforeRange.extractContents();

                    const afterRange = document.createRange();
                    afterRange.setStartAfter(existingNode);
                    afterRange.setEnd(textWrap, textWrap.childNodes.length);
                    const afterFrag = afterRange.extractContents();

                    const beforeHas = !!(beforeFrag.textContent.replace(/\u200B/g, '').trim() || beforeFrag.querySelector('.re-math-inline'));
                    const afterHas = !!(afterFrag.textContent.replace(/\u200B/g, '').trim() || afterFrag.querySelector('.re-math-inline'));

                    if (parentList) {
                        const parentContainer = parentList.parentNode;
                        const parentNextSib = parentList.nextSibling;
                        const prevItems = [];
                        const nextItems = [];
                        let seen = false;
                        Array.from(parentList.children).forEach(ch => {
                            if (ch === closestLi) { seen = true; return; }
                            if (!seen) prevItems.push(ch);
                            else nextItems.push(ch);
                        });

                        let keepList = false;
                        if (beforeHas) {
                            keepList = true;
                            if (closestLi.getAttribute('data-task') === 'true') {
                                parentList.replaceChild(
                                    window.FluxRichEditorCodec.createTaskItem(closestLi.getAttribute('data-checked') === 'true', beforeFrag, [], document),
                                    closestLi
                                );
                            } else {
                                const kept = closestLi.cloneNode(false);
                                kept.appendChild(beforeFrag);
                                parentList.replaceChild(kept, closestLi);
                            }
                        } else if (prevItems.length > 0) {
                            keepList = true;
                            closestLi.remove();
                        } else {
                            parentList.remove();
                        }

                        const insertAfterList = [newNode];
                        if (afterHas) {
                            const afterP = document.createElement('p');
                            afterP.appendChild(afterFrag);
                            insertAfterList.push(afterP);
                            afterFocusNode = afterP;
                        }
                        nestedLists.forEach(nl => insertAfterList.push(nl));
                        if (nextItems.length > 0) {
                            const afterList = parentList.cloneNode(false);
                            nextItems.forEach(ni => afterList.appendChild(ni));
                            insertAfterList.push(afterList);
                        }

                        if (keepList && parentList.parentNode) {
                            let anchor = parentList;
                            insertAfterList.forEach(n => { anchor.after(n); anchor = n; });
                        } else if (parentContainer) {
                            insertAfterList.forEach(n => {
                                parentContainer.insertBefore(n, parentNextSib);
                            });
                        }
                    } else {
                        existingNode.replaceWith(newNode);
                    }
                } else if (closestP && ed.contains(closestP)) {
                    const beforeRange = document.createRange();
                    beforeRange.setStart(closestP, 0);
                    beforeRange.setEndBefore(existingNode);
                    const beforeFrag = beforeRange.extractContents();

                    const afterRange = document.createRange();
                    afterRange.setStartAfter(existingNode);
                    afterRange.setEnd(closestP, closestP.childNodes.length);
                    const afterFrag = afterRange.extractContents();

                    const beforeHas = !!(beforeFrag.textContent.replace(/\u200B/g, '').trim() || beforeFrag.querySelector('.re-math-inline'));
                    const afterHas = !!(afterFrag.textContent.replace(/\u200B/g, '').trim() || afterFrag.querySelector('.re-math-inline'));

                    const frag = document.createDocumentFragment();
                    if (beforeHas) {
                        const p1 = document.createElement(closestP.tagName.toLowerCase());
                        p1.appendChild(beforeFrag);
                        frag.appendChild(p1);
                    }
                    frag.appendChild(newNode);
                    if (afterHas) {
                        const p2 = document.createElement(closestP.tagName.toLowerCase());
                        p2.appendChild(afterFrag);
                        frag.appendChild(p2);
                        afterFocusNode = p2;
                    }
                    closestP.replaceWith(frag);
                } else {
                    existingNode.replaceWith(newNode);
                }

                if (!afterFocusNode && newNode.parentNode) {
                    const nextSib = newNode.nextElementSibling;
                    if (nextSib && nextSib.tagName.toLowerCase() === 'p') {
                        afterFocusNode = nextSib;
                    } else {
                        afterFocusNode = this._insertEmptyParagraphAfter(newNode);
                    }
                }
                this._ensureRootNormalized();
                if (refocusEditor && afterFocusNode) {
                    this._placeCaret(afterFocusNode, false);
                }
            } else {
                // Convert block -> inline safely
                const p = document.createElement('p');
                p.appendChild(newNode);
                existingNode.replaceWith(p);
                this._ensureRootNormalized();
                if (refocusEditor) this._placeCaretAfterInlineAtom(newNode);
            }
        } else {
            this._restoreEditorSelection();
            if (refocusEditor && document.activeElement !== ed) {
                try { ed.focus({ preventScroll: true }); } catch (_) { ed.focus(); }
            }
            const range = this._getSelectionRange();
            if (this._getCurrentCodeBlock(range ? range.startContainer : null)) {
                if (refocusEditor) this._restoreEditorSelection();
                return;
            }
            if (displayMode) {
                const innerBlock = range ? this._getClosestBlock(range.startContainer) : null;
                const innerTag = (innerBlock && innerBlock.tagName) ? innerBlock.tagName.toLowerCase() : '';
                if (innerTag === 'li') {
                    const targetContainer = innerBlock.querySelector(':scope > .re-task-text') || innerBlock;
                    const firstNested = targetContainer.querySelector(':scope > ul, :scope > ol');
                    if (firstNested) innerBlock.insertBefore(newNode, firstNested);
                    else innerBlock.appendChild(newNode);
                    if (refocusEditor) this._placeCaretAfter(newNode);
                } else if (innerBlock && innerTag === 'p' && !innerBlock.textContent.replace(/\u200B/g, '').trim() && !innerBlock.querySelector('.re-math-inline')) {
                    innerBlock.replaceWith(newNode);
                    const afterP = this._insertEmptyParagraphAfter(newNode);
                    this._ensureRootNormalized();
                    if (refocusEditor && afterP) this._placeCaret(afterP, false);
                } else if (innerBlock) {
                    innerBlock.after(newNode);
                    const afterP = this._insertEmptyParagraphAfter(newNode);
                    this._ensureRootNormalized();
                    if (refocusEditor && afterP) this._placeCaret(afterP, false);
                } else {
                    ed.appendChild(newNode);
                    const afterP = this._insertEmptyParagraphAfter(newNode);
                    this._ensureRootNormalized();
                    if (refocusEditor && afterP) this._placeCaret(afterP, false);
                }
            } else {
                if (range) {
                    const block = this._getClosestBlock(range.startContainer);
                    range.deleteContents();
                    if (block && this._removeLonePlaceholderBr(block)) {
                        range.setStart(block, 0);
                        range.collapse(true);
                    }
                    range.insertNode(newNode);
                    this._placeCaretAfterInlineAtom(newNode);
                } else {
                    const lastP = ed.lastElementChild && ed.lastElementChild.tagName.toLowerCase() === 'p'
                        ? ed.lastElementChild
                        : (() => { const p = document.createElement('p'); ed.appendChild(p); return p; })();
                    this._removeLonePlaceholderBr(lastP);
                    lastP.appendChild(newNode);
                    if (refocusEditor) this._placeCaretAfterInlineAtom(newNode);
                }
            }
        }

        this._afterEditorMutation(true, true);
    },

    deleteMathFromPopover() {
        const ed = this._getRichEditor();
        const node = this._reEditingMathNode;
        if (node) node.classList.remove('is-editing');
        this.editorUI.closeMathPopover();
        this._reEditingMathNode = null;
        this._reMathIsNew = false;

        if (node && node.parentNode && ed && ed.contains(node)) {
            this._pushEditorUndoSnapshot(true);
            const parent = node.parentNode;
            const next = node.nextSibling;
            const prev = node.previousSibling;
            node.remove();
            if (parent !== ed && parent.childNodes.length === 0 &&
                parent.tagName && /^(p|h[1-6]|li|td|th|span)$/.test(parent.tagName.toLowerCase())) {
                parent.appendChild(document.createElement('br'));
            }
            this._ensureRootNormalized();
            try { ed.focus({ preventScroll: true }); } catch (_) { ed.focus(); }
            if (next && ed.contains(next) && !this._isNonEditableNode(next)) {
                this._placeCaret(next, false);
            } else if (prev && ed.contains(prev) && !this._isNonEditableNode(prev)) {
                this._placeCaret(prev, true);
            } else if (parent && ed.contains(parent) && parent !== ed && !this._isNonEditableNode(parent)) {
                this._placeCaret(parent, false);
            } else if (ed.firstChild) {
                this._placeCaret(ed.firstChild, false);
            }
            this._afterEditorMutation(true, true);
        } else {
            this._restoreEditorSelection();
        }
    },

    closeMathPopover() {
        if (this._reEditingMathNode) {
            this._reEditingMathNode.classList.remove('is-editing');
            this._reEditingMathNode = null;
        }
        this._reMathIsNew = false;
        this.editorUI.closeMathPopover();
        this._restoreEditorSelection();
    },

    // --- LINK POPOVER ---

    openLinkPopoverForNode(linkNode) {
        if (!linkNode) return;
        if (this._reEditingMathNode) {
            this._reEditingMathNode.classList.remove('is-editing');
            this._reEditingMathNode = null;
        }
        this._reMathIsNew = false;
        this._saveEditorSelection();
        this._reEditingLinkNode = linkNode;
        const text = (linkNode.textContent || '').trim();
        const url = linkNode.getAttribute('data-href') || linkNode.getAttribute('href') || '';
        this.editorUI.openLinkPopover({ text, url, isExisting: true });
    },

    openLinkPopoverForNewOrSelection() {
        const ed = this._getRichEditor();
        if (!ed || this._getCurrentCodeBlock()) return;
        const range = this._getSelectionRange();
        if (range) {
            const el = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
            const existing = (el && typeof el.closest === 'function') ? el.closest('a') : null;
            if (existing && ed.contains(existing)) {
                this.openLinkPopoverForNode(existing);
                return;
            }
        }
        if (this._reEditingMathNode) {
            this._reEditingMathNode.classList.remove('is-editing');
            this._reEditingMathNode = null;
        }
        this._reMathIsNew = false;
        this._saveEditorSelection();
        this._reEditingLinkNode = null;
        const selectedText = range ? range.toString().trim() : '';
        const looksLikeUrl = /^(https?:\/\/|www\.)\S+$/i.test(selectedText);
        this.editorUI.openLinkPopover({
            text: looksLikeUrl ? '' : selectedText,
            url: looksLikeUrl ? selectedText : 'https://',
            isExisting: false
        });
    },

    applyLinkPopover() {
        const ed = this._getRichEditor();
        if (!ed) {
            this.closeLinkPopover();
            return;
        }
        const rawUrl = this.dom.editorLinkUrl ? this.dom.editorLinkUrl.value.trim() : '';
        const safeUrl = (typeof FluxMarkdownParser !== 'undefined' && FluxMarkdownParser.sanitizeLinkUrl)
            ? FluxMarkdownParser.sanitizeLinkUrl(rawUrl)
            : (rawUrl && /^https?:\/\//i.test(rawUrl) ? rawUrl : null);

        if (!safeUrl) {
            if (this.dom.editorLinkUrl) this.dom.editorLinkUrl.focus();
            return;
        }

        const label = (this.dom.editorLinkText ? this.dom.editorLinkText.value.trim() : '') || safeUrl;
        const existing = this._reEditingLinkNode;
        this.editorUI.closeLinkPopover();
        this._reEditingLinkNode = null;

        this._pushEditorUndoSnapshot(true);
        if (existing && existing.parentNode && ed.contains(existing)) {
            existing.href = safeUrl;
            existing.setAttribute('data-href', safeUrl);
            existing.setAttribute('rel', 'noopener noreferrer');
            existing.textContent = label;
            this._placeCaretAfter(existing);
        } else {
            this._restoreEditorSelection();
            const range = this._getSelectionRange();
            const a = document.createElement('a');
            a.href = safeUrl;
            a.setAttribute('data-href', safeUrl);
            a.setAttribute('rel', 'noopener noreferrer');
            a.textContent = label;
            if (range) {
                range.deleteContents();
                range.insertNode(a);
                this._placeCaretAfter(a);
            } else {
                const p = ed.lastElementChild || ed;
                p.appendChild(a);
                this._placeCaretAfter(a);
            }
        }
        try { ed.focus({ preventScroll: true }); } catch (_) { ed.focus(); }
        this._afterEditorMutation(true, true);
    },

    removeLinkFromPopover() {
        const ed = this._getRichEditor();
        const existing = this._reEditingLinkNode;
        this.editorUI.closeLinkPopover();
        this._reEditingLinkNode = null;
        if (existing && existing.parentNode && ed && ed.contains(existing)) {
            this._pushEditorUndoSnapshot(true);
            const textNode = document.createTextNode(existing.textContent || '');
            existing.replaceWith(textNode);
            this._placeCaret(textNode, true);
            try { ed.focus({ preventScroll: true }); } catch (_) { ed.focus(); }
            this._afterEditorMutation(true, true);
        }
    },

    openLinkFromPopover() {
        const rawUrl = this.dom.editorLinkUrl ? this.dom.editorLinkUrl.value.trim() : '';
        if (!rawUrl) return;
        if (this.whiteboard && typeof this.whiteboard.openExternalLink === 'function') {
            this.whiteboard.openExternalLink(rawUrl);
        } else {
            const safeUrl = FluxMarkdownParser.sanitizeLinkUrl(rawUrl);
            if (safeUrl) window.open(safeUrl, '_blank', 'noopener,noreferrer');
        }
    },

    closeLinkPopover() {
        this._reEditingLinkNode = null;
        this.editorUI.closeLinkPopover();
        this._restoreEditorSelection();
    },

    // --- TABLE OPERATIONS ---

    handleTableOperation(op) {
        const ed = this._getRichEditor();
        const cell = this._getCurrentTableCell();
        if (!ed || !cell) return;
        const row = cell.parentElement;
        const table = cell.closest('table');
        const wrap = cell.closest('.re-table-wrap');
        if (!row || !table || !wrap) return;

        const colIndex = Array.prototype.indexOf.call(row.children, cell);
        this._pushEditorUndoSnapshot(true);

        if (op === 'add-row') {
            const tbody = table.querySelector('tbody') || table.appendChild(document.createElement('tbody'));
            const colCount = (table.querySelector('thead > tr') || row).children.length;
            const newTr = document.createElement('tr');
            for (let c = 0; c < colCount; c++) {
                const td = document.createElement('td');
                const refCell = row.children[c];
                const align = refCell ? (refCell.getAttribute('data-align') || 'left') : 'left';
                td.setAttribute('data-align', align);
                td.style.textAlign = align;
                td.appendChild(document.createElement('br'));
                newTr.appendChild(td);
            }
            if (row.parentElement.tagName.toLowerCase() === 'thead') {
                tbody.insertBefore(newTr, tbody.firstChild);
            } else {
                row.after(newTr);
            }
            this._placeCaret(newTr.children[Math.min(colIndex, newTr.children.length - 1)], false);
        } else if (op === 'del-row') {
            const isHeader = row.parentElement.tagName.toLowerCase() === 'thead';
            const tbody = table.querySelector('tbody');
            if (!isHeader && tbody && tbody.children.length > 1) {
                const focusRow = row.nextElementSibling || row.previousElementSibling;
                row.remove();
                if (focusRow) {
                    this._placeCaret(focusRow.children[Math.min(colIndex, focusRow.children.length - 1)], false);
                }
            }
        } else if (op === 'add-col') {
            const allRows = table.querySelectorAll('tr');
            let focusCell = null;
            allRows.forEach(r => {
                const isH = r.parentElement.tagName.toLowerCase() === 'thead';
                const nc = document.createElement(isH ? 'th' : 'td');
                nc.setAttribute('data-align', 'left');
                nc.style.textAlign = 'left';
                nc.appendChild(document.createElement('br'));
                const ref = r.children[colIndex];
                if (ref) ref.after(nc);
                else r.appendChild(nc);
                if (r === row) focusCell = nc;
            });
            if (focusCell) this._placeCaret(focusCell, false);
        } else if (op === 'del-col') {
            const headRow = table.querySelector('thead > tr') || row;
            if (headRow.children.length > 1) {
                table.querySelectorAll('tr').forEach(r => {
                    if (r.children[colIndex]) r.children[colIndex].remove();
                });
                const nextIdx = Math.max(0, colIndex - 1);
                if (row.children[nextIdx]) this._placeCaret(row.children[nextIdx], false);
            }
        } else if (op === 'align-left' || op === 'align-center' || op === 'align-right') {
            const align = op.replace('align-', '');
            table.querySelectorAll('tr').forEach(r => {
                const c = r.children[colIndex];
                if (c) {
                    c.setAttribute('data-align', align);
                    c.style.textAlign = align;
                }
            });
        } else if (op === 'del-table') {
            const p = document.createElement('p');
            p.appendChild(document.createElement('br'));
            wrap.replaceWith(p);
            this._placeCaret(p, false);
            this.editorUI.updateTableBarState(false);
        }

        this._ensureRootNormalized();
        try { ed.focus({ preventScroll: true }); } catch (_) { ed.focus(); }
        this._afterEditorMutation(true, true);
    },

    _navigateTableCell(cell, direction) {
        const table = cell.closest('table');
        if (!table) return false;
        const cells = Array.from(table.querySelectorAll('th, td'));
        const idx = cells.indexOf(cell);
        if (idx === -1) return false;
        const targetIdx = idx + direction;
        if (targetIdx >= 0 && targetIdx < cells.length) {
            this._placeCaret(cells[targetIdx], true);
            return true;
        }
        if (direction > 0 && targetIdx >= cells.length) {
            // Auto-append a new row when pressing Tab in the last cell (Word behavior!)
            this.handleTableOperation('add-row');
            const updatedCells = Array.from(table.querySelectorAll('th, td'));
            if (updatedCells.length > cells.length && updatedCells[idx + 1]) {
                this._placeCaret(updatedCells[idx + 1], false);
            }
            return true;
        }
        return true;
    },

    // --- FORMATTING COMMANDS ---

    clearInlineCodeExitState() {
        this._reExitInlineCode = null;
        this._reExitInlineCodeSnapshot = null;
    },

    _isAtEndOfInlineCode(range, codeEl) {
        if (!range || !range.collapsed || !codeEl || !codeEl.contains(range.startContainer)) return false;
        const afterR = document.createRange();
        afterR.setStart(range.startContainer, range.startOffset);
        afterR.setEnd(codeEl, codeEl.childNodes.length);
        return afterR.toString().replace(/\u200B/g, '') === '';
    },

    _isAtInlineCodeExitPoint(range, codeEl) {
        const ed = this._getRichEditor();
        if (!ed || !range || !range.collapsed || !codeEl || !ed.contains(codeEl)) return false;

        // Browser snapped caret back to the end inside <code>
        if (this._isAtEndOfInlineCode(range, codeEl)) return true;

        // Caret sits in parent right after <code>
        const parent = codeEl.parentNode;
        if (!parent) return false;
        const codeIdx = Array.prototype.indexOf.call(parent.childNodes, codeEl);
        if (range.startContainer === parent && range.startOffset === codeIdx + 1) return true;

        // Caret sits at boundary of nextSibling text node or inside a ZWSP-only placeholder
        const next = codeEl.nextSibling;
        if (next && next.nodeType === Node.TEXT_NODE && range.startContainer === next) {
            if (range.startOffset === 0 || /^\u200B+$/.test(next.nodeValue || '')) return true;
            if (/^\u200B+$/.test(next.nodeValue.slice(0, range.startOffset))) return true;
        }
        return false;
    },

    _syncInlineCodeExitState() {
        if (!this._reExitInlineCode) return;
        const range = this._getSelectionRange();
        if (!range || !this._isAtInlineCodeExitPoint(range, this._reExitInlineCode)) {
            this.clearInlineCodeExitState();
        }
    },

    _exitInlineCode(codeEl) {
        const ed = this._getRichEditor();
        if (!ed || !codeEl || !ed.contains(codeEl)) return;

        // Remove empty <code> instead of leaving a ghost node
        const cleanText = (codeEl.textContent || '').replace(/\u200B/g, '');
        if (!cleanText) {
            const parent = codeEl.parentNode;
            if (!parent) return;
            const idx = Array.prototype.indexOf.call(parent.childNodes, codeEl);
            codeEl.remove();
            const nr = document.createRange();
            if (parent.childNodes.length === 0) {
                parent.appendChild(document.createElement('br'));
                nr.setStart(parent, 0);
            } else {
                const prev = parent.childNodes[idx - 1];
                const next = parent.childNodes[idx];
                if (prev && prev.nodeType === Node.TEXT_NODE) {
                    nr.setStart(prev, prev.nodeValue.length);
                } else if (next && next.nodeType === Node.TEXT_NODE) {
                    nr.setStart(next, 0);
                } else {
                    nr.setStart(parent, Math.min(idx, parent.childNodes.length));
                }
            }
            nr.collapse(true);
            const sel = window.getSelection();
            if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
            this.clearInlineCodeExitState();
            return;
        }

        // Trim trailing ZWSP inside <code> so exit snapshot matches cleanly
        const last = codeEl.lastChild;
        if (last && last.nodeType === Node.TEXT_NODE && /\u200B+$/.test(last.nodeValue)) {
            last.nodeValue = last.nodeValue.replace(/\u200B+$/, '');
        }

        // Place caret in a text node strictly after <code>
        const after = codeEl.nextSibling;
        if (after && after.nodeType === Node.TEXT_NODE) {
            if (/^\u200B+$/.test(after.nodeValue || '')) {
                this._placeCaret(after, true);
            } else {
                const nr = document.createRange();
                nr.setStart(after, 0);
                nr.collapse(true);
                const sel = window.getSelection();
                if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
            }
        } else {
            const zw = document.createTextNode('\u200B');
            codeEl.after(zw);
            this._placeCaret(zw, true);
        }

        this._reExitInlineCode = codeEl;
        this._reExitInlineCodeSnapshot = codeEl.textContent || '';
        this._saveEditorSelection();
    },

    _insertTextAfterInlineCode(codeEl, rawData) {
        if (!codeEl || !codeEl.parentNode || !rawData) return false;
        const after = codeEl.nextSibling;
        let targetTextNode = null;
        let trailingText = '';

        if (after && after.nodeType === Node.TEXT_NODE) {
            if (/^\u200B+$/.test(after.nodeValue || '')) {
                after.nodeValue = '';
            } else {
                after.nodeValue = (after.nodeValue || '').replace(/^\u200B+/, '');
            }
            targetTextNode = after;
            trailingText = after.nodeValue;
        } else {
            targetTextNode = document.createTextNode('');
            codeEl.after(targetTextNode);
        }

        if (!trailingText) {
            let sib = targetTextNode.nextSibling;
            while (sib) {
                const t = (sib.textContent || '').replace(/\u200B/g, '');
                if (t.length > 0) {
                    trailingText = t;
                    break;
                }
                if (sib.nodeType === Node.ELEMENT_NODE && sib.tagName === 'BR') break;
                sib = sib.nextSibling;
            }
        }

        // Prevent trailing/consecutive spaces from visually collapsing inside contenteditable
        let textToInsert = rawData;
        if (textToInsert.endsWith(' ') && (!trailingText || /^\s/.test(trailingText))) {
            textToInsert = textToInsert.slice(0, -1) + '\u00A0';
        }
        textToInsert = textToInsert.replace(/ {2,}/g, (m) => m.slice(0, -1) + '\u00A0');

        targetTextNode.nodeValue = textToInsert + targetTextNode.nodeValue;
        const nr = document.createRange();
        nr.setStart(targetTextNode, textToInsert.length);
        nr.collapse(true);
        const sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(nr);
        }
        return true;
    },

    _flushLeakedInlineCodeSuffix() {
        const ed = this._getRichEditor();
        const codeEl = this._reExitInlineCode;
        const snapshot = this._reExitInlineCodeSnapshot;
        if (!ed || !codeEl || !ed.contains(codeEl) || snapshot === null) {
            this.clearInlineCodeExitState();
            return false;
        }
        const curText = codeEl.textContent || '';
        if (curText.length > snapshot.length && curText.startsWith(snapshot)) {
            const extra = curText.slice(snapshot.length);
            const last = codeEl.lastChild;
            if (last && last.nodeType === Node.TEXT_NODE && last.nodeValue.length >= extra.length && last.nodeValue.endsWith(extra)) {
                last.nodeValue = last.nodeValue.slice(0, last.nodeValue.length - extra.length);
                this._insertTextAfterInlineCode(codeEl, extra);
                this.clearInlineCodeExitState();
                return true;
            }
        }
        this.clearInlineCodeExitState();
        return false;
    },

    handleEditorCompositionEnd() {
        if (!this._reExitInlineCode) return;
        if (this._flushLeakedInlineCodeSuffix()) {
            this._ensureRootNormalized();
            this._afterEditorMutation(true);
        }
    },

    _toggleInlineCode() {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range || this._getCurrentCodeBlock()) return;

        const el = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
        const existingCode = (el && typeof el.closest === 'function') ? el.closest('code') : null;
        if (existingCode && ed.contains(existingCode)) {
            if (range.collapsed) {
                // If user already toggled inline code off here (button looks inactive) and WebKit
                // snapped the caret back to the end of <code>, start a fresh inline code span after it.
                if (this._reExitInlineCode === existingCode && this._isAtEndOfInlineCode(range, existingCode)) {
                    this.clearInlineCodeExitState();
                    const code = document.createElement('code');
                    const zw = document.createTextNode('\u200B');
                    code.appendChild(zw);
                    existingCode.after(code);
                    this._placeCaret(zw, true);
                    return;
                }
                this._exitInlineCode(existingCode);
            } else {
                this.clearInlineCodeExitState();
                const txt = document.createTextNode(existingCode.textContent || '');
                existingCode.replaceWith(txt);
                this._placeCaret(txt, true);
            }
            return;
        }

        this.clearInlineCodeExitState();
        if (range.collapsed) {
            const block = this._getClosestBlock(range.startContainer);
            if (block && this._removeLonePlaceholderBr(block)) {
                range.setStart(block, 0);
                range.collapse(true);
            }
            const code = document.createElement('code');
            const zw = document.createTextNode('\u200B');
            code.appendChild(zw);
            range.insertNode(code);
            this._placeCaret(zw, true);
        } else {
            const code = document.createElement('code');
            code.textContent = this._extractSelectionText(range);
            range.deleteContents();
            range.insertNode(code);
            this._placeCaretAfter(code);
        }
    },

    _toggleHeadingLevel(level) {
        const ed = this._getRichEditor();
        if (!ed) return;
        const range = this._getSelectionRange();
        if (!range || this._getCurrentTableCell() || this._getCurrentCodeBlock()) return;

        const blocks = this._getSelectedTopBlocks();
        if (blocks.length === 0) return;

        const targetTag = `h${level}`;
        const allSame = blocks.every(b => b.nodeType === Node.ELEMENT_NODE && b.tagName.toLowerCase() === targetTag);

        let lastNew = null;
        blocks.forEach(b => {
            if (b.nodeType !== Node.ELEMENT_NODE) return;
            const t = b.tagName.toLowerCase();
            if (t === 'div' && (b.classList.contains('re-hr-block') || b.classList.contains('re-math-block') || b.classList.contains('re-table-wrap'))) {
                return;
            }
            if (t === 'ul' || t === 'ol' || t === 'pre' || t === 'blockquote') return;

            const newTag = allSame ? 'p' : targetTag;
            const nextEl = document.createElement(newTag);
            while (b.firstChild) nextEl.appendChild(b.firstChild);
            if (nextEl.childNodes.length === 0) nextEl.appendChild(document.createElement('br'));
            b.replaceWith(nextEl);
            lastNew = nextEl;
        });

        if (lastNew) {
            this._placeCaret(lastNew, true);
        }
    },

    _convertBlockToList(listMode) {
        const ed = this._getRichEditor();
        if (!ed || !window.FluxRichEditorCodec) return;
        const range = this._getSelectionRange();
        if (!range || this._getCurrentTableCell() || this._getCurrentCodeBlock()) return;

        const curLi = (range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer).closest?.('li');
        if (curLi && ed.contains(curLi)) {
            const parentList = curLi.parentElement;
            if (!parentList) return;
            const isOrdered = parentList.tagName.toLowerCase() === 'ol';
            const isTaskList = parentList.classList.contains('re-task-list') || curLi.getAttribute('data-task') === 'true';

            const sameMode = (listMode === 'ordered-list' && isOrdered) ||
                (listMode === 'list' && !isOrdered && !isTaskList) ||
                (listMode === 'task' && isTaskList);

            if (sameMode) {
                this._unwrapListItemToParagraph(curLi, true, true);
                return;
            }

            // Convert entire list or item cleanly to requested list type
            const targetTag = listMode === 'ordered-list' ? 'ol' : 'ul';
            const newList = document.createElement(targetTag);
            if (listMode === 'task') newList.classList.add('re-task-list');

            Array.from(parentList.children).forEach(li => {
                if (!li.tagName || li.tagName.toLowerCase() !== 'li') return;
                const nested = Array.from(li.children).filter(c => c.tagName && (c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol'));
                const frag = document.createDocumentFragment();
                const existingTextWrap = li.querySelector(':scope > .re-task-text');
                if (existingTextWrap) {
                    while (existingTextWrap.firstChild) frag.appendChild(existingTextWrap.firstChild);
                } else {
                    Array.from(li.childNodes).forEach(c => {
                        if (c.nodeType === Node.ELEMENT_NODE && (c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol' || c.classList.contains('re-task-check-wrap'))) return;
                        frag.appendChild(c);
                    });
                }

                if (listMode === 'task') {
                    const checked = li.getAttribute('data-checked') === 'true';
                    newList.appendChild(window.FluxRichEditorCodec.createTaskItem(checked, frag, nested, document));
                } else {
                    const newLi = document.createElement('li');
                    if (frag.childNodes.length > 0) newLi.appendChild(frag);
                    else newLi.appendChild(document.createElement('br'));
                    nested.forEach(n => newLi.appendChild(n));
                    newList.appendChild(newLi);
                }
            });

            parentList.replaceWith(newList);
            const firstItem = newList.firstElementChild;
            if (firstItem) {
                const target = firstItem.querySelector('.re-task-text') || firstItem;
                this._placeCaret(target, true);
            }
            return;
        }

        const blocks = this._getSelectedTopBlocks();
        if (blocks.length === 0) return;

        const targetTag = listMode === 'ordered-list' ? 'ol' : 'ul';
        const newList = document.createElement(targetTag);
        if (listMode === 'task') newList.classList.add('re-task-list');

        let anchor = null;
        let lastFocusTarget = null;
        blocks.forEach(b => {
            if (b.nodeType !== Node.ELEMENT_NODE) return;
            const t = b.tagName.toLowerCase();
            if (t === 'div' && (b.classList.contains('re-hr-block') || b.classList.contains('re-math-block') || b.classList.contains('re-table-wrap'))) {
                return;
            }
            if (t === 'ul' || t === 'ol' || t === 'pre' || t === 'blockquote') return;

            if (!anchor) {
                anchor = b;
                b.before(newList);
            }
            const frag = document.createDocumentFragment();
            while (b.firstChild) frag.appendChild(b.firstChild);
            b.remove();

            if (listMode === 'task') {
                const ti = window.FluxRichEditorCodec.createTaskItem(false, frag, [], document);
                newList.appendChild(ti);
                lastFocusTarget = ti.querySelector('.re-task-text');
            } else {
                const li = document.createElement('li');
                if (frag.childNodes.length > 0) li.appendChild(frag);
                else li.appendChild(document.createElement('br'));
                newList.appendChild(li);
                lastFocusTarget = li;
            }
        });

        if (newList.children.length === 0) {
            newList.remove();
            return;
        }
        if (lastFocusTarget) this._placeCaret(lastFocusTarget, true);
    },

    _unwrapListItemToParagraph(li, preserveSelection = true, toRoot = false) {
        const ed = this._getRichEditor();
        if (!li || !li.parentElement) return null;
        const savedSel = preserveSelection ? this._saveLiveRangeOffsets() : null;

        if (toRoot && ed) {
            // Lift the list item out of all ancestor nested lists up to the outermost list level
            let safety = 0;
            while (safety++ < 50) {
                const curParentList = li.parentElement;
                if (!curParentList || !curParentList.parentElement) break;
                const grandLi = curParentList.parentElement.closest
                    ? curParentList.parentElement.closest('li')
                    : null;
                if (!grandLi || !ed.contains(grandLi)) break;
                this._indentListItem(li, -1, false);
            }
        }

        const parentList = li.parentElement;
        if (!parentList) return null;

        const nestedLists = Array.from(li.children).filter(
            c => c.tagName && (c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol')
        );
        const p = document.createElement('p');
        const textWrap = li.querySelector(':scope > .re-task-text');
        if (textWrap) {
            while (textWrap.firstChild) p.appendChild(textWrap.firstChild);
        } else {
            Array.from(li.childNodes).forEach(c => {
                if (c.nodeType === Node.ELEMENT_NODE && (c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol' || c.classList.contains('re-task-check-wrap'))) return;
                p.appendChild(c);
            });
        }
        if (p.childNodes.length === 0) p.appendChild(document.createElement('br'));

        const prevItems = [];
        const nextItems = [];
        let seen = false;
        Array.from(parentList.children).forEach(child => {
            if (child === li) { seen = true; return; }
            if (!seen) prevItems.push(child);
            else nextItems.push(child);
        });

        const afterNodes = [p];
        nestedLists.forEach(nl => afterNodes.push(nl));
        if (nextItems.length > 0) {
            const lastNested = nestedLists.length > 0 ? nestedLists[nestedLists.length - 1] : null;
            const canMerge = lastNested &&
                lastNested.tagName.toLowerCase() === parentList.tagName.toLowerCase() &&
                lastNested.classList.contains('re-task-list') === parentList.classList.contains('re-task-list');
            if (canMerge) {
                nextItems.forEach(ni => lastNested.appendChild(ni));
            } else {
                const afterList = parentList.cloneNode(false);
                nextItems.forEach(ni => afterList.appendChild(ni));
                afterNodes.push(afterList);
            }
        }

        let anchor = parentList;
        afterNodes.forEach(n => {
            anchor.after(n);
            anchor = n;
        });

        if (prevItems.length === 0) {
            parentList.remove();
        } else {
            li.remove();
        }

        if (preserveSelection && !(savedSel && this._restoreLiveRangeOffsets(savedSel))) {
            this._placeCaret(p, false);
        }
        return p;
    },

    _indentListItem(li, direction, preserveSelection = true) {
        const ed = this._getRichEditor();
        if (!li || !ed) return false;
        const parentList = li.parentElement;
        if (!parentList) return false;

        const savedSel = preserveSelection ? this._saveLiveRangeOffsets() : null;
        const isTask = li.getAttribute('data-task') === 'true' || li.classList.contains('re-task-item');

        const ensureContentTarget = () => {
            const target = li.querySelector(':scope > .re-task-text') || li;
            const hasOwnContent = Array.from(target.childNodes).some(ch => {
                if (ch.nodeType === Node.TEXT_NODE) return ch.nodeValue.length > 0;
                if (ch.nodeType === Node.ELEMENT_NODE) {
                    const ct = ch.tagName.toLowerCase();
                    return ct !== 'ul' && ct !== 'ol';
                }
                return false;
            });
            if (!hasOwnContent) {
                const br = document.createElement('br');
                const nested = target.querySelector(':scope > ul, :scope > ol');
                if (nested) target.insertBefore(br, nested);
                else target.appendChild(br);
            }
            return target;
        };

        const restoreOrFocus = () => {
            if (savedSel && this._restoreLiveRangeOffsets(savedSel)) return;
            const target = ensureContentTarget();
            const firstNested = target.querySelector(':scope > ul, :scope > ol');
            if (target.childNodes.length === 1 && target.firstChild.nodeName === 'BR') {
                this._placeCaret(target, false);
            } else if (firstNested) {
                const r = document.createRange();
                r.setStartBefore(firstNested);
                r.collapse(true);
                const sel = window.getSelection();
                if (sel) { sel.removeAllRanges(); sel.addRange(r); }
            } else {
                this._placeCaret(target, true);
            }
        };

        if (direction > 0) {
            const prevLi = li.previousElementSibling;
            if (!prevLi || !prevLi.tagName || prevLi.tagName.toLowerCase() !== 'li') return true;
            let subList = prevLi.querySelector(':scope > ul, :scope > ol');
            if (!subList) {
                subList = document.createElement(parentList.tagName.toLowerCase());
                if (isTask || parentList.classList.contains('re-task-list')) {
                    subList.classList.add('re-task-list');
                }
                prevLi.appendChild(subList);
            }
            subList.appendChild(li);
            ensureContentTarget();
            if (preserveSelection) restoreOrFocus();
            return true;
        } else {
            const grandLi = parentList.parentElement && parentList.parentElement.tagName && parentList.parentElement.tagName.toLowerCase() === 'li'
                ? parentList.parentElement
                : null;
            if (grandLi && ed.contains(grandLi)) {
                // Adopt any following siblings in parentList so visual order stays intact
                const followingSiblings = [];
                let sib = li.nextElementSibling;
                while (sib) {
                    followingSiblings.push(sib);
                    sib = sib.nextElementSibling;
                }
                if (followingSiblings.length > 0) {
                    let ownSubList = li.querySelector(':scope > ul, :scope > ol');
                    if (!ownSubList) {
                        ownSubList = document.createElement(parentList.tagName.toLowerCase());
                        if (parentList.classList.contains('re-task-list')) {
                            ownSubList.classList.add('re-task-list');
                        }
                        li.appendChild(ownSubList);
                    }
                    followingSiblings.forEach(s => ownSubList.appendChild(s));
                }
                grandLi.after(li);
                if (parentList.children.length === 0) parentList.remove();
                ensureContentTarget();
                if (preserveSelection) restoreOrFocus();
                return true;
            }
            const p = this._unwrapListItemToParagraph(li, preserveSelection);
            return p || true;
        }
    },

    _applyIndent(direction) {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range) return;

        // 1. Inside Table -> navigate cells
        const cell = this._getCurrentTableCell();
        if (cell) {
            this._navigateTableCell(cell, direction > 0 ? 1 : -1);
            return;
        }

        // 2. Inside Code Block -> insert/remove 4 spaces
        const codeBlock = this._getCurrentCodeBlock();
        if (codeBlock) {
            const codeEl = codeBlock.querySelector('code') || codeBlock;
            const sel = window.getSelection();
            if (direction > 0) {
                if (codeEl.childNodes.length === 1 && codeEl.firstChild.nodeName === 'BR') {
                    codeEl.firstChild.remove();
                    range.setStart(codeEl, 0);
                    range.collapse(true);
                } else {
                    range.deleteContents();
                }
                const spaces = document.createTextNode('    ');
                range.insertNode(spaces);
                const preR = document.createRange();
                preR.selectNodeContents(codeEl);
                preR.setEnd(spaces, spaces.nodeValue.length);
                const caretOffset = preR.toString().length;
                codeEl.normalize();
                const walker = document.createTreeWalker(codeEl, NodeFilter.SHOW_TEXT, null);
                let acc = 0;
                let n;
                while ((n = walker.nextNode())) {
                    if (acc + n.nodeValue.length >= caretOffset) {
                        const nr = document.createRange();
                        nr.setStart(n, caretOffset - acc);
                        nr.collapse(true);
                        if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                        break;
                    }
                    acc += n.nodeValue.length;
                }
            } else {
                const preR = document.createRange();
                preR.selectNodeContents(codeEl);
                preR.setEnd(range.startContainer, range.startOffset);
                const caretOffset = preR.toString().length;
                codeEl.normalize();
                const fullText = codeEl.textContent || '';
                const lineStart = fullText.lastIndexOf('\n', caretOffset - 1) + 1;
                const lead = fullText.slice(lineStart).match(/^(?: {1,4}|\t)/);
                if (lead) {
                    const removeLen = lead[0].length;
                    const newText = fullText.slice(0, lineStart) + fullText.slice(lineStart + removeLen);
                    codeEl.textContent = newText;
                    const nextOffset = caretOffset <= lineStart ? lineStart : Math.max(lineStart, caretOffset - removeLen);
                    const tn = codeEl.firstChild;
                    if (tn && tn.nodeType === Node.TEXT_NODE) {
                        const nr = document.createRange();
                        nr.setStart(tn, Math.min(nextOffset, tn.nodeValue.length));
                        nr.collapse(true);
                        if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                    } else {
                        codeEl.appendChild(document.createElement('br'));
                        this._placeCaret(codeEl, false);
                    }
                }
            }
            return;
        }

        // 3. Inside List Item(s) -> nest/outdent (supports single & multi-item selections)
        const selectedLis = this._getSelectedListItems(range);
        if (selectedLis.length === 1) {
            this._indentListItem(selectedLis[0], direction, true);
            return;
        }
        if (selectedLis.length > 1) {
            const savedSel = this._saveLiveRangeOffsets();
            let lastUnwrappedP = null;
            if (direction > 0) {
                selectedLis.forEach(item => this._indentListItem(item, 1, false));
            } else {
                for (let i = selectedLis.length - 1; i >= 0; i--) {
                    const res = this._indentListItem(selectedLis[i], -1, false);
                    if (res && res.nodeType === Node.ELEMENT_NODE) {
                        lastUnwrappedP = res;
                    }
                }
            }
            if (!this._restoreLiveRangeOffsets(savedSel)) {
                const fallbackLi = selectedLis.find(item => ed.contains(item));
                if (fallbackLi) {
                    this._placeCaret(fallbackLi.querySelector(':scope > .re-task-text') || fallbackLi, false);
                } else if (lastUnwrappedP && ed.contains(lastUnwrappedP)) {
                    this._placeCaret(lastUnwrappedP, false);
                } else if (ed.firstElementChild) {
                    this._placeCaret(ed.firstElementChild, false);
                }
            }
            return;
        }

        // 4. Normal paragraph / heading -> 4 non-breaking spaces at block start (Word-style indent/outdent)
        const block = this._getClosestBlock(range.startContainer) || this._getTopLevelBlock(range.startContainer);
        if (!block || (block.classList && (block.classList.contains('re-hr-block') || block.classList.contains('re-math-block') || block.classList.contains('re-table-wrap')))) {
            return;
        }

        const isEditableTextNode = (n) => {
            if (!n || n.nodeType !== Node.TEXT_NODE || !n.nodeValue || n.nodeValue.length === 0) return false;
            const p = n.parentElement;
            if (!p || p.closest('[contenteditable="false"]')) return false;
            return true;
        };

        const findFirstEditableTextNode = (root) => {
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
            let n;
            while ((n = walker.nextNode())) {
                if (isEditableTextNode(n)) return n;
            }
            return null;
        };

        const isSpecialInlineFirst = (root) => {
            const first = root.firstChild;
            if (!first || first.nodeType !== Node.ELEMENT_NODE) return false;
            const t = first.tagName.toLowerCase();
            return t === 'code' || t === 'a' || first.getAttribute('contenteditable') === 'false';
        };

        const isInsideSpecialInline = (n) => {
            const p = n && n.parentElement;
            if (!p) return false;
            const el = p.closest('code, a, [contenteditable="false"]');
            return !!(el && block.contains(el));
        };

        if (direction > 0) {
            const pad = '\u00A0\u00A0\u00A0\u00A0';
            if (isSpecialInlineFirst(block)) {
                const tn = document.createTextNode(pad);
                const wasAtBlockStart = range.startContainer === block && range.startOffset === 0;
                block.prepend(tn);
                if (wasAtBlockStart) this._placeCaret(tn, true);
                return;
            }
            const firstTxt = findFirstEditableTextNode(block);
            if (firstTxt && !isInsideSpecialInline(firstTxt)) {
                const wasCaretInFirst = range.startContainer === firstTxt;
                const wasAtBlockStart = range.startContainer === block && range.startOffset === 0;
                const oldOff = range.startOffset;
                firstTxt.nodeValue = pad + firstTxt.nodeValue;
                if (wasCaretInFirst) {
                    const nr = document.createRange();
                    nr.setStart(firstTxt, oldOff + pad.length);
                    nr.collapse(true);
                    const sel = window.getSelection();
                    if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                } else if (wasAtBlockStart) {
                    const nr = document.createRange();
                    nr.setStart(firstTxt, pad.length);
                    nr.collapse(true);
                    const sel = window.getSelection();
                    if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                }
            } else {
                const br = block.querySelector('br');
                if (br && block.childNodes.length === 1) br.remove();
                const tn = document.createTextNode(pad);
                block.prepend(tn);
                this._placeCaret(tn, true);
            }
        } else {
            const firstTxt = findFirstEditableTextNode(block);
            if (firstTxt && !isInsideSpecialInline(firstTxt)) {
                const m = firstTxt.nodeValue.match(/^[ \u00A0]{1,4}/);
                if (m) {
                    const removeLen = m[0].length;
                    const wasCaretInFirst = range.startContainer === firstTxt;
                    const oldOff = range.startOffset;
                    firstTxt.nodeValue = firstTxt.nodeValue.slice(removeLen);
                    if (!firstTxt.nodeValue) {
                        firstTxt.remove();
                        if (block.childNodes.length === 0) {
                            block.appendChild(document.createElement('br'));
                        }
                    }
                    if (wasCaretInFirst) {
                        const nr = document.createRange();
                        if (firstTxt.parentNode) {
                            nr.setStart(firstTxt, Math.max(0, oldOff - removeLen));
                        } else {
                            nr.setStart(block, 0);
                        }
                        nr.collapse(true);
                        const sel = window.getSelection();
                        if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                    }
                }
            }
        }
    },

    _toggleBlockquote() {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range || this._getCurrentTableCell() || this._getCurrentCodeBlock()) return;

        const el = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
        const existingBq = el && typeof el.closest === 'function' ? el.closest('blockquote') : null;
        if (existingBq && ed.contains(existingBq)) {
            const frag = document.createDocumentFragment();
            let firstMoved = null;
            while (existingBq.firstChild) {
                if (!firstMoved) firstMoved = existingBq.firstChild;
                frag.appendChild(existingBq.firstChild);
            }
            existingBq.replaceWith(frag);
            if (firstMoved) this._placeCaret(firstMoved, true);
            return;
        }

        const blocks = this._getSelectedTopBlocks();
        if (blocks.length === 0) return;
        const isFirstLine = !blocks[0].previousElementSibling;
        const bq = document.createElement('blockquote');
        blocks[0].before(bq);
        blocks.forEach(b => bq.appendChild(b));
        if (isFirstLine) {
            const aboveP = document.createElement('p');
            aboveP.appendChild(document.createElement('br'));
            bq.before(aboveP);
        }
        this._insertEmptyParagraphAfter(bq);
        this._placeCaret(bq.lastElementChild || bq, true);
    },

    _toggleCodeBlock() {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range || this._getCurrentTableCell()) return;

        const existingPre = this._getCurrentCodeBlock();
        if (existingPre) {
            const txt = (existingPre.textContent || '').replace(/\n$/, '');
            const p = document.createElement('p');
            if (txt) {
                const lines = txt.split('\n');
                lines.forEach((line, i) => {
                    if (i > 0) p.appendChild(document.createElement('br'));
                    p.appendChild(document.createTextNode(line));
                });
            } else {
                p.appendChild(document.createElement('br'));
            }
            existingPre.replaceWith(p);
            this._placeCaret(p, true);
            return;
        }

        const pre = document.createElement('pre');
        pre.className = 're-code-block';
        const code = document.createElement('code');

        if (!range.collapsed) {
            const selectedCode = this._extractSelectionText(range).replace(/\r\n?/g, '\n');
            code.textContent = selectedCode;
            if (!selectedCode) code.appendChild(document.createElement('br'));
            pre.appendChild(code);
            const top = this._getTopLevelBlock(range.startContainer);
            if (top) {
                if (top.textContent.trim() === code.textContent.trim()) {
                    top.replaceWith(pre);
                } else {
                    range.deleteContents();
                    top.after(pre);
                }
            } else {
                ed.appendChild(pre);
            }
        } else {
            const top = this._getTopLevelBlock(range.startContainer);
            code.appendChild(document.createElement('br'));
            pre.appendChild(code);
            if (top && !top.textContent.trim()) {
                top.replaceWith(pre);
            } else if (top) {
                top.after(pre);
            } else {
                ed.appendChild(pre);
            }
        }

        this._insertEmptyParagraphAfter(pre);
        this._ensureRootNormalized();
        this._placeCaret(code, true);
    },

    _insertTable() {
        const ed = this._getRichEditor();
        if (!ed || !window.FluxRichEditorCodec || this._getCurrentTableCell() || this._getCurrentCodeBlock()) return;

        const wrap = window.FluxRichEditorCodec.createTableWrap(
            ['Header 1', 'Header 2'],
            [['Cell 1', 'Cell 2']],
            ['left', 'left'],
            document
        );

        const range = this._getSelectionRange();
        const top = range ? this._getTopLevelBlock(range.startContainer) : null;
        if (top && top.tagName && top.tagName.toLowerCase() === 'p' && !top.textContent.trim() && !top.querySelector('.re-math-inline')) {
            top.replaceWith(wrap);
        } else if (top) {
            top.after(wrap);
        } else {
            ed.appendChild(wrap);
        }

        this._ensureRootNormalized();
        const firstTh = wrap.querySelector('th');
        if (firstTh) {
            const r = document.createRange();
            r.selectNodeContents(firstTh);
            const sel = window.getSelection();
            if (sel) { sel.removeAllRanges(); sel.addRange(r); }
        }
    },

    _insertDivider() {
        const ed = this._getRichEditor();
        if (!ed || !window.FluxRichEditorCodec || this._getCurrentTableCell() || this._getCurrentCodeBlock()) return;

        const hrBlock = window.FluxRichEditorCodec.createHrBlock(document);
        const range = this._getSelectionRange();
        const top = range ? this._getTopLevelBlock(range.startContainer) : null;
        if (top && top.tagName && top.tagName.toLowerCase() === 'p' && !top.textContent.trim() && !top.querySelector('.re-math-inline')) {
            top.replaceWith(hrBlock);
        } else if (top) {
            top.after(hrBlock);
        } else {
            ed.appendChild(hrBlock);
        }

        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        hrBlock.after(p);
        this._ensureRootNormalized();
        this._placeCaret(p, false);
    },

    handleMarkdownButton(type) {
        const ed = this._getRichEditor();
        if (!ed) return;

        // Backslash works seamlessly inside the active formula editor too!
        if (type === 'backslash' && this.editorUI && this.editorUI.isMathPopoverOpen()) {
            this.insertBackslashInMathInput();
            return;
        }

        if (type === 'math' || type === 'math-inline') {
            this.openMathPopoverForNew(false);
            return;
        }
        if (type === 'math-block') {
            this.openMathPopoverForNew(true);
            return;
        }
        if (type === 'link') {
            this.openLinkPopoverForNewOrSelection();
            return;
        }

        try {
            ed.focus({ preventScroll: true });
        } catch (_) {
            ed.focus();
        }

        if (!this._getSelectionRange()) {
            if (!this._restoreEditorSelection() && ed.lastElementChild) {
                this._placeCaret(ed.lastElementChild, true);
            }
        }

        this._pushEditorUndoSnapshot(true);

        const inCode = !!this._getCurrentCodeBlock();

        switch (type) {
            case 'bold':
            case 'italic':
            case 'underline':
            case 'strike': {
                if (this._reExitInlineCode) {
                    const exitCode = this._reExitInlineCode;
                    const r = this._getSelectionRange();
                    if (r && this._isAtEndOfInlineCode(r, exitCode)) {
                        this._exitInlineCode(exitCode);
                    }
                    this.clearInlineCodeExitState();
                }
                if (!inCode) {
                    const cmd = type === 'strike' ? 'strikeThrough' : type;
                    document.execCommand(cmd, false, null);
                }
                break;
            }
            case 'inline-code':
                this._toggleInlineCode();
                break;
            case 'h1':
                this._toggleHeadingLevel(1);
                break;
            case 'h2':
                this._toggleHeadingLevel(2);
                break;
            case 'h3':
                this._toggleHeadingLevel(3);
                break;
            case 'list':
            case 'ordered-list':
            case 'task':
                this._convertBlockToList(type);
                break;
            case 'quote':
                this._toggleBlockquote();
                break;
            case 'indent':
                this._applyIndent(1);
                break;
            case 'outdent':
                this._applyIndent(-1);
                break;
            case 'code':
                this._toggleCodeBlock();
                break;
            case 'table':
                this._insertTable();
                break;
            case 'hr':
                this._insertDivider();
                break;
            case 'backslash':
                document.execCommand('insertText', false, '\\');
                break;
        }

        this._ensureRootNormalized();
        this._afterEditorMutation(true, true);
    },

    // --- TOOLBAR ACTIVE STATE ---

    scheduleEditorToolbarUpdate() {
        if (this._reToolbarRaf) return;
        this._reToolbarRaf = requestAnimationFrame(() => {
            this._reToolbarRaf = null;
            this.updateEditorToolbarState();
        });
    },

    updateEditorToolbarState() {
        const ed = this._getRichEditor();
        if (!ed || !this.editorUI) return;

        const range = this._getSelectionRange();
        if (!range) {
            this.editorUI.updateTableBarState(false);
            return;
        }

        const startEl = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
        const inCodeBlock = !!(startEl && typeof startEl.closest === 'function' && startEl.closest('pre') && ed.contains(startEl.closest('pre')));
        const inlineCodeEl = !inCodeBlock && startEl && typeof startEl.closest === 'function' ? startEl.closest('code') : null;
        const inInlineCode = !!(
            inlineCodeEl &&
            ed.contains(inlineCodeEl) &&
            !(this._reExitInlineCode === inlineCodeEl && this._isAtEndOfInlineCode(range, inlineCodeEl))
        );
        const inQuote = !!(startEl && typeof startEl.closest === 'function' && startEl.closest('blockquote') && ed.contains(startEl.closest('blockquote')));
        const inLink = !!(startEl && typeof startEl.closest === 'function' && startEl.closest('a') && ed.contains(startEl.closest('a')));

        const topBlock = this._getTopLevelBlock(range.startContainer);
        const topTag = (topBlock && topBlock.tagName) ? topBlock.tagName.toLowerCase() : '';

        const li = (startEl && typeof startEl.closest === 'function') ? startEl.closest('li') : null;
        const parentList = (li && ed.contains(li)) ? li.parentElement : null;
        const isTask = !!(li && ed.contains(li) && (li.getAttribute('data-task') === 'true' || (parentList && parentList.classList.contains('re-task-list'))));
        const isOrdered = !!(parentList && parentList.tagName.toLowerCase() === 'ol');
        const isBullet = !!(parentList && parentList.tagName.toLowerCase() === 'ul' && !isTask);

        let bold = false, italic = false, underline = false, strike = false;
        if (!inCodeBlock) {
            try { bold = document.queryCommandState('bold'); } catch (_) {}
            try { italic = document.queryCommandState('italic'); } catch (_) {}
            try { underline = document.queryCommandState('underline'); } catch (_) {}
            try { strike = document.queryCommandState('strikeThrough'); } catch (_) {}
        }

        this.editorUI.updateToolbarState({
            bold,
            italic,
            underline,
            strike,
            'inline-code': inInlineCode,
            code: inCodeBlock,
            h1: topTag === 'h1',
            h2: topTag === 'h2',
            h3: topTag === 'h3',
            list: isBullet,
            'ordered-list': isOrdered,
            task: isTask,
            quote: inQuote,
            link: inLink
        });

        // Update contextual table toolbar
        const cell = this._getCurrentTableCell(range.startContainer);
        if (cell) {
            const align = cell.getAttribute('data-align') || (cell.style && cell.style.textAlign) || 'left';
            this.editorUI.updateTableBarState(true, align);
        } else {
            this.editorUI.updateTableBarState(false);
        }
    },

    // --- SMART LIVE MARKDOWN TYPING & KEYBOARD ---

    _tryBlockShortcutOnSpace(e) {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range || !range.collapsed || this._getCurrentCodeBlock() || this._getCurrentTableCell()) return false;

        const block = this._getClosestBlock(range.startContainer);
        if (!block) return false;
        const tag = block.tagName.toLowerCase();

        // Allow "- [ ] " / "- [x] " after "-" already converted <p> into <ul><li>
        if (tag === 'li') {
            const parentList = block.parentElement;
            const isPlainUl = parentList && parentList.tagName.toLowerCase() === 'ul' &&
                !parentList.classList.contains('re-task-list') &&
                block.getAttribute('data-task') !== 'true';
            if (!isPlainUl) return false;

            const preRange = document.createRange();
            preRange.selectNodeContents(block);
            preRange.setEnd(range.startContainer, range.startOffset);
            const before = preRange.toString().replace(/\u200B/g, '');
            if (before !== '[]' && before !== '[ ]' && before !== '[x]' && before !== '[X]') return false;

            e.preventDefault();
            this._pushEditorUndoSnapshot(true);
            const isChecked = /x/i.test(before);
            preRange.deleteContents();

            const nestedLists = Array.from(block.children).filter(
                c => c.tagName && (c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol')
            );
            const frag = document.createDocumentFragment();
            Array.from(block.childNodes).forEach(c => {
                if (c.nodeType === Node.ELEMENT_NODE && (c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol')) return;
                frag.appendChild(c);
            });
            const ti = window.FluxRichEditorCodec.createTaskItem(isChecked, frag, nestedLists, document);

            if (parentList.children.length === 1) {
                parentList.classList.add('re-task-list');
                block.replaceWith(ti);
            } else {
                const prevItems = [];
                const nextItems = [];
                let seen = false;
                Array.from(parentList.children).forEach(child => {
                    if (child === block) { seen = true; return; }
                    if (!seen) prevItems.push(child);
                    else nextItems.push(child);
                });
                const taskList = document.createElement('ul');
                taskList.className = 're-task-list';
                taskList.appendChild(ti);
                const afterNodes = [taskList];
                if (nextItems.length > 0) {
                    const afterList = parentList.cloneNode(false);
                    nextItems.forEach(ni => afterList.appendChild(ni));
                    afterNodes.push(afterList);
                }
                let anchor = parentList;
                afterNodes.forEach(n => {
                    anchor.after(n);
                    anchor = n;
                });
                if (prevItems.length === 0) parentList.remove();
                else block.remove();
            }

            this._placeCaret(ti.querySelector('.re-task-text'), false);
            this._afterEditorMutation(true, true);
            return true;
        }

        if (tag !== 'p') return false;

        // Gather text before caret in this paragraph
        const preRange = document.createRange();
        preRange.selectNodeContents(block);
        preRange.setEnd(range.startContainer, range.startOffset);
        const before = preRange.toString().replace(/\u200B/g, '');

        const clearBefore = () => {
            preRange.deleteContents();
            if (block.childNodes.length === 0) block.appendChild(document.createElement('br'));
        };

        if (before === '#' || before === '##' || before === '###') {
            e.preventDefault();
            this._pushEditorUndoSnapshot(true);
            clearBefore();
            const h = document.createElement(`h${before.length}`);
            while (block.firstChild) h.appendChild(block.firstChild);
            if (h.childNodes.length === 0) h.appendChild(document.createElement('br'));
            block.replaceWith(h);
            this._placeCaret(h, false);
            this._afterEditorMutation(true, true);
            return true;
        }
        if (before === '-' || before === '*') {
            e.preventDefault();
            this._pushEditorUndoSnapshot(true);
            clearBefore();
            this._convertBlockToList('list');
            this._afterEditorMutation(true, true);
            return true;
        }
        if (/^1\.$/.test(before)) {
            e.preventDefault();
            this._pushEditorUndoSnapshot(true);
            clearBefore();
            this._convertBlockToList('ordered-list');
            this._afterEditorMutation(true, true);
            return true;
        }
        if (before === '[]' || before === '[ ]' || before === '- []' || before === '- [ ]' || before === '[x]' || before === '[X]' || before === '- [x]') {
            e.preventDefault();
            this._pushEditorUndoSnapshot(true);
            const isChecked = /x/i.test(before);
            clearBefore();
            const ul = document.createElement('ul');
            ul.className = 're-task-list';
            const frag = document.createDocumentFragment();
            while (block.firstChild) frag.appendChild(block.firstChild);
            const ti = window.FluxRichEditorCodec.createTaskItem(isChecked, frag, [], document);
            ul.appendChild(ti);
            block.replaceWith(ul);
            this._placeCaret(ti.querySelector('.re-task-text'), false);
            this._afterEditorMutation(true, true);
            return true;
        }
        if (before === '>') {
            e.preventDefault();
            this._pushEditorUndoSnapshot(true);
            clearBefore();
            const bq = document.createElement('blockquote');
            block.before(bq);
            bq.appendChild(block);
            this._placeCaret(block, false);
            this._afterEditorMutation(true, true);
            return true;
        }
        return false;
    },

    _tryInlineMarkdownAutoFormat() {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range || !range.collapsed || this._getCurrentCodeBlock()) return false;
        const node = range.startContainer;
        if (node.nodeType !== Node.TEXT_NODE) return false;
        if (node.parentElement && node.parentElement.closest('code')) return false;

        const textBefore = node.nodeValue.slice(0, range.startOffset);
        const rules = [
            { rx: /\*\*([^*\n]+)\*\*$/, tag: 'strong' },
            { rx: /~~([^~\n]+)~~$/, tag: 's' },
            { rx: /`([^`\n]+)`$/, tag: 'code' }
        ];

        for (let i = 0; i < rules.length; i++) {
            const m = textBefore.match(rules[i].rx);
            if (m && m[1].trim().length > 0) {
                const startIdx = textBefore.length - m[0].length;
                this._pushEditorUndoSnapshot(true);
                const r = document.createRange();
                r.setStart(node, startIdx);
                r.setEnd(node, range.startOffset);
                r.deleteContents();

                const el = document.createElement(rules[i].tag);
                el.textContent = m[1];
                r.insertNode(el);
                const zw = document.createTextNode('\u200B');
                el.after(zw);
                this._placeCaret(zw, true);
                if (rules[i].tag === 'code') {
                    this._reExitInlineCode = el;
                    this._reExitInlineCodeSnapshot = el.textContent || '';
                }
                this._afterEditorMutation(true, true);
                return true;
            }
        }

        // Inline LaTeX: $expr$ -> instant KaTeX chip!
        const mathMatch = textBefore.match(/(?:^|[^\\$])(\$[^\$\n]+?\$)$/);
        if (mathMatch) {
            const full = mathMatch[1];
            const inner = full.slice(1, -1);
            if (inner.trim().length > 0 && !/^\s|\s$/.test(inner) && !/\$$/.test(inner.slice(0, -1)) && !/\\$/.test(inner)) {
                const startIdx = textBefore.length - full.length;
                this._pushEditorUndoSnapshot(true);
                const r = document.createRange();
                r.setStart(node, startIdx);
                r.setEnd(node, range.startOffset);
                r.deleteContents();

                const chip = window.FluxRichEditorCodec.createMathNode(inner, false, document);
                r.insertNode(chip);
                const sp = document.createTextNode('\u200B');
                chip.after(sp);
                this._placeCaret(sp, true);
                this._afterEditorMutation(true, true);
                return true;
            }
        }
        return false;
    },

    handleEditorBeforeInput(e) {
        if (!e) return;
        const ed = this._getRichEditor();
        if (!ed) return;

        if (e.inputType === 'formatIndent' || e.inputType === 'formatOutdent') {
            if (e.cancelable) e.preventDefault();
            if (Date.now() - (this._reLastTabHandledAt || 0) > 80) {
                this._reLastTabHandledAt = Date.now();
                this._rePendingTabFromBeforeInput = false;
                this._pushEditorUndoSnapshot(true);
                this._applyIndent(e.inputType === 'formatOutdent' ? -1 : 1);
                this._ensureRootNormalized();
                this._afterEditorMutation(true);
            }
            return;
        }

        // Virtual keyboards that skip keydown(Tab) and send insertText '\t'
        if (e.inputType === 'insertText' && e.data === '\t') {
            if (Date.now() - (this._reLastTabHandledAt || 0) <= 80) {
                if (e.cancelable) e.preventDefault();
                return;
            }
            if (e.cancelable) {
                e.preventDefault();
                this._reLastTabHandledAt = Date.now();
                this._rePendingTabFromBeforeInput = false;
                this._pushEditorUndoSnapshot(true);
                this._applyIndent(1);
                this._ensureRootNormalized();
                this._afterEditorMutation(true);
            } else {
                // Non-cancelable IME beforeinput (Android Chrome): wait for input to strip '\t' first
                this._rePendingTabFromBeforeInput = true;
            }
            return;
        }

        // Protect list item markers (bullet, number, checkbox) when deleting or replacing
        // a selection inside a single list item across all platforms (macOS, Windows, Linux, Android, iOS, iPadOS).
        if (e.cancelable && !e.isComposing) {
            const range = this._getSelectionRange();
            if (range) {
                const isBackwardLineDel = e.inputType === 'deleteSoftLineBackward' || e.inputType === 'deleteHardLineBackward';
                const isBackwardWordDel = e.inputType === 'deleteWordBackward';
                if (!range.collapsed) {
                    const isDeleteOp = e.inputType === 'deleteContentBackward' ||
                        e.inputType === 'deleteContentForward' ||
                        isBackwardLineDel ||
                        isBackwardWordDel;
                    const isReplaceTextOp = e.inputType === 'insertText' &&
                        typeof e.data === 'string' &&
                        e.data.length > 0 &&
                        !e.data.includes('\n');
                    if (isDeleteOp || isReplaceTextOp) {
                        const singleLi = this._getSingleListItemForSelection(range);
                        if (singleLi) {
                            e.preventDefault();
                            this._pushEditorUndoSnapshot(true);
                            this._replaceSelectionInListItem(singleLi, range, isReplaceTextOp ? e.data : null);
                            this._ensureRootNormalized();
                            this._afterEditorMutation(true);
                            return;
                        }
                    }
                } else if (isBackwardLineDel || isBackwardWordDel) {
                    const el = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
                    const li = (el && typeof el.closest === 'function') ? el.closest('li') : null;
                    if (li && ed.contains(li) && this._handleListItemBackwardDelete(e, li, isBackwardLineDel ? 'lineboundary' : 'word')) {
                        return;
                    }
                } else if (e.inputType === 'deleteContentBackward') {
                    const curBlock = this._getClosestBlock(range.startContainer);
                    if (curBlock && curBlock.tagName && /^h[1-6]$/.test(curBlock.tagName.toLowerCase())) {
                        const preCheck = document.createRange();
                        preCheck.selectNodeContents(curBlock);
                        preCheck.setEnd(range.startContainer, range.startOffset);
                        const atStart = preCheck.toString().replace(/\u200B/g, '') === '' && !preCheck.cloneContents().querySelector('.re-math-inline');
                        if (atStart && this._handleHeadingBackspace(e, curBlock)) {
                            return;
                        }
                    }
                }
            }
        }

        // Guarantee the next typed character (letter, number, symbol, space, etc.) after disabling
        // inline code is always inserted outside <code> in normal style.
        if (this._reExitInlineCode) {
            const exitCode = this._reExitInlineCode;
            const range = this._getSelectionRange();
            if (!range || !this._isAtInlineCodeExitPoint(range, exitCode)) {
                this.clearInlineCodeExitState();
            } else if (e.inputType === 'insertText' && typeof e.data === 'string' && e.data.length > 0 && !e.data.includes('\n')) {
                if (e.cancelable) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    this._insertTextAfterInlineCode(exitCode, e.data);
                    this.clearInlineCodeExitState();
                    this._ensureRootNormalized();
                    this._afterEditorMutation(true);
                    return;
                }
            } else if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
                if (this._isAtEndOfInlineCode(range, exitCode)) {
                    this._exitInlineCode(exitCode);
                }
                this.clearInlineCodeExitState();
            }
        }
    },

    handleEditorKeydown(e) {
        const ed = this._getRichEditor();
        if (!ed) return;

        // Tab / Shift+Tab (handle before e.isComposing guard so Android/Samsung IMEs that leave
        // isComposing=true still work; ignore VK_PROCESS 229 so beforeinput/input handles it)
        if (this._isTabKeyEvent(e) && e.keyCode !== 229 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            e.stopPropagation();
            this._reLastTabHandledAt = Date.now();
            this._rePendingTabFromBeforeInput = false;
            this.clearInlineCodeExitState();
            this._pushEditorUndoSnapshot(true);
            this._applyIndent(this._resolveTabDirection(e));
            this._afterEditorMutation(true);
            return;
        }

        if (this._reExitInlineCode) {
            if (e.key === 'Enter') {
                const exitCode = this._reExitInlineCode;
                const r = this._getSelectionRange();
                if (r && this._isAtEndOfInlineCode(r, exitCode)) {
                    this._exitInlineCode(exitCode);
                }
                this.clearInlineCodeExitState();
            } else if (
                e.key === 'ArrowLeft' || e.key === 'ArrowRight' ||
                e.key === 'ArrowUp' || e.key === 'ArrowDown' ||
                e.key === 'Home' || e.key === 'End' ||
                e.key === 'Backspace' || e.key === 'Delete'
            ) {
                this.clearInlineCodeExitState();
            }
        }

        if (e.isComposing) return;

        // Keep line-start / word-left selection inside a single list item so bullets,
        // numbers, and task checkboxes are never included or deleted across platforms.
        const isLineStartSelect = e.shiftKey && !e.altKey && (
            (e.metaKey && !e.ctrlKey && e.key === 'ArrowLeft') ||
            (!e.metaKey && !e.ctrlKey && e.key === 'Home')
        );
        const isWordLeftSelect = e.shiftKey && e.key === 'ArrowLeft' && (
            (e.ctrlKey && !e.metaKey && !e.altKey) ||
            (e.altKey && !e.metaKey && !e.ctrlKey)
        );
        if (isLineStartSelect || isWordLeftSelect) {
            const range = this._getSelectionRange();
            if (range) {
                const startEl = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
                const endEl = range.endContainer.nodeType === Node.TEXT_NODE ? range.endContainer.parentNode : range.endContainer;
                const startLi = (startEl && typeof startEl.closest === 'function') ? startEl.closest('li') : null;
                const endLi = (endEl && typeof endEl.closest === 'function') ? endEl.closest('li') : null;
                const targetLi = endLi || startLi;
                if (targetLi && ed.contains(targetLi) && (!startLi || startLi === targetLi) && (!endLi || endLi === targetLi)) {
                    if (this._handleListItemBackwardSelect(e, targetLi, isLineStartSelect ? 'lineboundary' : 'word')) {
                        return;
                    }
                }
            }
        }

        // Space -> block shortcuts (#, ##, ###, -, *, 1., [], >)
        if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            if (this._tryBlockShortcutOnSpace(e)) return;
        }

        // Enter handling
        if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
            const range = this._getSelectionRange();
            if (!range) return;

            // Code block: insert raw newline
            const pre = this._getCurrentCodeBlock();
            if (pre) {
                e.preventDefault();
                this._pushEditorUndoSnapshot(true);
                document.execCommand('insertText', false, '\n');
                this._afterEditorMutation(true);
                return;
            }

            // Table cell: insert line break inside cell
            const cell = this._getCurrentTableCell();
            if (cell) {
                e.preventDefault();
                document.execCommand('insertLineBreak', false, null);
                this._afterEditorMutation(true);
                return;
            }

            // Block-level Enter shortcuts on empty/trigger paragraphs (---, ```, $$)
            const curBlock = this._getClosestBlock(range.startContainer);
            if (curBlock && curBlock.tagName.toLowerCase() === 'p') {
                const lineTxt = (curBlock.textContent || '').replace(/\u200B/g, '').trim();
                if (/^(?:---|\*\*\*|___)$/.test(lineTxt)) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    const parentBq = (curBlock.parentElement && curBlock.parentElement.tagName && curBlock.parentElement.tagName.toLowerCase() === 'blockquote')
                        ? curBlock.parentElement
                        : null;
                    curBlock.innerHTML = '';
                    this._insertDivider();
                    if (curBlock.parentNode) curBlock.remove();
                    if (parentBq && parentBq.parentNode && parentBq.children.length === 0) {
                        parentBq.remove();
                    }
                    this._ensureRootNormalized();
                    this._afterEditorMutation(true, true);
                    return;
                }
                const fenceMatch = lineTxt.match(/^```([a-zA-Z0-9_+-]*)$/);
                if (fenceMatch) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    const p = document.createElement('pre');
                    p.className = 're-code-block';
                    if (fenceMatch[1]) p.setAttribute('data-lang', fenceMatch[1]);
                    const c = document.createElement('code');
                    if (fenceMatch[1]) c.className = `language-${fenceMatch[1]}`;
                    c.appendChild(document.createElement('br'));
                    p.appendChild(c);
                    curBlock.replaceWith(p);
                    this._insertEmptyParagraphAfter(p);
                    this._ensureRootNormalized();
                    this._placeCaret(c, false);
                    this._afterEditorMutation(true, true);
                    return;
                }
                if (lineTxt === '$$') {
                    e.preventDefault();
                    curBlock.innerHTML = '<br>';
                    this._placeCaret(curBlock, false);
                    this.openMathPopoverForNew(true);
                    return;
                }
            }

            // Task list item Enter behavior
            const el = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
            const li = (el && typeof el.closest === 'function') ? el.closest('li') : null;
            if (li && ed.contains(li)) {
                const isTask = li.getAttribute('data-task') === 'true';
                const liTextWrap = li.querySelector(':scope > .re-task-text');
                const contentEl = liTextWrap || li;
                const isEmpty = (contentEl.textContent || '').replace(/\u200B/g, '').trim() === '' && !contentEl.querySelector('.re-math-inline');

                if (isEmpty && !e.shiftKey) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    const parentList = li.parentElement;
                    if (parentList && parentList.parentElement && parentList.parentElement.tagName && parentList.parentElement.tagName.toLowerCase() === 'li') {
                        this._indentListItem(li, -1);
                    } else {
                        this._unwrapListItemToParagraph(li);
                    }
                    this._afterEditorMutation(true);
                    return;
                }

                if (isTask && liTextWrap && !e.shiftKey) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    if (!range.collapsed) {
                        range.deleteContents();
                    }
                    let tailFrag = document.createDocumentFragment();
                    if (liTextWrap.contains(range.startContainer) && liTextWrap.lastChild) {
                        const afterRange = document.createRange();
                        afterRange.setStart(range.startContainer, range.startOffset);
                        afterRange.setEndAfter(liTextWrap.lastChild);
                        tailFrag = afterRange.extractContents();
                    }
                    if (!liTextWrap.textContent && !liTextWrap.querySelector('.re-math-inline, br')) {
                        liTextWrap.appendChild(document.createElement('br'));
                    }
                    const newTi = window.FluxRichEditorCodec.createTaskItem(false, tailFrag, [], document);
                    li.after(newTi);
                    const newTextWrap = newTi.querySelector(':scope > .re-task-text');
                    if (newTextWrap) {
                        if (newTextWrap.firstChild && newTextWrap.firstChild.nodeType === Node.TEXT_NODE) {
                            this._placeCaret(newTextWrap.firstChild, false);
                        } else {
                            const r = document.createRange();
                            r.setStart(newTextWrap, 0);
                            r.collapse(true);
                            const sel = window.getSelection();
                            if (sel) { sel.removeAllRanges(); sel.addRange(r); }
                        }
                    }
                    this._afterEditorMutation(true, true);
                    return;
                }
            }

            // Heading: Enter at end creates a normal <p> instead of duplicating heading
            if (curBlock && /^h[1-6]$/.test(curBlock.tagName.toLowerCase()) && !e.shiftKey) {
                const afterR = document.createRange();
                afterR.setStart(range.startContainer, range.startOffset);
                afterR.setEndAfter(curBlock.lastChild || curBlock);
                if (!afterR.toString().replace(/\u200B/g, '') && !afterR.cloneContents().querySelector('.re-math-inline')) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    const np = document.createElement('p');
                    np.appendChild(document.createElement('br'));
                    curBlock.after(np);
                    this._placeCaret(np, false);
                    this._afterEditorMutation(true, true);
                    return;
                }
            }

            // Blockquote: Enter on empty line exits / splits blockquote
            if (curBlock && curBlock.tagName.toLowerCase() === 'p' && !e.shiftKey) {
                const bq = curBlock.parentElement && curBlock.parentElement.tagName && curBlock.parentElement.tagName.toLowerCase() === 'blockquote'
                    ? curBlock.parentElement
                    : null;
                if (bq && (curBlock.textContent || '').replace(/\u200B/g, '').trim() === '' && !curBlock.querySelector('.re-math-inline')) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    const np = document.createElement('p');
                    np.appendChild(document.createElement('br'));
                    if (curBlock === bq.lastElementChild) {
                        bq.after(np);
                        curBlock.remove();
                        if (bq.children.length === 0) bq.remove();
                    } else if (curBlock === bq.firstElementChild) {
                        bq.before(np);
                        curBlock.remove();
                        if (bq.children.length === 0) bq.remove();
                    } else {
                        const afterBq = document.createElement('blockquote');
                        let sib = curBlock.nextSibling;
                        while (sib) {
                            const next = sib.nextSibling;
                            afterBq.appendChild(sib);
                            sib = next;
                        }
                        curBlock.remove();
                        bq.after(np);
                        if (afterBq.childNodes.length > 0) {
                            np.after(afterBq);
                        }
                        if (bq.children.length === 0) bq.remove();
                    }
                    this._placeCaret(np, false);
                    this._afterEditorMutation(true, true);
                    return;
                }
            }
        }

        // Preserve list item marker (bullet, number, checkbox) when deleting a selection
        // or performing line/word backward delete inside a single list item.
        if (e.key === 'Backspace' || e.key === 'Delete') {
            const range = this._getSelectionRange();
            if (range && !range.collapsed) {
                const singleLi = this._getSingleListItemForSelection(range);
                if (singleLi) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    this._replaceSelectionInListItem(singleLi, range, null);
                    this._ensureRootNormalized();
                    this._afterEditorMutation(true);
                    return;
                }
            } else if (e.key === 'Backspace' && range && range.collapsed && !e.shiftKey && (e.metaKey || e.ctrlKey || e.altKey)) {
                const el = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentNode : range.startContainer;
                const li = (el && typeof el.closest === 'function') ? el.closest('li') : null;
                if (li && ed.contains(li) && this._handleListItemBackwardDelete(e, li, e.metaKey ? 'lineboundary' : 'word')) {
                    return;
                }
            }
        }

        // Delete (forward delete) guard on empty sole paragraph
        if (e.key === 'Delete' && !e.metaKey && !e.ctrlKey) {
            const range = this._getSelectionRange();
            if (range && range.collapsed && ed.children.length === 1) {
                const sole = ed.firstElementChild;
                const isSoleEmpty = sole && sole.tagName.toLowerCase() === 'p' &&
                    !(sole.textContent || '').replace(/\u200B/g, '').trim() &&
                    !sole.querySelector('.re-math-inline');
                if (isSoleEmpty) {
                    e.preventDefault();
                    return;
                }
            }
        }

        // Backspace edge cases (atom nodes, headings, blockquotes, lists, empty root)
        if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey) {
            const range = this._getSelectionRange();
            if (!range || !range.collapsed) return;

            // Never allow Backspace to delete the sole empty paragraph and eject the caret to #rich-editor
            if (ed.children.length === 1) {
                const sole = ed.firstElementChild;
                const isSoleEmpty = sole && sole.tagName.toLowerCase() === 'p' &&
                    !(sole.textContent || '').replace(/\u200B/g, '').trim() &&
                    !sole.querySelector('.re-math-inline');
                if (isSoleEmpty) {
                    e.preventDefault();
                    return;
                }
            }

            // Right after a math chip (including inside/after ZWSP anchor)? Remove it cleanly
            if (range.startContainer.nodeType === Node.TEXT_NODE) {
                const sc = range.startContainer;
                const val = sc.nodeValue || '';
                const prev = sc.previousSibling;
                if (prev && prev.nodeType === Node.ELEMENT_NODE && prev.classList.contains('re-math-inline')) {
                    const isZwOnly = /^\u200B+$/.test(val);
                    const isZwBeforeCaret = range.startOffset > 0 && /^\u200B+$/.test(val.slice(0, range.startOffset));
                    if (range.startOffset === 0 || isZwOnly || isZwBeforeCaret) {
                        e.preventDefault();
                        this._pushEditorUndoSnapshot(true);
                        if (isZwOnly) {
                            this._removeInlineAtomAndPlaceCaret(prev, sc);
                        } else if (isZwBeforeCaret) {
                            sc.nodeValue = val.slice(range.startOffset);
                            this._removeInlineAtomAndPlaceCaret(prev, null);
                        } else {
                            this._removeInlineAtomAndPlaceCaret(prev, null);
                        }
                        this._afterEditorMutation(true, true);
                        return;
                    }
                    // Deleting the sole real char right after a math chip: keep a ZWSP anchor
                    // so the caret stays immediately after the chip instead of jumping right.
                    if (range.startOffset === 1 && val.length === 1) {
                        e.preventDefault();
                        this._pushEditorUndoSnapshot(true);
                        sc.nodeValue = '\u200B';
                        this._placeCaret(sc, true);
                        this._afterEditorMutation(true, true);
                        return;
                    }
                }
            } else if (range.startContainer.nodeType === Node.ELEMENT_NODE && range.startOffset > 0) {
                const prev = range.startContainer.childNodes[range.startOffset - 1];
                if (prev && prev.nodeType === Node.ELEMENT_NODE && prev.classList.contains('re-math-inline')) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    this._removeInlineAtomAndPlaceCaret(prev);
                    this._afterEditorMutation(true, true);
                    return;
                }
                if (prev && prev.nodeType === Node.ELEMENT_NODE && (prev.classList.contains('re-math-block') || prev.classList.contains('re-hr-block'))) {
                    e.preventDefault();
                    this._pushEditorUndoSnapshot(true);
                    prev.remove();
                    this._ensureRootNormalized();
                    this._afterEditorMutation(true, true);
                    return;
                }
            }

            const curBlock = this._getClosestBlock(range.startContainer);
            if (curBlock) {
                const preCheck = document.createRange();
                const contentStartEl = (curBlock.tagName.toLowerCase() === 'li' && curBlock.querySelector(':scope > .re-task-text')) || curBlock;
                preCheck.selectNodeContents(contentStartEl);
                preCheck.setEnd(range.startContainer, range.startOffset);
                const atStart = preCheck.toString().replace(/\u200B/g, '') === '' && !preCheck.cloneContents().querySelector('.re-math-inline');

                if (atStart) {
                    const tag = curBlock.tagName.toLowerCase();
                    if (/^h[1-6]$/.test(tag)) {
                        this._handleHeadingBackspace(e, curBlock);
                        return;
                    }
                    if (tag === 'li') {
                        e.preventDefault();
                        this._pushEditorUndoSnapshot(true);
                        this._indentListItem(curBlock, -1);
                        this._afterEditorMutation(true);
                        return;
                    }
                    if (tag === 'pre') {
                        const codeEl = curBlock.querySelector('code');
                        const isEmptyPre = !(codeEl ? codeEl.textContent : curBlock.textContent).replace(/\u200B/g, '');
                        if (isEmptyPre) {
                            e.preventDefault();
                            this._pushEditorUndoSnapshot(true);
                            const p = document.createElement('p');
                            p.appendChild(document.createElement('br'));
                            curBlock.replaceWith(p);
                            this._ensureRootNormalized();
                            this._placeCaret(p, false);
                            this._afterEditorMutation(true, true);
                            return;
                        }
                    }
                    if (tag === 'p' && curBlock.parentElement && curBlock.parentElement.tagName.toLowerCase() === 'blockquote' && curBlock === curBlock.parentElement.firstElementChild) {
                        e.preventDefault();
                        this._pushEditorUndoSnapshot(true);
                        const bq = curBlock.parentElement;
                        bq.before(curBlock);
                        if (bq.children.length === 0) bq.remove();
                        this._placeCaret(curBlock, false);
                        this._afterEditorMutation(true, true);
                        return;
                    }
                    // Top-level paragraph right after HR, block math, or table
                    const top = this._getTopLevelBlock(curBlock);
                    if (tag === 'p' && top === curBlock && top.previousElementSibling) {
                        const prevEl = top.previousElementSibling;
                        if (prevEl.classList.contains('re-hr-block') || prevEl.classList.contains('re-math-block')) {
                            e.preventDefault();
                            this._pushEditorUndoSnapshot(true);
                            prevEl.remove();
                            this._ensureRootNormalized();
                            this._afterEditorMutation(true, true);
                            return;
                        }
                        if (prevEl.classList.contains('re-table-wrap')) {
                            e.preventDefault();
                            return;
                        }
                    }
                }
            }
        }

        // ArrowLeft / ArrowRight: skip stray ZWSP nodes and escape inline <code> cleanly
        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
            const range = this._getSelectionRange();
            if (range && range.collapsed) {
                const isZwOnly = (n) => n && n.nodeType === Node.TEXT_NODE && /^\u200B+$/.test(n.nodeValue || '');
                const sc = range.startContainer;

                if (e.key === 'ArrowLeft') {
                    // Skip ZWSP-only text node to the left in one keypress
                    if (isZwOnly(sc)) {
                        const prev = sc.previousSibling;
                        if (prev) {
                            e.preventDefault();
                            if (this._isNonEditableNode(prev)) {
                                const nr = document.createRange();
                                nr.setStartBefore(prev);
                                nr.collapse(true);
                                const sel = window.getSelection();
                                if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                            } else {
                                this._placeCaret(prev, true);
                            }
                            return;
                        }
                    }
                    // Escape start of inline <code> so user can always type/space before it
                    const inlineCode = this._getCurrentInlineCode(range);
                    if (inlineCode) {
                        const preRange = document.createRange();
                        preRange.selectNodeContents(inlineCode);
                        preRange.setEnd(sc, range.startOffset);
                        if (preRange.toString().replace(/\u200B/g, '') === '') {
                            const prev = inlineCode.previousSibling;
                            e.preventDefault();
                            if (prev && prev.nodeType === Node.TEXT_NODE && !this._isNonEditableNode(prev)) {
                                this._placeCaret(prev, !isZwOnly(prev));
                            } else {
                                const zw = document.createTextNode('\u200B');
                                inlineCode.before(zw);
                                const nr = document.createRange();
                                nr.setStart(zw, 0);
                                nr.collapse(true);
                                const sel = window.getSelection();
                                if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                            }
                            return;
                        }
                    }
                } else if (e.key === 'ArrowRight') {
                    if (isZwOnly(sc)) {
                        const next = sc.nextSibling;
                        if (next) {
                            e.preventDefault();
                            if (this._isNonEditableNode(next)) {
                                const nr = document.createRange();
                                nr.setStartAfter(next);
                                nr.collapse(true);
                                const sel = window.getSelection();
                                if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                            } else {
                                this._placeCaret(next, false);
                            }
                            return;
                        }
                    }
                }
            }
        }

        // ArrowUp from first line of <pre> without an editable block above -> create editable paragraph above
        if (e.key === 'ArrowUp' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
            const pre = this._getCurrentCodeBlock();
            if (pre && (!pre.previousElementSibling || this._isNonTextBlock(pre.previousElementSibling))) {
                const range = this._getSelectionRange();
                if (range && range.collapsed) {
                    const before = document.createRange();
                    before.selectNodeContents(pre);
                    before.setEnd(range.startContainer, range.startOffset);
                    if (!before.toString().includes('\n')) {
                        const np = document.createElement('p');
                        np.appendChild(document.createElement('br'));
                        pre.before(np);
                        e.preventDefault();
                        this._placeCaret(np, false);
                        return;
                    }
                }
            }
        }

        // ArrowDown from end of trailing <pre> -> create editable paragraph below
        if (e.key === 'ArrowDown') {
            const pre = this._getCurrentCodeBlock();
            if (pre && pre === ed.lastElementChild) {
                const range = this._getSelectionRange();
                if (range) {
                    const after = document.createRange();
                    after.setStart(range.startContainer, range.startOffset);
                    after.setEndAfter(pre.lastChild || pre);
                    if (!after.toString().includes('\n')) {
                        const np = document.createElement('p');
                        np.appendChild(document.createElement('br'));
                        pre.after(np);
                        e.preventDefault();
                        this._placeCaret(np, false);
                    }
                }
            }
        }
    },

    handleEditorInput(e) {
        const isTabInput = !!(e && (e.inputType === 'insertText' || !e.inputType) && e.data === '\t');
        if (isTabInput || this._rePendingTabFromBeforeInput) {
            const wasPending = this._rePendingTabFromBeforeInput;
            this._rePendingTabFromBeforeInput = false;
            const removed = this._consumeInsertedTabChar();
            if (removed || isTabInput || wasPending) {
                if ((removed || isTabInput) && Date.now() - (this._reLastTabHandledAt || 0) > 80) {
                    this._reLastTabHandledAt = Date.now();
                    this._pushEditorUndoSnapshot(true);
                    this._applyIndent(1);
                }
                if (removed || isTabInput) {
                    this._ensureRootNormalized();
                    this._afterEditorMutation(true);
                    return;
                }
            }
        }
        if (e && e.isComposing) return;
        if (this._reExitInlineCode) {
            this._flushLeakedInlineCodeSuffix();
        }
        const pre = this._getCurrentCodeBlock();
        if (pre) {
            const codeEl = pre.querySelector('code');
            if (codeEl && codeEl.textContent.length > 0) {
                const brs = Array.from(codeEl.childNodes).filter(
                    ch => ch.nodeType === Node.ELEMENT_NODE && ch.tagName.toLowerCase() === 'br'
                );
                if (brs.length > 0) {
                    const range = this._getSelectionRange();
                    let nextAnchor = null;
                    brs.forEach(br => {
                        const nl = document.createTextNode('\n');
                        if (range && range.collapsed) {
                            const brIdx = Array.prototype.indexOf.call(codeEl.childNodes, br);
                            if (range.startContainer === br || (range.startContainer === codeEl && range.startOffset === brIdx + 1)) {
                                nextAnchor = nl;
                            }
                        }
                        br.replaceWith(nl);
                    });
                    if (nextAnchor) {
                        this._placeCaret(nextAnchor, true);
                    }
                }
            }
        }
        if (!pre) {
            const range = this._getSelectionRange();
            if (range && range.collapsed) {
                if (range.startContainer.nodeType === Node.TEXT_NODE) {
                    const sc = range.startContainer;
                    const raw = sc.nodeValue || '';
                    if (raw.includes('\u200B') && /[^\u200B]/.test(raw)) {
                        const beforeLen = raw.slice(0, range.startOffset).replace(/\u200B/g, '').length;
                        let cleaned = raw.replace(/\u200B/g, '');
                        if (cleaned.endsWith(' ') && this._isAtBlockTextEnd(sc)) {
                            cleaned = cleaned.slice(0, -1) + '\u00A0';
                        }
                        sc.nodeValue = cleaned;
                        const nr = document.createRange();
                        nr.setStart(sc, Math.min(beforeLen, cleaned.length));
                        nr.collapse(true);
                        const sel = window.getSelection();
                        if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
                    }
                } else if (range.startContainer.nodeType === Node.ELEMENT_NODE && range.startOffset > 0) {
                    const prev = range.startContainer.childNodes[range.startOffset - 1];
                    if (prev && prev.nodeType === Node.ELEMENT_NODE && prev.classList.contains('re-math-inline')) {
                        const next = prev.nextSibling;
                        if (!next || (next.nodeType === Node.ELEMENT_NODE && next.tagName === 'BR')) {
                            this._placeCaretAfterInlineAtom(prev);
                        }
                    }
                }
            }
        }
        this._ensureRootNormalized();
        if (e && (e.data === '*' || e.data === '~' || e.data === '`' || e.data === '$')) {
            if (this._tryInlineMarkdownAutoFormat()) return;
        }
        this._afterEditorMutation(true);
    },

    _buildCopyRootFromRange(range, ed) {
        const tmp = document.createElement('div');
        const commonEl = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
            ? range.commonAncestorContainer.parentNode
            : range.commonAncestorContainer;
        const mathAncestor = (commonEl && typeof commonEl.closest === 'function')
            ? commonEl.closest('.re-math-inline, .re-math-block')
            : null;
        if (mathAncestor && ed.contains(mathAncestor)) {
            tmp.appendChild(mathAncestor.cloneNode(true));
            return tmp;
        }

        const singleLi = this._getSingleListItemForSelection(range);
        const copyRange = singleLi ? this._clampRangeToListItem(range, singleLi) : range;
        const cloned = copyRange.cloneContents();

        const inlineWrapTags = new Set(['strong', 'b', 'em', 'i', 'u', 'ins', 's', 'del', 'strike', 'code', 'a']);
        const stopBlockTags = new Set(['p', 'li', 'td', 'th', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'div']);
        let wrapperNode = cloned;
        let cur = commonEl;
        while (cur && cur !== ed) {
            const tag = cur.tagName ? cur.tagName.toLowerCase() : '';
            if (stopBlockTags.has(tag)) break;
            if (inlineWrapTags.has(tag)) {
                const cloneShell = cur.cloneNode(false);
                cloneShell.appendChild(wrapperNode);
                wrapperNode = cloneShell;
            }
            cur = cur.parentNode;
        }
        tmp.appendChild(wrapperNode);

        if (tmp.querySelector('li') && !tmp.querySelector(':scope > ul, :scope > ol')) {
            const listAncestor = (commonEl && typeof commonEl.closest === 'function') ? commonEl.closest('ul, ol') : null;
            if (listAncestor && ed.contains(listAncestor)) {
                const listShell = listAncestor.cloneNode(false);
                while (tmp.firstChild) listShell.appendChild(tmp.firstChild);
                tmp.appendChild(listShell);
            }
        }

        if (tmp.querySelector('thead, tbody, tfoot, tr, td, th') && !tmp.querySelector(':scope > table, :scope > .re-table-wrap')) {
            const tableAncestor = (commonEl && typeof commonEl.closest === 'function') ? commonEl.closest('table') : null;
            if (tableAncestor && ed.contains(tableAncestor)) {
                const tableShell = tableAncestor.cloneNode(false);
                const kids = Array.from(tmp.childNodes);
                let curTr = null;
                let curTbody = null;
                kids.forEach(k => {
                    const kt = k.nodeType === Node.ELEMENT_NODE ? k.tagName.toLowerCase() : '';
                    if (kt === 'thead' || kt === 'tbody' || kt === 'tfoot') {
                        curTr = null; curTbody = null;
                        tableShell.appendChild(k);
                    } else if (kt === 'tr') {
                        curTr = null;
                        if (!curTbody) { curTbody = document.createElement('tbody'); tableShell.appendChild(curTbody); }
                        curTbody.appendChild(k);
                    } else if (kt === 'td' || kt === 'th') {
                        if (!curTbody) { curTbody = document.createElement('tbody'); tableShell.appendChild(curTbody); }
                        if (!curTr) { curTr = document.createElement('tr'); curTbody.appendChild(curTr); }
                        curTr.appendChild(k);
                    } else {
                        k.remove();
                    }
                });
                tmp.appendChild(tableShell);
            }
        }

        const bqAncestor = (commonEl && typeof commonEl.closest === 'function') ? commonEl.closest('blockquote') : null;
        if (bqAncestor && ed.contains(bqAncestor) && !tmp.querySelector(':scope > blockquote')) {
            const hasBlocks = !!tmp.querySelector('p, ul, ol, pre, table, h1, h2, h3, h4, h5, h6, .re-math-block, .re-hr-block, .re-table-wrap');
            if (hasBlocks) {
                const bqShell = document.createElement('blockquote');
                while (tmp.firstChild) bqShell.appendChild(tmp.firstChild);
                tmp.appendChild(bqShell);
            }
        }

        return tmp;
    },

    handleEditorCopy(e) {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range || range.collapsed || !e.clipboardData) return;

        // Inside the same <pre> block, keep native plain-text copy
        const startPre = this._getCurrentCodeBlock(range.startContainer);
        const endPre = this._getCurrentCodeBlock(range.endContainer);
        if (startPre && startPre === endPre) return;

        const tmp = this._buildCopyRootFromRange(range, ed);
        const md = window.FluxRichEditorCodec
            ? window.FluxRichEditorCodec.domToMarkdown(tmp)
            : range.toString();
        if (!md) return;

        e.preventDefault();
        e.stopPropagation();
        e.clipboardData.setData('text/plain', md);
        e.clipboardData.setData('application/x-flux-rich', md);
        if (window.FluxRichEditorCodec) {
            e.clipboardData.setData('text/html', `<div data-flux-rich-root="1">${window.FluxRichEditorCodec.markdownToHtml(md)}</div>`);
        }
    },

    handleEditorCut(e) {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range || range.collapsed) return;

        const startPre = this._getCurrentCodeBlock(range.startContainer);
        const endPre = this._getCurrentCodeBlock(range.endContainer);
        if (startPre && startPre === endPre) {
            this._pushEditorUndoSnapshot(true);
            setTimeout(() => {
                this._ensureRootNormalized();
                this._afterEditorMutation(true);
            }, 0);
            return;
        }

        this.handleEditorCopy(e);
        if (e.defaultPrevented) {
            this._pushEditorUndoSnapshot(true);
            const commonEl = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
                ? range.commonAncestorContainer.parentNode
                : range.commonAncestorContainer;
            const mathAncestor = (commonEl && typeof commonEl.closest === 'function')
                ? commonEl.closest('.re-math-inline, .re-math-block')
                : null;
            if (mathAncestor && ed.contains(mathAncestor)) {
                const parent = mathAncestor.parentNode;
                const next = mathAncestor.nextSibling;
                const prev = mathAncestor.previousSibling;
                mathAncestor.remove();
                if (parent && parent !== ed && parent.childNodes.length === 0 &&
                    parent.tagName && /^(p|h[1-6]|li|td|th|span)$/.test(parent.tagName.toLowerCase())) {
                    parent.appendChild(document.createElement('br'));
                }
                if (next && ed.contains(next) && !this._isNonEditableNode(next)) {
                    this._placeCaret(next, false);
                } else if (prev && ed.contains(prev) && !this._isNonEditableNode(prev)) {
                    this._placeCaret(prev, true);
                } else if (parent && ed.contains(parent) && parent !== ed) {
                    this._placeCaret(parent, false);
                }
            } else {
                range.deleteContents();
            }
            this._ensureRootNormalized();
            this._normalizeCurrentCaret();
            this._afterEditorMutation(true, true);
        }
    },

    _insertPlainTextAtCaret(plainText) {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range || !plainText) return;

        const normalized = String(plainText).replace(/\r\n?/g, '\n');

        // Inside <pre>: insert raw plain text node
        const pre = this._getCurrentCodeBlock();
        if (pre) {
            const codeEl = pre.querySelector('code');
            if (codeEl && codeEl.childNodes.length === 1 && codeEl.firstChild.nodeName === 'BR') {
                codeEl.firstChild.remove();
            }
            range.deleteContents();
            const tn = document.createTextNode(normalized);
            range.insertNode(tn);
            this._placeCaret(tn, true);
            return;
        }

        const lines = normalized.split('\n');
        if (lines.length === 1) {
            const block = this._getClosestBlock(range.startContainer);
            if (block && block.childNodes.length === 1 && block.firstChild.nodeName === 'BR') {
                block.firstChild.remove();
                range.setStart(block, 0);
                range.collapse(true);
            } else {
                range.deleteContents();
            }
            const tn = document.createTextNode(lines[0]);
            range.insertNode(tn);
            this._placeCaret(tn, true);
            return;
        }

        // Multi-line plain text: stay inside the current block/list/blockquote context
        const block = this._getClosestBlock(range.startContainer) || this._getTopLevelBlock(range.startContainer);
        if (!block) {
            range.deleteContents();
            const tn = document.createTextNode(lines[0]);
            range.insertNode(tn);
            this._placeCaret(tn, true);
            return;
        }

        const tag = block.tagName.toLowerCase();
        const isLi = tag === 'li';
        const isTask = isLi && (block.getAttribute('data-task') === 'true' || block.classList.contains('re-task-item'));
        const contentContainer = isTask ? (block.querySelector(':scope > .re-task-text') || block) : block;

        if (contentContainer.childNodes.length === 1 && contentContainer.firstChild.nodeName === 'BR') {
            contentContainer.firstChild.remove();
            range.setStart(contentContainer, 0);
            range.collapse(true);
        } else {
            range.deleteContents();
        }

        // Split trailing content after caret in current block (never swallow nested sublists)
        const firstNested = isLi ? contentContainer.querySelector(':scope > ul, :scope > ol') : null;
        let tailFrag = document.createDocumentFragment();
        if (contentContainer.lastChild && contentContainer.contains(range.startContainer)) {
            const afterRange = document.createRange();
            afterRange.setStart(range.startContainer, range.startOffset);
            if (firstNested) {
                afterRange.setEndBefore(firstNested);
            } else {
                afterRange.setEndAfter(contentContainer.lastChild);
            }
            tailFrag = afterRange.extractContents();
        }

        if (lines[0]) {
            const firstTn = document.createTextNode(lines[0]);
            if (firstNested && firstNested.parentNode === contentContainer) {
                contentContainer.insertBefore(firstTn, firstNested);
            } else {
                contentContainer.appendChild(firstTn);
            }
        } else if (contentContainer.childNodes.length === 0) {
            contentContainer.appendChild(document.createElement('br'));
        }

        let prevBlock = block;
        let lastFocusTarget = contentContainer;
        let lastInsertedText = null;

        for (let i = 1; i < lines.length; i++) {
            const isLast = i === lines.length - 1;
            const lineText = lines[i];

            if (isTask && window.FluxRichEditorCodec) {
                const frag = document.createDocumentFragment();
                let lineTn = null;
                if (lineText) {
                    lineTn = document.createTextNode(lineText);
                    frag.appendChild(lineTn);
                }
                if (isLast && tailFrag.childNodes.length > 0) {
                    frag.appendChild(tailFrag);
                }
                const newTi = window.FluxRichEditorCodec.createTaskItem(false, frag, [], document);
                prevBlock.after(newTi);
                prevBlock = newTi;
                lastFocusTarget = newTi.querySelector(':scope > .re-task-text') || newTi;
                lastInsertedText = lineTn;
            } else {
                const nextEl = document.createElement(isLi ? 'li' : 'p');
                let lineTn = null;
                if (lineText) {
                    lineTn = document.createTextNode(lineText);
                    nextEl.appendChild(lineTn);
                }
                if (isLast && tailFrag.childNodes.length > 0) {
                    nextEl.appendChild(tailFrag);
                }
                if (nextEl.childNodes.length === 0) {
                    nextEl.appendChild(document.createElement('br'));
                }
                prevBlock.after(nextEl);
                prevBlock = nextEl;
                lastFocusTarget = nextEl;
                lastInsertedText = lineTn;
            }
        }

        if (lastInsertedText) {
            this._placeCaret(lastInsertedText, true);
        } else {
            this._placeCaret(lastFocusTarget, true);
        }
    },

    handleEditorPaste(e) {
        const ed = this._getRichEditor();
        if (!ed || !e.clipboardData) return;
        this._handledNativePaste = true;
        e.preventDefault();
        e.stopPropagation();

        const plainText = e.clipboardData.getData('text/plain') || '';
        const htmlData = e.clipboardData.getData('text/html') || '';
        const fluxRich = e.clipboardData.getData('application/x-flux-rich') || '';
        const codec = window.FluxRichEditorCodec;

        this._pushEditorUndoSnapshot(true);

        const pasteRange = this._getSelectionRange();
        if (pasteRange && !pasteRange.collapsed) {
            const pasteLi = this._getSingleListItemForSelection(pasteRange);
            if (pasteLi) {
                const clampedPasteRange = this._clampRangeToListItem(pasteRange, pasteLi);
                const sel = window.getSelection();
                if (sel && clampedPasteRange) {
                    sel.removeAllRanges();
                    sel.addRange(clampedPasteRange);
                }
            }
        }

        if (this._reExitInlineCode) {
            const exitCode = this._reExitInlineCode;
            const r = this._getSelectionRange();
            if (r && this._isAtInlineCodeExitPoint(r, exitCode)) {
                let after = exitCode.nextSibling;
                if (!after || after.nodeType !== Node.TEXT_NODE) {
                    after = document.createTextNode('');
                    exitCode.after(after);
                } else if (/^\u200B+$/.test(after.nodeValue || '')) {
                    after.nodeValue = '';
                }
                const nr = document.createRange();
                nr.setStart(after, 0);
                nr.collapse(true);
                const sel = window.getSelection();
                if (sel) { sel.removeAllRanges(); sel.addRange(nr); }
            }
            this.clearInlineCodeExitState();
        }

        const extractPlainFromHtml = (rawHtml) => {
            if (!rawHtml) return '';
            try {
                const pDoc = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${rawHtml}</body></html>`, 'text/html');
                return (pDoc.body.textContent || '').replace(/\r\n?/g, '\n');
            } catch (_) {
                return '';
            }
        };

        const effectivePlainText = plainText || (htmlData ? extractPlainFromHtml(htmlData) : '');

        // 1. Inside a code block OR inline <code>: ALWAYS paste pure plain text
        if (this._getCurrentCodeBlock() || this._getCurrentInlineCode()) {
            this._insertPlainTextAtCaret(effectivePlainText);
            this._ensureRootNormalized();
            this._normalizeCurrentCaret();
            this._afterEditorMutation(true);
            return;
        }

        // 2. Inside a table cell: keep Flux inline formulas on a single line, otherwise plain text
        if (this._getCurrentTableCell()) {
            const fluxSource = fluxRich || (codec && htmlData ? codec.extractFluxPayloadFromHtml(htmlData) : null);
            if (fluxSource && codec) {
                const singleLineMd = fluxSource.replace(/\r?\n+/g, ' ').trim();
                this._insertCleanHtmlAtCaret(codec.markdownToHtml(singleLineMd));
            } else {
                this._insertPlainTextAtCaret(effectivePlainText.replace(/\r?\n/g, ' '));
            }
            this._ensureRootNormalized();
            this._normalizeCurrentCaret();
            this._afterEditorMutation(true);
            return;
        }

        // 3. Internal Flux clipboard MIME (preserves formulas & formatting)
        if (fluxRich && codec) {
            this._insertCleanHtmlAtCaret(codec.markdownToHtml(fluxRich));
        }
        // 4. Flux HTML marker fallback (Safari/iPadOS strips custom MIME types)
        else if (htmlData && codec) {
            const extractedFlux = codec.extractFluxPayloadFromHtml(htmlData);
            if (extractedFlux) {
                this._insertCleanHtmlAtCaret(codec.markdownToHtml(extractedFlux));
            } else {
                // 5. External formatted HTML (Word, Google Docs, web, Notes) -> strip all external styles
                this._insertPlainTextAtCaret(effectivePlainText);
            }
        }
        // 6. Plain text: convert only if it looks like Markdown/LaTeX
        else if (effectivePlainText) {
            if (codec && codec.looksLikeMarkdown(effectivePlainText)) {
                this._insertCleanHtmlAtCaret(codec.markdownToHtml(effectivePlainText));
            } else {
                this._insertPlainTextAtCaret(effectivePlainText);
            }
        }

        // 7. Normalize DOM, caret, and history
        this._ensureRootNormalized();
        this._normalizeCurrentCaret();
        this._afterEditorMutation(true, true);
    },

    _focusAfterInsertedBlock(lastNode) {
        if (!lastNode) return;
        const isAtomBlock = lastNode.nodeType === Node.ELEMENT_NODE && (
            lastNode.classList.contains('re-math-block') ||
            lastNode.classList.contains('re-hr-block') ||
            lastNode.classList.contains('re-table-wrap')
        );
        if (isAtomBlock) {
            const nextEl = lastNode.nextElementSibling;
            if (nextEl && nextEl.tagName.toLowerCase() === 'p') {
                this._placeCaret(nextEl, false);
            } else {
                const np = this._insertEmptyParagraphAfter(lastNode);
                if (np) this._placeCaret(np, false);
            }
            return;
        }
        if (this._isNonEditableNode(lastNode)) {
            this._placeCaretAfter(lastNode);
            return;
        }
        this._placeCaret(lastNode, true);
    },

    _insertCleanHtmlAtCaret(html) {
        const ed = this._getRichEditor();
        const range = this._getSelectionRange();
        if (!ed || !range || !html) return;

        if (this._getCurrentCodeBlock(range.startContainer) || this._getCurrentInlineCode(range)) {
            const plainTmp = document.createElement('div');
            plainTmp.innerHTML = html;
            this._insertPlainTextAtCaret(plainTmp.textContent || '');
            return;
        }

        const tmp = document.createElement('div');
        tmp.innerHTML = html;

        // Inside table cell: convert block math -> inline math and flatten to inline nodes only
        const cell = this._getCurrentTableCell(range.startContainer);
        if (cell) {
            const codec = window.FluxRichEditorCodec;
            if (codec) {
                tmp.querySelectorAll('.re-math-block').forEach(mb => {
                    const tex = (mb.getAttribute('data-tex') || '').replace(/\n+/g, ' ').trim();
                    if (tex) mb.replaceWith(codec.createMathNode(tex, false, document));
                    else mb.remove();
                });
            }
            const inlineFrag = document.createDocumentFragment();
            let lastIn = null;
            const appendInlineFrom = (container) => {
                Array.from(container.childNodes).forEach(ch => {
                    if (ch.nodeType === Node.ELEMENT_NODE) {
                        const ct = ch.tagName.toLowerCase();
                        if (ch.classList.contains('re-hr-block') || ct === 'hr') return;
                        if (ct === 'table' || ch.classList.contains('re-table-wrap')) {
                            const txt = (ch.textContent || '').replace(/\s+/g, ' ').trim();
                            if (txt) {
                                const tn = document.createTextNode(txt);
                                inlineFrag.appendChild(tn);
                                lastIn = tn;
                            }
                            return;
                        }
                        if (['p', 'div', 'ul', 'ol', 'li', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(ct)) {
                            if (inlineFrag.childNodes.length > 0 && lastIn && (lastIn.nodeType !== Node.TEXT_NODE || !/\s$/.test(lastIn.nodeValue))) {
                                inlineFrag.appendChild(document.createTextNode(' '));
                            }
                            appendInlineFrom(ch);
                            return;
                        }
                        if (ch.classList.contains('re-task-check-wrap') || ct === 'input') return;
                    }
                    lastIn = ch;
                    inlineFrag.appendChild(ch);
                });
            };
            appendInlineFrom(tmp);

            if (cell.childNodes.length === 1 && cell.firstChild.nodeName === 'BR') {
                cell.firstChild.remove();
                range.setStart(cell, 0);
                range.collapse(true);
            } else {
                range.deleteContents();
            }
            if (inlineFrag.childNodes.length > 0) {
                range.insertNode(inlineFrag);
                if (lastIn) {
                    if (this._isNonEditableNode(lastIn)) this._placeCaretAfter(lastIn);
                    else this._placeCaret(lastIn, true);
                }
            }
            return;
        }

        const nodes = Array.from(tmp.childNodes);
        if (nodes.length === 0) return;

        const isSingleInlineP = nodes.length === 1 && nodes[0].nodeType === Node.ELEMENT_NODE &&
            nodes[0].tagName.toLowerCase() === 'p' && !nodes[0].querySelector('p, div, ul, ol, pre, blockquote, table, hr');

        if (isSingleInlineP) {
            const curBlock = this._getClosestBlock(range.startContainer);
            if (curBlock && curBlock.childNodes.length === 1 && curBlock.firstChild.nodeName === 'BR') {
                curBlock.firstChild.remove();
                range.setStart(curBlock, 0);
                range.collapse(true);
            } else {
                range.deleteContents();
            }
            const frag = document.createDocumentFragment();
            let lastInserted = null;
            while (nodes[0].firstChild) {
                lastInserted = nodes[0].firstChild;
                frag.appendChild(lastInserted);
            }
            range.insertNode(frag);
            if (lastInserted) this._placeCaretAfter(lastInserted);
            return;
        }

        const block = this._getClosestBlock(range.startContainer) || this._getTopLevelBlock(range.startContainer);
        if (!block) {
            const frag = document.createDocumentFragment();
            let lastNode = null;
            nodes.forEach(n => { lastNode = n; frag.appendChild(n); });
            ed.appendChild(frag);
            this._focusAfterInsertedBlock(lastNode);
            return;
        }

        const bTag = block.tagName ? block.tagName.toLowerCase() : '';
        const isBlockEmpty = bTag === 'p' &&
            !(block.textContent || '').replace(/\u200B/g, '').trim() &&
            !block.querySelector('.re-math-inline');

        const frag = document.createDocumentFragment();
        let lastNode = null;
        nodes.forEach(n => {
            lastNode = n;
            frag.appendChild(n);
        });

        if (isBlockEmpty) {
            block.replaceWith(frag);
        } else if (bTag === 'li') {
            const hasStructuralBlocks = nodes.some(n =>
                n.nodeType === Node.ELEMENT_NODE &&
                ['p', 'div', 'ul', 'ol', 'pre', 'blockquote', 'table', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(n.tagName.toLowerCase())
            );
            range.deleteContents();
            if (hasStructuralBlocks) {
                const onlyLists = nodes.every(n => n.nodeType === Node.ELEMENT_NODE && (n.tagName.toLowerCase() === 'ul' || n.tagName.toLowerCase() === 'ol'));
                if (onlyLists) {
                    const listFrag = document.createDocumentFragment();
                    let lastPastedLi = null;
                    nodes.forEach(listEl => {
                        Array.from(listEl.children).forEach(item => {
                            lastPastedLi = item;
                            listFrag.appendChild(item);
                        });
                    });
                    if (lastPastedLi) {
                        const contentEl = block.querySelector(':scope > .re-task-text') || block;
                        const liIsEmpty = !(contentEl.textContent || '').replace(/\u200B/g, '').trim() &&
                            !contentEl.querySelector('.re-math-inline') &&
                            !block.querySelector(':scope > ul, :scope > ol');
                        if (liIsEmpty) {
                            block.replaceWith(listFrag);
                        } else {
                            block.after(listFrag);
                        }
                        lastNode = lastPastedLi;
                    }
                } else {
                    const firstNested = block.querySelector(':scope > ul, :scope > ol');
                    if (firstNested) block.insertBefore(frag, firstNested);
                    else block.appendChild(frag);
                }
            } else {
                range.insertNode(frag);
            }
        } else {
            range.deleteContents();
            let afterEl = null;
            if ((bTag === 'p' || /^h[1-6]$/.test(bTag)) && block.contains(range.startContainer) && block.lastChild) {
                const afterRange = document.createRange();
                afterRange.setStart(range.startContainer, range.startOffset);
                afterRange.setEnd(block, block.childNodes.length);
                const afterFrag = afterRange.extractContents();
                const hasAfter = !!(afterFrag.textContent.replace(/\u200B/g, '').trim() || afterFrag.querySelector('.re-math-inline'));
                if (hasAfter) {
                    afterEl = document.createElement(bTag);
                    afterEl.appendChild(afterFrag);
                }
            }
            if (!(block.textContent || '').replace(/\u200B/g, '').trim() && !block.querySelector('.re-math-inline')) {
                if (afterEl) frag.appendChild(afterEl);
                block.replaceWith(frag);
            } else {
                if (afterEl) frag.appendChild(afterEl);
                block.after(frag);
            }
        }

        this._focusAfterInsertedBlock(lastNode);
    },

    handleEditorClick(e) {
        const target = e.target;
        if (!target || typeof target.closest !== 'function') return;

        // 1. Task list checkbox toggle
        if (target.classList.contains('re-task-checkbox')) {
            const li = target.closest('li.re-task-item');
            if (li) {
                this._pushEditorUndoSnapshot(true);
                const checked = !!target.checked;
                li.classList.toggle('is-checked', checked);
                li.setAttribute('data-checked', checked ? 'true' : 'false');
                if (checked) target.setAttribute('checked', 'checked');
                else target.removeAttribute('checked');
                this._afterEditorMutation(true, true);
            }
            return;
        }

        // 2. Click on rendered KaTeX math chip/block -> open Formula Editor Popover
        const mathNode = target.closest('.re-math-inline, .re-math-block');
        if (mathNode && this._getRichEditor() && this._getRichEditor().contains(mathNode)) {
            e.preventDefault();
            e.stopPropagation();
            this.openMathPopoverForNode(mathNode);
            return;
        }

        // 3. Click on link -> open Link Editor Popover
        const linkNode = target.closest('a');
        if (linkNode && this._getRichEditor() && this._getRichEditor().contains(linkNode)) {
            e.preventDefault();
            e.stopPropagation();
            this.openLinkPopoverForNode(linkNode);
            return;
        }

        // 4. Close headings popover on clicking inside editor body
        this.closeEditorHeadingsPopover();
    },

    // Legacy no-ops kept safe if anything calls them
    updateMarkdownHighlight() {},
    syncMarkdownBackdropScroll() {},
    updateMarkdownToolbarState() { this.scheduleEditorToolbarUpdate(); },
    enableTabSupport() {}
};
