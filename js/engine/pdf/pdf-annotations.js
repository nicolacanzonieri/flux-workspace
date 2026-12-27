/**
 * @object FluxPdfAnnotations
 * @description Mixin providing highlight/comment creation, editing, resizing, moving,
 * deletion, and PDF text-layer highlight snapping for FluxPdfViewer.
 */
window.FluxPdfAnnotations = {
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
    },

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
    },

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
    },

    updateHighlightModeUI() {
        this.ui.updateHighlightModeUI(this.state.highlightMode);
    },

    changeHighlightLineHeight(delta) {
        if (this.dom.hlHeightInput && document.activeElement === this.dom.hlHeightInput) {
            this.dom.hlHeightInput.blur();
        }
        const cur = this.state.highlightLineHeight || 16;
        const nextVal = delta < 0 ? Math.max(4, cur + delta) : Math.min(120, cur + delta);
        if (nextVal === cur) return;
        this.applyHighlightLineHeightPx(nextVal, true);
    },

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
                this._annotationsDirty = true;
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
    },

    updateHighlightHeightUI() {
        this.ui.updateHighlightHeightUI(this.state.highlightLineHeight || 16);
    },

    toggleHighlightHeightPopup() {
        if (!this.dom.highlightHeightPopup) return;
        if (this.dom.highlightHeightPopup.classList.contains('hidden')) {
            this.ui.openHighlightHeightPopup(this.state.highlightLineHeight || 16);
        } else {
            this.closeHighlightHeightPopup();
        }
    },

    closeHighlightHeightPopup() {
        this.ui.closeHighlightHeightPopup();
    },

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
    },

    computeLineHighlightNormRect(startX, startY, currentX) {
        const pageH = this.state.pageHeight || 800;
        const linePx = Math.max(1, this.state.highlightLineHeight || 16);
        const normH = Math.min(1, linePx / pageH);
        const minX = Math.min(startX, currentX);
        const width = Math.abs(currentX - startX);
        const minY = Math.max(0, Math.min(1 - normH, startY - normH / 2));
        return { x: minX, y: minY, width, height: normH };
    },

    getHighlightConfig(colorKey) {
        const colors = (window.FluxPdfExporter && window.FluxPdfExporter.HIGHLIGHT_COLORS) || FluxPdfViewer.HIGHLIGHT_COLORS;
        return colors[colorKey] || colors.yellow;
    },

    getHighlightRgba(colorKey) {
        const colors = (window.FluxPdfExporter && window.FluxPdfExporter.HIGHLIGHT_COLORS) || FluxPdfViewer.HIGHLIGHT_COLORS;
        if (!colorKey) return colors.yellow.rgba;
        if (colors[colorKey]) return colors[colorKey].rgba;
        return colorKey;
    },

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
    },

    updateHighlightColorUI() {
        const config = this.getHighlightConfig(this.state.highlightColor);
        this.ui.updateHighlightColorUI(this.state.highlightColor, config);
    },

    toggleHighlightColorPopup() {
        if (!this.dom.highlightColorPopup) return;
        if (this.dom.highlightColorPopup.classList.contains('hidden')) {
            this.openHighlightColorPopup();
        } else {
            this.closeHighlightColorPopup();
        }
    },

    openHighlightColorPopup() {
        this.ui.openHighlightColorPopup();
    },

    closeHighlightColorPopup() {
        if (this.ui.closeHighlightColorPopup()) {
            this.updateHighlightSizeControl();
        }
    },

    updateHighlightColorPopupPosition() {
        // Position is handled via CSS identical to the comment size controller
    },

    renderAnnotations() {
        const currentAnnots = this.state.annotations.filter(a => a.page === this.state.currentPage);
        const renderedZoom = this.state.renderedZoom || this.state.zoom || 1;
        const currentW = this.state.pageWidth * renderedZoom;
        const currentH = this.state.pageHeight * renderedZoom;

        this.ui.renderAnnotations(
            currentAnnots,
            currentW,
            currentH,
            (colorKey) => this.getHighlightRgba(colorKey),
            {
                onHighlightClick: (e, annot) => {
                    if (Date.now() - this._lastPinchEndTime < 300) return;
                    if (this.state.activeTool === 'transform') {
                        e.stopPropagation();
                        this.selectAnnotationForResize(annot.id);
                    }
                },
                onTextClick: (e, annot) => {
                    if (Date.now() - this._lastPinchEndTime < 300) return;
                    if (this.state.activeTool === 'transform') {
                        e.stopPropagation();
                        const now = Date.now();
                        if (this.state.lastTextTapId === annot.id && (now - this.state.lastTextTapTime) < 320) {
                            this.state.lastTextTapId = null;
                            this.state.lastTextTapTime = 0;
                            this.openTextModal(annot.id);
                        } else {
                            this.state.lastTextTapId = annot.id;
                            this.state.lastTextTapTime = now;
                            this.selectAnnotationForResize(annot.id);
                        }
                    } else if (this.state.activeTool === 'text') {
                        e.stopPropagation();
                        this.openTextModal(annot.id);
                    }
                },
                onCommentClick: (e, annot) => {
                    e.stopPropagation();
                    if (Date.now() - this._lastPinchEndTime < 300) return;
                    if (this.state.activeTool === 'transform') {
                        this.selectAnnotationForResize(annot.id);
                    } else {
                        this.openCommentModal(annot.id, annot.text);
                    }
                }
            },
            renderedZoom
        );
    },

    openCommentModal(annotId, currentText = '') {
        this.state.activeEditingCommentId = annotId;
        this.ui.openCommentModal(currentText);
    },

    closeCommentModal() {
        this.ui.closeCommentModal();
        this.state.activeEditingCommentId = null;
        this.state.pendingCommentCoord = null;
        this.clearAllTouchState();
    },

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
    },

    // --- PDF TEXT ANNOTATIONS ---

    measurePdfTextBoxNormSize(text, fontSize, pageW, pageH, fixedWidthNorm = null) {
        const safeW = pageW || 600;
        const safeH = pageH || 800;
        const safeFont = Math.min(96, Math.max(8, fontSize || 16));
        const padX = 12;
        const padY = 8;
        const lineHeight = safeFont * 1.25;

        const canvas = this._textMeasureCanvas || (this._textMeasureCanvas = document.createElement('canvas'));
        const ctx = canvas.getContext('2d');
        ctx.font = `${safeFont}px Helvetica, Arial, sans-serif`;

        const rawLines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
        let maxRawLineW = 0;
        for (let i = 0; i < rawLines.length; i++) {
            const w = ctx.measureText(rawLines[i] || ' ').width;
            if (w > maxRawLineW) maxRawLineW = w;
        }

        const boxW = fixedWidthNorm
            ? Math.max(48, fixedWidthNorm * safeW)
            : Math.min(Math.max(60, safeW * 0.85), Math.max(48, maxRawLineW + padX + 4));
        const maxInnerW = Math.max(20, boxW - padX);

        let totalLines = 0;
        for (let i = 0; i < rawLines.length; i++) {
            const line = rawLines[i];
            if (!line) {
                totalLines++;
                continue;
            }
            const words = line.split(/\s+/);
            let cur = '';
            for (let w = 0; w < words.length; w++) {
                const candidate = cur ? `${cur} ${words[w]}` : words[w];
                if (ctx.measureText(candidate).width <= maxInnerW || !cur) {
                    cur = candidate;
                } else {
                    totalLines++;
                    cur = words[w];
                }
            }
            totalLines++;
        }

        const boxH = Math.max(lineHeight + padY, totalLines * lineHeight + padY);
        return {
            width: Math.min(1, boxW / safeW),
            height: Math.min(1, boxH / safeH)
        };
    },

    openTextModal(annotId = null, restoreDraft = null) {
        let text = '';
        let fontSize = this.state.defaultTextFontSize || 16;
        let color = this.state.defaultTextColor || '#111827';
        let isExisting = false;

        if (annotId) {
            const annot = this.state.annotations.find(a => a.id === annotId && a.type === 'text');
            if (annot) {
                text = annot.text || '';
                fontSize = Math.min(96, Math.max(8, Math.round(annot.fontSize || fontSize)));
                color = annot.color || color;
                this.state.activeEditingTextId = annotId;
                this.state.pendingTextCoord = null;
                isExisting = true;
            } else {
                this.state.activeEditingTextId = null;
            }
        } else {
            this.state.activeEditingTextId = null;
        }

        if (restoreDraft) {
            if (typeof restoreDraft.text === 'string') text = restoreDraft.text;
            if (Number.isFinite(restoreDraft.fontSize)) fontSize = Math.min(96, Math.max(8, Math.round(restoreDraft.fontSize)));
            if (restoreDraft.color) color = restoreDraft.color;
        }

        this.state.modalTextFontSize = fontSize;
        this.state.modalTextColor = color;
        this.ui.openTextModal({ text, fontSize, color, isExisting });
    },

    closeTextModal() {
        this.ui.closeTextModal();
        this.state.activeEditingTextId = null;
        this.state.pendingTextCoord = null;
        this.clearAllTouchState();
    },

    saveTextModal() {
        const rawText = (this.dom.textTextarea ? this.dom.textTextarea.value : '').replace(/\r\n?/g, '\n');
        if (!rawText.trim()) {
            if (this.state.activeEditingTextId) {
                const targetId = this.state.activeEditingTextId;
                this.pushHistoryState();
                this.state.annotations = this.state.annotations.filter(a => a.id !== targetId);
                if (this.state.selectedAnnotId === targetId) this.state.selectedAnnotId = null;
                this.closeTextModal();
                this.renderAnnotations();
                this.updateResizeBox();
                this.saveAnnotations();
            } else {
                this.closeTextModal();
            }
            return;
        }

        const fontSize = Math.min(96, Math.max(8, Math.round(this.state.modalTextFontSize || 16)));
        const color = this.state.modalTextColor || '#111827';
        this.state.defaultTextFontSize = fontSize;
        this.state.defaultTextColor = color;
        try {
            localStorage.setItem('flux-pdf-text-size', String(fontSize));
            localStorage.setItem('flux-pdf-text-color', color);
        } catch (_) {}

        const pageW = this.state.pageWidth || 600;
        const pageH = this.state.pageHeight || 800;

        this.pushHistoryState();
        if (this.state.activeEditingTextId) {
            const annot = this.state.annotations.find(a => a.id === this.state.activeEditingTextId && a.type === 'text');
            if (annot) {
                annot.text = rawText;
                annot.fontSize = fontSize;
                annot.color = color;
                const measured = this.measurePdfTextBoxNormSize(rawText, fontSize, pageW, pageH, annot.width);
                annot.height = Math.max(annot.height, measured.height);
                if (annot.y + annot.height > 1) {
                    annot.y = Math.max(0, 1 - annot.height);
                }
            }
        } else if (this.state.pendingTextCoord) {
            const { width, height } = this.measurePdfTextBoxNormSize(rawText, fontSize, pageW, pageH);
            const x = Math.max(0, Math.min(1 - width, this.state.pendingTextCoord.x));
            const y = Math.max(0, Math.min(1 - height, this.state.pendingTextCoord.y));
            const newAnnot = {
                id: 'txt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
                type: 'text',
                page: this.state.currentPage,
                x,
                y,
                width,
                height,
                text: rawText,
                fontSize,
                color
            };
            this.state.annotations.push(newAnnot);
        }

        this.closeTextModal();
        this.renderAnnotations();
        this.updateResizeBox();
        this.saveAnnotations();
    },

    deleteTextFromModal() {
        const targetId = this.state.activeEditingTextId;
        if (!targetId) {
            this.closeTextModal();
            return;
        }
        this.pushHistoryState();
        this.state.annotations = this.state.annotations.filter(a => a.id !== targetId);
        if (this.state.selectedAnnotId === targetId) this.state.selectedAnnotId = null;
        this.closeTextModal();
        this.renderAnnotations();
        this.updateResizeBox();
        this.saveAnnotations();
    },

    updateTextStyleControl() {
        if (this.state.activeTool !== 'transform' || !this.state.selectedAnnotId) {
            this.ui.updateTextStyleControlUI(false);
            return;
        }
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'text') {
            this.ui.updateTextStyleControlUI(false);
            return;
        }
        this.ui.updateTextStyleControlUI(true, {
            fontSize: annot.fontSize || 16,
            color: annot.color || '#111827'
        });
    },

    changeSelectedTextFontSize(delta) {
        if (this.dom.textSizeInput && document.activeElement === this.dom.textSizeInput) {
            this.dom.textSizeInput.blur();
        }
        if (!this.state.selectedAnnotId) return;
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'text') return;
        const cur = Math.min(96, Math.max(8, Math.round(annot.fontSize || 16)));
        const next = Math.min(96, Math.max(8, cur + delta));
        if (next === cur) return;
        this.applySelectedTextFontSizePx(next, true);
    },

    applySelectedTextFontSizePx(val, pushHistory = true) {
        if (!this.state.selectedAnnotId) return;
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'text') return;

        const target = Math.min(96, Math.max(8, Math.round(val)));
        this.state.defaultTextFontSize = target;
        try { localStorage.setItem('flux-pdf-text-size', String(target)); } catch (_) {}

        if (pushHistory) this.pushHistoryState();
        annot.fontSize = target;
        const measured = this.measurePdfTextBoxNormSize(annot.text || '', target, this.state.pageWidth || 600, this.state.pageHeight || 800, annot.width);
        annot.height = Math.max(annot.height, measured.height);
        if (annot.y + annot.height > 1) {
            annot.y = Math.max(0, 1 - annot.height);
        }

        this._annotationsDirty = true;
        this.renderAnnotations();
        this.updateResizeBox();
        this.saveAnnotations();
        this.syncHistoryUI();
    },

    applySelectedTextColor(hex) {
        if (!hex || !this.state.selectedAnnotId) return;
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'text') return;

        this.state.defaultTextColor = hex;
        try { localStorage.setItem('flux-pdf-text-color', hex); } catch (_) {}

        this.pushHistoryState();
        annot.color = hex;
        this._annotationsDirty = true;
        this.renderAnnotations();
        this.updateTextStyleControl();
        this.saveAnnotations();
    },

    setupTextEvents() {
        if (this.dom.textStyleControl) {
            this.dom.textStyleControl.addEventListener('pointerdown', (e) => e.stopPropagation());
            this.dom.textStyleControl.addEventListener('mousedown', (e) => e.stopPropagation());
        }
        if (this.dom.btnTextSizeMinus) {
            this.dom.btnTextSizeMinus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeSelectedTextFontSize(-2);
            });
        }
        if (this.dom.btnTextSizePlus) {
            this.dom.btnTextSizePlus.addEventListener('click', (e) => {
                e.stopPropagation();
                this.changeSelectedTextFontSize(2);
            });
        }
        if (this.dom.textSizeInput) {
            this.bindDirectSizeInput(
                this.dom.textSizeInput,
                () => {
                    const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
                    return annot && annot.type === 'text' ? Math.round(annot.fontSize || 16) : 16;
                },
                (val, pushHist) => this.applySelectedTextFontSizePx(val, pushHist),
                () => 96
            );
        }
        if (this.dom.textColorOpts) {
            this.dom.textColorOpts.forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const hex = btn.getAttribute('data-text-color');
                    if (hex) this.applySelectedTextColor(hex);
                });
            });
        }
        if (this.dom.btnTextEdit) {
            this.dom.btnTextEdit.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.state.selectedAnnotId) {
                    this.openTextModal(this.state.selectedAnnotId);
                }
            });
        }

        if (this.dom.textModal) {
            this.dom.textModal.addEventListener('click', (e) => {
                if (e.target === this.dom.textModal) this.closeTextModal();
            });
        }
        if (this.dom.btnCloseTextModal) {
            this.dom.btnCloseTextModal.addEventListener('click', () => this.closeTextModal());
        }
        if (this.dom.btnSaveText) {
            this.dom.btnSaveText.addEventListener('click', () => this.saveTextModal());
        }
        if (this.dom.btnDeleteText) {
            this.dom.btnDeleteText.addEventListener('click', () => this.deleteTextFromModal());
        }

        const updateModalSize = (val) => {
            const clamped = Math.min(96, Math.max(8, Math.round(val)));
            this.state.modalTextFontSize = clamped;
            this.ui.updateModalTextStyleUI({
                fontSize: clamped,
                color: this.state.modalTextColor || '#111827'
            });
        };
        if (this.dom.btnModalTextSizeMinus) {
            this.dom.btnModalTextSizeMinus.addEventListener('click', (e) => {
                e.stopPropagation();
                updateModalSize((this.state.modalTextFontSize || 16) - 2);
            });
        }
        if (this.dom.btnModalTextSizePlus) {
            this.dom.btnModalTextSizePlus.addEventListener('click', (e) => {
                e.stopPropagation();
                updateModalSize((this.state.modalTextFontSize || 16) + 2);
            });
        }
        if (this.dom.modalTextSizeInput) {
            this.dom.modalTextSizeInput.addEventListener('input', () => {
                const parsed = parseInt(this.dom.modalTextSizeInput.value, 10);
                if (Number.isFinite(parsed) && parsed >= 8) {
                    updateModalSize(parsed);
                }
            });
            const commitModalSize = () => {
                const parsed = parseInt(this.dom.modalTextSizeInput.value, 10);
                updateModalSize(Number.isFinite(parsed) ? parsed : (this.state.modalTextFontSize || 16));
                this.dom.modalTextSizeInput.value = this.state.modalTextFontSize;
            };
            this.dom.modalTextSizeInput.addEventListener('change', commitModalSize);
            this.dom.modalTextSizeInput.addEventListener('blur', commitModalSize);
        }
        if (this.dom.modalTextColorOpts) {
            this.dom.modalTextColorOpts.forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const hex = btn.getAttribute('data-text-color');
                    if (hex) {
                        this.state.modalTextColor = hex;
                        this.ui.updateModalTextStyleUI({
                            fontSize: this.state.modalTextFontSize || 16,
                            color: hex
                        });
                    }
                });
            });
        }
    },

    selectAnnotationForResize(annotId) {
        const changed = this.state.selectedAnnotId !== annotId;
        this.state.selectedAnnotId = annotId;
        if (changed && this.state.activeTool === 'transform') {
            this.closeHighlightColorPopup();
        }
        this.updateResizeBox();
    },

    updateResizeBox() {
        if (!this.dom.resizeBox) return;
        const canShowResizeBox = (
            this.state.activeTool === 'transform' ||
            this.state.activeTool === 'highlight'
        );
        let annot = null;
        if (canShowResizeBox && this.state.selectedAnnotId) {
            annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage) || null;
            if (!annot || (this.state.activeTool === 'highlight' && annot.type !== 'highlight')) {
                if (this.state.activeTool !== 'highlight') {
                    this.state.selectedAnnotId = null;
                }
                annot = null;
            }
        }

        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);
        this.ui.updateResizeBoxUI(annot, this.state.activeTool, currentW, currentH);

        this.updateCommentSizeControl();
        this.updateHighlightSizeControl();
        this.updateTextStyleControl();
        this.syncHighlightColorVisibility();
    },

    syncHighlightColorVisibility() {
        if (!this.dom.highlightColorSection) return;

        const isHighlightTool = this.state.activeTool === 'highlight';
        const isTransform = this.state.activeTool === 'transform';

        let selectedHighlight = null;
        if (isTransform && this.state.selectedAnnotId) {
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
        } else {
            this.dom.highlightColorSection.classList.add('hidden');
            this.closeHighlightColorPopup();
        }
    },

    getCommentBaseSize(annot) {
        const pageW = this.state.pageWidth || 600;
        if (annot && annot.width) {
            return Math.max(1, Math.round(annot.width * pageW));
        }
        return 28;
    },

    updateCommentSizeControl() {
        if (this.state.activeTool !== 'transform' || !this.state.selectedAnnotId) {
            this.ui.updateCommentSizeControlUI(false, 28);
            return;
        }
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'comment') {
            this.ui.updateCommentSizeControlUI(false, 28);
            return;
        }
        this.ui.updateCommentSizeControlUI(true, this.getCommentBaseSize(annot));
    },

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
    },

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

        this._annotationsDirty = true;
        this.renderAnnotations();
        this.updateResizeBox();
        this.updateCommentSizeControl();
        this.saveAnnotations();
        this.syncHistoryUI();
    },

    getSelectedHighlightPixelSize(axis) {
        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'highlight') return axis === 'width' ? 100 : 16;
        const pageDim = axis === 'width' ? (this.state.pageWidth || 600) : (this.state.pageHeight || 800);
        return Math.max(1, Math.round((axis === 'width' ? annot.width : annot.height) * pageDim));
    },

    closeHighlightSizeControl() {
        this.ui.closeHighlightSizeControl();
    },

    updateHighlightSizeControl() {
        const isColorPopupOpen = this.dom.highlightColorPopup && !this.dom.highlightColorPopup.classList.contains('hidden');
        if (this.state.activeTool !== 'transform' || !this.state.selectedAnnotId || isColorPopupOpen) {
            this.ui.updateHighlightSizeControlUI(false);
            return;
        }

        const annot = this.state.annotations.find(a => a.id === this.state.selectedAnnotId && a.page === this.state.currentPage);
        if (!annot || annot.type !== 'highlight') {
            this.ui.updateHighlightSizeControlUI(false);
            return;
        }

        const pageW = this.state.pageWidth || 600;
        const pageH = this.state.pageHeight || 800;
        this.ui.updateHighlightSizeControlUI(true, {
            wPx: Math.max(1, Math.round(annot.width * pageW)),
            hPx: Math.max(1, Math.round(annot.height * pageH)),
            maxPageW: Math.round(pageW),
            maxPageH: Math.round(pageH),
            isLine: annot.highlightMode === 'line'
        });
    },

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
    },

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

        this._annotationsDirty = true;
        this.renderAnnotations();
        this.updateResizeBox();
        this.saveAnnotations();
        this.syncHistoryUI();
    },

    findAnnotationAt(normX, normY) {
        const pageAnnots = this.state.annotations.filter(a => a.page === this.state.currentPage);
        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);

        for (let i = pageAnnots.length - 1; i >= 0; i--) {
            const ann = pageAnnots[i];
            if (ann.type === 'highlight' || ann.type === 'text') {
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
    },

    startMoveOperation(e, annot) {
        this.state.isMovingSelected = true;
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
            const curSize = annot.width ? annot.width * currentW : (annot.height ? annot.height * currentH : 28);
            left = annot.x * currentW - curSize / 2;
            top = annot.y * currentH - curSize / 2;
            width = curSize;
            height = curSize;
        }
        this.state.resizeInitialBounds = { left, top, width, height };
    },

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
    },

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
    },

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

        if (annot.type === 'highlight' || annot.type === 'text') {
            annot.x = finalLeft / currentW;
            annot.y = finalTop / currentH;
        } else if (annot.type === 'comment') {
            annot.x = (finalLeft + b.width / 2) / currentW;
            annot.y = (finalTop + b.height / 2) / currentH;
        }

        this.requestAnnotationRefresh();
    },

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
    },

    deleteSelectedAnnotation() {
        if (!this.state.selectedAnnotId) return;
        this.pushHistoryState();
        this.state.annotations = this.state.annotations.filter(a => a.id !== this.state.selectedAnnotId);
        this.state.selectedAnnotId = null;
        this.updateResizeBox();
        this.renderAnnotations();
        this.saveAnnotations();
    },

    rectsIntersect(r1, r2) {
        return !(r2.x > r1.x + r1.width || r2.x + r2.width < r1.x || r2.y > r1.y + r1.height || r2.y + r2.height < r1.y);
    },

    clearTextHighlightPreview() {
        this.state.textHighlightStartAnchor = null;
        this.state.textHighlightPreviewRects = [];
        if (this.dom.textHighlightPreview) {
            this.dom.textHighlightPreview.innerHTML = '';
        }
    },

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
    },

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
    },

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
};