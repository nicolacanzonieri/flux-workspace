/**
 * @object FluxAppSnapshot
 * @description Mixin managing runtime session snapshots and persistent cross-device
 * workspace view state (open windows, PDF page/zoom/center, editor caret/scroll,
 * split modes, and split-aware whiteboard camera) for FluxApp.
 */
window.FluxAppSnapshot = {
    adaptSplitModeToViewport(mode) {
        if (!mode) return null;
        const isLandscape = window.innerWidth >= window.innerHeight;
        if (isLandscape && (mode === 'top' || mode === 'bottom')) {
            return mode === 'top' ? 'left' : 'right';
        }
        if (!isLandscape && (mode === 'left' || mode === 'right')) {
            return mode === 'left' ? 'top' : 'bottom';
        }
        return mode;
    },

    getWhiteboardViewState() {
        const wb = this.whiteboard;
        if (!wb) return null;
        const baseView = wb.getState().view || {};
        const canvasW = wb.canvas.clientWidth || wb._lastWindowWidth || window.innerWidth;
        const canvasH = wb.canvas.clientHeight || wb._lastWindowHeight || window.innerHeight;
        const vCenter = typeof wb.getVisibleCenterScreen === 'function'
            ? wb.getVisibleCenterScreen()
            : { x: canvasW / 2, y: canvasH / 2 };
        const visibleCenterX = (vCenter.x - wb.view.offsetX) / wb.view.scale;
        const visibleCenterY = (vCenter.y - wb.view.offsetY) / wb.view.scale;
        const isSplitView = (Math.abs(vCenter.x - canvasW / 2) > 1 || Math.abs(vCenter.y - canvasH / 2) > 1);

        let visibleW = canvasW;
        let visibleH = canvasH;
        if (this.pdfViewer && this.pdfViewer.isSplit && this.pdfViewer.isSplit()) {
            const sm = this.pdfViewer.state.splitMode;
            if (sm === 'left' || sm === 'right') visibleW = canvasW / 2;
            else if (sm === 'top' || sm === 'bottom') visibleH = canvasH / 2;
        } else if (this.isEditorSplit && this.isEditorSplit()) {
            const sm = this.state.editorSplitMode;
            if (sm === 'left' || sm === 'right') visibleW = canvasW / 2;
            else if (sm === 'top' || sm === 'bottom') visibleH = canvasH / 2;
        }

        return {
            ...baseView,
            visibleCenterX,
            visibleCenterY,
            isSplitView,
            visibleWidth: visibleW,
            visibleHeight: visibleH
        };
    },

    applyWhiteboardViewState(view) {
        const wb = this.whiteboard;
        if (!wb || !view) return;
        if (
            view.isSplitView &&
            typeof view.visibleCenterX === 'number' && Number.isFinite(view.visibleCenterX) &&
            typeof view.visibleCenterY === 'number' && Number.isFinite(view.visibleCenterY)
        ) {
            const scale = view.scale ? view.scale : 1;
            wb.view.scale = Math.min(Math.max(scale, wb.config.minScale), wb.config.maxScale);
            const canvasW = wb.canvas.clientWidth || wb._lastWindowWidth || window.innerWidth;
            const canvasH = wb.canvas.clientHeight || wb._lastWindowHeight || window.innerHeight;
            const vCenter = typeof wb.getVisibleCenterScreen === 'function'
                ? wb.getVisibleCenterScreen()
                : { x: canvasW / 2, y: canvasH / 2 };
            wb.view.offsetX = vCenter.x - view.visibleCenterX * wb.view.scale;
            wb.view.offsetY = vCenter.y - view.visibleCenterY * wb.view.scale;
            wb._lastWindowWidth = canvasW;
            wb._lastWindowHeight = canvasH;
            if (wb.invalidateStaticLayer) wb.invalidateStaticLayer();
            if (wb.invalidateSelectionLayer) wb.invalidateSelectionLayer();
            wb.render();
            return;
        }
        if (typeof wb.applySavedView === 'function') {
            wb.applySavedView(view);
        }
    },

    _restoreEditorCaretAndScrollWithTabletSupport({ savedCaret, savedScroll, fallbackScrollTop = null, pdfShouldFocus = false }) {
        const ed = this.dom && this.dom.richEditor;
        if (!ed || !this.isEditorOpen || !this.isEditorOpen()) return;

        let userInteracted = false;
        const onUserInteract = () => {
            userInteracted = true;
            if (typeof this._clearRestoredCaretIndicator === 'function') {
                this._clearRestoredCaretIndicator();
            }
        };

        const cleanupInteractListeners = () => {
            ed.removeEventListener('pointerdown', onUserInteract, true);
            ed.removeEventListener('touchstart', onUserInteract, true);
            ed.removeEventListener('keydown', onUserInteract, true);
            ed.removeEventListener('input', onUserInteract, true);
        };

        ed.addEventListener('pointerdown', onUserInteract, { once: true, capture: true });
        ed.addEventListener('touchstart', onUserInteract, { once: true, capture: true, passive: true });
        ed.addEventListener('keydown', onUserInteract, { once: true, capture: true });
        ed.addEventListener('input', onUserInteract, { once: true, capture: true });

        const applyCaretAndScroll = () => {
            if (!this.isEditorOpen || !this.isEditorOpen() || !this.dom.richEditor || userInteracted) return;
            if (savedCaret && typeof this._restoreCanonicalCaret === 'function') {
                this._restoreCanonicalCaret(savedCaret);
            }
            if (savedScroll && typeof this._restoreEditorScrollAnchor === 'function') {
                this._restoreEditorScrollAnchor(savedScroll);
            } else if (typeof fallbackScrollTop === 'number' && this.dom.richEditorScroller) {
                this.dom.richEditorScroller.scrollTop = fallbackScrollTop;
            }
        };

        const syncFocusAndIndicator = () => {
            if (!this.isEditorOpen || !this.isEditorOpen() || !this.dom.richEditor || userInteracted) return;

            if (pdfShouldFocus && this.pdfViewer && this.pdfViewer.isSplit()) {
                this.pdfViewer.focusViewer();
                if (savedCaret && typeof this._showRestoredCaretIndicator === 'function') {
                    this._showRestoredCaretIndicator();
                }
                return;
            }

            if (document.activeElement !== this.dom.richEditor) {
                try {
                    this.dom.richEditor.focus({ preventScroll: true });
                } catch (_) {
                    try { this.dom.richEditor.focus(); } catch (__) {}
                }
                // Some tablet browsers reset caret to start on focus(); re-apply immediately after.
                applyCaretAndScroll();
            }

            if (document.activeElement === this.dom.richEditor) {
                if (typeof this._clearRestoredCaretIndicator === 'function') {
                    this._clearRestoredCaretIndicator();
                }
            } else if (savedCaret && typeof this._showRestoredCaretIndicator === 'function') {
                // OS blocked programmatic focus (common on iPadOS Safari & Android Chrome after async load/import):
                // show a blinking indicator at the exact saved cursor position until the user taps or types.
                this._showRestoredCaretIndicator();
            }
        };

        applyCaretAndScroll();
        syncFocusAndIndicator();

        requestAnimationFrame(() => {
            if (userInteracted) {
                cleanupInteractListeners();
                return;
            }
            applyCaretAndScroll();
            syncFocusAndIndicator();

            setTimeout(() => {
                if (userInteracted) {
                    cleanupInteractListeners();
                    return;
                }
                applyCaretAndScroll();
                syncFocusAndIndicator();
                this.scheduleEditorToolbarUpdate();
                this.scheduleEditorKeyboardSync();

                setTimeout(() => {
                    if (!userInteracted) {
                        if (document.activeElement !== this.dom.richEditor && typeof this._positionRestoredCaretIndicator === 'function' && this._reRestoredCaretEl) {
                            this._positionRestoredCaretIndicator();
                        }
                    }
                    cleanupInteractListeners();
                }, 260);
            }, 120);
        });
    },

    captureWorkspaceState() {
        if (this.isResetting || this._isRestoringSnapshot || this._isRestoringWorkspaceState || !this.state.boardActive) {
            return null;
        }

        const boardView = this.getWhiteboardViewState();

        let editor = null;
        const isEditorOpen = !!(this.dom.editorOverlay && !this.dom.editorOverlay.classList.contains('hidden'));
        if (isEditorOpen && this.state.editingElementId && this.dom.richEditor) {
            editor = {
                open: true,
                type: 'rich',
                elementId: this.state.editingElementId,
                boardId: this.state.activeBoardId || null,
                textAlign: this.state.editingTextAlignment || 'left',
                splitMode: this.state.editorSplitMode || null,
                coverTopbar: !!this.state.editorCoverTopbar,
                zoomPct: (this.editorUI && typeof this.editorUI.getEditorZoom === 'function')
                    ? this.editorUI.getEditorZoom()
                    : 100,
                caret: typeof this._captureCanonicalCaret === 'function' ? this._captureCanonicalCaret() : null,
                scroll: typeof this._captureEditorScrollAnchor === 'function' ? this._captureEditorScrollAnchor() : null
            };
        }

        let pdf = { status: 'closed' };
        if (this.pdfViewer) {
            const rawPdf = this.pdfViewer.getRuntimeState();
            if (rawPdf && rawPdf.status && rawPdf.status !== 'closed') {
                pdf = {
                    status: rawPdf.status,
                    elementId: rawPdf.elementId,
                    currentPage: rawPdf.currentPage || 1,
                    zoom: rawPdf.zoom || 1,
                    panX: rawPdf.panX || 0,
                    panY: rawPdf.panY || 0,
                    fitZoom: rawPdf.fitZoom,
                    relativeZoom: rawPdf.relativeZoom,
                    centerX: rawPdf.centerX,
                    centerY: rawPdf.centerY,
                    visibleWidthNorm: rawPdf.visibleWidthNorm,
                    visibleHeightNorm: rawPdf.visibleHeightNorm,
                    availW: rawPdf.availW,
                    availH: rawPdf.availH,
                    splitMode: rawPdf.splitMode || null,
                    lastSplitMode: rawPdf.lastSplitMode || null,
                    coverTopbar: !!rawPdf.coverTopbar,
                    lastInteracted: rawPdf.lastInteracted || 'pdf',
                    activeTool: rawPdf.activeTool || null,
                    highlightColor: rawPdf.highlightColor || 'yellow',
                    highlightMode: rawPdf.highlightMode || 'rect',
                    highlightLineHeight: rawPdf.highlightLineHeight || 16
                };
            }
        }

        return {
            version: 1,
            updatedAt: Date.now(),
            activeBoardId: this.state.activeBoardId || null,
            boardView,
            editor,
            lastEditorSplitMode: this.state.lastEditorSplitMode || null,
            pdf,
            lastPdfSplitMode: (this.pdfViewer && this.pdfViewer.state.lastClosedSplitMode) || null
        };
    },

    async restoreWorkspaceState(wsState) {
        if (!wsState || typeof wsState !== 'object') return;
        this._isRestoringWorkspaceState = true;
        try {
            if (wsState.lastEditorSplitMode) {
                this.state.lastEditorSplitMode = wsState.lastEditorSplitMode;
            }
            if (wsState.lastPdfSplitMode && this.pdfViewer) {
                this.pdfViewer.state.lastClosedSplitMode = wsState.lastPdfSplitMode;
            }

            const hasPdf = !!(wsState.pdf && wsState.pdf.status && wsState.pdf.status !== 'closed' && wsState.pdf.elementId && this.pdfViewer);
            const hasEditor = !!(wsState.editor && wsState.editor.open && wsState.editor.elementId && this.whiteboard);

            let pdfSplitMode = (hasPdf && wsState.pdf.splitMode)
                ? this.adaptSplitModeToViewport(wsState.pdf.splitMode)
                : null;
            let editorSplitMode = (hasEditor && wsState.editor.splitMode)
                ? this.adaptSplitModeToViewport(wsState.editor.splitMode)
                : null;

            // Keep dual split overlays on opposite halves if both are open
            if (pdfSplitMode && hasEditor && (!editorSplitMode || editorSplitMode === pdfSplitMode)) {
                editorSplitMode = this.getOppositeSplitMode(pdfSplitMode);
            } else if (editorSplitMode && hasPdf && wsState.pdf.status === 'open' && (!pdfSplitMode || pdfSplitMode === editorSplitMode)) {
                pdfSplitMode = this.getOppositeSplitMode(editorSplitMode);
            }

            if (hasPdf) {
                let pdfEl = this.whiteboard ? this.whiteboard.elements.find(el => el.id === wsState.pdf.elementId) : null;
                if (!pdfEl && this.project && Array.isArray(this.project.boards)) {
                    for (const b of this.project.boards) {
                        const found = (b.elements || []).find(el => el.id === wsState.pdf.elementId);
                        if (found) { pdfEl = found; break; }
                    }
                }
                if (pdfEl) {
                    const pdfRestorePayload = {
                        ...wsState.pdf,
                        splitMode: pdfSplitMode,
                        lastSplitMode: wsState.pdf.lastSplitMode ? this.adaptSplitModeToViewport(wsState.pdf.lastSplitMode) : null
                    };
                    if (pdfRestorePayload.status === 'open' && !pdfRestorePayload.splitMode) {
                        this.dom.editBar.classList.add('hidden');
                        this.dom.toolbar.classList.add('hidden');
                    }
                    await this.pdfViewer.open(pdfEl, pdfRestorePayload);
                }
            }

            if (hasEditor) {
                const editEl = this.whiteboard.elements.find(el => el.id === wsState.editor.elementId);
                if (editEl && editEl.type === 'text') {
                    this.whiteboard.interaction.selectedElements = [editEl];
                    this.updateEditBar();
                    if (wsState.editor.textAlign) {
                        editEl.textAlign = wsState.editor.textAlign;
                    }
                    if (typeof wsState.editor.zoomPct === 'number' && this.editorUI && typeof this.editorUI.applyEditorZoom === 'function') {
                        this.editorUI.applyEditorZoom(wsState.editor.zoomPct, false);
                    }
                    if (editorSplitMode) {
                        this.setEditorSplitMode(editorSplitMode);
                    }
                    if (typeof wsState.editor.coverTopbar === 'boolean') {
                        this.setEditorCoverTopbar(wsState.editor.coverTopbar, false);
                    }

                    const prevLastEditorSplit = this.state.lastEditorSplitMode;
                    if (!editorSplitMode) {
                        this.state.lastEditorSplitMode = null;
                    }
                    this.openEditor({ skipAutoFocus: true });
                    this.state.lastEditorSplitMode = prevLastEditorSplit;

                    this.setTextAlignmentInEditor(wsState.editor.textAlign || 'left', true);

                    const pdfShouldFocus = !!(
                        hasPdf &&
                        wsState.pdf.status === 'open' &&
                        wsState.pdf.lastInteracted === 'pdf' &&
                        this.pdfViewer &&
                        this.pdfViewer.isSplit()
                    );

                    this._restoreEditorCaretAndScrollWithTabletSupport({
                        savedCaret: wsState.editor.caret || null,
                        savedScroll: wsState.editor.scroll || null,
                        pdfShouldFocus
                    });
                }
            }

            if (this.whiteboard && wsState.boardView) {
                this.applyWhiteboardViewState(wsState.boardView);
            }
        } catch (err) {
            console.warn('Error restoring workspace state:', err);
        } finally {
            this._isRestoringWorkspaceState = false;
        }
    },

    captureRuntimeSnapshot() {
        if (this.isResetting || this._isRestoringSnapshot || !this.state.boardActive) return null;

        const boardView = this.getWhiteboardViewState();
        const selectedElementIds = this.whiteboard
            ? this.whiteboard.interaction.selectedElements.map(el => el.id).filter(id => id !== undefined && id !== null)
            : [];

        let editor = null;
        const isEditorOpen = this.dom.editorOverlay && !this.dom.editorOverlay.classList.contains('hidden');
        if (isEditorOpen && this.state.editingElementId && this.dom.richEditor) {
            editor = {
                type: 'rich',
                elementId: this.state.editingElementId,
                text: this._serializeEditorContent ? this._serializeEditorContent() : '',
                textAlign: this.state.editingTextAlignment || 'left',
                splitMode: this.state.editorSplitMode || null,
                coverTopbar: !!this.state.editorCoverTopbar,
                zoomPct: (this.editorUI && typeof this.editorUI.getEditorZoom === 'function')
                    ? this.editorUI.getEditorZoom()
                    : 100,
                caret: typeof this._captureCanonicalCaret === 'function' ? this._captureCanonicalCaret() : null,
                scroll: typeof this._captureEditorScrollAnchor === 'function' ? this._captureEditorScrollAnchor() : null,
                scrollTop: this.dom.richEditorScroller ? (this.dom.richEditorScroller.scrollTop || 0) : 0
            };
        }

        const pdf = this.pdfViewer ? this.pdfViewer.getRuntimeState() : { status: 'closed' };

        return {
            version: 2,
            timestamp: Date.now(),
            boardActive: true,
            activeWorkspaceId: this.state.activeWorkspaceId || null,
            activeBoardId: this.state.activeBoardId,
            boardView,
            activeTool: this.state.activeTool || 'select',
            selectedElementIds,
            penSettings: {
                penType: this.state.penType,
                penColor: this.state.penColor,
                penIsAuto: this.state.penIsAuto,
                penWidth: this.state.penWidth,
                penDashStyle: this.state.penDashStyle,
                highlighterColor: this.state.highlighterColor,
                highlighterIsAuto: this.state.highlighterIsAuto,
                highlighterMode: this.state.highlighterMode,
                highlighterHeight: this.state.highlighterHeight,
                lineSnapActive: this.state.lineSnapActive,
                lineEndpointSnapActive: this.state.lineEndpointSnapActive
            },
            library: {
                open: !!(this.dom.libPopup && !this.dom.libPopup.classList.contains('hidden')),
                mode: this.state.libraryMode || 'boards'
            },
            editor,
            lastEditorSplitMode: this.state.lastEditorSplitMode || null,
            pdf,
            lastPdfSplitMode: (this.pdfViewer && this.pdfViewer.state.lastClosedSplitMode) || null,
            settingsOpen: this.isSettingsOpen(),
            settingsSection: this.settingsUI
                ? this.settingsUI.getActivePageId()
                : (this._activeSettingsSection || null)
        };
    },

    saveRuntimeSnapshot() {
        if (this.runtimeSnapshotTimeout) {
            clearTimeout(this.runtimeSnapshotTimeout);
            this.runtimeSnapshotTimeout = null;
        }
        const snap = this.captureRuntimeSnapshot();
        if (!snap) return;
        try {
            localStorage.setItem(this.RAM_SNAPSHOT_KEY, JSON.stringify(snap));
        } catch (e) {
            console.warn('Could not save RAM snapshot:', e);
        }
    },

    scheduleRuntimeSnapshot(delay = 1000) {
        if (this._isRestoringSnapshot || this.isResetting || !this.state.boardActive) return;
        if (this.runtimeSnapshotTimeout) {
            clearTimeout(this.runtimeSnapshotTimeout);
        }
        this.runtimeSnapshotTimeout = setTimeout(() => {
            this.saveRuntimeSnapshot();
        }, delay);
        if (typeof this.scheduleWorkspaceStateSave === 'function') {
            this.scheduleWorkspaceStateSave(delay);
        }
    },

    loadRuntimeSnapshot() {
        try {
            const raw = localStorage.getItem(this.RAM_SNAPSHOT_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    },

    clearRuntimeSnapshot() {
        if (this.runtimeSnapshotTimeout) {
            clearTimeout(this.runtimeSnapshotTimeout);
            this.runtimeSnapshotTimeout = null;
        }
        try {
            localStorage.removeItem(this.RAM_SNAPSHOT_KEY);
        } catch (e) {}
    },

    async restoreFromRuntimeSnapshot(snapshot) {
        if (!snapshot) return;
        this._isRestoringSnapshot = true;

        try {
            const targetWsId = snapshot.activeWorkspaceId || this.state.activeWorkspaceId || (this.fs ? this.fs.lastActiveWorkspaceId : null);
            if (this.fs && targetWsId) {
                const node = await FluxDB.getFsNode(targetWsId);
                if (!node || node.type !== 'workspace') {
                    this.clearRuntimeSnapshot();
                    return;
                }
                if (!this.savedProject || this.savedProject.id !== targetWsId) {
                    this.savedProject = await FluxDB.loadWorkspaceProject(targetWsId);
                }
                this.state.activeWorkspaceId = targetWsId;
                await this.fs.setLastActiveWorkspace(targetWsId);
            }

            if (!this.savedProject || !Array.isArray(this.savedProject.boards) || this.savedProject.boards.length === 0) {
                this.clearRuntimeSnapshot();
                return;
            }

            this.state.activeBoardId = null;
            this.project = this.savedProject;
            await this.migrateLegacyEmbeddedAssets(this.project);
            this.syncProjectThemeColors(this.project);

            const targetBoardId = (snapshot.activeBoardId && this.project.boards.some(b => b.id === snapshot.activeBoardId))
                ? snapshot.activeBoardId
                : this.project.boards[0].id;
            this.project.activeBoardId = targetBoardId;

            if (snapshot.penSettings) {
                if (snapshot.penSettings.penType !== undefined) this.setPenType(snapshot.penSettings.penType, true);
                if (snapshot.penSettings.penColor !== undefined) this.state.penColor = snapshot.penSettings.penColor;
                if (snapshot.penSettings.penIsAuto !== undefined) this.state.penIsAuto = snapshot.penSettings.penIsAuto;
                if (snapshot.penSettings.penWidth !== undefined) this.state.penWidth = snapshot.penSettings.penWidth;
                if (snapshot.penSettings.penDashStyle !== undefined) this.state.penDashStyle = snapshot.penSettings.penDashStyle;
                if (snapshot.penSettings.highlighterColor !== undefined) this.state.highlighterColor = snapshot.penSettings.highlighterColor;
                if (snapshot.penSettings.highlighterIsAuto !== undefined) this.state.highlighterIsAuto = snapshot.penSettings.highlighterIsAuto;
                if (snapshot.penSettings.highlighterMode !== undefined) this.setHighlighterMode(snapshot.penSettings.highlighterMode, true);
                if (snapshot.penSettings.highlighterHeight !== undefined) this.state.highlighterHeight = snapshot.penSettings.highlighterHeight;
                if (snapshot.penSettings.lineSnapActive !== undefined) this.state.lineSnapActive = snapshot.penSettings.lineSnapActive;
                if (snapshot.penSettings.lineEndpointSnapActive !== undefined) this.state.lineEndpointSnapActive = snapshot.penSettings.lineEndpointSnapActive;
            }
            if (snapshot.lastEditorSplitMode) {
                this.state.lastEditorSplitMode = snapshot.lastEditorSplitMode;
            }
            if (snapshot.lastPdfSplitMode && this.pdfViewer) {
                this.pdfViewer.state.lastClosedSplitMode = snapshot.lastPdfSplitMode;
            }

            this.loadProjectAndStart(false);

            if (this.whiteboard) {
                if (snapshot.activeTool) {
                    this.selectTool(snapshot.activeTool);
                }
                if (Array.isArray(snapshot.selectedElementIds) && snapshot.selectedElementIds.length > 0) {
                    const idSet = new Set(snapshot.selectedElementIds);
                    this.whiteboard.interaction.selectedElements = this.whiteboard.elements.filter(el => idSet.has(el.id));
                    this.whiteboard.render();
                    this.updateEditBar();
                }
            }

            if (snapshot.library) {
                if (snapshot.library.mode) {
                    this.state.libraryMode = snapshot.library.mode;
                }
                if (snapshot.library.open && this.dom.libPopup) {
                    this.dom.libPopup.classList.remove('hidden');
                    this.switchLibraryView(this.state.libraryMode || 'boards');
                }
            }

            if (snapshot.pdf && snapshot.pdf.status && snapshot.pdf.status !== 'closed' && snapshot.pdf.elementId && this.pdfViewer) {
                let pdfEl = this.whiteboard ? this.whiteboard.elements.find(el => el.id === snapshot.pdf.elementId) : null;
                if (!pdfEl) {
                    for (const b of this.project.boards) {
                        const found = (b.elements || []).find(el => el.id === snapshot.pdf.elementId);
                        if (found) { pdfEl = found; break; }
                    }
                }
                if (pdfEl) {
                    const adaptedPdf = {
                        ...snapshot.pdf,
                        splitMode: snapshot.pdf.splitMode ? this.adaptSplitModeToViewport(snapshot.pdf.splitMode) : null
                    };
                    if (adaptedPdf.status === 'open' && !adaptedPdf.splitMode) {
                        this.dom.editBar.classList.add('hidden');
                        this.dom.toolbar.classList.add('hidden');
                    }
                    await this.pdfViewer.open(pdfEl, adaptedPdf);
                }
            }

            if (snapshot.editor && snapshot.editor.type && snapshot.editor.elementId && this.whiteboard) {
                const editEl = this.whiteboard.elements.find(el => el.id === snapshot.editor.elementId);
                if (editEl && editEl.type === 'text') {
                    this.whiteboard.interaction.selectedElements = [editEl];
                    this.updateEditBar();
                    if (snapshot.editor.textAlign) {
                        editEl.textAlign = snapshot.editor.textAlign;
                    }
                    if (typeof snapshot.editor.zoomPct === 'number' && this.editorUI && typeof this.editorUI.applyEditorZoom === 'function') {
                        this.editorUI.applyEditorZoom(snapshot.editor.zoomPct, false);
                    }
                    const adaptedEditorSplit = snapshot.editor.splitMode
                        ? this.adaptSplitModeToViewport(snapshot.editor.splitMode)
                        : null;
                    if (adaptedEditorSplit) {
                        this.setEditorSplitMode(adaptedEditorSplit);
                    }
                    if (typeof snapshot.editor.coverTopbar === 'boolean') {
                        this.setEditorCoverTopbar(snapshot.editor.coverTopbar, false);
                    }

                    const prevLastEditorSplit = this.state.lastEditorSplitMode;
                    if (!adaptedEditorSplit) {
                        this.state.lastEditorSplitMode = null;
                    }
                    this.openEditor({ skipAutoFocus: true });
                    this.state.lastEditorSplitMode = prevLastEditorSplit;

                    if (this.dom.richEditor && window.FluxRichEditorCodec) {
                        this.dom.richEditor.innerHTML = window.FluxRichEditorCodec.markdownToHtml(snapshot.editor.text ?? '');
                        this._ensureRootNormalized();
                        this._resetEditorHistory();
                        this.setTextAlignmentInEditor(snapshot.editor.textAlign || 'left', true);
                        this.syncLiveTextPreview(true);

                        const pdfShouldFocus = !!(
                            snapshot.pdf &&
                            snapshot.pdf.status === 'open' &&
                            snapshot.pdf.lastInteracted === 'pdf' &&
                            this.pdfViewer &&
                            this.pdfViewer.isSplit()
                        );

                        this._restoreEditorCaretAndScrollWithTabletSupport({
                            savedCaret: snapshot.editor.caret || null,
                            savedScroll: snapshot.editor.scroll || null,
                            fallbackScrollTop: snapshot.editor.scrollTop || 0,
                            pdfShouldFocus
                        });
                    }
                }
            }

            if (this.whiteboard && snapshot.boardView) {
                this.applyWhiteboardViewState(snapshot.boardView);
            }

            if (snapshot.settingsOpen && this.dom.settingsModal) {
                this.openSettingsModal(snapshot.settingsSection || 'root');
            }
        } catch (err) {
            console.warn('Error restoring RAM snapshot:', err);
        } finally {
            this.savedProject = null;
            this._isRestoringSnapshot = false;
        }
    }
};