/**
 * @class FluxApp
 * @description Main Application Controller for Flux Workspace.
 * Orchestrates:
 * - UI State Management (Menus, Modals, Toolbars)
 * - Project Logic (Loading, Saving, Boards management)
 * - Library System (Boards, Scenes, Documents, Timers)
 * - Mixin Integrations (ProjectIO, Clipboard, Snapshot, Settings, Editor)
 */
class FluxApp {
    constructor() {
        this.ui = new FluxAppUI(this);
        this.dom = this.ui.dom;
        this.settingsUI = typeof FluxSettingsUI !== 'undefined' ? new FluxSettingsUI(this) : null;
        this.editorUI = new FluxEditorUI(this.dom);
        this.onboarding = typeof FluxOnboarding !== 'undefined' ? new FluxOnboarding(this) : null;
        this.fs = typeof FluxFileSystem !== 'undefined' ? new FluxFileSystem(this) : null;
        this.fsUI = (typeof FluxFileSystemUI !== 'undefined' && this.fs) ? new FluxFileSystemUI(this, this.fs) : null;

        // App Internal State
        this.state = {
            isReady: false,
            boardActive: false,
            activeTool: 'select',
            pickingMode: 'stroke', // 'stroke' or 'fill'
            activeWorkspaceId: null,
            activeBoardId: null,
            editingElementId: null,
            editingTextAlignment: 'left',
            editorSplitMode: null,
            lastEditorSplitMode: null,
            editorCoverTopbar: false,
            libraryMode: 'boards',
            dragSrcId: null, // For Drag & Drop reordering
            lineSnapActive: false,
            lineEndpointSnapActive: false,
            penType: 'pen',
            penColor: 'auto',
            penIsAuto: true,
            penWidth: 3,
            penOpacity: 1,
            highlighterColor: '#facc15',
            highlighterIsAuto: false,
            highlighterOpacity: 0.4,
            highlighterMode: 'rect',
            highlighterHeight: 24,
            penDashStyle: 'solid',
            penEraserActive: false,
            penToolbarPosition: 'bottom',
            editingToolbarPosKey: 'drawing',
            toolbarPositions: {
                drawing: 'bottom',
                text: 'bottom',
                line: 'bottom',
                shape: 'bottom',
                pen: 'bottom',
                highlight: 'bottom',
                image: 'bottom',
                pdf: 'bottom',
                mixed: 'bottom'
            },
            themeMode: 'dark',
            languageMode: 'auto',
            deviceType: 'computer',
            topBarLayout: 'default',
            palmRejectionMode: 'auto',
            topMarginMode: 'portrait',
            gridEnabled: true,
            gridStyle: 'dots',
            gridSpacings: {
                dots: 40,
                squares: 40,
                lines: 36
            },
            gridOpacities: {
                dots: 10,
                squares: 10,
                lines: 10
            },
            measurementUnit: 'px',
            longPressSelectEnabled: false,
            longPressDelay: 450,
            longPressIndicatorMode: 'fade',
            multiSelectHoldDelay: 2000,
            holdStraightenEnabled: false,
            holdStraightenDelay: 500,
            rememberElementColors: false,
            lastElementColors: {
                line: { color: 'auto', isAuto: true },
                shape: { color: 'auto', isAuto: true },
                shapeFill: { color: 'transparent', isAuto: false },
                text: { color: 'auto', isAuto: true },
                pdf: { color: 'auto', isAuto: true }
            },
            pdfNavMode: 'arrows',
            pdfEdgeZoneWidth: 15,
            pdfNavDelaySec: 3,
            pdfToolbarPosition: 'bottom',
            geminiButtonEnabled: true,
            spectrumH: 191,
            spectrumS: 1,
            spectrumV: 1
        };

        // Project Data Model
        this.project = {
            name: "Untitled Project",
            boards: [],
            contentUpdatedAt: null,
            elementCount: 0,
            workspaceState: null
        };

        this.RAM_SNAPSHOT_KEY = 'flux_ram_snapshot';
        this.savedProject = null;
        this.lastWorkspaceNode = null;
        this.autoSaveTimeout = null;
        this.runtimeSnapshotTimeout = null;
        this._wsStateSaveTimeout = null;
        this._saveChain = Promise.resolve();
        this._skipSaveOnReturn = false;
        this._freezeWorkspaceState = false;
        this._isRestoringWorkspaceState = false;
        this._projectDirty = false;
        this._projectMetaDirty = false;
        this._dirtyBoardIds = new Set();
        this._deletedBoardIds = new Set();
        this._livePreviewTimer = null;
        this._isRestoringSnapshot = false;
        this._sawBeforeUnload = false;
        this._beforeUnloadResetTimer = null;
        this._preserveSnapshotOnUnload = false;
        this._activeSettingsSection = null;
        this._settingsStack = [];
        this._optionsBoardId = null;
        this._opacityUndoSnapshot = null;
        this._opacityUndoTargets = null;
        this.pendingExternalUrl = null;
        this.pendingWorker = null;
        this.pendingUpdateVersion = null;
        this._trackedWorkers = new WeakSet();
        this._updateFoundBound = false;
        this._updateReloadInProgress = false;
        this.isResetting = false;
        this.katexStyles = "";
        this.katexBaseCSS = "";
        this.katexFontFaces = [];
        this.katexClassRules = [];
        this.whiteboard = null;
        this.pdfViewer = null;
        this.clipboardCache = null;
        this._handledNativePaste = false;
        this.init();
    }

    /**
     * @method init
     * @description Entry point. Loads resources, inits sub-modules, and binds events.
     */
    async init() {
        await this.loadExternalStyles();

        if (typeof FluxWhiteboard !== 'undefined') this.whiteboard = new FluxWhiteboard('flux-canvas');
        if (typeof FluxPdfViewer !== 'undefined') this.pdfViewer = new FluxPdfViewer();

        this.loadSettings();
        if (this.settingsUI) {
            this.settingsUI.init();
        }
        if (this.fs) {
            await this.fs.init();
        }
        if (this.fsUI) {
            this.fsUI.init();
        }
        await this.checkSavedProject();
        this.bindEvents();

        const ramSnapshot = this.loadRuntimeSnapshot();
        let canRestoreRuntime = false;
        if (ramSnapshot && ramSnapshot.boardActive) {
            if (this.fs) {
                const targetWsId = ramSnapshot.activeWorkspaceId || this.fs.lastActiveWorkspaceId;
                const node = targetWsId ? await FluxDB.getFsNode(targetWsId) : null;
                if (node && node.type === 'workspace') {
                    const wsProject = await FluxDB.loadWorkspaceProject(targetWsId);
                    if (wsProject && Array.isArray(wsProject.boards) && wsProject.boards.length > 0) {
                        this.savedProject = wsProject;
                        this.state.activeWorkspaceId = targetWsId;
                        canRestoreRuntime = true;
                    }
                }
            } else if (this.savedProject && Array.isArray(this.savedProject.boards) && this.savedProject.boards.length > 0) {
                canRestoreRuntime = true;
            }
            if (!canRestoreRuntime) {
                this.clearRuntimeSnapshot();
            }
        }

        if (this.fsUI) {
            this.fsUI.render();
        }

        const needsOnboarding = !!(this.onboarding && localStorage.getItem('flux-onboarding-completed') !== 'true');

        if (canRestoreRuntime) {
            document.body.classList.add('board-entrance-pending');
            await this.restoreFromRuntimeSnapshot(ramSnapshot);
            this.revealApplication(true);
            setTimeout(() => {
                if (this.state.boardActive) {
                    this.playBoardEntranceSequence();
                } else {
                    document.body.classList.remove('board-entrance-pending');
                }
            }, 120);
        } else if (needsOnboarding) {
            document.body.classList.add('onboarding-active');
            if (this.dom.topNav) this.dom.topNav.classList.add('hidden');
            if (this.dom.menu) this.dom.menu.classList.add('hidden');

            this.dom.app.classList.remove('hidden');
            this.dom.app.classList.add('visible');
            this.state.isReady = true;

            this.onboarding.open(() => {
                try {
                    localStorage.setItem('flux-onboarding-completed', 'true');
                } catch (_) {}

                const onboardingEl = document.getElementById('onboarding-overlay');
                if (onboardingEl && document.activeElement && onboardingEl.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
                    document.activeElement.blur();
                }

                document.body.classList.remove('onboarding-active');
                if (this.dom.topNav) this.dom.topNav.classList.remove('hidden');
                if (this.dom.menu) this.dom.menu.classList.remove('hidden');

                if (this.dom.mainTitle) {
                    this.dom.mainTitle.classList.add('initial-center');
                    this.dom.mainTitle.classList.remove('fade-in');
                }
                if (this.dom.menuContent) {
                    this.dom.menuContent.classList.add('invisible');
                    this.dom.menuContent.classList.remove('fade-in');
                }

                requestAnimationFrame(() => {
                    if (this.dom.mainTitle) {
                        this.dom.mainTitle.classList.add('fade-in');
                        setTimeout(() => {
                            if (this.dom.mainTitle) {
                                this.dom.mainTitle.classList.remove('initial-center');
                            }
                            setTimeout(() => {
                                if (this.dom.menuContent) {
                                    this.dom.menuContent.classList.remove('invisible');
                                    this.dom.menuContent.classList.add('fade-in');
                                }
                            }, 280);
                        }, 180);
                    }
                });
            });

            if (this.dom.splash) {
                this.dom.splash.classList.add('fast-fade-out');
                requestAnimationFrame(() => {
                    this.dom.splash.classList.add('fade-out');
                });
            }
        } else {
            this.revealApplication(false);
        }

        this.checkForStartupUpdate();
    }

    async loadExternalStyles() {
        if (window.FluxKatexService) {
            await window.FluxKatexService.loadExternalStyles();
            this.katexStyles = window.FluxKatexService.katexStyles;
            this.katexBaseCSS = window.FluxKatexService.katexBaseCSS;
            this.katexFontFaces = window.FluxKatexService.katexFontFaces;
            this.katexClassRules = window.FluxKatexService.katexClassRules;
        }
    }

    async _loadKatexFontFace(face) {
        if (window.FluxKatexService) {
            return window.FluxKatexService._loadKatexFontFace(face);
        }
        return '';
    }

    async getKatexStylesForHtml(html) {
        if (window.FluxKatexService) {
            const css = await window.FluxKatexService.getKatexStylesForHtml(html);
            this.katexStyles = window.FluxKatexService.katexStyles;
            this.katexBaseCSS = window.FluxKatexService.katexBaseCSS;
            return css;
        }
        return '';
    }

    /**
     * @method revealApplication
     * @description Orchestrates the startup animation sequence.
     */
    async revealApplication(skipHomeAnimation = false) {
        await this.ui.revealApplication(skipHomeAnimation);
        this.state.isReady = true;
    }

    /**
     * @method saveCurrentBoardState
     * @description Synchronizes the Whiteboard canvas state into the Project Data Model.
     */
    saveCurrentBoardState() {
        if (this.pdfViewer) {
            this.pdfViewer.saveAnnotations();
        }
        if (this.state.activeBoardId && this.whiteboard) {
            const board = this.project.boards.find(b => b.id === this.state.activeBoardId);
            if (board) {
                const currentState = this.whiteboard.getState();
                if (this.isEditorOpen && this.isEditorOpen() && this.state.editingElementId && typeof this._serializeEditorContent === 'function') {
                    const liveMd = this._serializeEditorContent();
                    const liveAlign = this.state.editingTextAlignment || 'left';
                    const targetEl = currentState.elements.find(el => el && el.id === this.state.editingElementId);
                    if (targetEl && targetEl.type === 'text') {
                        targetEl.content = liveMd;
                        targetEl.textAlign = liveAlign;
                    }
                }
                board.elements = currentState.elements;
                board.view = typeof this.getWhiteboardViewState === 'function'
                    ? this.getWhiteboardViewState()
                    : currentState.view;
            }
            this.project.activeBoardId = this.state.activeBoardId;
        }
        if (
            this.state.boardActive &&
            !this._freezeWorkspaceState &&
            !this._isRestoringWorkspaceState &&
            !this._isRestoringSnapshot &&
            typeof this.captureWorkspaceState === 'function'
        ) {
            this.project.workspaceState = this.captureWorkspaceState();
        }
    }

    scheduleWorkspaceStateSave(delay = 800) {
        if (
            this.isResetting ||
            this._skipSaveOnReturn ||
            this._freezeWorkspaceState ||
            this._isRestoringWorkspaceState ||
            this._isRestoringSnapshot ||
            !this.state.boardActive
        ) {
            return;
        }
        if (this._wsStateSaveTimeout) {
            clearTimeout(this._wsStateSaveTimeout);
        }
        this._wsStateSaveTimeout = setTimeout(() => {
            this._wsStateSaveTimeout = null;
            this.saveWorkspaceStateOnly();
        }, delay);
    }

    saveWorkspaceStateOnly() {
        if (this._wsStateSaveTimeout) {
            clearTimeout(this._wsStateSaveTimeout);
            this._wsStateSaveTimeout = null;
        }
        if (
            this.isResetting ||
            this._skipSaveOnReturn ||
            this._freezeWorkspaceState ||
            this._isRestoringWorkspaceState ||
            this._isRestoringSnapshot ||
            !this.state.boardActive ||
            typeof this.captureWorkspaceState !== 'function'
        ) {
            return Promise.resolve(false);
        }
        const wsState = this.captureWorkspaceState();
        if (!wsState) return Promise.resolve(false);
        this.project.workspaceState = wsState;
        const wsId = this.state.activeWorkspaceId;
        const activeBoardId = this.state.activeBoardId;
        if (wsId && typeof FluxDB.saveWorkspaceState === 'function') {
            this._saveChain = (this._saveChain || Promise.resolve())
                .then(() => FluxDB.saveWorkspaceState(wsId, wsState, activeBoardId))
                .catch((err) => {
                    console.warn("saveWorkspaceStateOnly failed:", err);
                    return false;
                });
            return this._saveChain;
        }
        if (this.hasPendingProjectChanges()) {
            return this.autoSaveProject();
        }
        return Promise.resolve(false);
    }

    hasPendingProjectChanges() {
        return !!(
            this._projectDirty ||
            this._projectMetaDirty ||
            this._dirtyBoardIds.size > 0 ||
            this._deletedBoardIds.size > 0
        );
    }

    countWorkspaceElements(project = this.project) {
        if (!project || !Array.isArray(project.boards)) return 0;
        return FluxDB.countElements(project.boards);
    }

    markContentModified(boardId = null) {
        if (this.isResetting || this._skipSaveOnReturn) return;
        if (!this.project) return;
        this.project.contentUpdatedAt = Date.now();
        this.project.elementCount = this.countWorkspaceElements(this.project);
        this._projectMetaDirty = true;
        this.scheduleAutoSave(boardId);
    }

    scheduleAutoSave(boardId = null) {
        this._projectDirty = true;
        const targetId = boardId || this.state.activeBoardId;
        if (targetId) {
            this._dirtyBoardIds.add(targetId);
        }
        if (this.autoSaveTimeout) {
            clearTimeout(this.autoSaveTimeout);
        }
        this.autoSaveTimeout = setTimeout(() => {
            this.autoSaveProject();
        }, 1300);
        this.scheduleRuntimeSnapshot(1000);
    }

    autoSaveProject(forceAll = false) {
        if (this.autoSaveTimeout) {
            clearTimeout(this.autoSaveTimeout);
            this.autoSaveTimeout = null;
        }
        if (this.isResetting || this._skipSaveOnReturn) {
            return this._saveChain;
        }
        if (!this.state.boardActive || !this.project || !this.project.boards || this.project.boards.length === 0) {
            return this._saveChain;
        }
        if (!forceAll && !this.hasPendingProjectChanges()) {
            return this._saveChain;
        }

        if (this.state.activeBoardId && (this._projectDirty || this._dirtyBoardIds.has(this.state.activeBoardId))) {
            this._dirtyBoardIds.add(this.state.activeBoardId);
        }
        this.saveCurrentBoardState();

        const dirtyIds = forceAll ? null : new Set(this._dirtyBoardIds);
        const deletedIds = this._deletedBoardIds.size > 0 ? new Set(this._deletedBoardIds) : null;
        const wsId = this.state.activeWorkspaceId;
        const node = (wsId && this.fs) ? this.fs.getWorkspaceNode(wsId) : null;
        const projectSnapshot = {
            ...this.project,
            boards: this.project.boards.map(b => ({ ...b }))
        };
        const elementCount = this.countWorkspaceElements(projectSnapshot);
        projectSnapshot.elementCount = elementCount;
        projectSnapshot.contentUpdatedAt = (typeof this.project.contentUpdatedAt === 'number' && this.project.contentUpdatedAt > 0)
            ? this.project.contentUpdatedAt
            : ((node && typeof node.contentUpdatedAt === 'number' && node.contentUpdatedAt > 0)
                ? node.contentUpdatedAt
                : Date.now());
        this.project.elementCount = elementCount;
        this.project.contentUpdatedAt = projectSnapshot.contentUpdatedAt;

        this._projectDirty = false;
        this._projectMetaDirty = false;
        this._dirtyBoardIds.clear();
        this._deletedBoardIds.clear();

        if (node) {
            node.name = projectSnapshot.name || node.name;
            node.activeBoardId = projectSnapshot.activeBoardId || null;
            node.boardIds = projectSnapshot.boards.map(b => b.id);
            node.boardCount = projectSnapshot.boards.length;
            node.elementCount = elementCount;
            node.updatedAt = Date.now();
            node.contentUpdatedAt = projectSnapshot.contentUpdatedAt;
        }

        this._saveChain = (this._saveChain || Promise.resolve()).then(async () => {
            if (this.isResetting) return false;
            if (wsId) {
                return FluxDB.saveWorkspaceProject(wsId, projectSnapshot, dirtyIds, deletedIds);
            }
            return FluxDB.saveProject(projectSnapshot, dirtyIds, deletedIds);
        }).catch((err) => {
            console.warn("autoSaveProject failed:", err);
            return false;
        });

        return this._saveChain;
    }

    async flushActiveWorkspace() {
        if (this.state.boardActive && this.state.activeWorkspaceId && !this._skipSaveOnReturn) {
            this.saveCurrentBoardState();
            await this.autoSaveProject(true);
        } else if (this._saveChain) {
            await this._saveChain;
        }
    }

    async checkSavedProject() {
        try {
            if (this.fs) {
                let targetNode = this.fs.lastActiveWorkspaceId
                    ? this.fs.getWorkspaceNode(this.fs.lastActiveWorkspaceId)
                    : null;

                if (!targetNode) {
                    const allWs = this.fs.nodes
                        .filter(n => n.type === 'workspace')
                        .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
                    targetNode = allWs[0] || null;
                }

                this.lastWorkspaceNode = targetNode;
                if (this.dom.btnContinue) {
                    if (targetNode) {
                        this.dom.btnContinue.classList.remove('hidden');
                        const labelEl = this.dom.btnContinue.querySelector('.label');
                        if (labelEl) {
                            labelEl.textContent = t('home.continueNamed', { name: targetNode.name });
                        }
                    } else {
                        this.dom.btnContinue.classList.add('hidden');
                    }
                }
                return;
            }

            const saved = await FluxDB.loadProject();
            if (saved && saved.boards && Array.isArray(saved.boards) && saved.boards.length > 0) {
                this.savedProject = saved;
                if (this.dom.btnContinue) this.dom.btnContinue.classList.remove('hidden');
            } else {
                this.savedProject = null;
                if (this.dom.btnContinue) this.dom.btnContinue.classList.add('hidden');
            }
        } catch (e) {
            this.savedProject = null;
            this.lastWorkspaceNode = null;
            if (this.dom.btnContinue) this.dom.btnContinue.classList.add('hidden');
        }
    }

    async openWorkspace(workspaceId, animate = true) {
        if (!workspaceId) return false;
        if (this.state.boardActive && this.state.activeWorkspaceId) {
            if (this.state.activeWorkspaceId === workspaceId) {
                return true;
            }
            await this.flushActiveWorkspace();
            this._teardownActiveWorkspaceUI();
        }

        const wsProject = await FluxDB.loadWorkspaceProject(workspaceId);
        if (!wsProject || !Array.isArray(wsProject.boards) || wsProject.boards.length === 0) {
            alert(t('app.alert.loadWorkspaceError'));
            return false;
        }

        this.state.activeWorkspaceId = workspaceId;
        this.state.activeBoardId = null;
        this.project = wsProject;
        this.savedProject = null;
        await this.migrateLegacyEmbeddedAssets(this.project);
        this.syncProjectThemeColors(this.project);
        this._dirtyBoardIds.clear();
        this._deletedBoardIds.clear();
        this._projectDirty = false;
        this._projectMetaDirty = false;

        if (this.fs) {
            await this.fs.setLastActiveWorkspace(workspaceId);
        }

        const savedWsState = this.project.workspaceState || null;
        if (
            savedWsState &&
            savedWsState.activeBoardId &&
            this.project.boards.some(b => b.id === savedWsState.activeBoardId)
        ) {
            this.project.activeBoardId = savedWsState.activeBoardId;
        }

        const hasFullOverlay = !!(savedWsState && (
            (savedWsState.pdf && savedWsState.pdf.status === 'open' && !savedWsState.pdf.splitMode) ||
            (savedWsState.editor && savedWsState.editor.open && !savedWsState.editor.splitMode)
        ));

        this.loadProjectAndStart(animate && !hasFullOverlay);
        if (savedWsState && typeof this.restoreWorkspaceState === 'function') {
            await this.restoreWorkspaceState(savedWsState);
        }
        this.scheduleRuntimeSnapshot(500);
        return true;
    }

    async continueSavedWorkspace() {
        if (this.fs) {
            let targetId = this.fs.lastActiveWorkspaceId;
            if (!targetId || !this.fs.getWorkspaceNode(targetId)) {
                const allWs = this.fs.nodes
                    .filter(n => n.type === 'workspace')
                    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
                targetId = allWs[0] ? allWs[0].id : null;
            }
            if (targetId) {
                await this.openWorkspace(targetId, true);
                return;
            }
            alert(t('app.alert.noSavedWorkspace'));
            if (this.dom.btnContinue) this.dom.btnContinue.classList.add('hidden');
            return;
        }

        if (!this.savedProject) {
            this.savedProject = await FluxDB.loadProject();
        }
        if (this.savedProject && this.savedProject.boards && this.savedProject.boards.length > 0) {
            this.state.activeBoardId = null;
            this.project = this.savedProject;
            this.savedProject = null;
            await this.migrateLegacyEmbeddedAssets(this.project);
            this.syncProjectThemeColors(this.project);
            this.loadProjectAndStart();
        } else {
            alert(t('app.alert.noSavedWorkspace'));
            if (this.dom.btnContinue) this.dom.btnContinue.classList.add('hidden');
        }
    }

    getAutoColor() {
        if (window.fluxTheme) return window.fluxTheme.getAutoColor();
        return document.body.classList.contains('light-mode') ? '#1a1a1d' : '#ffffff';
    }

    syncHistoryUI() {
        const isPdfOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden');
        if (isPdfOpen && (!this.pdfViewer.isSplit() || this.pdfViewer.state.lastInteracted === 'pdf')) {
            this.ui.setHistoryButtonsState(
                this.pdfViewer.state.undoStack.length > 0,
                this.pdfViewer.state.redoStack.length > 0
            );
            return;
        }
        if (!this.whiteboard) return;
        this.ui.setHistoryButtonsState(
            this.whiteboard.history.undoStack.length > 0,
            this.whiteboard.history.redoStack.length > 0
        );
    }

    /**
     * @method bindEvents
     * @description Attaches all DOM event listeners.
     */
    bindEvents() {
        // --- NAVIGATION ---
        if (this.dom.btnTopNavToggle) {
            this.dom.btnTopNavToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleTopNavMenu();
            });
        }

        if (this.dom.btnContinue) {
            this.dom.btnContinue.addEventListener('click', () => this.continueSavedWorkspace());
        }
        this.dom.btnNew.addEventListener('click', () => {
            if (this.fsUI) {
                this.fsUI.promptCreateWorkspace(null);
            } else {
                this.startNewBoard(null, null);
            }
        });
        if (this.dom.btnOpenFs) {
            this.dom.btnOpenFs.addEventListener('click', () => {
                if (this.fsUI) {
                    this.fsUI.openModal();
                }
            });
        }

        this.dom.btnHome.addEventListener('click', () => {
            this.closeTopNavMenu();
            this.returnToHome();
        });

        window.addEventListener('beforeunload', () => {
            this._sawBeforeUnload = true;
            if (this._beforeUnloadResetTimer) clearTimeout(this._beforeUnloadResetTimer);
            // If user cancels the "Leave site?" prompt, reset flag so future OS kills still recover
            this._beforeUnloadResetTimer = setTimeout(() => {
                this._sawBeforeUnload = false;
            }, 5000);
        });

        window.addEventListener('pagehide', (e) => {
            if (this.state.boardActive && !this._skipSaveOnReturn) {
                this.saveWorkspaceStateOnly();
            }
            if (this._preserveSnapshotOnUnload) {
                this.saveRuntimeSnapshot();
                if (this.hasPendingProjectChanges()) this.autoSaveProject();
                return;
            }
            if (!e.persisted && this._sawBeforeUnload) {
                // Normal user-confirmed tab/window close -> do not keep RAM snapshot
                this.clearRuntimeSnapshot();
            } else {
                // Suspended / backgrounded (e.g., iOS/Android OS memory eviction risk) -> persist RAM state
                this.saveRuntimeSnapshot();
                if (this.hasPendingProjectChanges()) this.autoSaveProject();
            }
        });

        window.addEventListener('unload', () => {
            if (this._sawBeforeUnload && !this._preserveSnapshotOnUnload) {
                this.clearRuntimeSnapshot();
            }
        });

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                if (this.state.boardActive && !this._skipSaveOnReturn) {
                    this.saveWorkspaceStateOnly();
                }
                if (!this._sawBeforeUnload || this._preserveSnapshotOnUnload) {
                    this.saveRuntimeSnapshot();
                }
                if (this.hasPendingProjectChanges()) {
                    this.autoSaveProject();
                }
            } else if (document.visibilityState === 'visible') {
                this._sawBeforeUnload = false;
                if (this._beforeUnloadResetTimer) {
                    clearTimeout(this._beforeUnloadResetTimer);
                    this._beforeUnloadResetTimer = null;
                }
            }
        });

        // Prevent iOS/iPadOS native page zoom gestures, double-tap-to-zoom, and layout/visual viewport scroll drift
        document.addEventListener('gesturestart', (e) => {
            e.preventDefault();
        }, { passive: false });
        document.addEventListener('gesturechange', (e) => {
            e.preventDefault();
        }, { passive: false });
        document.addEventListener('gestureend', (e) => {
            e.preventDefault();
        }, { passive: false });

        document.addEventListener('contextmenu', (e) => {
            const rawTarget = e.target;
            const target = (rawTarget && rawTarget.nodeType === 3) ? rawTarget.parentElement : rawTarget;
            const isEditable = !!(target && (
                target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.isContentEditable ||
                (target.closest && target.closest('[contenteditable="true"]'))
            ));
            if (!isEditable) {
                e.preventDefault();
            }
        });

        let lastTouchStartPos = null;
        let lastTouchEndTime = 0;
        let lastTouchEndPos = null;

        document.addEventListener('touchstart', (e) => {
            window.__fluxLastTouchTime = Date.now();
            if (e.touches && e.touches.length === 1) {
                lastTouchStartPos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            } else {
                lastTouchStartPos = null;
            }
        }, { passive: true, capture: true });

        document.addEventListener('touchend', (e) => {
            window.__fluxLastTouchTime = Date.now();
            if (!e.changedTouches || e.changedTouches.length !== 1) return;
            if (e.touches && e.touches.length > 0) return;

            const target = e.target;
            if (!target) return;

            // Canvas and PDF stage manage their own touch prevention
            if (target === this.dom.canvas) return;
            if (target.closest('.pdf-container') && !target.closest('.pdf-toolbar, .pdf-nav-btn, .pdf-comment-size-control, .pdf-highlight-color-control, .pdf-highlight-height-control, .pdf-highlight-size-control')) return;
            // Preserve native text editing & PDF text selection gestures
            if (target.closest('input, textarea, [contenteditable="true"], .pdf-text-layer')) return;

            const touch = e.changedTouches[0];
            const now = Date.now();
            const moved = lastTouchStartPos
                ? Math.hypot(touch.clientX - lastTouchStartPos.x, touch.clientY - lastTouchStartPos.y)
                : 0;

            if (moved > 12) {
                lastTouchEndTime = 0;
                lastTouchEndPos = null;
                return;
            }

            const isDoubleTap = lastTouchEndTime > 0 &&
                (now - lastTouchEndTime) <= 380 &&
                lastTouchEndPos &&
                Math.hypot(touch.clientX - lastTouchEndPos.x, touch.clientY - lastTouchEndPos.y) <= 45;

            lastTouchEndTime = now;
            lastTouchEndPos = { x: touch.clientX, y: touch.clientY };

            if (isDoubleTap && e.cancelable) {
                e.preventDefault();
                const clickable = target.closest(
                    'button:not(:disabled), [role="button"], a[href], label, .lib-item-info, .pdf-pill, #pdf-page-indicator'
                );
                if (clickable) {
                    clickable.click();
                }
            }
        }, { passive: false, capture: true });

        const resetViewportScroll = () => {
            const isMdOpen = this.dom.editorOverlay && !this.dom.editorOverlay.classList.contains('hidden');
            const isEditorOpen = isMdOpen;

            const active = document.activeElement;
            const isTypingEl = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
            if (isTypingEl && !isEditorOpen) return;

            const vv = window.visualViewport;
            const hasWindowScroll = window.scrollX !== 0 || window.scrollY !== 0 ||
                document.documentElement.scrollTop !== 0 || document.body.scrollTop !== 0;
            const hasVisualScroll = !isTypingEl && vv && (Math.abs(vv.offsetTop) > 0.5 || Math.abs(vv.offsetLeft) > 0.5);

            if (hasWindowScroll || hasVisualScroll) {
                window.scrollTo(0, 0);
                document.documentElement.scrollTop = 0;
                document.body.scrollTop = 0;
                if (isEditorOpen) {
                    this.updateEditorKeyboardViewport();
                } else if (this.state.boardActive && this.whiteboard) {
                    this.whiteboard.performResize();
                }
            }
        };

        window.addEventListener('scroll', resetViewportScroll, { passive: true });
        document.addEventListener('focusout', () => {
            setTimeout(resetViewportScroll, 60);
            setTimeout(resetViewportScroll, 260);
        });
        if (window.visualViewport) {
            window.visualViewport.addEventListener('scroll', resetViewportScroll, { passive: true });
        }

        if (this.dom.btnGeminiToggle) {
            this.dom.btnGeminiToggle.addEventListener('click', () => {
                this.closeTopNavMenu();
                if (typeof FluxGemini !== 'undefined' && FluxGemini.open) {
                    FluxGemini.open();
                } else {
                    const w = 540;
                    const h = Math.min(window.screen.availHeight || 840, 840);
                    const left = Math.max(0, (window.screenX || 0) + (window.outerWidth || 800) - w);
                    const top = Math.max(0, window.screenY || 0);
                    const features = `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes,status=no,toolbar=no,menubar=no`;
                    window.open('https://gemini.google.com', 'FluxGeminiCompanion', features);
                }
            });
        }

        // Global Copy & Paste Buttons
        if (this.dom.btnGlobalCopy) {
            this.dom.btnGlobalCopy.addEventListener('click', () => this.copySelectedElements());
        }
        if (this.dom.btnGlobalPaste) {
            this.dom.btnGlobalPaste.addEventListener('click', () => this.pasteElements());
        }

        this.dom.btnSave.addEventListener('click', () => {
            this.closeTopNavMenu();
            this.downloadProjectZip();
        });
        this.dom.btnOpen.addEventListener('click', () => this.dom.fileInput.click());
        this.dom.fileInput.addEventListener('change', (e) => this.handleFileUpload(e));

        // Drag & Drop project files or documents onto window
        window.addEventListener('dragover', (e) => {
            if (e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
                e.preventDefault();
            }
        });

        window.addEventListener('drop', (e) => {
            const files = e.dataTransfer?.files;
            if (!files || files.length === 0) return;
            const file = files[0];
            const lowerName = file.name.toLowerCase();
            if (lowerName.endsWith('.zip') || lowerName.endsWith('.json') || lowerName.endsWith('.flux')) {
                e.preventDefault();
                this.loadProjectFile(file);
            } else if (lowerName.endsWith('.pdf') && this.state.boardActive && this.whiteboard) {
                e.preventDefault();
                this.handlePdfUpload({ target: { files: [file], value: '' } });
            }
        });

        // --- LIBRARY UI ---
        this.dom.btnLibToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeTopNavMenu();
            this.dom.libPopup.classList.toggle('hidden');
            if (!this.dom.libPopup.classList.contains('hidden')) {
                this.switchLibraryView(this.state.libraryMode || 'boards');
            }
        });

        window.addEventListener('click', (e) => {
            this.dom.libPopup.classList.add('hidden');
            if (this.dom.topNav && !this.dom.topNav.contains(e.target)) {
                this.closeTopNavMenu();
            }
            if (this.isEditorHeadingsOpen() && !e.target.closest('#editor-headings-popover, #btn-editor-headings')) {
                this.closeEditorHeadingsPopover();
            }
        });
        this.dom.libPopup.addEventListener('click', (e) => e.stopPropagation());
        if (this.dom.canvas) {
            this.dom.canvas.addEventListener('pointerdown', () => this.closeTopNavMenu());
            this.dom.canvas.addEventListener('wheel', () => this.scheduleWorkspaceStateSave(900), { passive: true });
            this.dom.canvas.addEventListener('touchend', () => this.scheduleWorkspaceStateSave(900), { passive: true });
        }
        window.addEventListener('pointerup', () => {
            if (this.state.boardActive && !this._isRestoringWorkspaceState && !this._isRestoringSnapshot) {
                this.scheduleWorkspaceStateSave(900);
            }
        }, { passive: true });
        [this.dom.toolbar, this.dom.editBar].forEach(el => {
            if (el) {
                el.addEventListener('pointerdown', () => {
                    if (this.pdfViewer && this.pdfViewer.blurSplitFocus) {
                        this.pdfViewer.blurSplitFocus();
                    }
                    this.blurEditorSplitFocus();
                }, { capture: true });
            }
        });
        if (this.dom.editorOverlay) {
            this.dom.editorOverlay.addEventListener('pointerdown', () => this.focusEditorOverlay(this.dom.editorOverlay), { capture: true });
            this.dom.editorOverlay.addEventListener('focusin', () => this.focusEditorOverlay(this.dom.editorOverlay));
        }

        if (this.dom.btnLibTabBoards) {
            this.dom.btnLibTabBoards.addEventListener('click', () => this.switchLibraryView('boards'));
        }
        if (this.dom.btnLibTabScenes) {
            this.dom.btnLibTabScenes.addEventListener('click', () => this.switchLibraryView('scenes'));
        }
        if (this.dom.btnLibTabPdfs) {
            this.dom.btnLibTabPdfs.addEventListener('click', () => this.switchLibraryView('pdfs'));
        }
        if (this.dom.btnLibTabTimers) {
            this.dom.btnLibTabTimers.addEventListener('click', () => this.switchLibraryView('timers'));
        }

        this.dom.btnLibNewBoard.addEventListener('click', () => {
            this.dom.libPopup.classList.add('hidden');
            this.addNewBoardToProject();
        });

        if (this.dom.btnLibNewScene) {
            this.dom.btnLibNewScene.addEventListener('click', () => this.addSceneToCurrentBoard());
        }

        // --- HISTORY ---
        this.dom.btnUndo.addEventListener('click', () => {
            const isPdfOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden');
            if (isPdfOpen && (!this.pdfViewer.isSplit() || this.pdfViewer.state.lastInteracted === 'pdf')) {
                this.pdfViewer.undo();
            } else if (this.whiteboard) {
                this.whiteboard.undo();
            }
        });
        this.dom.btnRedo.addEventListener('click', () => {
            const isPdfOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden');
            if (isPdfOpen && (!this.pdfViewer.isSplit() || this.pdfViewer.state.lastInteracted === 'pdf')) {
                this.pdfViewer.redo();
            } else if (this.whiteboard) {
                this.whiteboard.redo();
            }
        });

        // --- TOOLBAR BUTTONS ---
        this.dom.toolBtns.forEach(btn => btn.addEventListener('click', () => {
            const t = btn.getAttribute('data-tool');
            if (t === 'line') this.createLineAction();
            else if (t === 'shape') this.dom.shapesModal.classList.remove('hidden');
            else if (t === 'text') this.createTextAction();
            else if (t === 'image') this.createImageAction();
            else if (t === 'attachment') this.createAttachmentAction();
            else {
                this.selectTool(t);
            }
        }));

        // --- FILE INPUTS ---
        this.dom.imageInput.addEventListener('change', (e) => this.handleImageUpload(e));
        this.dom.pdfInput.addEventListener('change', (e) => this.handlePdfUpload(e));

        // --- SETTINGS & MODALS ---
        this.dom.btnSettings.addEventListener('click', () => {
            this.closeTopNavMenu();
            this.openSettingsModal('root');
        });
        if (this.dom.btnSettingsBack) {
            this.dom.btnSettingsBack.addEventListener('click', () => this.goBackSettings());
        }
        if (this.dom.btnCloseSettings) {
            this.dom.btnCloseSettings.addEventListener('click', () => this.closeSettingsModal());
        }
        if (this.dom.settingsModal) {
            let settingsBackdropDown = false;
            this.dom.settingsModal.addEventListener('pointerdown', (e) => {
                settingsBackdropDown = (e.target === this.dom.settingsModal);
            });
            this.dom.settingsModal.addEventListener('click', (e) => {
                if (settingsBackdropDown && e.target === this.dom.settingsModal) {
                    this.closeSettingsModal();
                }
                settingsBackdropDown = false;
            });
        }
        this.dom.btnColorPicker.addEventListener('click', () => {
            this.openColorModalForSelection();
        });
        this.dom.btnFillPicker.addEventListener('click', () => {
            this.state.pickingMode = 'fill';
            document.getElementById('color-modal-title').textContent = t('edit.fillColor');
            this.syncColorModalSelection('fill');
            this.dom.colorModal.classList.remove('hidden');
        });
        this.dom.btnStrokePicker.addEventListener('click', () => {
            this.openStrokeModalForSelection();
        });

        [this.dom.btnCloseColor, this.dom.btnCloseStroke, this.dom.btnCloseShapes, this.dom.btnCloseImage, this.dom.btnClosePenPos, this.dom.btnClosePenType].forEach(b => {
            if (b) b.addEventListener('click', () => {
                const modal = b.closest('.modal-overlay');
                if (modal === this.dom.colorModal) {
                    this.closeColorModal();
                    return;
                }
                modal.classList.add('hidden');
            });
        });

        if (this.dom.colorModal) {
            let colorBackdropDown = false;
            this.dom.colorModal.addEventListener('pointerdown', (e) => {
                colorBackdropDown = (e.target === this.dom.colorModal);
            });
            this.dom.colorModal.addEventListener('click', (e) => {
                if (colorBackdropDown && e.target === this.dom.colorModal) {
                    this.closeColorModal();
                }
                colorBackdropDown = false;
            });
        }

        if (this.dom.colorPagesScroller) {
            this.dom.colorPagesScroller.addEventListener('scroll', () => {
                this.syncColorPageDots();
            }, { passive: true });
        }

        if (this.dom.colorPageDots) {
            this.dom.colorPageDots.forEach(dot => {
                dot.addEventListener('click', () => {
                    const pageIdx = parseInt(dot.getAttribute('data-color-page'), 10) || 0;
                    this.scrollToColorPage(pageIdx, true);
                });
            });
        }

        if (this.dom.colorOpacitySlider) {
            this.dom.colorOpacitySlider.addEventListener('input', (e) => {
                this.handleColorOpacityInput(e.target.value);
            });
            this.dom.colorOpacitySlider.addEventListener('change', () => {
                this.commitOpacityUndoSnapshot();
            });
        }

        if (this.dom.imageModal) {
            this.dom.imageModal.addEventListener('click', (e) => {
                if (e.target === this.dom.imageModal) this.dom.imageModal.classList.add('hidden');
            });
        }
        if (this.dom.btnImageClipboard) {
            this.dom.btnImageClipboard.addEventListener('click', () => {
                this.dom.imageModal.classList.add('hidden');
                this.pasteImageFromClipboard();
            });
        }
        if (this.dom.btnImageFile) {
            this.dom.btnImageFile.addEventListener('click', () => {
                this.dom.imageModal.classList.add('hidden');
                this.dom.imageInput.click();
            });
        }
        window.addEventListener('paste', (e) => this.handleWindowPaste(e));
        window.addEventListener('copy', (e) => this.handleWindowCopy(e));

        // --- TEXT EDITING & ALIGNMENT ---
        this.dom.btnEditText.addEventListener('click', () => {
            const sel = this.whiteboard.interaction.selectedElements[0];
            if (sel) this.routeToEditor(sel);
        });

        [this.dom.btnAlignLeft, this.dom.btnAlignCenter, this.dom.btnAlignRight].forEach(btn => {
            if (btn) {
                btn.addEventListener('click', () => {
                    const align = btn.getAttribute('data-align');
                    this.updateSelectedProperty(el => {
                        if (el.type === 'text') {
                            el.textAlign = align;
                            if (this.state.editingElementId === el.id) {
                                this._pushEditorUndoSnapshot(true);
                                el._liveTextAlign = align;
                                this.setTextAlignmentInEditor(align, true);
                                this._pushEditorUndoSnapshot(true);
                            }
                            if (this.whiteboard && this.whiteboard.releaseRenderedImage) {
                                this.whiteboard.releaseRenderedImage(el);
                            } else {
                                el.renderedImage = null;
                            }
                        }
                    });
                });
            }
        });

        this.dom.mdAlignBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                const align = btn.getAttribute('data-align');
                this.setTextAlignmentInEditor(align);
            });
        });

        if (this.dom.editorTitle) {
            this.dom.editorTitle.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openEditorOptionsModal();
            });
        }
        if (this.dom.btnCloseEditorOptions) {
            this.dom.btnCloseEditorOptions.addEventListener('click', () => this.closeEditorOptionsModal());
        }
        if (this.dom.editorOptionsModal) {
            this.dom.editorOptionsModal.addEventListener('click', (e) => {
                if (e.target === this.dom.editorOptionsModal) this.closeEditorOptionsModal();
            });
        }
        if (this.dom.btnCoverTopbarEditor) {
            this.dom.btnCoverTopbarEditor.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleEditorCoverTopbar();
                this.closeEditorOptionsModal();
            });
        }
        if (this.dom.btnEditorHeadings) {
            this.dom.btnEditorHeadings.addEventListener('mousedown', (e) => e.preventDefault());
            this.dom.btnEditorHeadings.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleEditorHeadingsPopover();
            });
        }
        if (this.dom.editorHeadingsPopover) {
            ['pointerdown', 'mousedown', 'click'].forEach(evt => {
                this.dom.editorHeadingsPopover.addEventListener(evt, (e) => e.stopPropagation());
            });
        }
        if (this.dom.btnSplitEditor) {
            this.dom.btnSplitEditor.addEventListener('mousedown', (e) => e.preventDefault());
            this.dom.btnSplitEditor.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleEditorSplit();
            });
        }
        if (this.dom.btnFullscreenEditor) {
            this.dom.btnFullscreenEditor.addEventListener('mousedown', (e) => e.preventDefault());
            this.dom.btnFullscreenEditor.addEventListener('click', (e) => {
                e.stopPropagation();
                this.setEditorSplitMode(null);
            });
        }
        this.dom.btnCloseEditor.addEventListener('click', () => this.saveAndCloseEditor());
        if (this.dom.richEditorScroller) {
            this.dom.richEditorScroller.addEventListener('mousedown', (e) => {
                if (e.target === this.dom.richEditorScroller && this.dom.richEditor) {
                    e.preventDefault();
                    try { this.dom.richEditor.focus({ preventScroll: true }); } catch (_) { this.dom.richEditor.focus(); }
                    const last = this.dom.richEditor.lastElementChild || this.dom.richEditor;
                    this._placeCaret(last, true);
                    this.scheduleEditorToolbarUpdate();
                }
            });
            this.dom.richEditorScroller.addEventListener('scroll', () => {
                if (this.isEditorOpen && this.isEditorOpen()) {
                    this.scheduleWorkspaceStateSave(900);
                }
            }, { passive: true });
        }
        if (this.dom.richEditor) {
            this.dom.richEditor.addEventListener('beforeinput', (e) => this.handleEditorBeforeInput(e));
            this.dom.richEditor.addEventListener('input', (e) => this.handleEditorInput(e));
            this.dom.richEditor.addEventListener('keydown', (e) => this.handleEditorKeydown(e));
            this.dom.richEditor.addEventListener('copy', (e) => this.handleEditorCopy(e));
            this.dom.richEditor.addEventListener('cut', (e) => this.handleEditorCut(e));
            this.dom.richEditor.addEventListener('copy', (e) => this.handleEditorCopy(e));
            this.dom.richEditor.addEventListener('cut', (e) => this.handleEditorCut(e));
            this.dom.richEditor.addEventListener('paste', (e) => this.handleEditorPaste(e));
            this.dom.richEditor.addEventListener('click', (e) => this.handleEditorClick(e));
            this.dom.richEditor.addEventListener('pointerdown', () => this.clearInlineCodeExitState());
            this.dom.richEditor.addEventListener('compositionend', (e) => this.handleEditorCompositionEnd(e));
            ['keyup', 'mouseup', 'touchend', 'focus'].forEach(evt => {
                this.dom.richEditor.addEventListener(evt, () => this.scheduleEditorToolbarUpdate());
            });
            document.addEventListener('selectionchange', () => {
                if (this.dom.richEditor && (document.activeElement === this.dom.richEditor || this.dom.richEditor.contains(document.activeElement))) {
                    this._saveEditorSelection();
                    this._syncInlineCodeExitState();
                    this.scheduleEditorToolbarUpdate();
                    this.scheduleWorkspaceStateSave(900);
                }
            });
            this.dom.richEditor.addEventListener('focus', () => this.scheduleEditorKeyboardSync());
            this.dom.richEditor.addEventListener('blur', () => this.scheduleEditorKeyboardSync());

            // Track genuine physical Shift key state (capture phase) so mobile soft-keyboard
            // autocapitalization/latched Shift never turns Tab into Shift+Tab.
            const isShiftKeyEvent = (e) => !!(e && (
                e.key === 'Shift' ||
                e.code === 'ShiftLeft' ||
                e.code === 'ShiftRight' ||
                e.keyCode === 16 ||
                e.which === 16
            ));
            window.addEventListener('keydown', (e) => {
                if (isShiftKeyEvent(e)) this._rePhysicalShiftDown = true;
            }, true);
            window.addEventListener('keyup', (e) => {
                if (isShiftKeyEvent(e)) this._rePhysicalShiftDown = false;
            }, true);
            window.addEventListener('blur', () => {
                this._rePhysicalShiftDown = false;
            });
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'hidden') this._rePhysicalShiftDown = false;
            });
        }

        // Contextual Table Toolbar
        if (this.dom.editorTableBar) {
            this.dom.editorTableBar.addEventListener('mousedown', (e) => e.preventDefault());
            this.dom.editorTableBar.querySelectorAll('[data-table-op]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.handleTableOperation(btn.getAttribute('data-table-op'));
                });
            });
        }

        // Formula (LaTeX) Popover Events
        if (this.dom.editorMathPopover) {
            ['pointerdown', 'mousedown', 'click'].forEach(evt => {
                this.dom.editorMathPopover.addEventListener(evt, (e) => e.stopPropagation());
            });
        }
        if (this.dom.editorMathInput) {
            this.dom.editorMathInput.addEventListener('input', () => {
                this.editorUI.updateMathPreview(this.dom.editorMathInput.value, this._reMathDisplayMode);
            });
            this.dom.editorMathInput.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    this.closeMathPopover();
                } else if (e.key === 'Enter' && (!this._reMathDisplayMode && !e.shiftKey || (e.metaKey || e.ctrlKey))) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.applyMathPopover(true);
                }
            });
        }
        if (this.dom.btnMathModeInline) {
            this.dom.btnMathModeInline.addEventListener('click', () => this.setMathPopoverMode(false));
        }
        if (this.dom.btnMathModeBlock) {
            this.dom.btnMathModeBlock.addEventListener('click', () => this.setMathPopoverMode(true));
        }
        if (this.dom.btnMathBackslash) {
            this.dom.btnMathBackslash.addEventListener('mousedown', (e) => e.preventDefault());
            this.dom.btnMathBackslash.addEventListener('click', () => this.insertBackslashInMathInput());
        }
        if (this.dom.btnMathDelete) {
            this.dom.btnMathDelete.addEventListener('click', () => this.deleteMathFromPopover());
        }
        if (this.dom.btnMathCancel) {
            this.dom.btnMathCancel.addEventListener('click', () => this.closeMathPopover());
        }
        if (this.dom.btnMathApply) {
            this.dom.btnMathApply.addEventListener('click', () => this.applyMathPopover(true));
        }

        // Link Popover Events
        if (this.dom.editorLinkPopover) {
            ['pointerdown', 'mousedown', 'click'].forEach(evt => {
                this.dom.editorLinkPopover.addEventListener(evt, (e) => e.stopPropagation());
            });
        }
        [this.dom.editorLinkText, this.dom.editorLinkUrl].forEach(inp => {
            if (!inp) return;
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    this.closeLinkPopover();
                } else if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    this.applyLinkPopover();
                }
            });
        });
        if (this.dom.btnLinkOpen) {
            this.dom.btnLinkOpen.addEventListener('click', () => this.openLinkFromPopover());
        }
        if (this.dom.btnLinkRemove) {
            this.dom.btnLinkRemove.addEventListener('click', () => this.removeLinkFromPopover());
        }
        if (this.dom.btnLinkCancel) {
            this.dom.btnLinkCancel.addEventListener('click', () => this.closeLinkPopover());
        }
        if (this.dom.btnLinkApply) {
            this.dom.btnLinkApply.addEventListener('click', () => this.applyLinkPopover());
        }
        document.querySelectorAll('.editor-toolbar-bottom').forEach(bar => {
            bar.addEventListener('wheel', (e) => {
                if (bar.scrollWidth > bar.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    e.preventDefault();
                    bar.scrollLeft += e.deltaY;
                }
            }, { passive: false });
        });
        document.querySelectorAll('.toolbar-scroll-container').forEach(bar => {
            bar.addEventListener('wheel', (e) => {
                const isVertical = bar.closest('.edit-toolbar.pen-pos-left, .edit-toolbar.pen-pos-right');
                if (isVertical) {
                    if (bar.scrollHeight > bar.clientHeight) {
                        e.stopPropagation();
                    }
                    return;
                }
                if (bar.scrollWidth > bar.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    e.preventDefault();
                    bar.scrollLeft += e.deltaY;
                }
            }, { passive: false });
        });
        if (this.pdfViewer && this.pdfViewer.dom && this.pdfViewer.dom.commentTextarea) {
            this.pdfViewer.dom.commentTextarea.addEventListener('input', () => this.scheduleRuntimeSnapshot(1000));
        }
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', () => this.updateEditorKeyboardViewport());
            window.visualViewport.addEventListener('scroll', () => this.updateEditorKeyboardViewport());
        }
        this._lastEditorViewportWidth = window.innerWidth;
        const syncEditorOrientationLayout = () => {
            if (document.hidden || document.visibilityState === 'hidden') return;
            this.updateEditorKeyboardViewport();
            if (this.dom.editorOverlay && !this.dom.editorOverlay.classList.contains('hidden')) {
                const w = window.innerWidth;
                const h = window.innerHeight;
                const isTouch = (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
                    /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
                const isTypingInEditor = document.activeElement && document.activeElement.closest('.editor-overlay');
                const skipKeyboardFlip = isTouch &&
                    (document.body.classList.contains('editor-keyboard-open') || isTypingInEditor) &&
                    this._lastEditorViewportWidth &&
                    Math.abs(w - this._lastEditorViewportWidth) < 20;

                if (w > 0 && h > 0 && this.state.editorSplitMode && !skipKeyboardFlip) {
                    const isLandscape = w >= h;
                    if (isLandscape && (this.state.editorSplitMode === 'top' || this.state.editorSplitMode === 'bottom')) {
                        this._lastEditorViewportWidth = w;
                        this.setEditorSplitMode(this.state.editorSplitMode === 'top' ? 'left' : 'right');
                        return;
                    } else if (!isLandscape && (this.state.editorSplitMode === 'left' || this.state.editorSplitMode === 'right')) {
                        this._lastEditorViewportWidth = w;
                        this.setEditorSplitMode(this.state.editorSplitMode === 'left' ? 'top' : 'bottom');
                        return;
                    }
                }
                if (w > 0) this._lastEditorViewportWidth = w;
                this.updateEditorSplitIcon();
            }
        };
        window.addEventListener('resize', syncEditorOrientationLayout);
        window.addEventListener('orientationchange', () => {
            syncEditorOrientationLayout();
            setTimeout(syncEditorOrientationLayout, 150);
            setTimeout(syncEditorOrientationLayout, 350);
        });
        this.dom.mdBtns.forEach(btn => {
            btn.addEventListener('mousedown', (e) => e.preventDefault());
            if (!btn.classList.contains('md-align-btn')) {
                btn.addEventListener('click', (e) => { e.preventDefault(); this.handleMarkdownButton(btn.getAttribute('data-md')); });
            }
        });

        // --- CUSTOM EVENTS ---
        this.dom.canvas.addEventListener('flux-doubleclick', (e) => {
            const el = e.detail.element;
            if (el && el.type === 'text') {
                this.whiteboard.interaction.selectedElements = [el];
                this.updateEditBar();
                this.routeToEditor(el);
            }
        });

        // Trigger PDF Viewer
        this.dom.canvas.addEventListener('flux-pdf-preview', (e) => {
            const el = e.detail.element;

            if (el && el.type === 'pdf') {
                this.dom.editBar.classList.add('hidden');
                this.dom.toolbar.classList.add('hidden');

                if (this.whiteboard) {
                    this.whiteboard.interaction.selectedElements = [];
                    this.whiteboard.render();
                }

                // Lazy instantiate if not ready
                if (!this.pdfViewer && typeof FluxPdfViewer !== 'undefined') {
                    try {
                        this.pdfViewer = new FluxPdfViewer();
                        if (this.pdfViewer.setNavMode) this.pdfViewer.setNavMode(this.state.pdfNavMode);
                        if (this.pdfViewer.setEdgeZoneWidth) this.pdfViewer.setEdgeZoneWidth(this.state.pdfEdgeZoneWidth);
                        if (this.pdfViewer.setNavArrowsDelay) this.pdfViewer.setNavArrowsDelay(this.state.pdfNavDelaySec);
                        if (this.pdfViewer.setToolbarPosition) this.pdfViewer.setToolbarPosition(this.state.pdfToolbarPosition);
                    } catch (err) {
                        console.error("Failed to initialize FluxPdfViewer:", err);
                    }
                }

                if ((el.src || el.assetId) && this.pdfViewer) {
                    this.pdfViewer.open(el);
                } else if (!this.pdfViewer) {
                    console.error("PDF Viewer is not initialized.");
                    alert(t('app.alert.pdfViewerInitError'));
                }
            }
        });

        // --- UPDATE MODAL HANDLERS ---
        if (this.dom.btnCloseUpdateModal) {
            this.dom.btnCloseUpdateModal.addEventListener('click', () => this.dismissUpdateModal());
        }
        if (this.dom.btnUpdateLater) {
            this.dom.btnUpdateLater.addEventListener('click', () => this.dismissUpdateModal());
        }
        if (this.dom.btnUpdateConfirm) {
            this.dom.btnUpdateConfirm.addEventListener('click', () => this.applyStartupUpdate());
        }

        // --- EXTERNAL LINK CONFIRMATION HANDLERS ---
        if (this.dom.btnCloseLinkModal) {
            this.dom.btnCloseLinkModal.addEventListener('click', () => this.closeLinkConfirmModal());
        }
        if (this.dom.btnCancelOpenLink) {
            this.dom.btnCancelOpenLink.addEventListener('click', () => this.closeLinkConfirmModal());
        }
        if (this.dom.linkConfirmModal) {
            this.dom.linkConfirmModal.addEventListener('click', (e) => {
                if (e.target === this.dom.linkConfirmModal) this.closeLinkConfirmModal();
            });
        }
        if (this.dom.btnConfirmOpenLink) {
            this.dom.btnConfirmOpenLink.addEventListener('click', () => {
                const url = this.pendingExternalUrl;
                this.closeLinkConfirmModal();
                if (url && this.whiteboard && typeof this.whiteboard.launchExternalLink === 'function') {
                    this.whiteboard.launchExternalLink(url);
                }
            });
        }

        // --- ATTRIBUTE HANDLERS ---
        this.dom.colorDots.forEach(dot => dot.addEventListener('click', () => {
            const color = dot.getAttribute('data-color');
            this.applySelectedColor(color);
        }));

        this.bindColorSpectrumEvents();

        const handleWidth = v => {
            const sel = this.whiteboard ? this.whiteboard.interaction.selectedElements : [];
            const isSelText = sel.length > 0 && sel.every(el => el.type === 'text');
            const isSelHlHeight = sel.length > 0 && sel.every(el => el.type === 'highlight' && el.highlightMode === 'line');
            const isToolHlHeight = sel.length === 0 && this.state.activeTool === 'pen' && this.state.penType === 'highlighter';
            const isHlHeight = isSelHlHeight || isToolHlHeight;
            const minV = isSelText ? 8 : (isHlHeight ? 4 : 1);
            const maxV = isSelText ? 200 : (isHlHeight ? 120 : 50);
            const parsed = parseInt(v, 10);
            const n = Math.min(Math.max(Number.isFinite(parsed) ? parsed : minV, minV), maxV);
            if (sel.length > 0) {
                this.updateSelectedProperty(el => {
                    if (el.type === 'shape') {
                        el.strokeWidth = n;
                    } else if (el.type === 'line' || el.type === 'pen') {
                        el.strokeWidth = n;
                        el.width = n;
                    } else if (el.type === 'highlight' && el.highlightMode === 'line') {
                        const centerY = el.y + (el.height || n) / 2;
                        el.height = n;
                        el.y = centerY - n / 2;
                    } else if (el.type === 'text') {
                        el.fontSize = n;
                        if (this.whiteboard && this.whiteboard.releaseRenderedImage) {
                            this.whiteboard.releaseRenderedImage(el);
                        } else {
                            el.renderedImage = null;
                        }
                    }
                });
            } else if (this.state.activeTool === 'pen') {
                if (this.state.penType === 'highlighter') {
                    this.state.highlighterHeight = n;
                    localStorage.setItem('flux-highlighter-height', n);
                } else {
                    this.state.penWidth = n;
                    localStorage.setItem('flux-pen-width', n);
                }
            }
            this.syncStrokeUI(n, minV, maxV);
        };
        this.dom.strokeSlider.addEventListener('input', e => handleWidth(e.target.value));
        this.dom.strokeNumber.addEventListener('change', e => handleWidth(e.target.value));
        this.dom.btnStrokeMinus.addEventListener('click', () => handleWidth(parseInt(this.dom.strokeNumber.value) - 1));
        this.dom.btnStrokePlus.addEventListener('click', () => handleWidth(parseInt(this.dom.strokeNumber.value) + 1));

        this.dom.shapeOptBtns.forEach(btn => btn.addEventListener('click', () => {
            const type = btn.getAttribute('data-shape');
            const strokeC = this.getElementColorPreset('shape');
            const fillC = this.getElementColorPreset('shapeFill');
            this.whiteboard.addShape(type, strokeC.color, strokeC.isAuto, fillC.color, fillC.isAuto);
            this.dom.shapesModal.classList.add('hidden');
            this.selectTool('select');
        }));

        this.dom.btnTextSizeUp.addEventListener('click', () => this.updateSelectedProperty(el => { el.fontSize += 2; if (el.type === 'text' && this.whiteboard) this.whiteboard.releaseRenderedImage(el); }));
        this.dom.btnTextSizeDown.addEventListener('click', () => this.updateSelectedProperty(el => { el.fontSize = Math.max(8, el.fontSize - 2); if (el.type === 'text' && this.whiteboard) this.whiteboard.releaseRenderedImage(el); }));

        this.dom.styleBtns.forEach(btn => btn.addEventListener('click', () => {
            const s = btn.getAttribute('data-style');
            if (this.whiteboard && this.whiteboard.interaction.selectedElements.length > 0) {
                this.updateSelectedProperty(el => el.dashStyle = s);
            } else if (this.state.activeTool === 'pen') {
                this.state.penDashStyle = s;
                localStorage.setItem('flux-pen-style', s);
                this.updateEditBar();
            }
            this.dom.styleBtns.forEach(b => b.classList.toggle('active', b === btn));
        }));

        this.dom.arrowBtns.forEach(btn => btn.addEventListener('click', () => {
            const t = btn.getAttribute('data-arrow');
            this.updateSelectedProperty(el => {
                if (el.type === 'line') {
                    if (t === 'start') el.arrowStart = !el.arrowStart;
                    if (t === 'end') el.arrowEnd = !el.arrowEnd;
                }
            });
        }));

        if (this.dom.btnLineSnap) {
            this.dom.btnLineSnap.addEventListener('click', () => {
                this.updateSelectedProperty(el => {
                    if (el.type === 'line' && !el.locked) {
                        el.snapAngle = !el.snapAngle;
                        this.state.lineSnapActive = el.snapAngle;
                        if (el.snapAngle && this.whiteboard) {
                            this.whiteboard.snapLineTo45(el);
                            this.whiteboard.updateElementInBlocks(el);
                        }
                    }
                });
            });
        }

        if (this.dom.btnLineEndpointSnap) {
            this.dom.btnLineEndpointSnap.addEventListener('click', () => {
                this.updateSelectedProperty(el => {
                    if (el.type === 'line' && !el.locked) {
                        el.snapEndpoints = !el.snapEndpoints;
                        this.state.lineEndpointSnapActive = el.snapEndpoints;
                        if (el.snapEndpoints && this.whiteboard) {
                            this.whiteboard.snapLineEndpoints(el);
                            this.whiteboard.updateElementInBlocks(el);
                        }
                    }
                });
            });
        }

        if (this.dom.btnLock) {
            this.dom.btnLock.addEventListener('click', () => {
                this.toggleLockSelected();
            });
        }

        if (this.dom.btnPenType) {
            this.dom.btnPenType.addEventListener('click', () => {
                if (this.dom.penTypeModal) {
                    this.dom.penTypeModal.classList.remove('hidden');
                }
            });
        }

        if (this.dom.penTypeModal) {
            this.dom.penTypeModal.addEventListener('click', (e) => {
                if (e.target === this.dom.penTypeModal) {
                    this.dom.penTypeModal.classList.add('hidden');
                }
            });
        }

        if (this.dom.penTypeBtns) {
            this.dom.penTypeBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const type = btn.getAttribute('data-pen-type');
                    this.setPenType(type);
                    if (this.dom.penTypeModal) {
                        this.dom.penTypeModal.classList.add('hidden');
                    }
                });
            });
        }

        if (this.dom.wbHlModeBtns) {
            this.dom.wbHlModeBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const mode = btn.getAttribute('data-wb-hl-mode');
                    this.setHighlighterMode(mode);
                });
            });
        }

        if (this.dom.btnPenEraser) {
            this.dom.btnPenEraser.addEventListener('click', () => {
                this.togglePenEraser();
            });
        }

        if (this.dom.btnPenToolbarPos) {
            this.dom.btnPenToolbarPos.addEventListener('click', () => {
                const ctxKey = this.getActiveEditBarContextKey();
                this.state.editingToolbarPosKey = ctxKey;
                this.syncPenPositionModalUI(ctxKey);
                if (this.dom.penPositionModal) {
                    this.dom.penPositionModal.classList.remove('hidden');
                }
            });
        }

        if (this.dom.penPositionModal) {
            this.dom.penPositionModal.addEventListener('click', (e) => {
                if (e.target === this.dom.penPositionModal) {
                    this.dom.penPositionModal.classList.add('hidden');
                }
            });
        }

        if (this.dom.penPosBtns) {
            this.dom.penPosBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const pos = btn.getAttribute('data-pen-pos');
                    const ctxKey = this.state.editingToolbarPosKey || this.getActiveEditBarContextKey();
                    this.setToolbarPositionForContext(ctxKey, pos);
                    if (this.dom.penPositionModal) {
                        this.dom.penPositionModal.classList.add('hidden');
                    }
                });
            });
        }

        if (this.dom.btnCloseBoardOptions) {
            this.dom.btnCloseBoardOptions.addEventListener('click', () => this.closeBoardOptionsModal());
        }
        if (this.dom.boardOptionsModal) {
            this.dom.boardOptionsModal.addEventListener('click', (e) => {
                if (e.target === this.dom.boardOptionsModal) {
                    this.closeBoardOptionsModal();
                }
            });
        }
        if (this.dom.boardGridBtns) {
            this.dom.boardGridBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    this.setBoardGridStyle(this._optionsBoardId, btn.getAttribute('data-board-grid'));
                });
            });
        }
        if (this.dom.btnBoardOptRename) {
            this.dom.btnBoardOptRename.addEventListener('click', () => {
                const board = (this.project && Array.isArray(this.project.boards))
                    ? this.project.boards.find(b => b.id === this._optionsBoardId)
                    : null;
                this.closeBoardOptionsModal();
                if (board) this.renameBoard(board);
            });
        }
        if (this.dom.btnBoardOptDelete) {
            this.dom.btnBoardOptDelete.addEventListener('click', () => {
                const board = (this.project && Array.isArray(this.project.boards))
                    ? this.project.boards.find(b => b.id === this._optionsBoardId)
                    : null;
                this.closeBoardOptionsModal();
                if (board) this.deleteBoard(board);
            });
        }

        // Global Stylus Detection: if the user taps a toolbar button or hovers with Apple Pencil/Stylus,
        // immediately arm Palm Rejection before they even touch the canvas.
        const onGlobalStylusSignal = (e) => {
            if (e.pointerType === 'pen' && this.whiteboard) {
                this.whiteboard.notifyStylusActivity(e.type === 'pointerdown');
            }
        };
        window.addEventListener('pointerdown', onGlobalStylusSignal, { capture: true, passive: true });
        window.addEventListener('pointermove', onGlobalStylusSignal, { capture: true, passive: true });

        this.dom.btnDuplicate.addEventListener('click', () => this.whiteboard.duplicateSelected());
        this.dom.btnDelete.addEventListener('click', () => this.whiteboard.deleteSelected());
        if (this.dom.btnMultiSelectDone) {
            this.dom.btnMultiSelectDone.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.whiteboard && typeof this.whiteboard.exitMultiSelectMode === 'function') {
                    this.whiteboard.exitMultiSelectMode();
                }
            });
        }
    }

    toggleTopNavMenu(forceState) {
        this.ui.toggleTopNavMenu(forceState);
    }

    closeTopNavMenu() {
        this.ui.closeTopNavMenu();
    }

    loadProjectAndStart(animate = true) {
        this.state.boardActive = true;
        this.ui.showBoardShell();
        if (document.activeElement && document.activeElement !== document.body && document.activeElement !== this.dom.canvas && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
        }
        if (window.scrollX !== 0 || window.scrollY !== 0) {
            window.scrollTo(0, 0);
        }
        this.syncGeminiButtonVisibility();
        this.renderLibrary();

        const targetBoardId = (this.project.activeBoardId && this.project.boards.some(b => b.id === this.project.activeBoardId))
            ? this.project.activeBoardId
            : (this.project.boards.length > 0 ? this.project.boards[0].id : null);

        if (this.whiteboard) {
            this.whiteboard.resetActivePointers();
        }
        if (targetBoardId) {
            this.switchToBoard(targetBoardId, false);
        }
        if (this.whiteboard) {
            this.whiteboard.resize();
            if (typeof this.whiteboard.focusCanvas === 'function') {
                this.whiteboard.focusCanvas();
            }
        }
        if (animate) {
            this.playBoardEntranceSequence();
        }
    }

    createImageAction() {
        if (this.dom.imageModal) {
            this.dom.imageModal.classList.remove('hidden');
        } else {
            this.dom.imageInput.click();
        }
    }

    createAttachmentAction() {
        this.dom.pdfInput.click();
    }

    isLinkConfirmOpen() {
        return !!(this.dom.linkConfirmModal && !this.dom.linkConfirmModal.classList.contains('hidden'));
    }

    isBoardOptionsOpen() {
        return !!(this.dom.boardOptionsModal && !this.dom.boardOptionsModal.classList.contains('hidden'));
    }

    isAnyToolbarModalOpen() {
        const modals = [
            this.dom.colorModal,
            this.dom.strokeModal,
            this.dom.shapesModal,
            this.dom.imageModal,
            this.dom.penTypeModal,
            this.dom.penPositionModal,
            this.dom.boardOptionsModal,
            this.dom.linkConfirmModal,
            this.dom.updateModal
        ];
        return modals.some(m => !!(m && !m.classList.contains('hidden')));
    }

    openColorModalForSelection() {
        this.state.pickingMode = 'stroke';
        const sel = this.whiteboard ? this.whiteboard.interaction.selectedElements : [];
        const allPdf = sel.length > 0 && sel.every(el => el.type === 'pdf');
        const allShape = sel.length > 0 && sel.every(el => el.type === 'shape');
        document.getElementById('color-modal-title').textContent = t((allPdf || allShape) ? 'edit.borderColor' : 'modal.color.title');
        this.syncColorModalSelection('stroke');
        this.dom.colorModal.classList.remove('hidden');
    }

    openStrokeModalForSelection() {
        const sel = this.whiteboard ? this.whiteboard.interaction.selectedElements : [];
        const isSelText = sel.length > 0 && sel.every(el => el.type === 'text');
        const isSelHlHeight = sel.length > 0 && sel.every(el => el.type === 'highlight' && el.highlightMode === 'line');
        const isToolHlHeight = sel.length === 0 && this.state.activeTool === 'pen' && this.state.penType === 'highlighter';
        const hasStrokeSel = sel.some(el => el.type === 'line' || el.type === 'pen' || el.type === 'shape');
        const strokeTitle = this.dom.strokeModal ? this.dom.strokeModal.querySelector('h2') : null;

        if (isSelText) {
            if (strokeTitle) strokeTitle.textContent = t('common.size');
            const currentVal = Math.min(200, Math.max(8, Math.round(sel[0].fontSize || 16)));
            this.syncStrokeUI(currentVal, 8, 200);
        } else if (isSelHlHeight) {
            if (strokeTitle) strokeTitle.textContent = t('common.height');
            const currentVal = Math.min(120, Math.max(4, Math.round(sel[0].height || 24)));
            this.syncStrokeUI(currentVal, 4, 120);
        } else if (isToolHlHeight) {
            if (strokeTitle) strokeTitle.textContent = t('common.height');
            this.syncStrokeUI(this.state.highlighterHeight || 24, 4, 120);
        } else if (hasStrokeSel) {
            if (strokeTitle) strokeTitle.textContent = t('common.thickness');
            const firstStroke = sel.find(el => el.type === 'line' || el.type === 'pen' || el.type === 'shape');
            const currentVal = firstStroke.type === 'shape' ? (firstStroke.strokeWidth || 3) : (firstStroke.strokeWidth || firstStroke.width || 3);
            this.syncStrokeUI(Math.min(50, Math.max(1, Math.round(currentVal))), 1, 50);
        } else {
            if (strokeTitle) strokeTitle.textContent = t('common.thickness');
            const currentVal = parseInt(this.dom.strokeNumber.value, 10) || this.state.penWidth || 3;
            this.syncStrokeUI(currentVal, 1, 50);
        }
        this.dom.strokeModal.classList.remove('hidden');
    }

    hasSelection() {
        return !!(this.whiteboard && this.whiteboard.interaction.selectedElements.length > 0);
    }

    clearSelection() {
        if (!this.whiteboard) return;
        this.whiteboard.interaction.selectedElements = [];
        this.whiteboard.render();
        this.updateEditBar();
    }

    toggleLibrary() {
        if (!this.dom.libPopup) return;
        this.dom.libPopup.classList.toggle('hidden');
        if (!this.dom.libPopup.classList.contains('hidden')) {
            this.switchLibraryView(this.state.libraryMode || 'boards');
        }
    }

    _normalizeSettingsPageId(sectionKey) {
        if (!sectionKey || sectionKey === 'home') return 'root';
        const legacyMap = {
            'ui-style': 'appearance/style',
            system: 'reset'
        };
        const mapped = legacyMap[sectionKey] || sectionKey;
        if (this.settingsUI && this.settingsUI.pages && this.settingsUI.pages.has(mapped)) {
            return mapped;
        }
        return 'root';
    }

    isSettingsOpen() {
        if (this.settingsUI && typeof this.settingsUI.isOpen === 'function') {
            return this.settingsUI.isOpen();
        }
        return !!(this.dom.settingsModal && !this.dom.settingsModal.classList.contains('hidden'));
    }

    openSettingsModal(pageId = 'root') {
        const target = this._normalizeSettingsPageId(pageId);
        this._activeSettingsSection = target;
        if (this.settingsUI) {
            this.settingsUI.open(target);
        } else if (this.dom.settingsModal) {
            this.dom.settingsModal.classList.remove('hidden');
        }
    }

    closeSettingsModal() {
        if (this.settingsUI) {
            this.settingsUI.close();
        } else if (this.dom.settingsModal) {
            this.dom.settingsModal.classList.add('hidden');
        }
        this._activeSettingsSection = null;
        this._settingsStack = [];
    }

    showSettingsHome() {
        this._activeSettingsSection = 'root';
        this._settingsStack = [];
        if (this.settingsUI) {
            this.settingsUI.resetToRoot();
        } else {
            this.ui.showSettingsHome();
        }
    }

    getSettingsSectionTitle(sectionKey, fallbackTitle = null) {
        if (!sectionKey) return t('settings.title');
        const i18nKey = `settings.cat.${sectionKey}.title`;
        const translated = t(i18nKey);
        if (translated && translated !== i18nKey) return translated;
        return fallbackTitle || t('settings.title');
    }

    openSettingsSection(sectionKey, title, pushToStack = false) {
        if (!sectionKey) return;
        const target = this._normalizeSettingsPageId(sectionKey);
        this._activeSettingsSection = target;
        if (this.settingsUI) {
            if (pushToStack && this.settingsUI.isOpen()) {
                this.settingsUI.push(target);
            } else {
                this.settingsUI.goTo(target);
            }
            return;
        }
        this.ui.openSettingsSection(sectionKey, this.getSettingsSectionTitle(sectionKey, title));
    }

    goBackSettings() {
        if (this.settingsUI) {
            const popped = this.settingsUI.pop();
            if (popped) {
                this._activeSettingsSection = this.settingsUI.getActivePageId();
            }
            return popped;
        }
        return false;
    }

    refreshLocalizedUI() {
        if (this.dom.btnContinue && this.lastWorkspaceNode) {
            const labelEl = this.dom.btnContinue.querySelector('.label');
            if (labelEl) {
                labelEl.textContent = t('home.continueNamed', { name: this.lastWorkspaceNode.name });
            }
        }

        this.ui.setEditorUI(t('editor.placeholder'));
        this.ui.setPenTypeUI(this.state.penType || 'pen');
        this.updateEditBar();

        if (this.state.boardActive) {
            this.switchLibraryView(this.state.libraryMode || 'boards');
        }
        if (this.fsUI && typeof this.fsUI.render === 'function') {
            this.fsUI.render();
        }
    }

    // --- UI HELPERS (COLOR, SPECTRUM, OPACITY, STROKE) ---

    syncStrokeUI(v, min = 1, max = 50) {
        this.ui.syncStrokeUI(v, min, max);
    }

    syncPickerButtonAppearance(btn, c, isA) {
        this.ui.syncPickerButtonAppearance(btn, c, isA);
    }

    scrollToColorPage(pageIdx = 0, smooth = false) {
        this.ui.scrollToColorPage(pageIdx, smooth);
    }

    syncColorPageDots() {
        this.ui.syncColorPageDots();
    }

    closeColorModal() {
        this.commitOpacityUndoSnapshot();
        this.ui.closeColorModal();
    }

    handleColorOpacityInput(rawVal) {
        const pct = Math.min(100, Math.max(5, parseInt(rawVal, 10) || 100));
        const opacity = Math.round(pct) / 100;
        if (this.dom.colorOpacityValue) {
            this.dom.colorOpacityValue.textContent = `${pct}%`;
        }

        if (this.whiteboard && this.whiteboard.interaction.selectedElements.length > 0) {
            const targets = this.whiteboard.interaction.selectedElements.filter(el => el.type !== 'image');
            if (targets.length === 0) return;

            if (!this._opacityUndoSnapshot) {
                this._opacityUndoSnapshot = targets.map(el => this.whiteboard.cloneCleanElement(el));
                this._opacityUndoTargets = targets;
            }

            targets.forEach(el => {
                el.opacity = opacity;
                this.whiteboard.updateElementInBlocks(el);
            });
            if (this.whiteboard.invalidateStaticLayer) {
                this.whiteboard.invalidateStaticLayer();
            }
            if (this.whiteboard.invalidateSelectionLayer) {
                this.whiteboard.invalidateSelectionLayer();
            }
            this.whiteboard.requestRender();
        } else if (this.state.activeTool === 'pen') {
            if (this.state.penType === 'highlighter') {
                this.state.highlighterOpacity = opacity;
                localStorage.setItem('flux-highlighter-opacity', opacity);
            } else {
                this.state.penOpacity = opacity;
                localStorage.setItem('flux-pen-opacity', opacity);
            }
            this.updateEditBar();
        }
    }

    commitOpacityUndoSnapshot() {
        if (!this._opacityUndoSnapshot || !this._opacityUndoTargets || !this.whiteboard) {
            this._opacityUndoSnapshot = null;
            this._opacityUndoTargets = null;
            return;
        }

        const beforeList = this._opacityUndoSnapshot;
        const targets = this._opacityUndoTargets;
        this._opacityUndoSnapshot = null;
        this._opacityUndoTargets = null;

        const afterList = targets.map(el => this.whiteboard.cloneCleanElement(el));
        const changed = beforeList.some((b, idx) => {
            const prevOp = typeof b.opacity === 'number' ? b.opacity : 1;
            const nextOp = typeof afterList[idx].opacity === 'number' ? afterList[idx].opacity : 1;
            return Math.abs(prevOp - nextOp) > 0.001;
        });

        if (changed) {
            this.whiteboard.recordModify(beforeList, afterList);
            this.syncHistoryUI();
            this.scheduleAutoSave();
        }
    }

    applySelectedColor(color) {
        if (!color) return;
        this.commitOpacityUndoSnapshot();
        const isAuto = (color === 'auto');
        if (this.whiteboard && this.whiteboard.interaction.selectedElements.length > 0) {
            this.updateSelectedProperty(el => {
                if (this.state.pickingMode === 'stroke') {
                    if (isAuto) {
                        el.color = this.getAutoColor();
                        el.isAutoColor = true;
                    } else {
                        el.color = color;
                        el.isAutoColor = false;
                    }
                    this.saveLastElementColor(el, this.state.pickingMode, color, isAuto);
                    if (el.type === 'pen') {
                        this.state.penColor = color;
                        this.state.penIsAuto = isAuto;
                        localStorage.setItem('flux-pen-color', color);
                        localStorage.setItem('flux-pen-is-auto', isAuto);
                    } else if (el.type === 'highlight') {
                        this.state.highlighterColor = color;
                        this.state.highlighterIsAuto = isAuto;
                        localStorage.setItem('flux-highlighter-color', color);
                        localStorage.setItem('flux-highlighter-is-auto', isAuto);
                    }
                } else {
                    if (color === 'auto') {
                        el.fillColor = this.getAutoColor();
                        el.isAutoFill = true;
                    } else {
                        el.fillColor = color;
                        el.isAutoFill = false;
                    }
                    this.saveLastElementColor(el, this.state.pickingMode, color, isAuto);
                }
                if (el.type === 'text' || el.type === 'pdf') {
                    if (this.whiteboard.releaseRenderedImage) this.whiteboard.releaseRenderedImage(el);
                    else el.renderedImage = null;
                }
            });
        } else if (this.state.activeTool === 'pen') {
            if (this.state.penType === 'highlighter') {
                this.state.highlighterColor = color;
                this.state.highlighterIsAuto = isAuto;
                localStorage.setItem('flux-highlighter-color', color);
                localStorage.setItem('flux-highlighter-is-auto', isAuto);
            } else {
                this.state.penColor = color;
                this.state.penIsAuto = isAuto;
                localStorage.setItem('flux-pen-color', color);
                localStorage.setItem('flux-pen-is-auto', isAuto);
            }
            this.updateEditBar();
        }
        this.closeColorModal();
    }

    hsvToHex(h, s, v) {
        return FluxColorUtils.hsvToHex(h, s, v);
    }

    hexToHsv(hex) {
        return FluxColorUtils.hexToHsv(hex);
    }

    updateSpectrumUI(skipHexInput = false) {
        const h = this.state.spectrumH;
        const s = this.state.spectrumS;
        const v = this.state.spectrumV;
        const hex = this.hsvToHex(h, s, v);
        this.ui.updateSpectrumUI(h, s, v, hex, skipHexInput);
    }

    bindColorSpectrumEvents() {
        const pad = this.dom.colorSpectrumPad;
        const hueBar = this.dom.colorHueBar;

        if (pad) {
            let draggingPad = false;
            const updatePad = (clientX, clientY) => {
                const rect = pad.getBoundingClientRect();
                if (!rect.width || !rect.height) return;
                this.state.spectrumS = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                this.state.spectrumV = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
                this.updateSpectrumUI();
            };

            pad.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                draggingPad = true;
                if (pad.setPointerCapture) {
                    try { pad.setPointerCapture(e.pointerId); } catch (_) {}
                }
                updatePad(e.clientX, e.clientY);
            });
            pad.addEventListener('pointermove', (e) => {
                if (!draggingPad) return;
                e.preventDefault();
                updatePad(e.clientX, e.clientY);
            });
            const endPad = (e) => {
                if (!draggingPad) return;
                draggingPad = false;
                if (pad.releasePointerCapture) {
                    try { pad.releasePointerCapture(e.pointerId); } catch (_) {}
                }
            };
            pad.addEventListener('pointerup', endPad);
            pad.addEventListener('pointercancel', endPad);
        }

        if (hueBar) {
            let draggingHue = false;
            const updateHue = (clientX) => {
                const rect = hueBar.getBoundingClientRect();
                if (!rect.width) return;
                const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                this.state.spectrumH = Math.min(359.9, ratio * 360);
                this.updateSpectrumUI();
            };

            hueBar.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                draggingHue = true;
                if (hueBar.setPointerCapture) {
                    try { hueBar.setPointerCapture(e.pointerId); } catch (_) {}
                }
                updateHue(e.clientX);
            });
            hueBar.addEventListener('pointermove', (e) => {
                if (!draggingHue) return;
                e.preventDefault();
                updateHue(e.clientX);
            });
            const endHue = (e) => {
                if (!draggingHue) return;
                draggingHue = false;
                if (hueBar.releasePointerCapture) {
                    try { hueBar.releasePointerCapture(e.pointerId); } catch (_) {}
                }
            };
            hueBar.addEventListener('pointerup', endHue);
            hueBar.addEventListener('pointercancel', endHue);
        }

        if (this.dom.inputCustomHex) {
            this.dom.inputCustomHex.addEventListener('input', (e) => {
                const parsed = this.hexToHsv(e.target.value);
                if (parsed) {
                    if (parsed.s > 0) this.state.spectrumH = parsed.h;
                    this.state.spectrumS = parsed.s;
                    this.state.spectrumV = parsed.v;
                    this.updateSpectrumUI(true);
                }
            });
            this.dom.inputCustomHex.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    const parsed = this.hexToHsv(this.dom.inputCustomHex.value);
                    const color = parsed ? parsed.hex : this.hsvToHex(this.state.spectrumH, this.state.spectrumS, this.state.spectrumV);
                    this.applySelectedColor(color);
                }
            });
        }

        if (this.dom.btnApplyCustomColor) {
            this.dom.btnApplyCustomColor.addEventListener('click', () => {
                const parsed = this.dom.inputCustomHex ? this.hexToHsv(this.dom.inputCustomHex.value) : null;
                const color = parsed ? parsed.hex : this.hsvToHex(this.state.spectrumH, this.state.spectrumS, this.state.spectrumV);
                this.applySelectedColor(color);
            });
        }

        this.updateSpectrumUI();
    }

    syncColorModalSelection(mode = 'stroke') {
        this._opacityUndoSnapshot = null;
        this._opacityUndoTargets = null;

        let targetAuto = false;
        let targetColor = null;
        let isMixed = false;
        let opacityPct = 100;
        let isMixedOpacity = false;

        if (this.whiteboard && this.whiteboard.interaction.selectedElements.length > 0) {
            const sel = this.whiteboard.interaction.selectedElements;
            if (mode === 'fill') {
                const shapes = sel.filter(el => el.type === 'shape');
                if (shapes.length > 0) {
                    const first = shapes[0];
                    if (shapes.every(el => !!el.isAutoFill)) {
                        targetAuto = true;
                    } else if (!first.isAutoFill && shapes.every(el => !el.isAutoFill && (el.fillColor || 'transparent').toLowerCase() === (first.fillColor || 'transparent').toLowerCase())) {
                        targetColor = (first.fillColor || 'transparent').toLowerCase();
                    } else {
                        isMixed = true;
                    }
                }
            } else {
                const colorable = sel.filter(el => el.type !== 'image');
                const isElAutoColor = (el) => !!el.isAutoColor || (el.type === 'pdf' && el.isAutoColor === undefined && !el.color);
                if (colorable.length > 0) {
                    const first = colorable[0];
                    if (colorable.every(el => isElAutoColor(el))) {
                        targetAuto = true;
                    } else if (!isElAutoColor(first) && colorable.every(el => !isElAutoColor(el) && (el.color || '').toLowerCase() === (first.color || '').toLowerCase())) {
                        targetColor = (first.color || '').toLowerCase();
                    } else {
                        isMixed = true;
                    }

                    const getOpPct = (el) => Math.min(100, Math.max(5, Math.round((typeof el.opacity === 'number' ? el.opacity : 1) * 100)));
                    const firstOp = getOpPct(first);
                    if (colorable.every(el => getOpPct(el) === firstOp)) {
                        opacityPct = firstOp;
                    } else {
                        opacityPct = firstOp;
                        isMixedOpacity = true;
                    }
                }
            }
        } else if (this.state.activeTool === 'pen' && mode === 'stroke') {
            if (this.state.penType === 'highlighter') {
                if (this.state.highlighterIsAuto || this.state.highlighterColor === 'auto') {
                    targetAuto = true;
                } else {
                    targetColor = (this.state.highlighterColor || '#facc15').toLowerCase();
                }
            } else {
                if (this.state.penIsAuto || this.state.penColor === 'auto') {
                    targetAuto = true;
                } else {
                    targetColor = (this.state.penColor || '').toLowerCase();
                }
            }
            const toolOp = this.state.penType === 'highlighter'
                ? (typeof this.state.highlighterOpacity === 'number' ? this.state.highlighterOpacity : 0.4)
                : (typeof this.state.penOpacity === 'number' ? this.state.penOpacity : 1);
            opacityPct = Math.min(100, Math.max(5, Math.round(toolOp * 100)));
        }

        this.ui.syncColorModalSelectionUI({
            mode,
            isMixed,
            targetAuto,
            targetColor,
            opacityPct,
            isMixedOpacity
        });

        if (!isMixed && !targetAuto && targetColor && targetColor !== 'transparent') {
            const parsed = this.hexToHsv(targetColor);
            if (parsed) {
                if (parsed.s > 0) this.state.spectrumH = parsed.h;
                this.state.spectrumS = parsed.s;
                this.state.spectrumV = parsed.v;
                this.updateSpectrumUI();
            }
        }

        this.scrollToColorPage(0, false);
    }

    updateSelectedProperty(cb) {
        if (this.whiteboard) {
            const selected = this.whiteboard.interaction.selectedElements;
            if (selected.length === 0) return;
            const beforeList = selected.map(el => this.whiteboard.cloneCleanElement(el));
            selected.forEach(el => {
                cb(el);
                this.whiteboard.updateElementInBlocks(el);
            });
            const afterList = selected.map(el => this.whiteboard.cloneCleanElement(el));
            this.whiteboard.recordModify(beforeList, afterList);
            if (this.whiteboard.invalidateStaticLayer) this.whiteboard.invalidateStaticLayer();
            if (this.whiteboard.invalidateSelectionLayer) this.whiteboard.invalidateSelectionLayer();
            this.whiteboard.render();
            this.updateEditBar();
            this.syncHistoryUI();
        }
    }

    updateEditBar() {
        const isPdfOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden');
        const isMdOpen = this.dom.editorOverlay && !this.dom.editorOverlay.classList.contains('hidden');
        if ((isMdOpen && !this.isEditorSplit()) || (isPdfOpen && !this.pdfViewer.isSplit()) || (isMdOpen && isPdfOpen)) {
            this.ui.hideEditBar();
            return;
        }

        if (!this.whiteboard) return;
        if (this.whiteboard.interaction.isMultiSelectMode) {
            const pos = this.getToolbarPositionForContext('mixed');
            this.ui.updateEditBarForMultiSelect(this.whiteboard.interaction.selectedElements.length, pos);
            return;
        }
        const sel = this.whiteboard.interaction.selectedElements;
        if (sel.length > 0) {
            const ctxKey = this.getActiveEditBarContextKey();
            const pos = this.getToolbarPositionForContext(ctxKey);
            this.ui.updateEditBarForSelection(sel, ctxKey, pos);
        } else if (this.state.activeTool === 'pen') {
            const pos = this.getToolbarPositionForContext('drawing');
            this.ui.updateEditBarForDrawing(this.state, pos);
        } else {
            this.ui.hideEditBar();
        }
    }

    showToast(message) {
        this.ui.showToast(message);
    }

    // --- TOOL ACTIONS ---

    createLineAction() {
        if (this.whiteboard) {
            const c = this.getElementColorPreset('line');
            this.whiteboard.addLine(
                c.color,
                !!this.state.lineSnapActive,
                !!this.state.lineEndpointSnapActive,
                c.isAuto
            );
            this.selectTool('select');
        }
    }

    createTextAction() {
        if (this.whiteboard) {
            const c = this.getElementColorPreset('text');
            this.whiteboard.addText(c.color, c.isAuto);
            this.selectTool('select');
        }
    }

    // --- LIBRARY RENDERER ---

    renderLibrary() {
        this.dom.libBoardList.innerHTML = '';
        if (!this.project || !this.project.boards) return;

        this.project.boards.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

        this.project.boards.forEach((board) => {
            const isActive = this.state.activeBoardId === board.id;
            const item = window.fluxUI.createTemplate('libraryBoardItem', { board, isActive });

            const openTrigger = item.querySelector('[data-flux-action="open"], .lib-item-info');
            if (openTrigger) {
                openTrigger.addEventListener('click', () => {
                    if (this.state.activeBoardId === board.id) {
                        if (this.whiteboard) {
                            this.whiteboard.centerOnElementsOrDefault();
                            this.whiteboard.render();
                            this.saveCurrentBoardState();
                            this.scheduleAutoSave();
                        }
                    } else {
                        this.switchToBoard(board.id);
                    }
                    this.dom.libPopup.classList.add('hidden');
                });
            }

            const optionsBtn = item.querySelector('[data-flux-action="options"], .more');
            if (optionsBtn) {
                optionsBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.openBoardOptionsModal(board.id);
                });
            }

            this.dom.libBoardList.appendChild(item);
        });
    }

    openBoardOptionsModal(boardId) {
        if (!this.project || !Array.isArray(this.project.boards)) return;
        const board = this.project.boards.find(b => b.id === boardId);
        if (!board) return;
        this._optionsBoardId = board.id;
        if (this.dom.libPopup) {
            this.dom.libPopup.classList.add('hidden');
        }
        this.ui.openBoardOptionsModal(board.name, board.gridStyle || 'default');
    }

    closeBoardOptionsModal() {
        this._optionsBoardId = null;
        this.ui.closeBoardOptionsModal();
    }

    setBoardGridStyle(boardId, style) {
        if (!this.project || !Array.isArray(this.project.boards)) return;
        const board = this.project.boards.find(b => b.id === boardId);
        if (!board) return;

        const valid = (style === 'none' || style === 'dots' || style === 'squares' || style === 'lines')
            ? style
            : 'default';

        if (valid === 'default') {
            delete board.gridStyle;
        } else {
            board.gridStyle = valid;
        }

        this._dirtyBoardIds.add(board.id);
        this.ui.syncBoardGridButtons(valid);

        if (board.id === this.state.activeBoardId) {
            this.applyEffectiveGrid(board);
        }

        this.markContentModified(board.id);
        this.autoSaveProject();
    }

    renameBoard(board) {
        if (!board) return;
        const newName = prompt(t('library.promptRenameBoard'), board.name);
        if (newName && newName.trim() !== "") {
            board.name = newName.trim();
            this._dirtyBoardIds.add(board.id);
            this._projectMetaDirty = true;
            this.renderLibrary();
            this.markContentModified(board.id);
            this.autoSaveProject();
        }
    }

    deleteBoard(board) {
        if (!board || !this.project || !Array.isArray(this.project.boards)) return;
        const isLastBoard = this.project.boards.length <= 1;
        const confirmMsg = isLastBoard
            ? t('library.confirmDeleteLastBoard', { boardName: board.name, projectName: this.project.name })
            : t('library.confirmDeleteBoard', { name: board.name });

        if (confirm(confirmMsg)) {
            (async () => {
                if (isLastBoard) {
                    if (this.fs && this.state.activeWorkspaceId) {
                        await this.fs.deleteNode(this.state.activeWorkspaceId);
                        if (this.fsUI) this.fsUI.render();
                        await this.checkSavedProject();
                    } else if (this.state.activeWorkspaceId) {
                        const wsId = this.state.activeWorkspaceId;
                        this.closeActiveWorkspaceWithoutSave();
                        await FluxDB.deleteWorkspaceStorage(wsId);
                        await this.cleanupUnusedAssets();
                        await this.checkSavedProject();
                    } else {
                        await this.returnToHome();
                    }
                    return;
                }

                this.project.boards = this.project.boards.filter(b => b.id !== board.id);
                this._deletedBoardIds.add(board.id);
                this._dirtyBoardIds.delete(board.id);
                this._projectMetaDirty = true;

                if (this.state.activeBoardId === board.id) {
                    this.switchToBoard(this.project.boards[0].id);
                } else {
                    this.renderLibrary();
                }
                this.markContentModified();
                await this.autoSaveProject();
                await this.cleanupUnusedAssets();
            })();
        }
    }

    reorderBoards(srcId, targetId) {
        if (!srcId || srcId === targetId) return;

        const srcIndex = this.project.boards.findIndex(b => b.id == srcId);
        const targetIndex = this.project.boards.findIndex(b => b.id == targetId);

        if (srcIndex > -1 && targetIndex > -1) {
            const [movedBoard] = this.project.boards.splice(srcIndex, 1);
            this.project.boards.splice(targetIndex, 0, movedBoard);
            this.renderLibrary();
        }
    }

    switchLibraryView(mode) {
        const validMode = (mode === 'scenes' || mode === 'pdfs' || mode === 'timers') ? mode : 'boards';
        this.state.libraryMode = validMode;

        if (this.dom.libViewBoards) this.dom.libViewBoards.classList.toggle('hidden', validMode !== 'boards');
        if (this.dom.libViewScenes) this.dom.libViewScenes.classList.toggle('hidden', validMode !== 'scenes');
        if (this.dom.libViewPdfs) this.dom.libViewPdfs.classList.toggle('hidden', validMode !== 'pdfs');
        if (this.dom.libViewTimers) this.dom.libViewTimers.classList.toggle('hidden', validMode !== 'timers');

        if (this.dom.libFooterBoards) this.dom.libFooterBoards.classList.toggle('hidden', validMode !== 'boards');
        if (this.dom.libFooterScenes) this.dom.libFooterScenes.classList.toggle('hidden', validMode !== 'scenes');
        if (this.dom.libFooterTimers) this.dom.libFooterTimers.classList.toggle('hidden', validMode !== 'timers');

        if (this.dom.btnLibTabBoards) this.dom.btnLibTabBoards.classList.toggle('active', validMode === 'boards');
        if (this.dom.btnLibTabScenes) this.dom.btnLibTabScenes.classList.toggle('active', validMode === 'scenes');
        if (this.dom.btnLibTabPdfs) this.dom.btnLibTabPdfs.classList.toggle('active', validMode === 'pdfs');
        if (this.dom.btnLibTabTimers) this.dom.btnLibTabTimers.classList.toggle('active', validMode === 'timers');

        if (validMode === 'boards') {
            this.dom.libTitle.textContent = t('library.title');
            this.renderLibrary();
        } else if (validMode === 'scenes') {
            this.dom.libTitle.textContent = t('library.scenes');
            this.renderScenesLibrary();
        } else if (validMode === 'pdfs') {
            this.dom.libTitle.textContent = t('library.documents');
            this.renderPDFLibrary();
        } else {
            this.dom.libTitle.textContent = t('library.timers');
            if (window.fluxTimers) window.fluxTimers.render();
        }
    }

    getActiveBoard() {
        if (!this.project || !this.project.boards || !this.state.activeBoardId) return null;
        return this.project.boards.find(b => b.id === this.state.activeBoardId) || null;
    }

    addSceneToCurrentBoard() {
        const board = this.getActiveBoard();
        if (!board || !this.whiteboard) return;
        if (!Array.isArray(board.scenes)) board.scenes = [];

        const defaultName = t('library.defaultSceneName', { n: board.scenes.length + 1 });
        const sceneName = prompt(t('library.promptNewScene'), defaultName);
        if (!sceneName || !sceneName.trim()) return;

        const viewPos = this.whiteboard.captureViewportScene();
        const newScene = {
            id: 'scene_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
            name: sceneName.trim(),
            centerX: viewPos.centerX,
            centerY: viewPos.centerY,
            scale: viewPos.scale
        };

        board.scenes.push(newScene);
        this._dirtyBoardIds.add(board.id);
        this.renderScenesLibrary();
        this.markContentModified(board.id);
        this.autoSaveProject();
        this.showToast(t('library.toastSceneSaved', { name: newScene.name }));
    }

    isSceneCurrentlyCentered(scene) {
        if (!this.whiteboard || !scene) return false;
        const cur = this.whiteboard.captureViewportScene();
        const dist = Math.hypot((cur.centerX - scene.centerX) * cur.scale, (cur.centerY - scene.centerY) * cur.scale);
        const scaleDiff = Math.abs((cur.scale || 1) - (scene.scale || 1));
        return dist < 12 && scaleDiff < 0.02;
    }

    renderScenesLibrary() {
        if (!this.dom.libSceneList) return;
        this.dom.libSceneList.innerHTML = '';

        const board = this.getActiveBoard();
        if (!board) return;
        if (!Array.isArray(board.scenes)) board.scenes = [];

        if (board.scenes.length === 0) {
            const emptyMsg = t('library.emptyScenes');
            const emptyEl = window.fluxUI
                ? window.fluxUI.createTemplate('emptyState', { message: emptyMsg })
                : null;
            if (emptyEl) this.dom.libSceneList.appendChild(emptyEl);
            else this.dom.libSceneList.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
            return;
        }

        const sortedScenes = [...board.scenes].sort((a, b) =>
            a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
        );

        sortedScenes.forEach((scene) => {
            const isActive = this.isSceneCurrentlyCentered(scene);
            const scalePct = Math.round((scene.scale || 1) * 100);
            const item = window.fluxUI.createTemplate('librarySceneItem', { scene, isActive, scalePct });

            const openTrigger = item.querySelector('[data-flux-action="open"], .lib-item-info');
            if (openTrigger) {
                openTrigger.addEventListener('click', () => {
                    if (this.whiteboard) {
                        this.whiteboard.goToScene(scene);
                        this.saveCurrentBoardState();
                        this.scheduleAutoSave();
                    }
                    this.dom.libPopup.classList.add('hidden');
                });
            }

            const updateBtn = item.querySelector('[data-flux-action="update"], .update-scene');
            if (updateBtn) {
                updateBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (!this.whiteboard) return;
                    const viewPos = this.whiteboard.captureViewportScene();
                    scene.centerX = viewPos.centerX;
                    scene.centerY = viewPos.centerY;
                    scene.scale = viewPos.scale;
                    this._dirtyBoardIds.add(board.id);
                    this.renderScenesLibrary();
                    this.markContentModified(board.id);
                    this.autoSaveProject();
                    this.showToast(t('library.toastSceneUpdated', { name: scene.name }));
                });
            }

            const renameBtn = item.querySelector('[data-flux-action="rename"], .rename');
            if (renameBtn) {
                renameBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const newName = prompt(t('library.promptRenameScene'), scene.name);
                    if (newName && newName.trim() !== "") {
                        scene.name = newName.trim();
                        this._dirtyBoardIds.add(board.id);
                        this.renderScenesLibrary();
                        this.markContentModified(board.id);
                        this.autoSaveProject();
                    }
                });
            }

            const deleteBtn = item.querySelector('[data-flux-action="delete"], .delete');
            if (deleteBtn) {
                deleteBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (confirm(t('library.confirmDeleteScene', { name: scene.name }))) {
                        board.scenes = board.scenes.filter(s => s.id !== scene.id);
                        this._dirtyBoardIds.add(board.id);
                        this.renderScenesLibrary();
                        this.markContentModified(board.id);
                        this.autoSaveProject();
                    }
                });
            }

            this.dom.libSceneList.appendChild(item);
        });
    }

    renderPDFLibrary() {
        this.dom.libPdfList.innerHTML = '';
        if (!this.whiteboard) return;

        const pdfs = this.whiteboard.elements.filter(el => el.type === 'pdf');

        if (pdfs.length === 0) {
            const emptyMsg = t('library.emptyDocuments');
            const emptyEl = window.fluxUI
                ? window.fluxUI.createTemplate('emptyState', { message: emptyMsg })
                : null;
            if (emptyEl) this.dom.libPdfList.appendChild(emptyEl);
            else this.dom.libPdfList.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
            return;
        }

        pdfs.forEach(pdf => {
            const item = window.fluxUI.createTemplate('libraryPdfItem', { pdf });

            // DRAG & DROP PDF Reordering
            item.addEventListener('dragstart', (e) => {
                this.state.dragSrcId = pdf.id;
                item.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
            });
            item.addEventListener('dragend', () => {
                item.classList.remove('dragging');
                this.state.dragSrcId = null;
            });
            item.addEventListener('dragover', (e) => {
                e.preventDefault(); e.dataTransfer.dropEffect = 'move';
            });
            item.addEventListener('drop', (e) => {
                e.stopPropagation(); e.preventDefault();
                const srcId = this.state.dragSrcId;
                const targetId = pdf.id;
                if (srcId && srcId !== targetId) {
                    const allElements = this.whiteboard.elements;
                    const srcIndex = allElements.findIndex(el => el.id == srcId);
                    const targetIndex = allElements.findIndex(el => el.id == targetId);
                    if (srcIndex > -1 && targetIndex > -1) {
                        const [movedPDF] = allElements.splice(srcIndex, 1);
                        allElements.splice(targetIndex, 0, movedPDF);
                        if (this.whiteboard.updateZIndices) this.whiteboard.updateZIndices();
                        if (this.whiteboard.recordReorder) this.whiteboard.recordReorder(srcIndex, targetIndex);
                        if (this.whiteboard.invalidateStaticLayer) this.whiteboard.invalidateStaticLayer();
                        this.renderPDFLibrary();
                        this.whiteboard.render();
                    }
                }
            });

            // Click: Center View on PDF
            item.addEventListener('click', () => {
                if (this.whiteboard) {
                    const vCenter = this.whiteboard.getVisibleCenterScreen
                        ? this.whiteboard.getVisibleCenterScreen()
                        : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
                    this.whiteboard.view.offsetX = vCenter.x - (pdf.x + pdf.width / 2) * this.whiteboard.view.scale;
                    this.whiteboard.view.offsetY = vCenter.y - (pdf.y + pdf.height / 2) * this.whiteboard.view.scale;
                    if (this.whiteboard.invalidateStaticLayer) this.whiteboard.invalidateStaticLayer();
                    this.whiteboard.render();
                    this.saveCurrentBoardState();
                    this.scheduleAutoSave();
                    this.dom.libPopup.classList.add('hidden');
                }
            });

            this.dom.libPdfList.appendChild(item);
        });
    }

    switchToBoard(id, animateSwitch = true) {
        if (this.isEditorOpen && this.isEditorOpen()) {
            this.saveAndCloseEditor();
        }
        if (this.state.activeBoardId && this.state.activeBoardId !== id) {
            this._dirtyBoardIds.add(this.state.activeBoardId);
        }
        this.saveCurrentBoardState();
        this.state.activeBoardId = id;
        this._projectMetaDirty = true;
        const board = this.project.boards.find(b => b.id === id);
        if (this.whiteboard && board) {
            this.whiteboard.loadState({ elements: board.elements, view: board.view });
            this.applyEffectiveGrid(board);
            this.whiteboard.history.undoStack = [];
            this.whiteboard.history.redoStack = [];
            this.syncHistoryUI();
            this.updateEditBar();
            this.whiteboard.render();
        }
        this.renderLibrary();
        if (this.state.libraryMode === 'scenes') this.renderScenesLibrary();
        else if (this.state.libraryMode === 'pdfs') this.renderPDFLibrary();
        if (animateSwitch && this.state.boardActive && board) {
            this.playBoardSwitchAnimation();
        }
        this.scheduleRuntimeSnapshot(1000);
    }

    selectTool(t, preserveSelection = false) {
        const requested = t || 'select';
        const mappedFromSelect = (requested === 'select' && this.state.longPressSelectEnabled);
        const finalTool = mappedFromSelect ? 'pan' : requested;
        const keepSel = preserveSelection || mappedFromSelect;

        if (finalTool !== 'pen') {
            this.state.penEraserActive = false;
        } else if (this.state.activeTool === 'pen' && this.state.penEraserActive) {
            this.state.penEraserActive = false;
        }
        this.state.activeTool = finalTool;
        this.ui.syncSelectedToolUI(finalTool);
        if (this.whiteboard) {
            if (finalTool !== 'select' && !keepSel) {
                this.whiteboard.interaction.selectedElements = [];
                this.whiteboard.interaction.isSelecting = false;
                this.whiteboard.interaction.selectionBox = null;
                if (window.getSelection) {
                    const sel = window.getSelection();
                    if (sel && sel.removeAllRanges) sel.removeAllRanges();
                }
            }
            this.whiteboard.render();
            if (finalTool === 'pen' || (keepSel && this.whiteboard.interaction.selectedElements.length > 0)) {
                this.updateEditBar();
            } else if (finalTool !== 'select') {
                this.dom.editBar.classList.add('hidden');
            }
        }
        this.scheduleRuntimeSnapshot(1000);
    }

    deselectTool() {
        this.selectTool('select');
    }

    toggleLockSelected() {
        if (!this.whiteboard || this.whiteboard.interaction.selectedElements.length === 0) return;
        const selected = this.whiteboard.interaction.selectedElements;
        const beforeList = selected.map(el => this.whiteboard.cloneCleanElement(el));
        const allLocked = selected.every(el => !!el.locked);
        const nextLocked = !allLocked;
        selected.forEach(el => {
            el.locked = nextLocked;
        });
        const afterList = selected.map(el => this.whiteboard.cloneCleanElement(el));
        this.whiteboard.recordModify(beforeList, afterList);
        if (this.whiteboard.invalidateStaticLayer) this.whiteboard.invalidateStaticLayer();
        if (this.whiteboard.invalidateSelectionLayer) this.whiteboard.invalidateSelectionLayer();
        this.whiteboard.render();
        this.updateEditBar();
    }

    // --- AUTOMATIC STARTUP UPDATE SYSTEM ---

    _parseSwVersion(version) {
        if (!version || typeof version !== 'string') return null;
        const trimmed = version.trim();
        const match = trimmed.match(/(?:^|[-_.\s])(v?)(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i);
        if (!match) return null;

        const hasVPrefix = Boolean(match[1]);
        const coreStr = match[2];
        const hasDots = coreStr.includes('.');

        // Avoid parsing arbitrary trailing numbers that have neither a 'v' prefix nor dots
        if (!hasVPrefix && !hasDots) return null;

        const core = coreStr.split('.').map(part => parseInt(part, 10));
        if (core.some(n => !Number.isFinite(n))) return null;

        const pre = match[3]
            ? match[3].split('.').map(tok => (/^\d+$/.test(tok) ? parseInt(tok, 10) : tok.toLowerCase()))
            : [];

        return { core, pre, hasDots };
    }

    _compareSwVersions(a, b) {
        const maxLen = Math.max(a.core.length, b.core.length);
        for (let i = 0; i < maxLen; i++) {
            const av = i < a.core.length ? a.core[i] : 0;
            const bv = i < b.core.length ? b.core[i] : 0;
            if (av !== bv) return av > bv ? 1 : -1;
        }

        const aPre = a.pre;
        const bPre = b.pre;
        if (aPre.length === 0 && bPre.length === 0) return 0;
        if (aPre.length === 0) return 1;
        if (bPre.length === 0) return -1;

        const minPre = Math.min(aPre.length, bPre.length);
        for (let i = 0; i < minPre; i++) {
            const av = aPre[i];
            const bv = bPre[i];
            if (av === bv) continue;
            const aIsNum = typeof av === 'number';
            const bIsNum = typeof bv === 'number';
            if (aIsNum && bIsNum) return av > bv ? 1 : -1;
            if (aIsNum !== bIsNum) return aIsNum ? -1 : 1;
            return av > bv ? 1 : -1;
        }

        if (aPre.length !== bPre.length) {
            return aPre.length > bPre.length ? 1 : -1;
        }
        return 0;
    }

    getWorkerVersion(worker, timeoutMs = 1500) {
        if (!worker || typeof MessageChannel === 'undefined') {
            return Promise.resolve(null);
        }
        return new Promise((resolve) => {
            let settled = false;
            const finish = (val) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(val);
            };
            const timer = setTimeout(() => finish(null), timeoutMs);
            try {
                const channel = new MessageChannel();
                channel.port1.onmessage = (evt) => {
                    const ver = evt.data && typeof evt.data.version === 'string'
                        ? evt.data.version
                        : null;
                    finish(ver);
                };
                worker.postMessage({ action: 'getVersion' }, [channel.port2]);
            } catch (_) {
                finish(null);
            }
        });
    }

    _isCandidateWorkerNewer(candidateVersion, activeVersion) {
        const candVer = this._parseSwVersion(candidateVersion);
        const activeVer = this._parseSwVersion(activeVersion);

        if (candVer && activeVer) {
            if (candVer.hasDots !== activeVer.hasDots) {
                const single = candVer.hasDots ? activeVer : candVer;
                const dotted = candVer.hasDots ? candVer : activeVer;
                // Handle migration from build counter (e.g. 'flux-core-v169') to semver (e.g. 'flux-core-v1.0.0')
                // while preventing accidental downgrade from semver back to a legacy build counter.
                if (single.core[0] >= 10 && single.core[0] > dotted.core[0]) {
                    return candVer.hasDots;
                }
            }
            return this._compareSwVersions(candVer, activeVer) > 0;
        }
        if (candidateVersion && activeVersion) {
            return candidateVersion !== activeVersion;
        }
        if (candidateVersion && !activeVersion) {
            // Upgrading from a legacy service worker that does not answer getVersion
            return true;
        }
        if (!candidateVersion && activeVersion) {
            // Never prompt to downgrade or replace a versioned SW with an unknown worker
            return false;
        }
        // Both unknown (legacy SWs) -> let anti-loop storage guard decide
        return true;
    }

    _readStorageJson(storage, key) {
        try {
            const raw = storage.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    _recordAppliedUpdateVersion(version) {
        const payload = JSON.stringify({
            version: version || null,
            at: Date.now()
        });
        try { sessionStorage.setItem('flux_sw_update_state', payload); } catch (_) {}
        try { localStorage.setItem('flux_sw_update_state', payload); } catch (_) {}
    }

    _clearUpdateStateIfMatched(activeVersion) {
        if (!activeVersion) return;
        [sessionStorage, localStorage].forEach((store) => {
            try {
                const st = this._readStorageJson(store, 'flux_sw_update_state');
                if (st && st.version === activeVersion) {
                    store.removeItem('flux_sw_update_state');
                }
            } catch (_) {}
        });
    }

    _shouldSuppressUpdatePrompt(candidateVersion, activeVersion) {
        const SUPPRESS_MS = 15 * 60 * 1000;
        const MANUAL_SUPPRESS_MS = 60 * 1000;
        const now = Date.now();

        const sessionState = this._readStorageJson(sessionStorage, 'flux_sw_update_state');
        if (sessionState) {
            if (candidateVersion && sessionState.version === candidateVersion) return true;
            if (!candidateVersion && !activeVersion && !sessionState.version) return true;
        }

        const localState = this._readStorageJson(localStorage, 'flux_sw_update_state');
        if (localState && (now - (localState.at || 0)) < SUPPRESS_MS) {
            if (candidateVersion && localState.version === candidateVersion) return true;
            if (!candidateVersion && !activeVersion && !localState.version) return true;
        }

        try {
            const manualAt = parseInt(localStorage.getItem('flux_sw_manual_update_at') || '0', 10);
            if (manualAt > 0 && (now - manualAt) < MANUAL_SUPPRESS_MS) {
                if (!candidateVersion && !activeVersion) return true;
                if (candidateVersion && localState && localState.version === candidateVersion) return true;
            }
        } catch (_) {}

        return false;
    }

    async handleCandidateUpdateWorker(worker, reg = null) {
        if (!worker || !('serviceWorker' in navigator)) return;
        if (this._updateReloadInProgress) return;
        const controller = navigator.serviceWorker.controller;
        if (!controller || worker === controller) return;
        if (worker.state === 'redundant' || worker.state === 'activated') return;

        const [activeVersion, candidateVersion] = await Promise.all([
            this.getWorkerVersion(controller),
            this.getWorkerVersion(worker)
        ]);

        // If controller already matches the last applied update, clear the suppression flag
        this._clearUpdateStateIfMatched(activeVersion);

        if (!this._isCandidateWorkerNewer(candidateVersion, activeVersion)) {
            return;
        }

        if (this._shouldSuppressUpdatePrompt(candidateVersion, activeVersion)) {
            return;
        }

        const isModalVisible = !!(this.dom.updateModal && !this.dom.updateModal.classList.contains('hidden'));
        if (this.pendingWorker === worker && isModalVisible) return;

        this.pendingWorker = worker;
        this.pendingUpdateVersion = candidateVersion;
        this.showUpdateModal();
    }

    _waitForWorkerInstalled(worker, timeoutMs = 25000) {
        if (!worker) return Promise.resolve(null);
        if (worker.state === 'installed' || worker.state === 'activating' || worker.state === 'activated') {
            return Promise.resolve(worker.state);
        }
        if (worker.state === 'redundant') {
            return Promise.resolve('redundant');
        }
        return new Promise((resolve) => {
            let settled = false;
            const finish = (state) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                worker.removeEventListener('statechange', onStateChange);
                resolve(state);
            };
            const onStateChange = () => {
                if (worker.state === 'installed' || worker.state === 'activating' || worker.state === 'activated' || worker.state === 'redundant') {
                    finish(worker.state);
                }
            };
            const timer = setTimeout(() => finish(worker.state), timeoutMs);
            worker.addEventListener('statechange', onStateChange);
        });
    }

    async activateWorkerAndReload(worker, reg = null, knownVersion = null) {
        if (this._updateReloadInProgress) return;
        this._updateReloadInProgress = true;
        window.__fluxIsReloadingForUpdate = true;

        this._preserveSnapshotOnUnload = true;
        this.saveRuntimeSnapshot();
        this.autoSaveProject();

        const targetVersion = knownVersion || (worker ? await this.getWorkerVersion(worker, 800) : null);
        this._recordAppliedUpdateVersion(targetVersion);

        let reloaded = false;
        const doReload = () => {
            if (reloaded) return;
            reloaded = true;
            window.__fluxIsReloadingForUpdate = true;
            window.location.reload();
        };

        if (!worker || worker.state === 'activated') {
            doReload();
            return;
        }

        if (worker.state === 'redundant') {
            const fallbackWaiting = reg && reg.waiting && reg.waiting !== worker ? reg.waiting : null;
            if (fallbackWaiting) {
                this._updateReloadInProgress = false;
                return this.activateWorkerAndReload(fallbackWaiting, reg, null);
            }
            doReload();
            return;
        }

        await new Promise((resolve) => {
            let settled = false;
            const finish = () => {
                if (settled) return;
                settled = true;
                clearTimeout(safetyTimer);
                if (navigator.serviceWorker) {
                    navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
                }
                worker.removeEventListener('statechange', onStateChange);
                resolve();
            };

            const onControllerChange = () => {
                setTimeout(finish, 50);
            };

            const onStateChange = () => {
                if (worker.state === 'installed') {
                    try { worker.postMessage({ action: 'skipWaiting' }); } catch (_) {}
                } else if (worker.state === 'activated') {
                    setTimeout(finish, 80);
                } else if (worker.state === 'redundant') {
                    finish();
                }
            };

            const safetyTimer = setTimeout(finish, 10000);

            navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
            worker.addEventListener('statechange', onStateChange);

            try {
                worker.postMessage({ action: 'skipWaiting' });
            } catch (err) {
                console.warn('Could not send skipWaiting message:', err);
                finish();
            }
        });

        doReload();
    }

    async checkForStartupUpdate() {
        if (!navigator.onLine || !('serviceWorker' in navigator)) return;

        try {
            const reg = await navigator.serviceWorker.ready;
            if (!reg || !navigator.serviceWorker.controller) return;

            const activeVersion = await this.getWorkerVersion(navigator.serviceWorker.controller);
            this._clearUpdateStateIfMatched(activeVersion);

            // 1. If an updated worker is already downloaded and waiting
            if (reg.waiting) {
                await this.handleCandidateUpdateWorker(reg.waiting, reg);
            }

            // 2. Track worker if it is currently installing in the background
            if (reg.installing) {
                this.trackInstallingWorker(reg.installing, reg);
            }

            // 3. Listen for future updates discovered (bind only once)
            if (!this._updateFoundBound) {
                this._updateFoundBound = true;
                reg.addEventListener('updatefound', () => {
                    if (reg.installing) {
                        this.trackInstallingWorker(reg.installing, reg);
                    }
                });
            }

            // 4. Query the deployed origin for updates
            await reg.update().catch(() => {});

            // Re-check after update query
            if (reg.waiting) {
                await this.handleCandidateUpdateWorker(reg.waiting, reg);
            } else if (reg.installing) {
                this.trackInstallingWorker(reg.installing, reg);
            }
        } catch (err) {
            console.debug("Startup update check skipped:", err);
        }
    }

    trackInstallingWorker(worker, reg = null) {
        if (!worker || this._trackedWorkers.has(worker)) return;
        this._trackedWorkers.add(worker);
        worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                this.handleCandidateUpdateWorker(worker, reg);
            }
        });
    }

    showUpdateModal() {
        this.ui.showUpdateModal();
    }

    dismissUpdateModal() {
        this.ui.dismissUpdateModal();
    }

    requestOpenLink(url) {
        if (!url) return;
        this.pendingExternalUrl = url;
        this.ui.openLinkConfirmModal(url);
    }

    closeLinkConfirmModal() {
        this.pendingExternalUrl = null;
        this.ui.closeLinkConfirmModal();
    }

    async applyStartupUpdate() {
        if (this._updateReloadInProgress) return;
        if (this.dom.btnUpdateConfirm) {
            this.dom.btnUpdateConfirm.disabled = true;
            this.dom.btnUpdateConfirm.innerHTML = `<span class="label">${t('modal.update.updating')}</span>`;
        }

        try {
            const reg = ('serviceWorker' in navigator)
                ? (await navigator.serviceWorker.getRegistration('./').catch(() => null) || await navigator.serviceWorker.ready.catch(() => null))
                : null;
            const targetWorker = (reg && reg.waiting) || this.pendingWorker;
            await this.activateWorkerAndReload(targetWorker, reg, this.pendingUpdateVersion);
        } catch (e) {
            console.error("Failed to apply update:", e);
            this._updateReloadInProgress = false;
            window.__fluxIsReloadingForUpdate = true;
            window.location.reload();
        }
    }

    async checkForUpdatesAndKeepData() {
        if (!navigator.onLine) {
            alert(t('app.alert.offlineUpdate'));
            return;
        }

        const btn = document.querySelector('#settings-modal [data-settings-page="updates"] .settings-action-btn.primary');
        const originalHTML = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<span class="label">${t('app.update.updatingFiles')}</span>`;
        }

        try {
            this._preserveSnapshotOnUnload = true;
            this.saveRuntimeSnapshot();
            this.autoSaveProject();
            try { localStorage.setItem('flux_sw_manual_update_at', String(Date.now())); } catch (_) {}

            let reg = null;
            if ('serviceWorker' in navigator) {
                reg = await navigator.serviceWorker.getRegistration('./').catch(() => null)
                    || await navigator.serviceWorker.ready.catch(() => null);

                if (reg) {
                    await reg.update().catch(() => {});

                    // Wait for an installing Service Worker to finish downloading completely
                    if (reg.installing) {
                        await this._waitForWorkerInstalled(reg.installing, 25000);
                    }

                    // If a new worker is ready in waiting, activate it cleanly without wiping its cache
                    if (reg.waiting) {
                        if (btn) {
                            btn.innerHTML = `<span class="label">${t('app.update.reloading')}</span>`;
                        }
                        await this.activateWorkerAndReload(reg.waiting, reg);
                        return;
                    }
                }
            }

            // Already on the latest SW version: safely verify origin reachability before clearing caches & reloading
            let originReachable = false;
            try {
                const probe = await fetch('./sw.js', { cache: 'no-store' });
                originReachable = !!(probe && probe.ok);
            } catch (_) {
                originReachable = false;
            }

            if (originReachable && window.caches) {
                const keys = await caches.keys();
                for (const key of keys) {
                    await caches.delete(key);
                }
            }

            if (btn) {
                btn.innerHTML = `<span class="label">${t('app.update.reloading')}</span>`;
            }
            window.__fluxIsReloadingForUpdate = true;
            setTimeout(() => {
                window.location.reload();
            }, 250);
        } catch (e) {
            console.error("Update check failed:", e);
            alert(t('app.alert.updateFailed', { error: e.message || e }));
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHTML;
            }
        }
    }

    clearBoardEntranceAnimations() {
        this.ui.clearBoardEntranceAnimations();
    }

    playBoardEntranceSequence() {
        this.ui.playBoardEntranceSequence();
    }

    playBoardSwitchAnimation() {
        this.ui.playBoardSwitchAnimation();
    }

    async startNewBoard(name = null, parentFolderId = undefined) {
        if (this.fs) {
            const folderId = parentFolderId !== undefined ? parentFolderId : this.fs.currentFolderId;
            const node = await this.fs.createWorkspace(name || t('common.untitledProject'), folderId);
            if (node) {
                if (this.fsUI) this.fsUI.render();
                await this.openWorkspace(node.id, true);
            }
            return;
        }

        this.state.activeBoardId = null;
        this._dirtyBoardIds.clear();
        this._deletedBoardIds.clear();
        this.project = { name: name || t('common.untitledProject'), boards: [], contentUpdatedAt: null, elementCount: 0 };
        this.addNewBoardToProject(t('common.initialBoard'));
        this.state.boardActive = true;
        this.ui.showBoardShell();
        if (this.whiteboard) this.whiteboard.resize();
        this.syncGeminiButtonVisibility();
        this.renderLibrary();
        this.autoSaveProject(true);
        this.playBoardEntranceSequence();
    }

    addNewBoardToProject(name) {
        if (this.state.activeBoardId) {
            this._dirtyBoardIds.add(this.state.activeBoardId);
        }
        this.saveCurrentBoardState();
        const id = Date.now();
        const boardName = name || t('common.boardN', { n: this.project.boards.length + 1 });
        const newBoard = {
            id,
            name: boardName,
            elements: [],
            scenes: [],
            view: {
                centerX: 0,
                centerY: 0,
                scale: 1,
                offsetX: window.innerWidth / 2,
                offsetY: window.innerHeight / 2
            }
        };
        this.project.boards.push(newBoard);
        this.state.activeBoardId = id;
        this._dirtyBoardIds.add(id);
        this._projectMetaDirty = true;
        if (this.whiteboard) {
            this.whiteboard.clearBoard();
            this.applyEffectiveGrid(newBoard);
        }
        this.renderLibrary();
        this.markContentModified(id);
        this.autoSaveProject();
        if (this.state.boardActive) {
            this.playBoardSwitchAnimation();
        }
    }

    _teardownActiveWorkspaceUI() {
        this.clearBoardEntranceAnimations();
        if (this.autoSaveTimeout) {
            clearTimeout(this.autoSaveTimeout);
            this.autoSaveTimeout = null;
        }
        if (this._wsStateSaveTimeout) {
            clearTimeout(this._wsStateSaveTimeout);
            this._wsStateSaveTimeout = null;
        }
        if (this._livePreviewTimer) {
            clearTimeout(this._livePreviewTimer);
            this._livePreviewTimer = null;
        }
        if (this.whiteboard) {
            this.whiteboard.setLiveEditingElement(null);
        }
        this.closeEditorOptionsModal();
        this.closeEditorHeadingsPopover();
        this.closeBoardOptionsModal();
        this.setEditorSplitMode(null, true);
        this.state.lastEditorSplitMode = null;
        if (this.dom.editorOverlay) this.dom.editorOverlay.classList.add('hidden');
        this.state.editingElementId = null;
        this.closeLinkConfirmModal();
        this.updateEditorKeyboardViewport();
        this.clearRuntimeSnapshot();
        this._dirtyBoardIds.clear();
        this._deletedBoardIds.clear();
        this._projectDirty = false;
        this._projectMetaDirty = false;
        this.project = { name: "Untitled Project", boards: [], contentUpdatedAt: null, elementCount: 0, workspaceState: null };
        this.state.activeWorkspaceId = null;
        this.state.activeBoardId = null;
        this.state.boardActive = false;

        if (this.pdfViewer) {
            this.pdfViewer.close();
            this.pdfViewer.state.lastClosedSplitMode = null;
        }
        if (this.whiteboard) {
            this.whiteboard.clearBoard();
        }

        this.ui.showHomeShell();
        this.renderLibrary();
    }

    closeActiveWorkspaceWithoutSave() {
        this._skipSaveOnReturn = true;
        this._teardownActiveWorkspaceUI();
        this._skipSaveOnReturn = false;
    }

    async returnToHome() {
        this.clearBoardEntranceAnimations();
        if (this._wsStateSaveTimeout) {
            clearTimeout(this._wsStateSaveTimeout);
            this._wsStateSaveTimeout = null;
        }
        if (!this._skipSaveOnReturn && this.state.boardActive) {
            const capturedWsState = typeof this.captureWorkspaceState === 'function'
                ? this.captureWorkspaceState()
                : null;
            this._freezeWorkspaceState = true;
            try {
                if (this.isEditorOpen && this.isEditorOpen()) {
                    this.saveAndCloseEditor();
                }
                this.saveCurrentBoardState();
                if (capturedWsState) {
                    this.project.workspaceState = capturedWsState;
                }
                await this.autoSaveProject(true);
            } finally {
                this._freezeWorkspaceState = false;
            }
        }

        this._teardownActiveWorkspaceUI();

        if (this.fs) {
            await this.fs.refresh();
        }
        if (this.fsUI) {
            this.fsUI.render();
        }
        await this.checkSavedProject();
    }

    async cleanupUnusedAssets() {
        try {
            const allKeys = await FluxDB.getAllAssetKeys();
            if (!allKeys || allKeys.length === 0) return;

            const referencedIds = await FluxDB.getAllReferencedAssetIds();
            const collectFromElements = (els) => {
                if (!Array.isArray(els)) return;
                for (let i = 0; i < els.length; i++) {
                    if (els[i] && els[i].assetId) {
                        referencedIds.add(els[i].assetId);
                    }
                }
            };

            if (this.project && Array.isArray(this.project.boards)) {
                for (let i = 0; i < this.project.boards.length; i++) {
                    collectFromElements(this.project.boards[i].elements);
                }
            }

            if (this.whiteboard) {
                collectFromElements(this.whiteboard.elements);
                const collectFromStack = (stack) => {
                    if (!Array.isArray(stack)) return;
                    for (let i = 0; i < stack.length; i++) {
                        const cmd = stack[i];
                        if (!cmd || !Array.isArray(cmd.items)) continue;
                        for (let j = 0; j < cmd.items.length; j++) {
                            const item = cmd.items[j];
                            if (item.el && item.el.assetId) referencedIds.add(item.el.assetId);
                            if (item.before && item.before.assetId) referencedIds.add(item.before.assetId);
                            if (item.after && item.after.assetId) referencedIds.add(item.after.assetId);
                        }
                    }
                };
                if (this.whiteboard.history) {
                    collectFromStack(this.whiteboard.history.undoStack);
                    collectFromStack(this.whiteboard.history.redoStack);
                }
            }

            for (let i = 0; i < allKeys.length; i++) {
                const key = allKeys[i];
                if (!referencedIds.has(key)) {
                    await FluxDB.deleteAsset(key);
                }
            }
        } catch (err) {
            console.warn("Asset cleanup skipped:", err);
        }
    }

    async hardResetApp() {
        if (!confirm(t('app.confirm.hardReset'))) return;
        try {
            this.isResetting = true;
            this.clearRuntimeSnapshot();
            if (this.autoSaveTimeout) {
                clearTimeout(this.autoSaveTimeout);
                this.autoSaveTimeout = null;
            }
            this._dirtyBoardIds.clear();
            this._deletedBoardIds.clear();
            this._projectDirty = false;
            this._projectMetaDirty = false;
            this.state.boardActive = false;
            this.project = { name: "Untitled Project", boards: [], contentUpdatedAt: null, elementCount: 0, workspaceState: null };
            this.savedProject = null;

            await FluxDB.deleteDatabase();
            if (navigator.serviceWorker) {
                const rs = await navigator.serviceWorker.getRegistrations();
                for (let r of rs) await r.unregister();
            }
            if (window.caches) {
                const ns = await caches.keys();
                for (let n of ns) await caches.delete(n);
            }
            localStorage.clear();
            sessionStorage.clear();
            location.reload(true);
        } catch (e) {
            location.reload();
        }
    }
}

Object.assign(
    FluxApp.prototype,
    window.FluxProjectIO || {},
    window.FluxAppClipboard || {},
    window.FluxAppSnapshot || {},
    window.FluxAppSettings || {},
    window.FluxAppEditor || {}
);

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
            console.log('Flux Service Worker Registered');
            if (navigator.onLine) {
                navigator.serviceWorker.ready.then((readyReg) => {
                    const worker = readyReg.active || reg.active;
                    if (worker) {
                        worker.postMessage({ action: 'verifyCache' });
                    }
                }).catch(() => {});
            }
        })
        .catch(err => console.error('Flux Service Worker Failed:', err));
}

// Initialize Application
document.addEventListener('DOMContentLoaded', () => window.flux = new FluxApp());