/**
 * @object FluxAppSnapshot
 * @description Mixin managing runtime session snapshot persistence and restoration for FluxApp.
 */
window.FluxAppSnapshot = {
    captureRuntimeSnapshot() {
        if (this.isResetting || this._isRestoringSnapshot || !this.state.boardActive) return null;

        const boardView = this.whiteboard ? this.whiteboard.getState().view : null;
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
                if (snapshot.boardView) {
                    this.whiteboard.applySavedView(snapshot.boardView);
                }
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
                    if (snapshot.pdf.status === 'open' && !snapshot.pdf.splitMode) {
                        this.dom.editBar.classList.add('hidden');
                        this.dom.toolbar.classList.add('hidden');
                    }
                    await this.pdfViewer.open(pdfEl, snapshot.pdf);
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
                    if (snapshot.editor.splitMode) {
                        this.setEditorSplitMode(snapshot.editor.splitMode);
                    }
                    if (typeof snapshot.editor.coverTopbar === 'boolean') {
                        this.setEditorCoverTopbar(snapshot.editor.coverTopbar, false);
                    }
                    this.openEditor();
                    if (this.dom.richEditor && window.FluxRichEditorCodec) {
                        this.dom.richEditor.innerHTML = window.FluxRichEditorCodec.markdownToHtml(snapshot.editor.text ?? '');
                        this._ensureRootNormalized();
                        this._resetEditorHistory();
                        this.setTextAlignmentInEditor(snapshot.editor.textAlign || 'left', true);
                        this.syncLiveTextPreview(true);
                        const st = snapshot.editor.scrollTop || 0;
                        setTimeout(() => {
                            if (snapshot.pdf && snapshot.pdf.lastInteracted === 'pdf' && this.pdfViewer && this.pdfViewer.isSplit()) {
                                this.pdfViewer.focusViewer();
                            } else {
                                try { this.dom.richEditor.focus({ preventScroll: true }); } catch (_) { this.dom.richEditor.focus(); }
                            }
                            if (this.dom.richEditorScroller) {
                                this.dom.richEditorScroller.scrollTop = st;
                            }
                            this.scheduleEditorToolbarUpdate();
                        }, 120);
                    }
                }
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