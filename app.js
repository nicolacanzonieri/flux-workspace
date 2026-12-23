/**
 * @object FluxDB
 * @description IndexedDB persistence layer for local workspace autosave.
 */
const FluxDB = {
    dbName: 'FluxWorkspaceDB',
    storeName: 'workspace',
    assetsStoreName: 'assets',
    fsNodesStoreName: 'fs_nodes',
    fsBoardsStoreName: 'fs_boards',
    version: 3,
    _dbPromise: null,
    _knownStoredBoardIds: new Set(),
    _knownBoardsByWs: new Map(),

    open() {
        if (this._dbPromise) return this._dbPromise;
        this._dbPromise = new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                this._dbPromise = null;
                reject(new Error("IndexedDB not supported"));
                return;
            }
            const req = indexedDB.open(this.dbName, this.version);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                const tx = e.target.transaction;
                if (!db.objectStoreNames.contains(this.storeName)) {
                    db.createObjectStore(this.storeName);
                }
                if (!db.objectStoreNames.contains(this.assetsStoreName)) {
                    db.createObjectStore(this.assetsStoreName);
                }
                if (!db.objectStoreNames.contains(this.fsNodesStoreName)) {
                    const nodesStore = db.createObjectStore(this.fsNodesStoreName, { keyPath: 'id' });
                    nodesStore.createIndex('parentId', 'parentId', { unique: false });
                } else if (tx) {
                    const nodesStore = tx.objectStore(this.fsNodesStoreName);
                    if (!nodesStore.indexNames.contains('parentId')) {
                        nodesStore.createIndex('parentId', 'parentId', { unique: false });
                    }
                }
                if (!db.objectStoreNames.contains(this.fsBoardsStoreName)) {
                    const boardsStore = db.createObjectStore(this.fsBoardsStoreName, { keyPath: 'key' });
                    boardsStore.createIndex('workspaceId', 'workspaceId', { unique: false });
                } else if (tx) {
                    const boardsStore = tx.objectStore(this.fsBoardsStoreName);
                    if (!boardsStore.indexNames.contains('workspaceId')) {
                        boardsStore.createIndex('workspaceId', 'workspaceId', { unique: false });
                    }
                }
            };
            req.onsuccess = () => {
                const db = req.result;
                db.onversionchange = () => {
                    db.close();
                    this._dbPromise = null;
                };
                db.onclose = () => {
                    this._dbPromise = null;
                };
                resolve(db);
            };
            req.onerror = () => {
                this._dbPromise = null;
                reject(req.error);
            };
            req.onblocked = () => {
                this._dbPromise = null;
                reject(new Error("IndexedDB open blocked"));
            };
        });
        return this._dbPromise;
    },

    async _openTransaction(storeName, mode) {
        let db = await this.open();
        try {
            return db.transaction(storeName, mode);
        } catch (err) {
            // Reconnect once if browser closed the idle IDB connection
            this._dbPromise = null;
            db = await this.open();
            return db.transaction(storeName, mode);
        }
    },

    async _runTx(storeName, mode, operation) {
        const tx = await this._openTransaction(storeName, mode);
        return new Promise((resolve, reject) => {
            const store = tx.objectStore(storeName);
            let req;
            try {
                req = operation(store, tx);
            } catch (opErr) {
                reject(opErr);
                return;
            }
            tx.oncomplete = () => resolve(req ? req.result : undefined);
            tx.onerror = () => reject(tx.error || (req && req.error));
            tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
        });
    },

    async _runMultiTx(storeNames, mode, operation) {
        const tx = await this._openTransaction(storeNames, mode);
        return new Promise((resolve, reject) => {
            let result;
            try {
                result = operation(tx);
            } catch (opErr) {
                reject(opErr);
                return;
            }
            tx.oncomplete = () => resolve(typeof result === 'function' ? result() : result);
            tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction error"));
            tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
        });
    },

    async saveAsset(id, data) {
        if (!id || !data) return null;
        try {
            await this._runTx(this.assetsStoreName, 'readwrite', store => store.put(data, id));
            return id;
        } catch (e) {
            console.warn("FluxDB saveAsset failed:", e);
            return null;
        }
    },

    async getAsset(id) {
        if (!id) return null;
        try {
            const res = await this._runTx(this.assetsStoreName, 'readonly', store => store.get(id));
            return res || null;
        } catch (e) {
            console.warn("FluxDB getAsset failed:", e);
            return null;
        }
    },

    async deleteAsset(id) {
        if (!id) return;
        try {
            await this._runTx(this.assetsStoreName, 'readwrite', store => store.delete(id));
        } catch (e) {}
    },

    async getAllAssetKeys() {
        try {
            const res = await this._runTx(this.assetsStoreName, 'readonly', store => store.getAllKeys());
            return Array.isArray(res) ? res : [];
        } catch (e) {
            return [];
        }
    },

    async clearAllAssets() {
        try {
            await this._runTx(this.assetsStoreName, 'readwrite', store => store.clear());
        } catch (e) {}
    },

    countElements(boards) {
        if (!Array.isArray(boards)) return 0;
        let total = 0;
        for (let i = 0; i < boards.length; i++) {
            const b = boards[i];
            if (b && Array.isArray(b.elements)) total += b.elements.length;
        }
        return total;
    },

    _stripRedundantAssetSrc(board) {
        if (!board || !Array.isArray(board.elements)) return;
        for (const el of board.elements) {
            if ((el.type === 'pdf' || el.type === 'image') && el.assetId && el.src) {
                delete el.src;
            }
        }
    },

    async saveProject(project, dirtyBoardIds = null, deletedBoardIds = null) {
        try {
            const boards = Array.isArray(project.boards) ? project.boards : [];
            const isFullSave = !dirtyBoardIds;
            const meta = {
                _splitBoards: true,
                name: project.name || "Untitled Project",
                activeBoardId: project.activeBoardId || null,
                boardIds: boards.map(b => b.id)
            };

            const boardsToWrite = [];
            for (const board of boards) {
                if (isFullSave || dirtyBoardIds.has(board.id) || !this._knownStoredBoardIds.has(board.id)) {
                    this._stripRedundantAssetSrc(board);
                    boardsToWrite.push(board);
                }
            }

            await this._runTx(this.storeName, 'readwrite', (store) => {
                store.put(meta, 'current_workspace');
                for (const board of boardsToWrite) {
                    store.put(board, `board_${board.id}`);
                }
                if (deletedBoardIds) {
                    for (const delId of deletedBoardIds) {
                        store.delete(`board_${delId}`);
                    }
                }
            });

            this._knownStoredBoardIds = new Set(meta.boardIds);
        } catch (err) {
            try {
                localStorage.setItem('flux_saved_workspace', JSON.stringify(project));
            } catch (e) {
                console.warn("FluxDB storage fallback failed:", e);
            }
        }
    },

    async loadProject() {
        try {
            const tx = await this._openTransaction(this.storeName, 'readonly');
            const project = await new Promise((resolve, reject) => {
                const store = tx.objectStore(this.storeName);
                let resultProject = null;
                const metaReq = store.get('current_workspace');

                metaReq.onsuccess = () => {
                    const meta = metaReq.result;
                    if (!meta) return;

                    if (meta._splitBoards && Array.isArray(meta.boardIds)) {
                        const total = meta.boardIds.length;
                        if (total === 0) {
                            resultProject = {
                                name: meta.name,
                                activeBoardId: meta.activeBoardId,
                                boards: []
                            };
                            this._knownStoredBoardIds.clear();
                            return;
                        }
                        const boards = new Array(total);
                        let remaining = total;
                        meta.boardIds.forEach((bId, idx) => {
                            const bReq = store.get(`board_${bId}`);
                            bReq.onsuccess = () => {
                                boards[idx] = bReq.result || null;
                                remaining--;
                                if (remaining === 0) {
                                    const validBoards = boards.filter(Boolean);
                                    this._knownStoredBoardIds = new Set(validBoards.map(b => b.id));
                                    resultProject = {
                                        name: meta.name,
                                        activeBoardId: meta.activeBoardId,
                                        boards: validBoards
                                    };
                                }
                            };
                        });
                    } else {
                        // Legacy single-record format fallback
                        this._knownStoredBoardIds.clear();
                        resultProject = meta;
                    }
                };

                tx.oncomplete = () => resolve(resultProject);
                tx.onerror = () => reject(tx.error || metaReq.error);
                tx.onabort = () => reject(tx.error || new Error("IndexedDB load aborted"));
            });
            if (project) return project;
        } catch (err) {
            console.warn("FluxDB load error, trying fallback:", err);
        }

        try {
            const local = localStorage.getItem('flux_saved_workspace');
            return local ? JSON.parse(local) : null;
        } catch (e) {
            return null;
        }
    },

    async getAllFsNodes() {
        try {
            const res = await this._runTx(this.fsNodesStoreName, 'readonly', store => store.getAll());
            return Array.isArray(res) ? res : [];
        } catch (e) {
            console.warn("FluxDB getAllFsNodes failed:", e);
            return [];
        }
    },

    async getFsNode(id) {
        if (!id) return null;
        try {
            const res = await this._runTx(this.fsNodesStoreName, 'readonly', store => store.get(id));
            return res || null;
        } catch (e) {
            console.warn("FluxDB getFsNode failed:", e);
            return null;
        }
    },

    async putFsNode(node) {
        if (!node || !node.id) return null;
        try {
            await this._runTx(this.fsNodesStoreName, 'readwrite', store => store.put(node));
            return node;
        } catch (e) {
            console.warn("FluxDB putFsNode failed:", e);
            return null;
        }
    },

    async deleteFsNode(id) {
        if (!id) return;
        try {
            await this._runTx(this.fsNodesStoreName, 'readwrite', store => store.delete(id));
        } catch (e) {
            console.warn("FluxDB deleteFsNode failed:", e);
        }
    },

    async getFsMeta(key = 'vfs_state') {
        try {
            const res = await this._runTx(this.storeName, 'readonly', store => store.get(key));
            return res || null;
        } catch (e) {
            console.warn("FluxDB getFsMeta failed:", e);
            return null;
        }
    },

    async setFsMeta(val, key = 'vfs_state') {
        try {
            await this._runTx(this.storeName, 'readwrite', store => store.put(val, key));
            return val;
        } catch (e) {
            console.warn("FluxDB setFsMeta failed:", e);
            return null;
        }
    },

    async saveWorkspaceProject(workspaceId, project, dirtyBoardIds = null, deletedBoardIds = null) {
        if (!workspaceId || !project) return false;
        try {
            const boards = Array.isArray(project.boards) ? project.boards : [];
            const isFullSave = !dirtyBoardIds;
            const knownSet = this._knownBoardsByWs.get(workspaceId) || new Set();
            const boardIds = boards.map(b => b.id);
            const elementCount = this.countElements(boards);

            const boardsToWrite = [];
            for (const board of boards) {
                if (isFullSave || dirtyBoardIds.has(board.id) || !knownSet.has(board.id)) {
                    this._stripRedundantAssetSrc(board);
                    boardsToWrite.push(board);
                }
            }

            await this._runMultiTx(
                [this.fsNodesStoreName, this.fsBoardsStoreName],
                'readwrite',
                (tx) => {
                    const nodesStore = tx.objectStore(this.fsNodesStoreName);
                    const boardsStore = tx.objectStore(this.fsBoardsStoreName);

                    const nodeReq = nodesStore.get(workspaceId);
                    nodeReq.onsuccess = () => {
                        const existing = nodeReq.result;
                        const now = Date.now();
                        const updatedNode = {
                            ...(existing || {}),
                            id: workspaceId,
                            type: 'workspace',
                            parentId: existing ? (existing.parentId ?? null) : (project.parentId ?? null),
                            name: project.name || (existing && existing.name) || 'Untitled Project',
                            activeBoardId: project.activeBoardId || null,
                            boardIds,
                            boardCount: boards.length,
                            elementCount,
                            createdAt: (existing && existing.createdAt) || project.createdAt || now,
                            updatedAt: now,
                            contentUpdatedAt: (typeof project.contentUpdatedAt === 'number' && project.contentUpdatedAt > 0)
                                ? project.contentUpdatedAt
                                : ((existing && typeof existing.contentUpdatedAt === 'number' && existing.contentUpdatedAt > 0)
                                    ? existing.contentUpdatedAt
                                    : ((existing && existing.createdAt) || project.createdAt || now))
                        };
                        nodesStore.put(updatedNode);
                    };

                    for (const board of boardsToWrite) {
                        boardsStore.put({
                            key: `${workspaceId}::${board.id}`,
                            workspaceId,
                            board
                        });
                    }

                    if (deletedBoardIds) {
                        for (const delId of deletedBoardIds) {
                            boardsStore.delete(`${workspaceId}::${delId}`);
                        }
                    }

                    if (isFullSave) {
                        const validKeys = new Set(boardIds.map(id => `${workspaceId}::${id}`));
                        const idx = boardsStore.index('workspaceId');
                        const keysReq = idx.getAllKeys(workspaceId);
                        keysReq.onsuccess = () => {
                            const existingKeys = keysReq.result || [];
                            for (const k of existingKeys) {
                                if (!validKeys.has(k)) {
                                    boardsStore.delete(k);
                                }
                            }
                        };
                    }
                }
            );

            this._knownBoardsByWs.set(workspaceId, new Set(boardIds));
            return true;
        } catch (err) {
            console.warn("FluxDB saveWorkspaceProject failed:", err);
            return false;
        }
    },

    async loadWorkspaceProject(workspaceId) {
        if (!workspaceId) return null;
        try {
            return await this._runMultiTx(
                [this.fsNodesStoreName, this.fsBoardsStoreName],
                'readonly',
                (tx) => {
                    const nodesStore = tx.objectStore(this.fsNodesStoreName);
                    const boardsStore = tx.objectStore(this.fsBoardsStoreName);
                    let node = null;
                    let records = [];

                    const nodeReq = nodesStore.get(workspaceId);
                    nodeReq.onsuccess = () => {
                        node = nodeReq.result || null;
                    };

                    const idx = boardsStore.index('workspaceId');
                    const boardsReq = idx.getAll(workspaceId);
                    boardsReq.onsuccess = () => {
                        records = Array.isArray(boardsReq.result) ? boardsReq.result : [];
                    };

                    return () => {
                        if (!node) return null;
                        const byBoardId = new Map();
                        for (const rec of records) {
                            if (rec && rec.board && rec.board.id !== undefined) {
                                byBoardId.set(rec.board.id, rec.board);
                            }
                        }

                        let orderedBoards = [];
                        if (Array.isArray(node.boardIds) && node.boardIds.length > 0) {
                            for (const bId of node.boardIds) {
                                const b = byBoardId.get(bId);
                                if (b) {
                                    orderedBoards.push(b);
                                    byBoardId.delete(bId);
                                }
                            }
                            for (const extra of byBoardId.values()) {
                                orderedBoards.push(extra);
                            }
                        } else {
                            orderedBoards = Array.from(byBoardId.values());
                        }

                        this._knownBoardsByWs.set(workspaceId, new Set(orderedBoards.map(b => b.id)));

                        return {
                            id: node.id,
                            name: node.name || 'Untitled Project',
                            activeBoardId: node.activeBoardId || null,
                            boards: orderedBoards,
                            contentUpdatedAt: (typeof node.contentUpdatedAt === 'number' && node.contentUpdatedAt > 0)
                                ? node.contentUpdatedAt
                                : (node.updatedAt || node.createdAt || null),
                            elementCount: this.countElements(orderedBoards)
                        };
                    };
                }
            );
        } catch (err) {
            console.warn("FluxDB loadWorkspaceProject failed:", err);
            return null;
        }
    },

    async deleteWorkspaceStorage(workspaceId) {
        if (!workspaceId) return;
        this._knownBoardsByWs.delete(workspaceId);
        try {
            await this._runMultiTx(
                [this.fsNodesStoreName, this.fsBoardsStoreName],
                'readwrite',
                (tx) => {
                    const nodesStore = tx.objectStore(this.fsNodesStoreName);
                    const boardsStore = tx.objectStore(this.fsBoardsStoreName);
                    nodesStore.delete(workspaceId);

                    const idx = boardsStore.index('workspaceId');
                    const keysReq = idx.getAllKeys(workspaceId);
                    keysReq.onsuccess = () => {
                        const keys = keysReq.result || [];
                        for (const k of keys) {
                            boardsStore.delete(k);
                        }
                    };
                }
            );
        } catch (err) {
            console.warn("FluxDB deleteWorkspaceStorage failed:", err);
        }
    },

    async cloneAsset(oldAssetId) {
        if (!oldAssetId) return null;
        try {
            const data = await this.getAsset(oldAssetId);
            if (!data) return null;
            const newAssetId = 'asset_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
            const savedId = await this.saveAsset(newAssetId, data);
            return savedId || null;
        } catch (err) {
            console.warn("FluxDB cloneAsset failed:", err);
            return null;
        }
    },

    async getAllReferencedAssetIds() {
        const referenced = new Set();
        try {
            await this._runTx(this.fsBoardsStoreName, 'readonly', (store) => {
                const req = store.openCursor();
                req.onsuccess = (e) => {
                    const cursor = e.target.result;
                    if (!cursor) return;
                    const rec = cursor.value;
                    const board = rec && rec.board;
                    if (board && Array.isArray(board.elements)) {
                        for (let i = 0; i < board.elements.length; i++) {
                            const el = board.elements[i];
                            if (el && el.assetId) {
                                referenced.add(el.assetId);
                            }
                        }
                    }
                    cursor.continue();
                };
                return req;
            });
        } catch (err) {
            console.warn("FluxDB getAllReferencedAssetIds failed:", err);
        }
        return referenced;
    },

    async migrateLegacyWorkspaceIfNeeded() {
        try {
            const existingNodes = await this.getAllFsNodes();
            if (existingNodes.length > 0) {
                return { migrated: false, workspaceId: null };
            }

            const legacy = await this.loadProject();
            if (!legacy || !Array.isArray(legacy.boards) || legacy.boards.length === 0) {
                return { migrated: false, workspaceId: null };
            }

            const wsId = 'ws_' + Date.now();
            const now = Date.now();
            const rootNode = {
                id: wsId,
                type: 'workspace',
                parentId: null,
                name: legacy.name || 'Untitled Project',
                activeBoardId: legacy.activeBoardId || (legacy.boards[0] ? legacy.boards[0].id : null),
                boardIds: legacy.boards.map(b => b.id),
                boardCount: legacy.boards.length,
                elementCount: this.countElements(legacy.boards),
                createdAt: now,
                updatedAt: now,
                contentUpdatedAt: now
            };

            const savedNode = await this.putFsNode(rootNode);
            if (!savedNode) {
                return { migrated: false, workspaceId: null };
            }

            const savedProject = await this.saveWorkspaceProject(wsId, legacy, null, null);
            if (!savedProject) {
                await this.deleteWorkspaceStorage(wsId);
                return { migrated: false, workspaceId: null };
            }

            const existingMeta = (await this.getFsMeta('vfs_state')) || {};
            await this.setFsMeta({
                currentFolderId: existingMeta.currentFolderId ?? null,
                lastActiveWorkspaceId: wsId,
                sortBy: existingMeta.sortBy || 'updatedDesc'
            }, 'vfs_state');

            await this._runTx(this.storeName, 'readwrite', (store) => {
                store.delete('current_workspace');
                for (const b of legacy.boards) {
                    if (b && b.id !== undefined) {
                        store.delete(`board_${b.id}`);
                    }
                }
            });

            try {
                localStorage.removeItem('flux_saved_workspace');
            } catch (e) {}

            this._knownStoredBoardIds.clear();
            return { migrated: true, workspaceId: wsId };
        } catch (err) {
            console.warn("FluxDB migrateLegacyWorkspaceIfNeeded failed:", err);
            return { migrated: false, workspaceId: null };
        }
    },

    async clearProject() {
        this._knownStoredBoardIds.clear();
        this._knownBoardsByWs.clear();
        try {
            await this._runTx(this.storeName, 'readwrite', store => store.clear());
        } catch (err) {}
        try {
            await this._runTx(this.fsNodesStoreName, 'readwrite', store => store.clear());
        } catch (err) {}
        try {
            await this._runTx(this.fsBoardsStoreName, 'readwrite', store => store.clear());
        } catch (err) {}

        try {
            localStorage.removeItem('flux_saved_workspace');
        } catch (e) {}
    },

    async deleteDatabase() {
        await this.clearProject();
        await this.clearAllAssets();
        if (this._dbPromise) {
            try {
                const db = await this._dbPromise;
                db.close();
            } catch (_) {}
            this._dbPromise = null;
        }
        return new Promise((resolve) => {
            if (!window.indexedDB) {
                resolve();
                return;
            }
            const req = indexedDB.deleteDatabase(this.dbName);
            req.onsuccess = () => resolve();
            req.onerror = () => resolve();
            req.onblocked = () => resolve();
        });
    }
};
window.FluxDB = FluxDB;

/**
 * @class FluxApp
 * @description Main Application Controller for Flux Workspace.
 * Orchestrates:
 * - UI State Management (Menus, Modals, Toolbars)
 * - Project Logic (Loading, Saving, Boards management)
 * - Library System (Drag and Drop of boards/PDFs)
 * - Editors Integration (Markdown, LaTeX)
 * - Theme & Settings
 */
class FluxApp {
    constructor() {
        this.ui = new FluxAppUI(this);
        this.dom = this.ui.dom;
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
            holdStraightenEnabled: false,
            holdStraightenDelay: 500,
            rememberElementColors: false,
            lastElementColors: {
                line: { color: 'auto', isAuto: true },
                shape: { color: 'auto', isAuto: true },
                shapeFill: { color: 'transparent', isAuto: false },
                text: { color: 'auto', isAuto: true },
                formula: { color: 'auto', isAuto: true },
                pdf: { color: 'auto', isAuto: true }
            },
            pdfNavMode: 'arrows',
            pdfEdgeZoneWidth: 64,
            pdfNavDelaySec: 3,
            pdfToolbarPosition: 'bottom',
            markdownEditorEnabled: false,
            syntaxHighlightEnabled: true,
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
            elementCount: 0
        };

        this.RAM_SNAPSHOT_KEY = 'flux_ram_snapshot';
        this.savedProject = null;
        this.lastWorkspaceNode = null;
        this.autoSaveTimeout = null;
        this.runtimeSnapshotTimeout = null;
        this._saveChain = Promise.resolve();
        this._skipSaveOnReturn = false;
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
        
        if(typeof FluxWhiteboard !== 'undefined') this.whiteboard = new FluxWhiteboard('flux-canvas');
        if(typeof FluxPdfViewer !== 'undefined') this.pdfViewer = new FluxPdfViewer();
        
        this.loadSettings();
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

    /**
     * @method loadExternalStyles
     * @description Fetches CSS content (like KaTeX) to inject into SVG rendering later.
     */
    async loadExternalStyles() {
        try {
            const response = await fetch('lib/katex/katex.min.css');
            if (!response.ok) return;
            const css = await response.text();

            // Extract @font-face metadata for lazy, per-formula font injection
            const fontFaces = [];
            const fontFaceRegex = /@font-face\s*\{[^}]*\}/g;
            let ffMatch;
            while ((ffMatch = fontFaceRegex.exec(css)) !== null) {
                const block = ffMatch[0];
                const famMatch = block.match(/font-family\s*:\s*([^;}]+)/i);
                const weightMatch = block.match(/font-weight\s*:\s*([^;}]+)/i);
                const styleMatch = block.match(/font-style\s*:\s*([^;}]+)/i);
                const w2Match = block.match(/url\((["']?)(fonts\/[^)"']+\.woff2)\1\)/);
                if (!famMatch || !w2Match) continue;

                const family = famMatch[1].replace(/['"]/g, '').trim();
                const rawWeight = weightMatch ? weightMatch[1].trim().toLowerCase() : 'normal';
                const weight = (rawWeight === 'bold' || rawWeight === '700' || parseInt(rawWeight, 10) >= 600) ? 'bold' : 'normal';
                const rawStyle = styleMatch ? styleMatch[1].trim().toLowerCase() : 'normal';
                const style = rawStyle === 'italic' ? 'italic' : 'normal';

                fontFaces.push({
                    family,
                    weight,
                    style,
                    woff2Path: w2Match[2],
                    rawBlock: block,
                    ruleCss: null,
                    pendingPromise: null
                });
            }

            // Strip @font-face rules from base layout CSS (~22 KB instead of ~450 KB)
            const baseCSS = css.replace(/@font-face\s*\{[^}]*\}/g, '');

            // Map KaTeX CSS selectors that specify KaTeX_* font-family
            const classRules = [];
            const ruleRegex = /([^{}]+)\{([^}]*)\}/g;
            let rMatch;
            while ((rMatch = ruleRegex.exec(baseCSS)) !== null) {
                const selectorText = rMatch[1];
                const bodyText = rMatch[2];
                const famMatch = bodyText.match(/font(?:-family)?\s*:[^;]*?(KaTeX_[A-Za-z0-9_]+)/i);
                if (!famMatch) continue;

                const family = famMatch[1];
                const branches = selectorText.split(',');
                for (const branch of branches) {
                    const cleaned = branch
                        .replace(/:not\([^)]*\)/g, '')
                        .replace(/::?[a-zA-Z0-9_-]+(?:\([^)]*\))?/g, '');
                    const classes = [];
                    const clsRegex = /\.([a-zA-Z0-9_-]+)/g;
                    let cMatch;
                    while ((cMatch = clsRegex.exec(cleaned)) !== null) {
                        if (cMatch[1] !== 'katex') {
                            classes.push(cMatch[1]);
                        }
                    }
                    classRules.push({ classes, family });
                }
            }

            this.katexFontFaces = fontFaces;
            this.katexClassRules = classRules;
            this.katexBaseCSS = baseCSS;
            this.katexStyles = baseCSS;
        } catch (e) {
            console.warn("Flux: Failed to load KaTeX styles.", e);
        }
    }

    async _loadKatexFontFace(face) {
        if (face.ruleCss) return face.ruleCss;
        if (face.pendingPromise) return face.pendingPromise;

        face.pendingPromise = (async () => {
            try {
                const fontRes = await fetch(`lib/katex/${face.woff2Path}`);
                if (!fontRes.ok) return '';
                const buf = await fontRes.arrayBuffer();
                const bytes = new Uint8Array(buf);
                let binary = '';
                const chunkSize = 0x8000;
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                }
                const dataUri = `data:font/woff2;base64,${btoa(binary)}`;
                face.ruleCss = face.rawBlock.replace(/src:[^;}]+(;|\})/, `src:url("${dataUri}") format("woff2")$1`);
                return face.ruleCss;
            } catch (_) {
                return '';
            } finally {
                face.pendingPromise = null;
            }
        })();

        return face.pendingPromise;
    }

    async getKatexStylesForHtml(html) {
        if (!this.katexBaseCSS) {
            await this.loadExternalStyles();
        }
        if (!this.katexBaseCSS) return '';
        if (!html || !html.includes('katex')) {
            return '';
        }

        // Collect all CSS classes present in the rendered HTML
        const classSet = new Set();
        const clsAttrRegex = /class\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let m;
        while ((m = clsAttrRegex.exec(html)) !== null) {
            const val = m[1] !== undefined ? m[1] : m[2];
            const parts = val.split(/\s+/);
            for (let i = 0; i < parts.length; i++) {
                if (parts[i]) classSet.add(parts[i]);
            }
        }

        // Match only font families actually referenced by classes/styles in this formula
        const usedFamilies = new Set(['KaTeX_Main']);
        for (let i = 0; i < this.katexClassRules.length; i++) {
            const rule = this.katexClassRules[i];
            if (rule.classes.length === 0) {
                usedFamilies.add(rule.family);
                continue;
            }
            let allMatch = true;
            for (let j = 0; j < rule.classes.length; j++) {
                if (!classSet.has(rule.classes[j])) {
                    allMatch = false;
                    break;
                }
            }
            if (allMatch) {
                usedFamilies.add(rule.family);
            }
        }

        const inlineFamRegex = /KaTeX_[A-Za-z0-9_]+/g;
        while ((m = inlineFamRegex.exec(html)) !== null) {
            usedFamilies.add(m[0]);
        }

        const hasBoldSymbol = classSet.has('boldsymbol') || classSet.has('bm');
        const needsBold = hasBoldSymbol || classSet.has('mathbf') || classSet.has('textbf') ||
            /<(?:b|strong|h[1-6])\b/i.test(html) || /font-weight\s*:\s*(?:bold|[6-9]00)/i.test(html);
        const needsItalic = hasBoldSymbol || classSet.has('mathit') || classSet.has('textit') ||
            /<(?:i|em)\b/i.test(html) || /font-style\s*:\s*italic/i.test(html);

        const neededFaces = this.katexFontFaces.filter(face => {
            if (!usedFamilies.has(face.family)) return false;

            if (face.family === 'KaTeX_Math') {
                if (face.weight === 'bold') return hasBoldSymbol || (needsBold && classSet.has('mathnormal'));
                return true;
            }

            if (face.weight === 'bold' && face.style === 'italic') {
                return needsBold && needsItalic;
            }
            if (face.weight === 'bold') {
                return needsBold;
            }
            if (face.style === 'italic') {
                return needsItalic;
            }
            return true;
        });

        const fontRules = await Promise.all(neededFaces.map(face => this._loadKatexFontFace(face)));
        return `${this.katexBaseCSS}\n${fontRules.filter(Boolean).join('\n')}`;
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
     * @description Sycnhronizes the Whiteboard canvas state into the Project Data Model.
     */
    saveCurrentBoardState() {
        if (this.pdfViewer) {
            this.pdfViewer.saveAnnotations();
        }
        if (this.state.activeBoardId && this.whiteboard) {
            const board = this.project.boards.find(b => b.id === this.state.activeBoardId);
            if (board) {
                const currentState = this.whiteboard.getState();
                board.elements = currentState.elements;
                board.view = currentState.view;
            }
            this.project.activeBoardId = this.state.activeBoardId;
        }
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

    captureRuntimeSnapshot() {
        if (this.isResetting || this._isRestoringSnapshot || !this.state.boardActive) return null;

        const boardView = this.whiteboard ? this.whiteboard.getState().view : null;
        const selectedElementIds = this.whiteboard
            ? this.whiteboard.interaction.selectedElements.map(el => el.id).filter(id => id !== undefined && id !== null)
            : [];

        let editor = null;
        const isMdOpen = this.dom.editorOverlay && !this.dom.editorOverlay.classList.contains('hidden');
        const isFormulaOpen = this.dom.formulaOverlay && !this.dom.formulaOverlay.classList.contains('hidden');
        if (isMdOpen && this.state.editingElementId && this.dom.mdInput) {
            editor = {
                type: 'markdown',
                elementId: this.state.editingElementId,
                text: this.dom.mdInput.value,
                textAlign: this.state.editingTextAlignment || 'left',
                splitMode: this.state.editorSplitMode || null,
                coverTopbar: !!this.state.editorCoverTopbar,
                selectionStart: this.dom.mdInput.selectionStart || 0,
                selectionEnd: this.dom.mdInput.selectionEnd || 0,
                scrollTop: this.dom.mdInput.scrollTop || 0
            };
        } else if (isFormulaOpen && this.state.editingElementId && this.dom.formulaInput) {
            editor = {
                type: 'formula',
                elementId: this.state.editingElementId,
                text: this.dom.formulaInput.value,
                selectionStart: this.dom.formulaInput.selectionStart || 0,
                selectionEnd: this.dom.formulaInput.selectionEnd || 0,
                scrollTop: this.dom.formulaInput.scrollTop || 0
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
            settingsOpen: !!(this.dom.settingsModal && !this.dom.settingsModal.classList.contains('hidden')),
            settingsSection: this._activeSettingsSection || null
        };
    }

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
    }

    scheduleRuntimeSnapshot(delay = 1000) {
        if (this._isRestoringSnapshot || this.isResetting || !this.state.boardActive) return;
        if (this.runtimeSnapshotTimeout) {
            clearTimeout(this.runtimeSnapshotTimeout);
        }
        this.runtimeSnapshotTimeout = setTimeout(() => {
            this.saveRuntimeSnapshot();
        }, delay);
    }

    loadRuntimeSnapshot() {
        try {
            const raw = localStorage.getItem(this.RAM_SNAPSHOT_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    clearRuntimeSnapshot() {
        if (this.runtimeSnapshotTimeout) {
            clearTimeout(this.runtimeSnapshotTimeout);
            this.runtimeSnapshotTimeout = null;
        }
        try {
            localStorage.removeItem(this.RAM_SNAPSHOT_KEY);
        } catch (e) {}
    }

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
                    if (snapshot.editor.type === 'formula') {
                        this.openFormulaEditor();
                        if (this.dom.formulaInput) {
                            this.dom.formulaInput.value = snapshot.editor.text ?? '';
                            const s = snapshot.editor.selectionStart || 0;
                            const end = snapshot.editor.selectionEnd || 0;
                            const st = snapshot.editor.scrollTop || 0;
                            setTimeout(() => {
                                if (snapshot.pdf && snapshot.pdf.lastInteracted === 'pdf' && this.pdfViewer && this.pdfViewer.isSplit()) {
                                    this.pdfViewer.focusViewer();
                                } else {
                                    this.dom.formulaInput.focus();
                                }
                                this.dom.formulaInput.setSelectionRange(s, end);
                                this.dom.formulaInput.scrollTop = st;
                            }, 120);
                        }
                    } else {
                        if (snapshot.editor.textAlign) {
                            editEl.textAlign = snapshot.editor.textAlign;
                        }
                        if (snapshot.editor.splitMode) {
                            this.setEditorSplitMode(snapshot.editor.splitMode, true);
                        }
                        if (typeof snapshot.editor.coverTopbar === 'boolean') {
                            this.setEditorCoverTopbar(snapshot.editor.coverTopbar, false);
                        }
                        this.openMarkdownEditor();
                        if (this.dom.mdInput) {
                            this.dom.mdInput.value = snapshot.editor.text ?? '';
                            this.setTextAlignmentInEditor(snapshot.editor.textAlign || 'left', true);
                            this.updateMarkdownHighlight();
                            this.syncLiveTextPreview(true);
                            const s = snapshot.editor.selectionStart || 0;
                            const end = snapshot.editor.selectionEnd || 0;
                            const st = snapshot.editor.scrollTop || 0;
                            setTimeout(() => {
                                if (snapshot.pdf && snapshot.pdf.lastInteracted === 'pdf' && this.pdfViewer && this.pdfViewer.isSplit()) {
                                    this.pdfViewer.focusViewer();
                                } else {
                                    this.dom.mdInput.focus();
                                }
                                this.dom.mdInput.setSelectionRange(s, end);
                                this.dom.mdInput.scrollTop = st;
                                this.syncMarkdownBackdropScroll();
                            }, 120);
                        }
                    }
                }
            }

            if (snapshot.settingsOpen && this.dom.settingsModal) {
                if (snapshot.settingsSection) {
                    const catBtn = Array.from(this.dom.settingsCategoryBtns || []).find(
                        b => b.getAttribute('data-target') === snapshot.settingsSection
                    );
                    this.openSettingsSection(snapshot.settingsSection, catBtn ? catBtn.getAttribute('data-title') : 'Settings');
                } else {
                    this.showSettingsHome();
                }
                this.dom.settingsModal.classList.remove('hidden');
            }
        } catch (err) {
            console.warn('Error restoring RAM snapshot:', err);
        } finally {
            this.savedProject = null;
            this._isRestoringSnapshot = false;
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

        this.loadProjectAndStart(animate);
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

    detectDeviceType() {
        const ua = navigator.userAgent || '';
        const isIPad = /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const isTabletUA = isIPad || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || /Tablet/i.test(ua);
        const isPhoneUA = /iPhone|iPod|Android.*Mobile|Windows Phone|Mobi/i.test(ua);
        if (isTabletUA) return 'tablet';
        if (isPhoneUA) return 'smartphone';
        return 'computer';
    }

    getDefaultLongPressIndicatorMode(deviceType = this.state.deviceType) {
        return (deviceType === 'smartphone' || deviceType === 'tablet') ? 'none' : 'fade';
    }

    setDeviceType(type, persist = true) {
        const valid = (type === 'smartphone' || type === 'tablet' || type === 'computer')
            ? type
            : 'computer';
        this.state.deviceType = valid;
        if (persist) {
            try {
                localStorage.setItem('flux-device-type', valid);
            } catch (_) {}
        }
        if (localStorage.getItem('flux-long-press-indicator') === null) {
            this.setLongPressIndicatorMode(this.getDefaultLongPressIndicatorMode(valid), false);
        }
        return valid;
    }

    loadSettings() {
        if (window.fluxTheme) {
            window.fluxTheme.init();
            this.state.themeMode = window.fluxTheme.getMode();
            window.fluxTheme.onChange(({ mode, isLight, reason, isInitial }) => {
                this.state.themeMode = mode;
                this.syncThemeModeButtons(mode);
                if (reason === 'mode' || reason === 'system') {
                    this.renderUIStyleSelector();
                } else {
                    this.syncUIStyleButtons();
                }
                if (reason === 'style' && isInitial) {
                    if (this.whiteboard && this.whiteboard.refreshThemeColors) {
                        this.whiteboard.refreshThemeColors();
                        this.whiteboard.render();
                    }
                } else if (reason === 'system' || reason === 'style') {
                    this.applyTheme(isLight);
                }
            });
            if (window.fluxUILoader) {
                window.fluxUILoader.applyPresetOverrides(window.fluxTheme.activeStyleId, { refreshViews: false });
            }
            this.setThemeMode(this.state.themeMode, false, true);
            this.renderUIStyleSelector();
        } else {
            const themeSaved = localStorage.getItem('flux-theme') || 'dark';
            this.setThemeMode(themeSaved, false, true);
        }

        if (window.fluxI18n) {
            this.state.languageMode = window.fluxI18n.getMode();
            this.ui.syncLanguageModeButtons(this.state.languageMode);
            if (!this._i18nUnsubscribe) {
                this._i18nUnsubscribe = window.fluxI18n.onChange(({ mode }) => {
                    this.state.languageMode = mode;
                    this.ui.syncLanguageModeButtons(mode);
                    this.refreshLocalizedUI();
                });
            }
        }

        const savedTopBarLayout = localStorage.getItem('flux-top-bar-layout') || 'default';
        this.setTopBarLayout(savedTopBarLayout, false);

        const savedTopMargin = localStorage.getItem('flux-top-margin-enabled') ?? localStorage.getItem('flux-portrait-margin-enabled');
        const isMarginEnabled = savedTopMargin === 'true';
        if (this.dom.topMarginToggle) {
            this.dom.topMarginToggle.checked = isMarginEnabled;
        }

        const savedMarginVal = localStorage.getItem('flux-top-margin-value') ?? localStorage.getItem('flux-portrait-margin-value');
        const marginVal = savedMarginVal !== null ? parseInt(savedMarginVal, 10) : 0;
        this.setTopMarginValue(marginVal);

        const savedMarginMode = localStorage.getItem('flux-top-margin-mode') || 'portrait';
        this.setTopMarginMode(savedMarginMode);

        this.setTopMarginEnabled(isMarginEnabled);
        
        const savedGeminiBtn = localStorage.getItem('flux-gemini-button');
        this.setGeminiButtonEnabled(savedGeminiBtn !== 'false');

        const parseGridGap = (key, fallback) => {
            const raw = localStorage.getItem(key);
            if (raw === null) return fallback;
            const parsed = parseInt(raw, 10);
            return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 15), 150) : fallback;
        };
        this.state.gridSpacings = {
            dots: parseGridGap('flux-grid-gap-dots', 40),
            squares: parseGridGap('flux-grid-gap-squares', 40),
            lines: parseGridGap('flux-grid-gap-lines', 36)
        };
        if (this.whiteboard) {
            this.whiteboard.setGridSpacing('dots', this.state.gridSpacings.dots);
            this.whiteboard.setGridSpacing('squares', this.state.gridSpacings.squares);
            this.whiteboard.setGridSpacing('lines', this.state.gridSpacings.lines);
        }

        const parseGridOpacity = (key, fallback) => {
            const raw = localStorage.getItem(key);
            if (raw === null) return fallback;
            const parsed = parseInt(raw, 10);
            return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 5), 100) : fallback;
        };
        this.state.gridOpacities = {
            dots: parseGridOpacity('flux-grid-opacity-dots', 10),
            squares: parseGridOpacity('flux-grid-opacity-squares', 10),
            lines: parseGridOpacity('flux-grid-opacity-lines', 10)
        };
        if (this.whiteboard) {
            this.whiteboard.setGridOpacity('dots', this.state.gridOpacities.dots);
            this.whiteboard.setGridOpacity('squares', this.state.gridOpacities.squares);
            this.whiteboard.setGridOpacity('lines', this.state.gridOpacities.lines);
        }

        const savedGridStyle = localStorage.getItem('flux-grid-style') || 'dots';
        this.setGridStyle(savedGridStyle);

        const g = localStorage.getItem('flux-grid');
        this.setGridEnabled(g !== 'false');

        const savedUnit = localStorage.getItem('flux-measurement-unit') || 'px';
        this.setMeasurementUnit(savedUnit);

        const savedDeviceType = localStorage.getItem('flux-device-type');
        this.state.deviceType = (savedDeviceType === 'smartphone' || savedDeviceType === 'tablet' || savedDeviceType === 'computer')
            ? savedDeviceType
            : this.detectDeviceType();

        const savedLongPressDelay = parseInt(localStorage.getItem('flux-long-press-delay'), 10);
        this.setLongPressDelay(Number.isFinite(savedLongPressDelay) ? savedLongPressDelay : 450);

        const savedLongPressIndicator = localStorage.getItem('flux-long-press-indicator') || this.getDefaultLongPressIndicatorMode(this.state.deviceType);
        this.setLongPressIndicatorMode(savedLongPressIndicator, false);

        const savedLongPressSelect = localStorage.getItem('flux-long-press-select') === 'true';
        this.setLongPressSelectEnabled(savedLongPressSelect, false);

        const savedHoldStraightenDelay = parseInt(localStorage.getItem('flux-hold-straighten-delay'), 10);
        this.setHoldStraightenDelay(Number.isFinite(savedHoldStraightenDelay) ? savedHoldStraightenDelay : 500);

        const savedHoldStraighten = localStorage.getItem('flux-hold-straighten') === 'true';
        this.setHoldStraightenEnabled(savedHoldStraighten, false);

        const savedRememberColors = localStorage.getItem('flux-remember-element-colors') === 'true';
        this.setRememberElementColors(savedRememberColors, false);
        try {
            const rawLastColors = localStorage.getItem('flux-last-element-colors');
            if (rawLastColors) {
                const parsed = JSON.parse(rawLastColors);
                if (parsed && typeof parsed === 'object') {
                    Object.keys(this.state.lastElementColors).forEach(key => {
                        const entry = parsed[key];
                        if (entry && typeof entry === 'object' && typeof entry.color === 'string') {
                            this.state.lastElementColors[key] = {
                                color: entry.color,
                                isAuto: !!entry.isAuto
                            };
                        }
                    });
                }
            }
        } catch (_) {}

        const savedPdfNavMode = localStorage.getItem('flux-pdf-nav-mode') || this.getDefaultPdfNavMode();
        this.setPdfNavMode(savedPdfNavMode, false);

        const savedPdfEdgeWidth = parseInt(localStorage.getItem('flux-pdf-edge-width'), 10);
        this.setPdfEdgeZoneWidth(Number.isFinite(savedPdfEdgeWidth) ? savedPdfEdgeWidth : 64, false);

        const savedPdfNavDelay = parseInt(localStorage.getItem('flux-pdf-nav-delay'), 10);
        this.setPdfNavDelay(Number.isFinite(savedPdfNavDelay) ? savedPdfNavDelay : 3);

        const savedPdfToolbarPos = localStorage.getItem('flux-pdf-toolbar-pos') || 'bottom';
        this.setPdfToolbarPosition(savedPdfToolbarPos);

        const savedMarkdownEditor = localStorage.getItem('flux-markdown-editor');
        this.setMarkdownEditorEnabled(savedMarkdownEditor === 'true');

        const savedSyntaxHighlight = localStorage.getItem('flux-syntax-highlight');
        this.setSyntaxHighlightEnabled(savedSyntaxHighlight !== 'false');

        const savedEditorCoverTopbar = localStorage.getItem('flux-editor-cover-topbar') === 'true';
        this.setEditorCoverTopbar(savedEditorCoverTopbar, false);

        const savedBlockGrid = localStorage.getItem('flux-block-grid');
        if (savedBlockGrid !== null) {
            const isEnabled = savedBlockGrid === 'true';
            if (this.dom.blockGridToggle) this.dom.blockGridToggle.checked = isEnabled;
            if (this.whiteboard) this.whiteboard.setBlockBordersEnabled(isEnabled);
        } else {
            if (this.dom.blockGridToggle) this.dom.blockGridToggle.checked = false;
            if (this.whiteboard) this.whiteboard.setBlockBordersEnabled(false);
        }

        const savedLod = localStorage.getItem('flux-lod-threshold');
        if (savedLod && this.whiteboard) {
            const val = parseFloat(savedLod);
            this.whiteboard.config.lodThreshold = val;
            this.dom.lodSlider.value = val;
            this.dom.lodValueDisplay.textContent = val.toFixed(2);
        }

        const savedPenColor = localStorage.getItem('flux-pen-color');
        const savedPenIsAuto = localStorage.getItem('flux-pen-is-auto');
        if (savedPenColor !== null) {
            this.state.penColor = savedPenColor;
            this.state.penIsAuto = savedPenIsAuto === 'true';
        }
        const savedPenWidth = localStorage.getItem('flux-pen-width');
        if (savedPenWidth !== null) {
            this.state.penWidth = parseInt(savedPenWidth, 10) || 3;
        }
        const savedPenStyle = localStorage.getItem('flux-pen-style');
        if (savedPenStyle !== null) {
            this.state.penDashStyle = savedPenStyle;
        }
        const savedPenOpacity = parseFloat(localStorage.getItem('flux-pen-opacity'));
        if (Number.isFinite(savedPenOpacity)) {
            this.state.penOpacity = Math.min(1, Math.max(0.05, savedPenOpacity));
        }
        const savedHighlighterColor = localStorage.getItem('flux-highlighter-color');
        const savedHighlighterIsAuto = localStorage.getItem('flux-highlighter-is-auto');
        if (savedHighlighterColor !== null) {
            this.state.highlighterColor = savedHighlighterColor;
            this.state.highlighterIsAuto = savedHighlighterIsAuto === 'true';
        }
        const savedHighlighterOpacity = parseFloat(localStorage.getItem('flux-highlighter-opacity'));
        if (Number.isFinite(savedHighlighterOpacity)) {
            this.state.highlighterOpacity = Math.min(1, Math.max(0.05, savedHighlighterOpacity));
        }
        const savedHighlighterMode = localStorage.getItem('flux-highlighter-mode');
        this.setHighlighterMode((savedHighlighterMode === 'line' || savedHighlighterMode === 'text') ? savedHighlighterMode : 'rect', true);
        const savedHighlighterHeight = parseInt(localStorage.getItem('flux-highlighter-height'), 10);
        if (Number.isFinite(savedHighlighterHeight)) {
            this.state.highlighterHeight = Math.min(120, Math.max(4, savedHighlighterHeight));
        }
        const savedPenType = localStorage.getItem('flux-pen-type');
        this.setPenType(savedPenType === 'highlighter' ? 'highlighter' : 'pen', true);

        const savedPalmMode = localStorage.getItem('flux-palm-rejection-mode') || 'auto';
        const savedStylusDetected = localStorage.getItem('flux-stylus-detected') === 'true';
        if (this.whiteboard) {
            this.whiteboard.config.stylusDetected = savedStylusDetected;
        }
        this.setPalmRejectionMode(savedPalmMode);

        const validPos = (p) => (p === 'top' || p === 'left' || p === 'right') ? p : 'bottom';
        const savedDrawingPos = validPos(localStorage.getItem('flux-pen-toolbar-pos'));
        this.state.penToolbarPosition = savedDrawingPos;
        this.state.toolbarPositions.drawing = savedDrawingPos;
        ['text', 'line', 'shape', 'pen', 'highlight', 'image', 'pdf', 'mixed'].forEach(k => {
            this.state.toolbarPositions[k] = validPos(localStorage.getItem(`flux-toolbar-pos-${k}`));
        });
        this.syncPenPositionModalUI(this.getActiveEditBarContextKey());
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
            const isFormulaOpen = this.dom.formulaOverlay && !this.dom.formulaOverlay.classList.contains('hidden');
            const isEditorOpen = isMdOpen || isFormulaOpen;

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
        }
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
        [this.dom.editorOverlay, this.dom.formulaOverlay].forEach(el => {
            if (el) {
                el.addEventListener('pointerdown', () => this.focusEditorOverlay(el), { capture: true });
                el.addEventListener('focusin', () => this.focusEditorOverlay(el));
            }
        });
        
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
            if(t === 'line') this.createLineAction();
            else if(t === 'shape') this.dom.shapesModal.classList.remove('hidden');
            else if(t === 'text') this.createTextAction();
            else if(t === 'formula') this.createFormulaAction();
            else if(t === 'image') this.createImageAction();
            else if(t === 'attachment') this.createAttachmentAction();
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
            this.showSettingsHome();
            this.dom.settingsModal.classList.remove('hidden');
        });
        if (this.dom.btnSettingsBack) {
            this.dom.btnSettingsBack.addEventListener('click', () => this.goBackSettings());
        }
        if (this.dom.btnOpenUiStyle) {
            this.dom.btnOpenUiStyle.addEventListener('click', () => {
                this.openSettingsSection('ui-style', 'UI Style', true);
            });
        }
        if (this.dom.settingsCategoryBtns) {
            this.dom.settingsCategoryBtns.forEach(btn => {
                if (btn === this.dom.btnOpenUiStyle) return;
                btn.addEventListener('click', () => {
                    const target = btn.getAttribute('data-target');
                    const title = btn.getAttribute('data-title');
                    this.openSettingsSection(target, title, false);
                });
            });
        }
        this.dom.btnColorPicker.addEventListener('click', () => { 
            this.state.pickingMode = 'stroke'; 
            const sel = this.whiteboard ? this.whiteboard.interaction.selectedElements : [];
            const allPdf = sel.length > 0 && sel.every(el => el.type === 'pdf');
            document.getElementById('color-modal-title').textContent = t(allPdf ? 'edit.borderColor' : 'modal.color.title'); 
            this.syncColorModalSelection('stroke');
            this.dom.colorModal.classList.remove('hidden'); 
        });
        this.dom.btnFillPicker.addEventListener('click', () => { 
            this.state.pickingMode = 'fill'; 
            document.getElementById('color-modal-title').textContent = t('edit.fillColor'); 
            this.syncColorModalSelection('fill');
            this.dom.colorModal.classList.remove('hidden'); 
        });
        this.dom.btnStrokePicker.addEventListener('click', () => {
            const sel = this.whiteboard ? this.whiteboard.interaction.selectedElements : [];
            const isSelHlHeight = sel.length > 0 && sel.every(el => el.type === 'highlight' && el.highlightMode === 'line');
            const isToolHlHeight = sel.length === 0 && this.state.activeTool === 'pen' && this.state.penType === 'highlighter';
            const isHlHeight = isSelHlHeight || isToolHlHeight;
            const strokeTitle = this.dom.strokeModal ? this.dom.strokeModal.querySelector('h2') : null;
            if (strokeTitle) strokeTitle.textContent = t(isHlHeight ? 'common.height' : 'common.thickness');
            if (isSelHlHeight) {
                const currentVal = Math.min(120, Math.max(4, Math.round(sel[0].height || 24)));
                this.syncStrokeUI(currentVal, 4, 120);
            } else if (isToolHlHeight) {
                this.syncStrokeUI(this.state.highlighterHeight || 24, 4, 120);
            } else {
                const currentVal = parseInt(this.dom.strokeNumber.value, 10) || this.state.penWidth || 3;
                this.syncStrokeUI(currentVal, 1, 50);
            }
            this.dom.strokeModal.classList.remove('hidden');
        });
        
        [this.dom.btnCloseSettings, this.dom.btnCloseColor, this.dom.btnCloseStroke, this.dom.btnCloseShapes, this.dom.btnCloseImage, this.dom.btnClosePenPos, this.dom.btnClosePenType].forEach(b => {
            if (b) b.addEventListener('click', () => {
                const modal = b.closest('.modal-overlay');
                if (modal === this.dom.colorModal) {
                    this.closeColorModal();
                    return;
                }
                modal.classList.add('hidden');
                if (modal === this.dom.settingsModal) {
                    setTimeout(() => this.showSettingsHome(), 250);
                }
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

        this.dom.lodSlider.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            this.dom.lodValueDisplay.textContent = val.toFixed(2);
            if (this.whiteboard) {
                this.whiteboard.config.lodThreshold = val;
                if (this.whiteboard.invalidateStaticLayer) this.whiteboard.invalidateStaticLayer();
                this.whiteboard.render(); // Aggiorna subito la vista
            }
            localStorage.setItem('flux-lod-threshold', val);
        });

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
                                el._liveTextAlign = align;
                                this.setTextAlignmentInEditor(align, true);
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
        this.dom.btnCloseEditor.addEventListener('click', () => this.saveAndCloseMarkdownEditor());
        if (this.dom.mdInput) {
            this.dom.mdInput.addEventListener('pointerdown', () => {
                this.closeEditorHeadingsPopover();
            });
            this.dom.mdInput.addEventListener('input', () => {
                this.updateMarkdownHighlight();
                this.updateMarkdownToolbarState();
                if (this.isEditorHeadingsOpen()) {
                    this.renderEditorHeadingsList();
                }
                this.scheduleLiveTextPreview();
                this.scheduleRuntimeSnapshot(1000);
            });
            this.dom.mdInput.addEventListener('scroll', () => this.syncMarkdownBackdropScroll());
            ['keyup', 'mouseup', 'touchend', 'focus', 'select'].forEach(evt => {
                this.dom.mdInput.addEventListener(evt, () => {
                    this.syncMarkdownBackdropScroll();
                    this.updateMarkdownToolbarState();
                });
            });
            document.addEventListener('selectionchange', () => {
                if (document.activeElement === this.dom.mdInput) {
                    this.updateMarkdownToolbarState();
                }
            });
            this.dom.mdInput.addEventListener('focus', () => {
                this.scheduleEditorKeyboardSync();
            });
            this.dom.mdInput.addEventListener('blur', () => {
                this.scheduleEditorKeyboardSync();
            });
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
        if (this.dom.formulaInput) {
            this.dom.formulaInput.addEventListener('input', () => this.scheduleRuntimeSnapshot(1000));
            this.dom.formulaInput.addEventListener('focus', () => {
                this.scheduleEditorKeyboardSync();
            });
            this.dom.formulaInput.addEventListener('blur', () => {
                this.scheduleEditorKeyboardSync();
            });
        }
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
                this.syncMarkdownBackdropScroll();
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

        this.dom.btnCloseFormula.addEventListener('click', () => this.saveAndCloseFormulaEditor());
        this.dom.latexBtns.forEach(btn => {
            btn.addEventListener('mousedown', (e) => e.preventDefault());
            btn.addEventListener('click', (e) => { e.preventDefault(); this.handleLatexButton(btn.getAttribute('data-latex')); });
        });
        
        this.enableTabSupport(this.dom.mdInput);
        this.enableTabSupport(this.dom.formulaInput)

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
                
                if(this.whiteboard) {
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

        // --- PREFERENCES ---
        if (this.dom.themeModeBtns) {
            this.dom.themeModeBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    this.setThemeMode(btn.getAttribute('data-theme-mode'));
                });
            });
        }

        if (this.dom.langModeBtns) {
            this.dom.langModeBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    if (window.fluxI18n) {
                        window.fluxI18n.setLanguage(btn.getAttribute('data-lang-mode'));
                    }
                });
            });
        }

        if (this.dom.topBarLayoutBtns) {
            this.dom.topBarLayoutBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    this.setTopBarLayout(btn.getAttribute('data-top-bar-layout'));
                });
            });
        }

        if (this.dom.topMarginToggle) {
            this.dom.topMarginToggle.addEventListener('change', e => {
                this.setTopMarginEnabled(e.target.checked);
            });
        }

        if (this.dom.topMarginModeBtns) {
            this.dom.topMarginModeBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const mode = btn.getAttribute('data-mode');
                    this.setTopMarginMode(mode);
                });
            });
        }

        if (this.dom.topMarginSlider) {
            this.dom.topMarginSlider.addEventListener('input', e => {
                this.setTopMarginValue(e.target.value);
            });
        }

        if (this.dom.topMarginNumber) {
            this.dom.topMarginNumber.addEventListener('change', e => {
                this.setTopMarginValue(e.target.value);
            });
        }

        if (this.dom.btnTopMarginMinus) {
            this.dom.btnTopMarginMinus.addEventListener('click', () => {
                const current = parseInt(this.dom.topMarginNumber.value, 10) || 0;
                this.setTopMarginValue(current - 5);
            });
        }

        if (this.dom.btnTopMarginPlus) {
            this.dom.btnTopMarginPlus.addEventListener('click', () => {
                const current = parseInt(this.dom.topMarginNumber.value, 10) || 0;
                this.setTopMarginValue(current + 5);
            });
        }

        if (this.dom.geminiBtnToggle) {
            this.dom.geminiBtnToggle.addEventListener('change', e => {
                this.setGeminiButtonEnabled(e.target.checked);
            });
        }

        if (this.dom.gridToggle) {
            this.dom.gridToggle.addEventListener('change', e => {
                this.setGridEnabled(e.target.checked);
            });
        }

        if (this.dom.gridStyleBtns) {
            this.dom.gridStyleBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    this.setGridStyle(btn.getAttribute('data-grid-style'));
                });
            });
        }

        if (this.dom.gridSpacingSlider) {
            this.dom.gridSpacingSlider.addEventListener('input', e => {
                this.setGridSpacing(e.target.value);
            });
        }

        if (this.dom.gridSpacingNumber) {
            this.dom.gridSpacingNumber.addEventListener('change', e => {
                this.setGridSpacing(e.target.value);
            });
        }

        if (this.dom.btnGridSpacingMinus) {
            this.dom.btnGridSpacingMinus.addEventListener('click', () => {
                const current = parseInt(this.dom.gridSpacingNumber.value, 10) || 40;
                this.setGridSpacing(current - 5);
            });
        }

        if (this.dom.btnGridSpacingPlus) {
            this.dom.btnGridSpacingPlus.addEventListener('click', () => {
                const current = parseInt(this.dom.gridSpacingNumber.value, 10) || 40;
                this.setGridSpacing(current + 5);
            });
        }

        if (this.dom.gridOpacitySlider) {
            this.dom.gridOpacitySlider.addEventListener('input', e => {
                this.setGridOpacity(e.target.value);
            });
        }

        if (this.dom.gridOpacityNumber) {
            this.dom.gridOpacityNumber.addEventListener('change', e => {
                this.setGridOpacity(e.target.value);
            });
        }

        if (this.dom.btnGridOpacityMinus) {
            this.dom.btnGridOpacityMinus.addEventListener('click', () => {
                const current = parseInt(this.dom.gridOpacityNumber.value, 10) || 10;
                this.setGridOpacity(current - 5);
            });
        }

        if (this.dom.btnGridOpacityPlus) {
            this.dom.btnGridOpacityPlus.addEventListener('click', () => {
                const current = parseInt(this.dom.gridOpacityNumber.value, 10) || 10;
                this.setGridOpacity(current + 5);
            });
        }

        if (this.dom.unitModeBtns) {
            this.dom.unitModeBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    this.setMeasurementUnit(btn.getAttribute('data-unit'));
                });
            });
        }

        if (this.dom.longPressSelectToggle) {
            this.dom.longPressSelectToggle.addEventListener('change', e => {
                this.setLongPressSelectEnabled(e.target.checked);
            });
        }

        if (this.dom.longPressDelaySlider) {
            this.dom.longPressDelaySlider.addEventListener('input', e => {
                this.setLongPressDelay(e.target.value);
            });
        }

        if (this.dom.longPressDelayNumber) {
            this.dom.longPressDelayNumber.addEventListener('change', e => {
                this.setLongPressDelay(e.target.value);
            });
        }

        if (this.dom.btnLongPressDelayMinus) {
            this.dom.btnLongPressDelayMinus.addEventListener('click', () => {
                const current = parseInt(this.dom.longPressDelayNumber.value, 10) || 450;
                this.setLongPressDelay(current - 50);
            });
        }

        if (this.dom.btnLongPressDelayPlus) {
            this.dom.btnLongPressDelayPlus.addEventListener('click', () => {
                const current = parseInt(this.dom.longPressDelayNumber.value, 10) || 450;
                this.setLongPressDelay(current + 50);
            });
        }

        if (this.dom.longPressIndicatorBtns) {
            this.dom.longPressIndicatorBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    this.setLongPressIndicatorMode(btn.getAttribute('data-lp-indicator'));
                });
            });
        }

        if (this.dom.holdStraightenToggle) {
            this.dom.holdStraightenToggle.addEventListener('change', e => {
                this.setHoldStraightenEnabled(e.target.checked);
            });
        }

        if (this.dom.holdStraightenDelaySlider) {
            this.dom.holdStraightenDelaySlider.addEventListener('input', e => {
                this.setHoldStraightenDelay(e.target.value);
            });
        }

        if (this.dom.holdStraightenDelayNumber) {
            this.dom.holdStraightenDelayNumber.addEventListener('change', e => {
                this.setHoldStraightenDelay(e.target.value);
            });
        }

        if (this.dom.btnHoldStraightenDelayMinus) {
            this.dom.btnHoldStraightenDelayMinus.addEventListener('click', () => {
                const current = parseInt(this.dom.holdStraightenDelayNumber.value, 10) || 500;
                this.setHoldStraightenDelay(current - 50);
            });
        }

        if (this.dom.btnHoldStraightenDelayPlus) {
            this.dom.btnHoldStraightenDelayPlus.addEventListener('click', () => {
                const current = parseInt(this.dom.holdStraightenDelayNumber.value, 10) || 500;
                this.setHoldStraightenDelay(current + 50);
            });
        }

        if (this.dom.rememberColorsToggle) {
            this.dom.rememberColorsToggle.addEventListener('change', e => {
                this.setRememberElementColors(e.target.checked);
            });
        }

        if (this.dom.pdfNavModeBtns) {
            this.dom.pdfNavModeBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    this.setPdfNavMode(btn.getAttribute('data-pdf-nav-mode'));
                });
            });
        }

        if (this.dom.pdfEdgeWidthSlider) {
            this.dom.pdfEdgeWidthSlider.addEventListener('input', e => {
                this.setPdfEdgeZoneWidth(e.target.value);
            });
        }

        if (this.dom.pdfEdgeWidthNumber) {
            this.dom.pdfEdgeWidthNumber.addEventListener('change', e => {
                this.setPdfEdgeZoneWidth(e.target.value);
            });
        }

        if (this.dom.btnPdfEdgeWidthMinus) {
            this.dom.btnPdfEdgeWidthMinus.addEventListener('click', () => {
                const current = parseInt(this.dom.pdfEdgeWidthNumber.value, 10);
                this.setPdfEdgeZoneWidth((Number.isFinite(current) ? current : 64) - 4);
            });
        }

        if (this.dom.btnPdfEdgeWidthPlus) {
            this.dom.btnPdfEdgeWidthPlus.addEventListener('click', () => {
                const current = parseInt(this.dom.pdfEdgeWidthNumber.value, 10);
                this.setPdfEdgeZoneWidth((Number.isFinite(current) ? current : 64) + 4);
            });
        }

        if (this.dom.pdfNavDelaySlider) {
            this.dom.pdfNavDelaySlider.addEventListener('input', e => {
                this.setPdfNavDelay(e.target.value);
            });
        }

        if (this.dom.pdfNavDelayNumber) {
            this.dom.pdfNavDelayNumber.addEventListener('change', e => {
                this.setPdfNavDelay(e.target.value);
            });
        }

        if (this.dom.btnPdfNavDelayMinus) {
            this.dom.btnPdfNavDelayMinus.addEventListener('click', () => {
                const current = parseInt(this.dom.pdfNavDelayNumber.value, 10);
                this.setPdfNavDelay((Number.isFinite(current) ? current : 3) - 1);
            });
        }

        if (this.dom.btnPdfNavDelayPlus) {
            this.dom.btnPdfNavDelayPlus.addEventListener('click', () => {
                const current = parseInt(this.dom.pdfNavDelayNumber.value, 10);
                this.setPdfNavDelay((Number.isFinite(current) ? current : 3) + 1);
            });
        }

        if (this.dom.pdfToolbarPosBtns) {
            this.dom.pdfToolbarPosBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    this.setPdfToolbarPosition(btn.getAttribute('data-pdf-toolbar-pos'));
                });
            });
        }

        if (this.dom.markdownEditorToggle) {
            this.dom.markdownEditorToggle.addEventListener('change', e => {
                this.setMarkdownEditorEnabled(e.target.checked);
            });
        }

        if (this.dom.syntaxHighlightToggle) {
            this.dom.syntaxHighlightToggle.addEventListener('change', e => {
                this.setSyntaxHighlightEnabled(e.target.checked);
            });
        }

        if (this.dom.blockGridToggle) {
            this.dom.blockGridToggle.addEventListener('change', e => {
                localStorage.setItem('flux-block-grid', e.target.checked);
                if (this.whiteboard) this.whiteboard.setBlockBordersEnabled(e.target.checked);
            });
        }
        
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

        if (this.dom.btnSoftUpdate) {
            this.dom.btnSoftUpdate.addEventListener('click', () => this.checkForUpdatesAndKeepData());
        }
        this.dom.btnHardReset.addEventListener('click', () => this.hardResetApp());

        // --- ATTRIBUTE HANDLERS ---
        this.dom.colorDots.forEach(dot => dot.addEventListener('click', () => {
            const color = dot.getAttribute('data-color');
            this.applySelectedColor(color);
        }));

        this.bindColorSpectrumEvents();

        const handleWidth = v => { 
            const sel = this.whiteboard ? this.whiteboard.interaction.selectedElements : [];
            const isSelHlHeight = sel.length > 0 && sel.every(el => el.type === 'highlight' && el.highlightMode === 'line');
            const isToolHlHeight = sel.length === 0 && this.state.activeTool === 'pen' && this.state.penType === 'highlighter';
            const isHlHeight = isSelHlHeight || isToolHlHeight;
            const minV = isHlHeight ? 4 : 1;
            const maxV = isHlHeight ? 120 : 50;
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
        this.dom.btnStrokeMinus.addEventListener('click', () => handleWidth(parseInt(this.dom.strokeNumber.value)-1));
        this.dom.btnStrokePlus.addEventListener('click', () => handleWidth(parseInt(this.dom.strokeNumber.value)+1));

        this.dom.shapeOptBtns.forEach(btn => btn.addEventListener('click', () => {
            const type = btn.getAttribute('data-shape');
            const strokeC = this.getElementColorPreset('shape');
            const fillC = this.getElementColorPreset('shapeFill');
            this.whiteboard.addShape(type, strokeC.color, strokeC.isAuto, fillC.color, fillC.isAuto);
            this.dom.shapesModal.classList.add('hidden'); this.selectTool('select');
        }));

        this.dom.btnTextSizeUp.addEventListener('click', () => this.updateSelectedProperty(el => { el.fontSize += 2; if(el.type === 'text' && this.whiteboard) this.whiteboard.releaseRenderedImage(el); }));
        this.dom.btnTextSizeDown.addEventListener('click', () => this.updateSelectedProperty(el => { el.fontSize = Math.max(8, el.fontSize - 2); if(el.type === 'text' && this.whiteboard) this.whiteboard.releaseRenderedImage(el); }));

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

        if (this.dom.palmModeBtns) {
            this.dom.palmModeBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const mode = btn.getAttribute('data-palm-mode');
                    this.setPalmRejectionMode(mode);
                });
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
    }

    setPalmRejectionMode(mode) {
        const valid = (mode === 'stylus' || mode === 'off') ? mode : 'auto';
        this.state.palmRejectionMode = valid;
        localStorage.setItem('flux-palm-rejection-mode', valid);
        if (valid === 'off') {
            localStorage.setItem('flux-stylus-detected', 'false');
        }
        if (this.whiteboard) {
            this.whiteboard.setPalmRejectionMode(valid);
        }
        this.ui.setPalmRejectionUI(valid);
        this.updateEditBar();
    }

    setPenType(type, skipRefresh = false) {
        const valid = type === 'highlighter' ? 'highlighter' : 'pen';
        this.state.penType = valid;
        if (!skipRefresh) {
            localStorage.setItem('flux-pen-type', valid);
            if (this.state.penEraserActive) {
                this.state.penEraserActive = false;
            }
        }
        this.ui.setPenTypeUI(valid);
        if (!skipRefresh) {
            this.updateEditBar();
            this.scheduleRuntimeSnapshot(1000);
        }
    }

    setHighlighterMode(mode, skipRefresh = false) {
        const valid = (mode === 'line' || mode === 'text') ? mode : 'rect';
        this.state.highlighterMode = valid;
        if (!skipRefresh) {
            localStorage.setItem('flux-highlighter-mode', valid);
        }
        this.ui.setHighlighterModeUI(valid);
        if (!skipRefresh) {
            this.updateEditBar();
            this.scheduleRuntimeSnapshot(1000);
        }
    }

    togglePenEraser(forceState) {
        const next = (typeof forceState === 'boolean') ? forceState : !this.state.penEraserActive;
        this.state.penEraserActive = next;
        this.updateEditBar();
        if (this.whiteboard) this.whiteboard.render();
    }

    getActiveEditBarContextKey() {
        if (this.whiteboard && this.whiteboard.interaction.selectedElements.length > 0) {
            const sel = this.whiteboard.interaction.selectedElements;
            const firstType = sel[0].type;
            if (firstType && sel.every(el => el.type === firstType)) {
                return firstType;
            }
            return 'mixed';
        }
        return 'drawing';
    }

    getToolbarPositionForContext(ctxKey) {
        const key = ctxKey || 'drawing';
        const pos = this.state.toolbarPositions ? this.state.toolbarPositions[key] : null;
        return (pos === 'top' || pos === 'left' || pos === 'right') ? pos : 'bottom';
    }

    syncPenPositionModalUI(ctxKey) {
        this.ui.syncPenPositionModalUI(this.getToolbarPositionForContext(ctxKey));
    }

    setToolbarPositionForContext(ctxKey, pos) {
        const key = ctxKey || 'drawing';
        const valid = (pos === 'top' || pos === 'left' || pos === 'right') ? pos : 'bottom';
        if (!this.state.toolbarPositions) this.state.toolbarPositions = {};
        this.state.toolbarPositions[key] = valid;

        if (key === 'drawing') {
            this.state.penToolbarPosition = valid;
            localStorage.setItem('flux-pen-toolbar-pos', valid);
        } else {
            localStorage.setItem(`flux-toolbar-pos-${key}`, valid);
        }

        this.syncPenPositionModalUI(key);
        this.updateEditBar();
    }

    setPenToolbarPosition(pos) {
        this.setToolbarPositionForContext('drawing', pos);
    }

    setAllToolbarPositions(pos) {
        const valid = (pos === 'top' || pos === 'left' || pos === 'right') ? pos : 'bottom';
        const keys = ['drawing', 'text', 'line', 'shape', 'pen', 'highlight', 'image', 'pdf', 'mixed'];
        if (!this.state.toolbarPositions) this.state.toolbarPositions = {};

        keys.forEach(key => {
            this.state.toolbarPositions[key] = valid;
            if (key === 'drawing') {
                this.state.penToolbarPosition = valid;
                localStorage.setItem('flux-pen-toolbar-pos', valid);
            } else {
                localStorage.setItem(`flux-toolbar-pos-${key}`, valid);
            }
        });

        this.syncPenPositionModalUI(this.getActiveEditBarContextKey());
        this.updateEditBar();
    }

    // --- FILE I/O ---

    handleFileUpload(e) {
        const file = e.target.files[0];
        if (!file) return;
        this.loadProjectFile(file);
        e.target.value = "";
    }

    async loadProjectFile(file, targetFolderId = undefined, options = {}) {
        if (!file) return null;
        const resolvedFolderId = targetFolderId !== undefined
            ? targetFolderId
            : (this.fs ? this.fs.currentFolderId : null);
        const lastDot = file.name.lastIndexOf('.');
        const baseFileName = (lastDot > 0 ? file.name.substring(0, lastDot) : file.name).trim();
        const lowerName = file.name.toLowerCase();

        if (lowerName.endsWith('.flux') || lowerName.endsWith('.zip')) {
            if (window.JSZip) {
                let loadedAsZip = false;
                try {
                    const zip = new JSZip();
                    const contents = await zip.loadAsync(file);
                    loadedAsZip = true;

                    // Import any binary assets under fresh isolated asset IDs
                    const assetMimeMap = {
                        pdf: 'application/pdf',
                        png: 'image/png',
                        jpg: 'image/jpeg',
                        jpeg: 'image/jpeg',
                        webp: 'image/webp',
                        gif: 'image/gif',
                        svg: 'image/svg+xml',
                        bmp: 'image/bmp',
                        avif: 'image/avif'
                    };
                    const assetIdMap = new Map();
                    const assetEntries = Object.keys(contents.files).filter(name => name.startsWith('assets/') && !contents.files[name].dir);
                    for (const assetPath of assetEntries) {
                        let assetBlob = await contents.file(assetPath).async("blob");
                        const filename = assetPath.replace('assets/', '');
                        const lastDotIdx = filename.lastIndexOf('.');
                        const oldAssetId = lastDotIdx > 0 ? filename.substring(0, lastDotIdx) : filename;
                        const ext = lastDotIdx > 0 ? filename.substring(lastDotIdx + 1).toLowerCase() : '';
                        if ((!assetBlob.type || assetBlob.type === 'application/octet-stream') && assetMimeMap[ext]) {
                            assetBlob = new Blob([assetBlob], { type: assetMimeMap[ext] });
                        }
                        const newAssetId = 'asset_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
                        const savedId = await FluxDB.saveAsset(newAssetId, assetBlob);
                        if (savedId) {
                            assetIdMap.set(oldAssetId, savedId);
                        }
                        contents.remove(assetPath);
                        assetBlob = null;
                    }

                    const jsonFiles = Object.keys(contents.files).filter(name =>
                        !contents.files[name].dir && name.toLowerCase().endsWith('.json')
                    );
                    const projectJsonName =
                        jsonFiles.find(n => n === 'project.json' || n.endsWith('/project.json')) ||
                        jsonFiles.find(n => n !== 'manifest.json' && !n.endsWith('/manifest.json')) ||
                        jsonFiles[0];

                    if (projectJsonName) {
                        let manifestName = null;
                        let manifestContentUpdatedAt = null;
                        const manifestEntry = contents.file('manifest.json');
                        if (manifestEntry) {
                            try {
                                const manifestObj = JSON.parse(await manifestEntry.async("string"));
                                if (manifestObj && manifestObj.name) {
                                    manifestName = manifestObj.name;
                                }
                                if (manifestObj && typeof manifestObj.contentUpdatedAt === 'number' && manifestObj.contentUpdatedAt > 0) {
                                    manifestContentUpdatedAt = manifestObj.contentUpdatedAt;
                                }
                            } catch (_) {}
                        }

                        const jsonContent = await contents.file(projectJsonName).async("string");
                        contents.remove(projectJsonName);
                        return await this.loadProjectFromJSON(
                            jsonContent,
                            manifestName || baseFileName,
                            resolvedFolderId,
                            assetIdMap,
                            { ...options, manifestContentUpdatedAt }
                        );
                    } else {
                        throw new Error(t('app.alert.noJsonInArchive'));
                    }
                } catch (err) {
                    // Fallback for legacy plain-JSON .flux files
                    if (!loadedAsZip && lowerName.endsWith('.flux')) {
                        try {
                            const text = await file.text();
                            return await this.loadProjectFromJSON(text, baseFileName, resolvedFolderId, null, options);
                        } catch (jsonErr) {
                            console.error(jsonErr);
                            alert(t('app.alert.fluxReadError', { error: jsonErr.message || err.message }));
                            return null;
                        }
                    }
                    console.error(err);
                    alert(t('app.alert.archiveReadError', { error: err.message }));
                    return null;
                }
            } else {
                alert(t('app.alert.jszipMissing'));
                return null;
            }
        } else {
            // Legacy support for single JSON files
            return new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = async (event) => {
                    const res = await this.loadProjectFromJSON(
                        event.target.result,
                        baseFileName,
                        resolvedFolderId,
                        null,
                        options
                    );
                    resolve(res);
                };
                reader.onerror = () => resolve(null);
                reader.readAsText(file);
            });
        }
    }

    async migrateLegacyEmbeddedPdfs(project) {
        return this.migrateLegacyEmbeddedAssets(project);
    }

    async migrateLegacyEmbeddedAssets(project) {
        if (!project || !project.boards) return;
        for (const board of project.boards) {
            if (!board.elements) continue;
            for (const el of board.elements) {
                if ((el.type === 'pdf' || el.type === 'image') && el.src && !el.assetId) {
                    try {
                        const assetId = 'asset_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
                        let blob = null;
                        if (typeof el.src === 'string' && el.src.startsWith('data:')) {
                            const res = await fetch(el.src);
                            blob = await res.blob();
                        } else if (el.type === 'pdf') {
                            blob = new Blob([el.src], { type: 'application/pdf' });
                        }
                        if (blob) {
                            const savedId = await FluxDB.saveAsset(assetId, blob);
                            if (savedId) {
                                el.assetId = assetId;
                                delete el.src;
                            }
                        }
                    } catch (err) {
                        console.warn(`Migration of embedded ${el.type} failed:`, err);
                    }
                }
            }
        }
    }

    async readProjectFileForComparison(file) {
        if (!file) throw new Error(t('app.alert.invalidProject'));
        const fileName = file.name || '';
        const lastDot = fileName.lastIndexOf('.');
        const baseFileName = (lastDot > 0 ? fileName.substring(0, lastDot) : fileName).trim();

        let data = null;
        let manifest = null;
        let zipContents = null;
        let loadedAsZip = false;

        if (window.JSZip) {
            try {
                const zip = new JSZip();
                const contents = await zip.loadAsync(file);
                loadedAsZip = true;

                const manifestEntry = contents.file('manifest.json');
                if (manifestEntry) {
                    try {
                        manifest = JSON.parse(await manifestEntry.async('string'));
                    } catch (_) {}
                }

                const jsonFiles = Object.keys(contents.files).filter(name =>
                    !contents.files[name].dir && name.toLowerCase().endsWith('.json')
                );
                const projectJsonName =
                    jsonFiles.find(n => n === 'project.json' || n.endsWith('/project.json')) ||
                    jsonFiles.find(n => n !== 'manifest.json' && !n.endsWith('/manifest.json')) ||
                    jsonFiles[0];

                if (!projectJsonName) {
                    throw new Error(t('app.alert.noJsonInArchive'));
                }

                const jsonContent = await contents.file(projectJsonName).async('string');
                contents.remove(projectJsonName);
                data = JSON.parse(jsonContent);
                zipContents = contents;
            } catch (zipErr) {
                if (loadedAsZip) {
                    throw zipErr;
                }
            }
        }

        if (!loadedAsZip) {
            const text = await file.text();
            data = JSON.parse(text);
        }

        if (!data || !Array.isArray(data.boards)) {
            throw new Error(t('app.alert.invalidProject'));
        }
        if (data.boards.length === 0) {
            throw new Error(t('app.alert.noBoardsInProject'));
        }

        const resolvedName =
            (data.name && String(data.name).trim()) ||
            (manifest && manifest.name && String(manifest.name).trim()) ||
            baseFileName;
        const contentUpdatedAt = (typeof data.contentUpdatedAt === 'number' && data.contentUpdatedAt > 0)
            ? data.contentUpdatedAt
            : ((manifest && typeof manifest.contentUpdatedAt === 'number' && manifest.contentUpdatedAt > 0)
                ? manifest.contentUpdatedAt
                : ((manifest && typeof manifest.exportedAt === 'number' && manifest.exportedAt > 0)
                    ? manifest.exportedAt
                    : 0));
        const elementCount = FluxDB.countElements(data.boards);

        return {
            data,
            resolvedName,
            contentUpdatedAt,
            elementCount,
            zipContents
        };
    }

    async updateWorkspaceFromFile(workspaceId, file) {
        if (!workspaceId || !file) return false;
        const targetNode = this.fs ? this.fs.getWorkspaceNode(workspaceId) : null;
        if (!targetNode) return false;

        if (this.state.boardActive && this.state.activeWorkspaceId === workspaceId) {
            await this.flushActiveWorkspace();
        }

        const localProject = await FluxDB.loadWorkspaceProject(workspaceId);

        let parsed;
        try {
            parsed = await this.readProjectFileForComparison(file);
        } catch (err) {
            console.error('Error reading update file:', err);
            alert(t('fs.alert.updateReadError', { error: err && err.message ? err.message : String(err) }));
            return false;
        }

        const localNameClean = (targetNode.name || '').trim().toLowerCase();
        const incomingNameClean = (parsed.resolvedName || '').trim().toLowerCase();
        if (localNameClean !== incomingNameClean) {
            alert(t('fs.alert.updateNameMismatch', {
                localName: targetNode.name,
                fileName: parsed.resolvedName
            }));
            return false;
        }

        const localCount = FluxDB.countElements(localProject ? localProject.boards : []);
        const localTs = (localProject && typeof localProject.contentUpdatedAt === 'number' && localProject.contentUpdatedAt > 0)
            ? localProject.contentUpdatedAt
            : (targetNode.contentUpdatedAt || 0);
        const incomingCount = parsed.elementCount;
        const incomingTs = parsed.contentUpdatedAt || 0;

        const formatTs = (ts) => {
            if (!ts || typeof ts !== 'number' || ts <= 0) return t('fs.unknownDate');
            const locale = window.fluxI18n ? window.fluxI18n.getResolvedLanguage() : undefined;
            return new Date(ts).toLocaleString(locale, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
        };

        const canAutoUpdate = (incomingCount === localCount) && (incomingTs > localTs);
        if (!canAutoUpdate) {
            const confirmed = confirm(t('fs.confirm.updateWorkspace', {
                name: targetNode.name,
                localCount,
                localDate: formatTs(localTs),
                incomingCount,
                incomingDate: formatTs(incomingTs)
            }));
            if (!confirmed) return false;
        }

        if (!this.katexStyles) {
            await this.loadExternalStyles();
        }

        if (parsed.zipContents) {
            const assetMimeMap = {
                pdf: 'application/pdf',
                png: 'image/png',
                jpg: 'image/jpeg',
                jpeg: 'image/jpeg',
                webp: 'image/webp',
                gif: 'image/gif',
                svg: 'image/svg+xml',
                bmp: 'image/bmp',
                avif: 'image/avif'
            };
            const assetIdMap = new Map();
            const assetEntries = Object.keys(parsed.zipContents.files).filter(
                name => name.startsWith('assets/') && !parsed.zipContents.files[name].dir
            );
            for (const assetPath of assetEntries) {
                let assetBlob = await parsed.zipContents.file(assetPath).async('blob');
                const filename = assetPath.replace('assets/', '');
                const lastDotIdx = filename.lastIndexOf('.');
                const oldAssetId = lastDotIdx > 0 ? filename.substring(0, lastDotIdx) : filename;
                const ext = lastDotIdx > 0 ? filename.substring(lastDotIdx + 1).toLowerCase() : '';
                if ((!assetBlob.type || assetBlob.type === 'application/octet-stream') && assetMimeMap[ext]) {
                    assetBlob = new Blob([assetBlob], { type: assetMimeMap[ext] });
                }
                const newAssetId = 'asset_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
                const savedId = await FluxDB.saveAsset(newAssetId, assetBlob);
                if (savedId) {
                    assetIdMap.set(oldAssetId, savedId);
                }
                parsed.zipContents.remove(assetPath);
                assetBlob = null;
            }

            for (const board of parsed.data.boards) {
                if (!board || !Array.isArray(board.elements)) continue;
                for (const el of board.elements) {
                    if (el && (el.type === 'pdf' || el.type === 'image') && el.assetId) {
                        const mappedId = assetIdMap.get(el.assetId);
                        if (mappedId) {
                            el.assetId = mappedId;
                        } else {
                            delete el.assetId;
                        }
                    }
                }
            }
        }

        await this.migrateLegacyEmbeddedAssets(parsed.data);
        this.syncProjectThemeColors(parsed.data);

        const boards = parsed.data.boards;
        const activeBoardId = (parsed.data.activeBoardId && boards.some(b => b.id === parsed.data.activeBoardId))
            ? parsed.data.activeBoardId
            : (boards[0] ? boards[0].id : null);

        const updatedProject = {
            id: workspaceId,
            parentId: targetNode.parentId ?? null,
            name: targetNode.name,
            createdAt: targetNode.createdAt || Date.now(),
            activeBoardId,
            boards,
            contentUpdatedAt: incomingTs || Date.now(),
            elementCount: incomingCount
        };

        const saved = await FluxDB.saveWorkspaceProject(workspaceId, updatedProject, null, null);
        if (!saved) {
            alert(t('app.alert.loadWorkspaceError'));
            return false;
        }

        if (this.state.boardActive && this.state.activeWorkspaceId === workspaceId) {
            this._teardownActiveWorkspaceUI();
            await this.openWorkspace(workspaceId, false);
        }

        if (this.fs) await this.fs.refresh();
        if (this.fsUI) this.fsUI.render();
        await this.checkSavedProject();
        await this.cleanupUnusedAssets();
        this.showToast(t('fs.toast.updatedFromFile', { name: targetNode.name }));
        return true;
    }

    async loadProjectFromJSON(jsonString, projectName, targetFolderId = undefined, assetIdMap = null, options = {}) {
        try {
            if (!this.katexStyles) {
                await this.loadExternalStyles();
            }
            const data = JSON.parse(jsonString);
            if (!data || !Array.isArray(data.boards)) {
                alert(t('app.alert.invalidProject'));
                return null;
            }

            if (assetIdMap instanceof Map) {
                for (const board of data.boards) {
                    if (!board || !Array.isArray(board.elements)) continue;
                    for (const el of board.elements) {
                        if (el && (el.type === 'pdf' || el.type === 'image') && el.assetId) {
                            const mappedId = assetIdMap.get(el.assetId);
                            if (mappedId) {
                                el.assetId = mappedId;
                            } else {
                                delete el.assetId;
                            }
                        }
                    }
                }
            }

            const resolvedName = (data.name && String(data.name).trim())
                ? String(data.name).trim()
                : (projectName || t('common.untitledProject'));
            data.name = resolvedName;

            await this.migrateLegacyEmbeddedAssets(data);

            if (data.boards.length === 0) {
                alert(t('app.alert.noBoardsInProject'));
                return null;
            }

            this.syncProjectThemeColors(data);

            const manifestContentUpdatedAt = (options && typeof options.manifestContentUpdatedAt === 'number' && options.manifestContentUpdatedAt > 0)
                ? options.manifestContentUpdatedAt
                : null;
            data.contentUpdatedAt = (typeof data.contentUpdatedAt === 'number' && data.contentUpdatedAt > 0)
                ? data.contentUpdatedAt
                : (manifestContentUpdatedAt || Date.now());
            data.elementCount = FluxDB.countElements(data.boards);

            if (this.fs) {
                const resolvedFolderId = targetFolderId !== undefined
                    ? targetFolderId
                    : this.fs.currentFolderId;
                const createdNode = await this.fs.createWorkspace(resolvedName, resolvedFolderId, {
                    activeBoardId: data.activeBoardId,
                    boards: data.boards,
                    contentUpdatedAt: data.contentUpdatedAt,
                    elementCount: data.elementCount
                });
                if (createdNode) {
                    if (this.fsUI && typeof this.fsUI.render === 'function') {
                        this.fsUI.render();
                    }
                    if (options.openAfterImport !== false && typeof this.openWorkspace === 'function') {
                        await this.openWorkspace(createdNode.id);
                    } else {
                        this.showToast(t('app.toast.imported', { name: createdNode.name }));
                    }
                    return createdNode;
                }
                return null;
            }

            this.state.activeBoardId = null;
            this.project = data;
            this._dirtyBoardIds.clear();
            this._deletedBoardIds.clear();
            this.loadProjectAndStart();
            await this.autoSaveProject(true);
            await this.cleanupUnusedAssets();
            return this.project;
        } catch (e) {
            console.error("Error parsing project file:", e);
            alert(t('app.alert.invalidProject'));
            return null;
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

    async downloadProjectZip(workspaceId = null) {
        return this.exportWorkspaceAsFlux(workspaceId);
    }

    async exportWorkspaceAsFlux(workspaceId = null) {
        const targetId = workspaceId || this.state.activeWorkspaceId || null;
        const isTargetActive = !!(
            this.state.boardActive &&
            (!targetId || targetId === this.state.activeWorkspaceId)
        );

        if (isTargetActive) {
            this.saveCurrentBoardState();
            await this.autoSaveProject(true);
        }

        let projectDataObj = null;
        if (targetId) {
            projectDataObj = await FluxDB.loadWorkspaceProject(targetId);
        }
        if (!projectDataObj && isTargetActive && this.project && Array.isArray(this.project.boards) && this.project.boards.length > 0) {
            projectDataObj = this.project;
        }

        if (!projectDataObj || !Array.isArray(projectDataObj.boards) || projectDataObj.boards.length === 0) {
            alert(t('app.alert.noWorkspaceExport'));
            return;
        }

        try {
            const zip = new JSZip();
            const defaultProjectName = t('common.untitledProject');
            const displayName = (projectDataObj.name || defaultProjectName).trim() || defaultProjectName;
            const safeName = (displayName.toLowerCase() === "untitled project" || displayName.toLowerCase() === defaultProjectName.toLowerCase())
                ? "untitled_project"
                : (displayName.replace(/[/\\?%*:|"<>]/g, '_').trim() || "flux-workspace");

            const assetsFolder = zip.folder("assets");
            const cleanBoards = projectDataObj.boards.map(b => {
                const cloned = JSON.parse(JSON.stringify(b));
                if (Array.isArray(cloned.elements)) {
                    for (const el of cloned.elements) {
                        if (!el) continue;
                        delete el.renderedImage;
                        delete el._liveContent;
                        delete el._liveTextAlign;
                        delete el._liveDirty;
                    }
                }
                return cloned;
            });

            const elementCount = FluxDB.countElements(cleanBoards);
            const contentUpdatedAt = (typeof projectDataObj.contentUpdatedAt === 'number' && projectDataObj.contentUpdatedAt > 0)
                ? projectDataObj.contentUpdatedAt
                : Date.now();

            const cleanProject = {
                name: displayName,
                activeBoardId: projectDataObj.activeBoardId || (cleanBoards[0] ? cleanBoards[0].id : null),
                boards: cleanBoards,
                contentUpdatedAt,
                elementCount
            };
            const exportedAssetIds = new Set();

            const getImageExtension = (data) => {
                let mime = '';
                if (data instanceof Blob) {
                    mime = data.type || '';
                } else if (typeof data === 'string' && data.startsWith('data:')) {
                    const m = data.match(/^data:([^;]+);/);
                    if (m) mime = m[1];
                }
                const extMap = {
                    'image/png': 'png',
                    'image/jpeg': 'jpg',
                    'image/jpg': 'jpg',
                    'image/webp': 'webp',
                    'image/gif': 'gif',
                    'image/svg+xml': 'svg',
                    'image/bmp': 'bmp',
                    'image/avif': 'avif'
                };
                return extMap[mime.toLowerCase()] || 'png';
            };

            for (const board of cleanProject.boards) {
                if (!Array.isArray(board.elements)) continue;
                for (const el of board.elements) {
                    if (el.type === 'pdf') {
                        let assetData = null;
                        if (el.assetId) {
                            if (exportedAssetIds.has(el.assetId)) {
                                delete el.src;
                                continue;
                            }
                            assetData = await FluxDB.getAsset(el.assetId);
                        } else if (el.src) {
                            assetData = el.src;
                        }

                        if (assetData) {
                            const assetId = el.assetId || ('asset_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6));
                            el.assetId = assetId;
                            delete el.src;

                            // Bake annotations into the exported PDF binary only (without modifying local FluxDB)
                            if (el.annotations && el.annotations.length > 0 && typeof FluxPdfViewer !== 'undefined' && FluxPdfViewer.applyAnnotationsToPdf) {
                                try {
                                    const annotatedBytes = await FluxPdfViewer.applyAnnotationsToPdf(assetData, el.annotations, el.name);
                                    if (annotatedBytes) {
                                        assetData = annotatedBytes;
                                    }
                                } catch (annErr) {
                                    console.warn("Could not bake annotations into PDF during .flux export:", annErr);
                                }
                            }

                            if (!exportedAssetIds.has(assetId)) {
                                exportedAssetIds.add(assetId);
                                if (assetData instanceof Blob) {
                                    assetsFolder.file(`${assetId}.pdf`, assetData, { binary: true, compression: "STORE" });
                                } else if (typeof assetData === 'string' && assetData.startsWith('data:')) {
                                    const base64 = assetData.split(',')[1] || '';
                                    assetsFolder.file(`${assetId}.pdf`, base64, { base64: true, compression: "STORE" });
                                } else {
                                    assetsFolder.file(`${assetId}.pdf`, assetData, { binary: true, compression: "STORE" });
                                }
                            }
                        }
                    } else if (el.type === 'image') {
                        let assetData = null;
                        if (el.assetId) {
                            if (exportedAssetIds.has(el.assetId)) {
                                delete el.src;
                                continue;
                            }
                            assetData = await FluxDB.getAsset(el.assetId);
                        } else if (el.src && typeof el.src === 'string' && el.src.startsWith('data:')) {
                            assetData = el.src;
                        }

                        if (assetData) {
                            const assetId = el.assetId || ('asset_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6));
                            el.assetId = assetId;
                            delete el.src;

                            if (!exportedAssetIds.has(assetId)) {
                                exportedAssetIds.add(assetId);
                                const ext = getImageExtension(assetData);
                                if (assetData instanceof Blob) {
                                    assetsFolder.file(`${assetId}.${ext}`, assetData, { binary: true, compression: "STORE" });
                                } else if (typeof assetData === 'string' && assetData.startsWith('data:')) {
                                    const base64 = assetData.split(',')[1] || '';
                                    assetsFolder.file(`${assetId}.${ext}`, base64, { base64: true, compression: "STORE" });
                                } else {
                                    assetsFolder.file(`${assetId}.${ext}`, assetData, { binary: true, compression: "STORE" });
                                }
                            }
                        }
                    }
                }
            }

            const manifest = {
                format: 'flux-workspace',
                version: 2,
                name: cleanProject.name,
                activeBoardId: cleanProject.activeBoardId,
                contentUpdatedAt,
                elementCount,
                exportedAt: Date.now()
            };

            zip.file("manifest.json", JSON.stringify(manifest, null, 2));
            zip.file("project.json", JSON.stringify(cleanProject, null, 2));
            zip.file("readme.txt", "Generated by Flux Workspace.\nImport this .flux file back into Flux to restore your workspace.");

            const content = await zip.generateAsync({ type: "blob", mimeType: "application/octet-stream" });
            const url = URL.createObjectURL(content);
            const a = document.createElement("a");
            a.href = url;
            a.download = `${safeName}.flux`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) {
            console.error("Error creating .flux archive:", error);
            alert(t('app.alert.exportError'));
        }
    }

    createImageAction() {
        if (this.dom.imageModal) {
            this.dom.imageModal.classList.remove('hidden');
        } else {
            this.dom.imageInput.click();
        }
    }
    createAttachmentAction() { this.dom.pdfInput.click(); }

    async readBlobAndAddImage(blob) {
        if (!blob || !this.whiteboard) return;
        try {
            const assetId = 'asset_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            const savedId = await FluxDB.saveAsset(assetId, blob);
            if (savedId) {
                this.whiteboard.addImage(null, assetId, blob);
                this.selectTool('select');
                this.scheduleAutoSave();
                return;
            }
        } catch (err) {
            console.warn("Error storing image asset, falling back to data URL:", err);
        }

        const reader = new FileReader();
        reader.onload = (event) => {
            if (this.whiteboard) {
                this.whiteboard.addImage(event.target.result);
                this.selectTool('select');
                this.scheduleAutoSave();
            }
        };
        reader.readAsDataURL(blob);
    }

    async addPastedPdfBlob(blob, fileName = null) {
        if (!blob || !this.whiteboard) return;
        const name = (fileName && fileName.trim()) ? fileName.trim() : (blob.name ? blob.name : t('app.pastedPdfName'));
        const c = this.getElementColorPreset('pdf');
        try {
            const assetId = 'asset_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            await FluxDB.saveAsset(assetId, blob);
            this.whiteboard.addPDF(name, null, assetId, c.color, c.isAuto);
            this.selectTool('select');
            this.scheduleAutoSave();
            this.showToast(t('app.toast.pdfPasted'));
        } catch (err) {
            console.error("Error storing pasted PDF asset:", err);
            const reader = new FileReader();
            reader.onload = (event) => {
                this.whiteboard.addPDF(name, event.target.result, null, c.color, c.isAuto);
                this.selectTool('select');
                this.scheduleAutoSave();
                this.showToast(t('app.toast.pdfPasted'));
            };
            reader.readAsDataURL(blob);
        }
    }

    addPastedText(text) {
        if (!this.whiteboard || !text || !text.trim()) return false;
        const c = this.getElementColorPreset(this.isPureFormulaContent(text) ? 'formula' : 'text');
        this.whiteboard.addTextWithContent(text, c.color, c.isAuto);
        this.selectTool('select');
        this.scheduleAutoSave();
        this.showToast(t('app.toast.textPasted'));
        return true;
    }

    async handlePastedTextPayload(text) {
        if (!text) return false;

        try {
            const parsed = JSON.parse(text);
            if (parsed && (parsed.type === 'flux_elements' || Array.isArray(parsed.elements)) && Array.isArray(parsed.elements) && parsed.elements.length > 0) {
                const isSameBoard = (parsed.sourceBoardId === this.state.activeBoardId);
                this.whiteboard.pasteElements(parsed.elements, isSameBoard);
                this.scheduleAutoSave();
                this.showToast(t('app.toast.pasted'));
                return true;
            }
        } catch (_) {}

        const trimmed = text.trim();
        if (trimmed.startsWith('data:application/pdf')) {
            try {
                const res = await fetch(trimmed);
                const blob = await res.blob();
                await this.addPastedPdfBlob(blob);
                return true;
            } catch (_) {}
        }

        if (trimmed.startsWith('data:image/')) {
            try {
                const res = await fetch(trimmed);
                const blob = await res.blob();
                this.readBlobAndAddImage(blob);
                this.showToast(t('app.toast.imagePasted'));
                return true;
            } catch (_) {}
        }

        if (trimmed.length > 0) {
            return this.addPastedText(text);
        }

        return false;
    }

    pasteFromInternalClipboard() {
        let payload = null;
        try {
            const local = localStorage.getItem('flux_clipboard_data');
            if (local) payload = JSON.parse(local);
        } catch (_) {}

        if (!payload && this.clipboardCache) {
            payload = this.clipboardCache;
        }

        if (payload && Array.isArray(payload.elements) && payload.elements.length > 0) {
            const isSameBoard = (payload.sourceBoardId === this.state.activeBoardId);
            this.whiteboard.pasteElements(payload.elements, isSameBoard);
            this.scheduleAutoSave();
            this.showToast(t('app.toast.pasted'));
            return true;
        }

        return false;
    }

    async pasteImageFromClipboard() {
        if (!navigator.clipboard || !navigator.clipboard.read) {
            alert(t('app.alert.clipboardImgUnsupported'));
            return;
        }

        try {
            const clipboardItems = await navigator.clipboard.read();
            let foundImage = false;

            for (const item of clipboardItems) {
                const imageType = item.types.find(type => type.startsWith('image/'));
                if (imageType) {
                    const blob = await item.getType(imageType);
                    this.readBlobAndAddImage(blob);
                    foundImage = true;
                    break;
                }
            }

            if (!foundImage) {
                alert(t('app.alert.noImgInClipboard'));
            }
        } catch (err) {
            console.warn("Clipboard access error:", err);
            alert(t('app.alert.clipboardImgError'));
        }
    }

    async handleWindowPaste(e) {
        const target = e.target;
        const isTyping = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
        const isPdfFullOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden') && !this.pdfViewer.isSplit();
        if (isTyping || !this.state.boardActive || !this.whiteboard || isPdfFullOpen) return;

        this._handledNativePaste = true;
        const cbData = e.clipboardData || window.clipboardData;
        if (!cbData) {
            this.pasteFromInternalClipboard();
            return;
        }

        const files = cbData.files ? Array.from(cbData.files) : [];
        const items = cbData.items ? Array.from(cbData.items) : [];

        // 1. Check PDF files (from OS file copy or clipboard)
        const pdfFile = files.find(f => f.type === 'application/pdf' || (f.name && f.name.toLowerCase().endsWith('.pdf')));
        if (pdfFile) {
            e.preventDefault();
            await this.addPastedPdfBlob(pdfFile, pdfFile.name);
            return;
        }
        for (const item of items) {
            if (item.type === 'application/pdf') {
                const file = item.getAsFile();
                if (file) {
                    e.preventDefault();
                    await this.addPastedPdfBlob(file, file.name);
                    return;
                }
            }
        }

        // 2. Check Image files / items
        const imgFile = files.find(f => f.type && f.type.startsWith('image/'));
        if (imgFile) {
            e.preventDefault();
            this.readBlobAndAddImage(imgFile);
            this.showToast(t('app.toast.imagePasted'));
            return;
        }
        for (const item of items) {
            if (item.type && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                    e.preventDefault();
                    this.readBlobAndAddImage(file);
                    this.showToast(t('app.toast.imagePasted'));
                    return;
                }
            }
        }

        // 3. Check Text (Flux JSON elements, Data URLs, or plain text)
        const text = cbData.getData ? cbData.getData('text/plain') : '';
        if (text && text.trim().length > 0) {
            e.preventDefault();
            const handled = await this.handlePastedTextPayload(text);
            if (handled) return;
        }

        // 4. Fallback to internal Flux clipboard
        if (this.pasteFromInternalClipboard()) {
            e.preventDefault();
        }
    }

    handleImageUpload(e) {
        const file = e.target.files[0];
        if (!file) return;
        this.readBlobAndAddImage(file);
        e.target.value = "";
    }

    async handlePdfUpload(e) {
        const file = e.target.files[0];
        if (!file) return;
        const c = this.getElementColorPreset('pdf');
        try {
            // Save binary Blob directly to IndexedDB to avoid multi-megabyte base64 strings
            const assetId = 'asset_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            await FluxDB.saveAsset(assetId, file);
            if (this.whiteboard) {
                this.whiteboard.addPDF(file.name, null, assetId, c.color, c.isAuto);
                this.selectTool('select');
            }
            this.scheduleAutoSave();
        } catch (err) {
            console.error("Error storing PDF asset:", err);
            // Fallback for older environments
            const reader = new FileReader();
            reader.onload = (event) => {
                this.whiteboard.addPDF(file.name, event.target.result, null, c.color, c.isAuto);
                this.selectTool('select');
                this.scheduleAutoSave();
            };
            reader.readAsDataURL(file);
        }
        e.target.value = "";
    }

    // --- EDITORS ROUTING ---

    routeToEditor(el) {
        if (!el || el.type !== 'text') return;
        const content = (el.content || '').trim();
        if (content.startsWith('$$') && content.endsWith('$$') && content.length >= 4 && content.indexOf('$$', 2) === content.length - 2) this.openFormulaEditor();
        else this.openMarkdownEditor();
    }

    isMarkdownEditorOpen() {
        return this.editorUI.isMarkdownOpen();
    }

    isFormulaEditorOpen() {
        return this.editorUI.isFormulaOpen();
    }

    isEditorOptionsOpen() {
        return this.editorUI.isOptionsOpen();
    }

    isLinkConfirmOpen() {
        return !!(this.dom.linkConfirmModal && !this.dom.linkConfirmModal.classList.contains('hidden'));
    }

    isBoardOptionsOpen() {
        return !!(this.dom.boardOptionsModal && !this.dom.boardOptionsModal.classList.contains('hidden'));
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

    setTextAlignmentInEditor(align, skipPreviewRefresh = false) {
        this.state.editingTextAlignment = align;
        this.editorUI.setTextAlignmentUI(align);
        if (!skipPreviewRefresh && this.state.editingElementId) {
            this.scheduleLiveTextPreview(true);
        }
    }

    escapeHtml(str) {
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    findUnescapedToken(str, token, start, limit) {
        let j = start;
        while (j <= limit - token.length) {
            if (str[j] === '\\') {
                j += 2;
                continue;
            }
            if (str.startsWith(token, j)) {
                return j;
            }
            j++;
        }
        return -1;
    }

    findClosingMarker(str, marker, start, limit, checkBoundary = false) {
        const mLen = marker.length;
        let j = start;
        while (j <= limit - mLen) {
            if (str[j] === '\\') {
                j += 2;
                continue;
            }
            if (str.startsWith(marker, j) && j > start && !/\s/.test(str[j - 1])) {
                if (!checkBoundary || j + mLen >= str.length || !/[a-zA-Z0-9]/.test(str[j + mLen])) {
                    return j;
                }
            }
            j++;
        }
        return -1;
    }

    findClosingSingleMarker(str, ch, start, limit, checkBoundary = false) {
        let j = start;
        while (j < limit) {
            if (str[j] === '\\') {
                j += 2;
                continue;
            }
            if (str[j] === ch && str[j + 1] === ch) {
                j += 2;
                continue;
            }
            if (str[j] === ch && j > start && !/\s/.test(str[j - 1])) {
                if (!checkBoundary || j + 1 >= str.length || !/[a-zA-Z0-9]/.test(str[j + 1])) {
                    return j;
                }
            }
            j++;
        }
        return -1;
    }

    highlightMarkdown(text, allowBlock = true) {
        if (!text) return '';
        const normalized = text.replace(/\r\n?/g, '\n');
        let out = '';
        let i = 0;
        const len = normalized.length;

        while (i < len) {
            const ch = normalized[i];

            // 1. Backslash sequences: \[...\], \(...\), or escaped characters
            if (ch === '\\' && i + 1 < len) {
                const next = normalized[i + 1];
                if (next === '[') {
                    const closeIdx = normalized.indexOf('\\]', i + 2);
                    if (closeIdx !== -1) {
                        out += `<span class="md-hl-formula">${this.escapeHtml(normalized.slice(i, closeIdx + 2))}</span>`;
                        i = closeIdx + 2;
                        continue;
                    }
                } else if (next === '(') {
                    const closeIdx = normalized.indexOf('\\)', i + 2);
                    if (closeIdx !== -1) {
                        out += `<span class="md-hl-formula">${this.escapeHtml(normalized.slice(i, closeIdx + 2))}</span>`;
                        i = closeIdx + 2;
                        continue;
                    }
                }
                out += this.escapeHtml(normalized.slice(i, i + 2));
                i += 2;
                continue;
            }

            // 2. Fenced code block ```...```
            if (allowBlock && normalized.startsWith('```', i) && (i === 0 || normalized[i - 1] === '\n')) {
                const closeIdx = normalized.indexOf('```', i + 3);
                if (closeIdx !== -1) {
                    out += `<span class="md-hl-code">${this.escapeHtml(normalized.slice(i, closeIdx + 3))}</span>`;
                    i = closeIdx + 3;
                    continue;
                }
            }

            // 3. Inline code `...`
            if (ch === '`') {
                const lineEnd = normalized.indexOf('\n', i + 1);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = normalized.indexOf('`', i + 1);
                if (closeIdx !== -1 && closeIdx < limit) {
                    out += `<span class="md-hl-code">${this.escapeHtml(normalized.slice(i, closeIdx + 1))}</span>`;
                    i = closeIdx + 1;
                    continue;
                }
            }

            // 4. Headings (# ... up to ###### ...), Table Separators, Horizontal Rules & Blockquotes
            if (allowBlock && (i === 0 || normalized[i - 1] === '\n')) {
                const headingMatch = normalized.slice(i).match(/^[ \t]{0,3}#{1,6}(?=[ \t]|$)[^\n]*/);
                if (headingMatch) {
                    const line = headingMatch[0];
                    out += `<span class="md-hl-heading">${this.highlightMarkdown(line, false)}</span>`;
                    i += line.length;
                    continue;
                }
                const tableSepMatch = normalized.slice(i).match(/^[ \t]{0,3}(?:\|[ \t]*:?-+:?[ \t]*\|(?:[ \t]*:?-+:?[ \t]*\|?)*|:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?)[ \t]*(?=\n|$)/);
                if (tableSepMatch) {
                    const line = tableSepMatch[0];
                    out += line.replace(/(\|)|([:\-]+)/g, (_, pipe, sep) =>
                        pipe ? '<span class="md-hl-table-pipe">|</span>' : `<span class="md-hl-table-sep">${sep}</span>`
                    );
                    i += line.length;
                    continue;
                }
                const hrMatch = normalized.slice(i).match(/^[ \t]{0,3}(?:---+|===+|\*\*\*+|___+)[ \t]*(?=\n|$)/);
                if (hrMatch) {
                    const line = hrMatch[0];
                    out += `<span class="md-hl-hr">${this.escapeHtml(line)}</span>`;
                    i += line.length;
                    continue;
                }
                const quoteMatch = normalized.slice(i).match(/^[ \t]{0,3}>[^\n]*/);
                if (quoteMatch) {
                    const line = quoteMatch[0];
                    out += `<span class="md-hl-quote">${this.highlightMarkdown(line, false)}</span>`;
                    i += line.length;
                    continue;
                }
            }

            // 5. Display math $$...$$
            if (ch === '$' && normalized[i + 1] === '$') {
                const closeIdx = this.findUnescapedToken(normalized, '$$', i + 2, len);
                if (closeIdx !== -1) {
                    out += `<span class="md-hl-formula">${this.escapeHtml(normalized.slice(i, closeIdx + 2))}</span>`;
                    i = closeIdx + 2;
                    continue;
                }
            }

            // 6. Inline math $...$
            if (ch === '$') {
                const lineEnd = normalized.indexOf('\n', i + 1);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = this.findUnescapedToken(normalized, '$', i + 1, limit);
                if (closeIdx !== -1 && closeIdx > i + 1) {
                    out += `<span class="md-hl-formula">${this.escapeHtml(normalized.slice(i, closeIdx + 1))}</span>`;
                    i = closeIdx + 1;
                    continue;
                }
            }

            // 7. HTML formatting tags (<u>, <ins>, <b>, <strong>, <i>, <em>, <del>, <s>)
            if (ch === '<') {
                const tagMatch = normalized.slice(i).match(/^(<(u|ins|b|strong|i|em|del|s)\b[^>]*>)([\s\S]*?)(<\/\2>)/i);
                if (tagMatch) {
                    const tagName = tagMatch[2].toLowerCase();
                    let cls = 'md-hl-underline';
                    if (tagName === 'b' || tagName === 'strong') cls = 'md-hl-bold';
                    else if (tagName === 'i' || tagName === 'em') cls = 'md-hl-italic';
                    else if (tagName === 'del' || tagName === 's') cls = 'md-hl-strike';
                    out += `<span class="${cls}">${this.escapeHtml(tagMatch[1])}${this.highlightMarkdown(tagMatch[3], false)}${this.escapeHtml(tagMatch[4])}</span>`;
                    i += tagMatch[0].length;
                    continue;
                }
            }

            // 7b. Strikethrough ~~...~~
            if (normalized.startsWith('~~', i) && i + 2 < len && !/\s/.test(normalized[i + 2])) {
                const lineEnd = normalized.indexOf('\n', i + 2);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = this.findClosingMarker(normalized, '~~', i + 2, limit);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 2, closeIdx);
                    out += `<span class="md-hl-strike">~~${this.highlightMarkdown(inner, false)}~~</span>`;
                    i = closeIdx + 2;
                    continue;
                }
            }

            // 7c. Markdown Links [label](url)
            if (ch === '[') {
                const linkMatch = normalized.slice(i).match(/^\[([^\]\n]+)\]\(([^)\n]+)\)/);
                if (linkMatch) {
                    out += `<span class="md-hl-link">${this.escapeHtml(linkMatch[0])}</span>`;
                    i += linkMatch[0].length;
                    continue;
                }
            }

            // 8. Bold + Italic (***...*** or ___...___)
            if (normalized.startsWith('***', i) && i + 3 < len && !/\s/.test(normalized[i + 3])) {
                const lineEnd = normalized.indexOf('\n', i + 3);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = this.findClosingMarker(normalized, '***', i + 3, limit);
                if (closeIdx !== -1) {
                    out += `<span class="md-hl-bold-italic">${this.escapeHtml(normalized.slice(i, closeIdx + 3))}</span>`;
                    i = closeIdx + 3;
                    continue;
                }
            }

            if (normalized.startsWith('___', i) && (i === 0 || !/[a-zA-Z0-9]/.test(normalized[i - 1])) && i + 3 < len && !/\s/.test(normalized[i + 3])) {
                const lineEnd = normalized.indexOf('\n', i + 3);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = this.findClosingMarker(normalized, '___', i + 3, limit, true);
                if (closeIdx !== -1) {
                    out += `<span class="md-hl-bold-italic">${this.escapeHtml(normalized.slice(i, closeIdx + 3))}</span>`;
                    i = closeIdx + 3;
                    continue;
                }
            }

            // 9. Bold (**...** or __...__)
            if (normalized.startsWith('**', i) && i + 2 < len && !/\s/.test(normalized[i + 2])) {
                const lineEnd = normalized.indexOf('\n', i + 2);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = this.findClosingMarker(normalized, '**', i + 2, limit);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 2, closeIdx);
                    out += `<span class="md-hl-bold">**${this.highlightMarkdown(inner, false)}**</span>`;
                    i = closeIdx + 2;
                    continue;
                }
            }

            if (normalized.startsWith('__', i) && (i === 0 || !/[a-zA-Z0-9]/.test(normalized[i - 1])) && i + 2 < len && !/\s/.test(normalized[i + 2])) {
                const lineEnd = normalized.indexOf('\n', i + 2);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = this.findClosingMarker(normalized, '__', i + 2, limit, true);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 2, closeIdx);
                    out += `<span class="md-hl-bold">__${this.highlightMarkdown(inner, false)}__</span>`;
                    i = closeIdx + 2;
                    continue;
                }
            }

            // 10. Italic (*...* or _..._)
            if (ch === '*' && normalized[i + 1] !== '*' && i + 1 < len && !/\s/.test(normalized[i + 1])) {
                const lineEnd = normalized.indexOf('\n', i + 1);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = this.findClosingSingleMarker(normalized, '*', i + 1, limit, false);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 1, closeIdx);
                    out += `<span class="md-hl-italic">*${this.highlightMarkdown(inner, false)}*</span>`;
                    i = closeIdx + 1;
                    continue;
                }
            }

            if (ch === '_' && normalized[i + 1] !== '_' && (i === 0 || !/[a-zA-Z0-9]/.test(normalized[i - 1])) && i + 1 < len && !/\s/.test(normalized[i + 1])) {
                const lineEnd = normalized.indexOf('\n', i + 1);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = this.findClosingSingleMarker(normalized, '_', i + 1, limit, true);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 1, closeIdx);
                    out += `<span class="md-hl-italic">_${this.highlightMarkdown(inner, false)}_</span>`;
                    i = closeIdx + 1;
                    continue;
                }
            }

            // 11. Table Pipe Delimiter or Plain Character
            if (allowBlock && ch === '|') {
                out += '<span class="md-hl-table-pipe">|</span>';
                i++;
                continue;
            }
            out += this.escapeHtml(ch);
            i++;
        }

        if (allowBlock && normalized.endsWith('\n')) {
            out += '\u200b';
        }

        return out;
    }

    setGeminiButtonEnabled(enabled) {
        const isEnabled = !!enabled;
        this.state.geminiButtonEnabled = isEnabled;
        if (this.dom.geminiBtnToggle) {
            this.dom.geminiBtnToggle.checked = isEnabled;
        }
        localStorage.setItem('flux-gemini-button', isEnabled ? 'true' : 'false');
        this.syncGeminiButtonVisibility();
    }

    syncGeminiButtonVisibility() {
        this.ui.syncGeminiButtonVisibility(this.state.boardActive, this.state.geminiButtonEnabled);
    }

    showSettingsHome() {
        this._activeSettingsSection = null;
        this._settingsStack = [];
        this.ui.showSettingsHome();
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
        const resolvedTitle = this.getSettingsSectionTitle(sectionKey, title);
        const appearanceTitle = this.getSettingsSectionTitle('appearance', 'Appearance');
        if (pushToStack) {
            if (this._settingsStack.length === 0 && sectionKey === 'ui-style') {
                this._settingsStack.push({ key: 'appearance', title: appearanceTitle });
            }
            const top = this._settingsStack[this._settingsStack.length - 1];
            if (!top || top.key !== sectionKey) {
                this._settingsStack.push({ key: sectionKey, title: resolvedTitle });
            }
        } else {
            this._settingsStack = sectionKey === 'ui-style'
                ? [{ key: 'appearance', title: appearanceTitle }, { key: 'ui-style', title: resolvedTitle }]
                : [{ key: sectionKey, title: resolvedTitle }];
        }
        this._activeSettingsSection = sectionKey;
        if (sectionKey === 'ui-style') {
            this.renderUIStyleSelector();
        }
        this.ui.openSettingsSection(sectionKey, resolvedTitle);
    }

    goBackSettings() {
        if (this._settingsStack.length > 1) {
            this._settingsStack.pop();
            const parent = this._settingsStack[this._settingsStack.length - 1];
            this._activeSettingsSection = parent.key;
            this.ui.openSettingsSection(parent.key, this.getSettingsSectionTitle(parent.key, parent.title));
        } else {
            this.showSettingsHome();
        }
    }

    refreshLocalizedUI() {
        if (this.dom.btnContinue && this.lastWorkspaceNode) {
            const labelEl = this.dom.btnContinue.querySelector('.label');
            if (labelEl) {
                labelEl.textContent = t('home.continueNamed', { name: this.lastWorkspaceNode.name });
            }
        }

        if (this._activeSettingsSection) {
            this.ui.openSettingsSection(
                this._activeSettingsSection,
                this.getSettingsSectionTitle(this._activeSettingsSection)
            );
        } else if (this.dom.settingsTitle) {
            this.dom.settingsTitle.textContent = t('settings.title');
        }

        const gStyle = this.state.gridStyle || 'dots';
        const spacing = (this.state.gridSpacings && this.state.gridSpacings[gStyle]) || (gStyle === 'lines' ? 36 : 40);
        const opacity = (this.state.gridOpacities && this.state.gridOpacities[gStyle] !== undefined)
            ? this.state.gridOpacities[gStyle]
            : 10;
        this.ui.setGridStyleUI(gStyle, spacing, opacity);

        const unitMap = (typeof FluxWhiteboard !== 'undefined' && FluxWhiteboard.MEASUREMENT_UNITS)
            ? FluxWhiteboard.MEASUREMENT_UNITS
            : null;
        this.ui.setMeasurementUnitUI(this.state.measurementUnit || 'px', unitMap);
        this.ui.setPdfNavDelayUI(this.state.pdfNavDelaySec ?? 3);

        const mdEnabled = !!this.state.markdownEditorEnabled;
        this.ui.setMarkdownEditorUI(mdEnabled, t(mdEnabled ? 'editor.mdPlaceholder' : 'editor.plainPlaceholder'));
        this.ui.setPenTypeUI(this.state.penType || 'pen');
        this.renderUIStyleSelector();
        this.updateEditBar();

        if (this.state.boardActive) {
            this.switchLibraryView(this.state.libraryMode || 'boards');
        }
        if (this.fsUI && typeof this.fsUI.render === 'function') {
            this.fsUI.render();
        }
    }

    setMeasurementUnit(unitKey) {
        const unitMap = (typeof FluxWhiteboard !== 'undefined' && FluxWhiteboard.MEASUREMENT_UNITS)
            ? FluxWhiteboard.MEASUREMENT_UNITS
            : null;
        const valid = (unitMap && unitMap[unitKey]) ? unitKey : 'px';
        this.state.measurementUnit = valid;
        localStorage.setItem('flux-measurement-unit', valid);

        this.ui.setMeasurementUnitUI(valid, unitMap);
        if (this.whiteboard) {
            this.whiteboard.setMeasurementUnit(valid);
        }
    }

    setLongPressSelectEnabled(enabled, persist = true) {
        const isEnabled = !!enabled;
        this.state.longPressSelectEnabled = isEnabled;
        if (persist) {
            localStorage.setItem('flux-long-press-select', isEnabled ? 'true' : 'false');
        }
        this.ui.setLongPressSelectUI(isEnabled);

        if (this.whiteboard) {
            this.whiteboard.setLongPressSelectEnabled(isEnabled);
        }

        if (isEnabled && localStorage.getItem('flux-long-press-indicator') === null) {
            this.setLongPressIndicatorMode(this.getDefaultLongPressIndicatorMode(), false);
        }

        if (isEnabled && this.state.activeTool === 'select') {
            this.selectTool('select', true);
        }
    }

    setLongPressDelay(ms) {
        const parsed = parseInt(ms, 10);
        const clamped = Math.min(1200, Math.max(150, Number.isFinite(parsed) ? parsed : 450));
        const snapped = Math.round(clamped / 50) * 50;
        this.state.longPressDelay = snapped;
        localStorage.setItem('flux-long-press-delay', snapped);

        this.ui.setLongPressDelayUI(snapped);
        if (this.whiteboard) {
            this.whiteboard.setLongPressDelay(snapped);
        }
    }

    setLongPressIndicatorMode(mode, persist = true) {
        const valid = (mode === 'none' || mode === 'instant') ? mode : 'fade';
        this.state.longPressIndicatorMode = valid;
        if (persist) {
            localStorage.setItem('flux-long-press-indicator', valid);
        }
        this.ui.setLongPressIndicatorUI(valid);
        if (this.whiteboard) {
            this.whiteboard.setLongPressIndicatorMode(valid);
        }
    }

    setHoldStraightenEnabled(enabled, persist = true) {
        const isEnabled = !!enabled;
        this.state.holdStraightenEnabled = isEnabled;
        if (persist) {
            localStorage.setItem('flux-hold-straighten', isEnabled ? 'true' : 'false');
        }
        this.ui.setHoldStraightenUI(isEnabled);
        if (this.whiteboard) {
            this.whiteboard.setHoldStraightenEnabled(isEnabled);
        }
    }

    setHoldStraightenDelay(ms) {
        const parsed = parseInt(ms, 10);
        const clamped = Math.min(1200, Math.max(200, Number.isFinite(parsed) ? parsed : 500));
        const snapped = Math.round(clamped / 50) * 50;
        this.state.holdStraightenDelay = snapped;
        localStorage.setItem('flux-hold-straighten-delay', snapped);

        this.ui.setHoldStraightenDelayUI(snapped);
        if (this.whiteboard) {
            this.whiteboard.setHoldStraightenDelay(snapped);
        }
    }

    isPureFormulaContent(rawContent) {
        const content = String(rawContent || '').trim();
        return content.startsWith('$$') && content.endsWith('$$') && content.length >= 4 && content.indexOf('$$', 2) === content.length - 2;
    }

    setRememberElementColors(enabled, persist = true) {
        const isEnabled = !!enabled;
        this.state.rememberElementColors = isEnabled;
        if (persist) {
            localStorage.setItem('flux-remember-element-colors', isEnabled ? 'true' : 'false');
        }
        this.ui.setRememberColorsUI(isEnabled);
    }

    getElementColorPreset(key) {
        if (key === 'shapeFill') {
            if (!this.state.rememberElementColors) {
                return { color: 'transparent', isAuto: false };
            }
            const entry = this.state.lastElementColors && this.state.lastElementColors.shapeFill;
            if (!entry) return { color: 'transparent', isAuto: false };
            if (entry.isAuto || entry.color === 'auto') {
                return { color: this.getAutoColor(), isAuto: true };
            }
            return { color: entry.color || 'transparent', isAuto: false };
        }

        if (!this.state.rememberElementColors) {
            return { color: this.getAutoColor(), isAuto: true };
        }
        const entry = this.state.lastElementColors && this.state.lastElementColors[key];
        if (!entry || entry.isAuto || entry.color === 'auto' || !entry.color) {
            return { color: this.getAutoColor(), isAuto: true };
        }
        return { color: entry.color, isAuto: false };
    }

    saveLastElementColor(el, pickingMode, color, isAuto) {
        if (!el) return;
        let key = null;
        if (pickingMode === 'fill') {
            if (el.type === 'shape') key = 'shapeFill';
        } else {
            if (el.type === 'line') key = 'line';
            else if (el.type === 'shape') key = 'shape';
            else if (el.type === 'pdf') key = 'pdf';
            else if (el.type === 'text') key = this.isPureFormulaContent(el.content) ? 'formula' : 'text';
        }
        if (!key) return;

        if (!this.state.lastElementColors) this.state.lastElementColors = {};
        this.state.lastElementColors[key] = {
            color: isAuto ? 'auto' : color,
            isAuto: !!isAuto
        };
        try {
            localStorage.setItem('flux-last-element-colors', JSON.stringify(this.state.lastElementColors));
        } catch (_) {}
    }

    getDefaultPdfNavMode(deviceType = this.state.deviceType) {
        if (deviceType) {
            return (deviceType === 'smartphone' || deviceType === 'tablet') ? 'edges' : 'arrows';
        }
        const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
        const isMobileUA = /Mobi|Android|iPhone|iPad|iPod/i.test(ua);
        const isIpadOS = /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
        const isCoarsePointer = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        return (isMobileUA || isIpadOS || isCoarsePointer) ? 'edges' : 'arrows';
    }

    setPdfNavMode(mode, persist = true) {
        const valid = mode === 'edges' ? 'edges' : 'arrows';
        this.state.pdfNavMode = valid;
        if (persist) {
            localStorage.setItem('flux-pdf-nav-mode', valid);
        }
        this.ui.setPdfNavModeUI(valid);
        if (this.pdfViewer && this.pdfViewer.setNavMode) {
            this.pdfViewer.setNavMode(valid);
        }
    }

    setPdfEdgeZoneWidth(px, persist = true) {
        const parsed = parseInt(px, 10);
        const clamped = Math.min(180, Math.max(24, Number.isFinite(parsed) ? parsed : 64));
        const snapped = Math.round(clamped / 4) * 4;
        this.state.pdfEdgeZoneWidth = snapped;
        if (persist) {
            localStorage.setItem('flux-pdf-edge-width', snapped);
        }
        this.ui.setPdfEdgeWidthUI(snapped);
        if (this.pdfViewer && this.pdfViewer.setEdgeZoneWidth) {
            this.pdfViewer.setEdgeZoneWidth(snapped);
        }
    }

    setPdfNavDelay(sec) {
        const parsed = parseInt(sec, 10);
        const clamped = Math.min(15, Math.max(0, Number.isFinite(parsed) ? parsed : 3));
        this.state.pdfNavDelaySec = clamped;
        localStorage.setItem('flux-pdf-nav-delay', clamped);

        this.ui.setPdfNavDelayUI(clamped);
        if (this.pdfViewer && this.pdfViewer.setNavArrowsDelay) {
            this.pdfViewer.setNavArrowsDelay(clamped);
        }
    }

    setPdfToolbarPosition(pos) {
        const valid = pos === 'top' ? 'top' : 'bottom';
        this.state.pdfToolbarPosition = valid;
        localStorage.setItem('flux-pdf-toolbar-pos', valid);

        this.ui.setPdfToolbarPositionUI(valid);
        if (this.pdfViewer && this.pdfViewer.setToolbarPosition) {
            this.pdfViewer.setToolbarPosition(valid);
        }
    }

    setMarkdownEditorEnabled(enabled) {
        const isEnabled = !!enabled;
        this.state.markdownEditorEnabled = isEnabled;
        if (!isEnabled) {
            this.closeEditorHeadingsPopover();
        }
        const placeholderText = t(isEnabled ? 'editor.mdPlaceholder' : 'editor.plainPlaceholder');

        this.ui.setMarkdownEditorUI(isEnabled, placeholderText);
        localStorage.setItem('flux-markdown-editor', isEnabled ? 'true' : 'false');
        this.updateMarkdownHighlight();
        if (this.whiteboard) {
            this.whiteboard.elements.forEach(el => {
                if (el.type === 'text') {
                    this.whiteboard.releaseRenderedImage(el);
                }
            });
            this.whiteboard.invalidateStaticLayer();
            this.whiteboard.render();
        }
    }

    setSyntaxHighlightEnabled(enabled) {
        const isEnabled = !!enabled;
        this.state.syntaxHighlightEnabled = isEnabled;
        this.ui.setSyntaxHighlightUI(isEnabled);
        localStorage.setItem('flux-syntax-highlight', isEnabled ? 'true' : 'false');
        this.updateMarkdownHighlight();
    }

    scheduleSafariTextareaReflow() {
        this.editorUI.scheduleSafariTextareaReflow(() => this.state.markdownEditorEnabled && this.state.syntaxHighlightEnabled);
    }

    updateMarkdownHighlight() {
        const isActive = !!(this.state.markdownEditorEnabled && this.state.syntaxHighlightEnabled);
        const val = this.dom.mdInput ? this.dom.mdInput.value : '';
        const highlighted = (isActive && val) ? this.highlightMarkdown(val, true) : '';
        this.editorUI.updateMarkdownHighlight(highlighted, isActive);
    }

    syncMarkdownBackdropScroll() {
        this.editorUI.syncMarkdownBackdropScroll();
    }

    isEditorSplit() {
        return this.state.editorSplitMode !== null;
    }

    isWhiteboardVisibleWithEditor() {
        if (!this.state.boardActive || !this.whiteboard) return false;
        if (!this.dom.editorOverlay || this.dom.editorOverlay.classList.contains('hidden')) return false;
        if (!this.isEditorSplit()) return false;
        const isPdfOpen = this.pdfViewer && this.pdfViewer.dom && this.pdfViewer.dom.overlay &&
            !this.pdfViewer.dom.overlay.classList.contains('hidden');
        return !isPdfOpen;
    }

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
    }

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
    }

    getOppositeSplitMode(mode) {
        if (mode === 'left') return 'right';
        if (mode === 'right') return 'left';
        if (mode === 'top') return 'bottom';
        if (mode === 'bottom') return 'top';
        return null;
    }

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
    }

    updateEditorSplitIcon() {
        const pdfSplit = (this.pdfViewer && this.pdfViewer.isSplit()) ? this.pdfViewer.state.splitMode : null;
        this.editorUI.updateEditorSplitIcon(this.state.editorSplitMode, pdfSplit);
    }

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
    }

    scheduleEditorKeyboardSync() {
        this.editorUI.scheduleEditorKeyboardSync();
    }

    updateEditorKeyboardViewport() {
        this.editorUI.updateEditorKeyboardViewport();
    }

    openEditorOptionsModal() {
        this.editorUI.openOptionsModal(this.state.markdownEditorEnabled, this.state.editorCoverTopbar);
    }

    closeEditorOptionsModal() {
        this.editorUI.closeOptionsModal();
    }

    isEditorHeadingsOpen() {
        return this.editorUI.isHeadingsOpen();
    }

    toggleEditorHeadingsPopover() {
        if (!this.state.markdownEditorEnabled) return;
        if (this.isEditorHeadingsOpen()) {
            this.closeEditorHeadingsPopover();
        } else {
            this.openEditorHeadingsPopover();
        }
    }

    openEditorHeadingsPopover() {
        if (!this.state.markdownEditorEnabled) return;
        this.renderEditorHeadingsList();
        this.editorUI.openHeadingsPopover();
    }

    closeEditorHeadingsPopover() {
        this.editorUI.closeHeadingsPopover();
    }

    parseMarkdownHeadings(text) {
        if (!text) return [];
        const headings = [];
        let fenceChar = null;
        let fenceLen = 0;
        let pos = 0;

        while (pos <= text.length) {
            const nlIdx = text.indexOf('\n', pos);
            const lineEnd = nlIdx === -1 ? text.length : nlIdx;
            let line = text.slice(pos, lineEnd);
            if (line.endsWith('\r')) {
                line = line.slice(0, -1);
            }

            if (fenceChar) {
                const closeFenceRx = new RegExp(`^[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
                if (closeFenceRx.test(line)) {
                    fenceChar = null;
                    fenceLen = 0;
                }
            } else {
                const openFenceMatch = line.match(/^[ \t]{0,3}(`{3,}|~{3,})([^`]*)$/);
                if (openFenceMatch && !(openFenceMatch[1][0] === '`' && openFenceMatch[2].includes('`'))) {
                    fenceChar = openFenceMatch[1][0];
                    fenceLen = openFenceMatch[1].length;
                } else {
                    const headingMatch = line.match(/^([ \t]{0,3})(#{1,3})(?:[ \t]+(.*)|[ \t]*)$/);
                    if (headingMatch) {
                        const level = headingMatch[2].length;
                        const prefixMatch = line.match(/^[ \t]{0,3}#{1,3}[ \t]*/);
                        const textStart = pos + (prefixMatch ? prefixMatch[0].length : 0);
                        const rawTitle = (headingMatch[3] || '').replace(/[ \t]+#+[ \t]*$/, '').trim();
                        if (rawTitle.length > 0) {
                            headings.push({
                                level,
                                title: rawTitle,
                                lineStart: pos,
                                textStart,
                                lineEnd
                            });
                        }
                    }
                }
            }

            if (nlIdx === -1) break;
            pos = nlIdx + 1;
        }

        return headings;
    }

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
    }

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
    }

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
    }

    toggleEditorCoverTopbar() {
        this.setEditorCoverTopbar(!this.state.editorCoverTopbar, true);
    }

    setEditorCoverTopbar(enabled, persist = true) {
        const active = !!enabled;
        this.state.editorCoverTopbar = active;
        if (persist) {
            localStorage.setItem('flux-editor-cover-topbar', active ? 'true' : 'false');
        }
        this.editorUI.setCoverTopbarUI(active);
        this.scheduleRuntimeSnapshot(1000);
    }

    blurEditorSplitFocus() {
        this.editorUI.blurSplitFocus();
    }

    focusEditorOverlay(overlay) {
        if (this.pdfViewer && this.pdfViewer.blurSplitFocus) {
            this.pdfViewer.blurSplitFocus();
        }
        this.editorUI.focusOverlay(overlay);
    }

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
    }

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
    }

    countLeadingSameChar(str, ch, beforeIdx) {
        let count = 0;
        let idx = beforeIdx - 1;
        while (idx >= 0 && str[idx] === ch) {
            count++;
            idx--;
        }
        return count;
    }

    countTrailingSameChar(str, ch, afterIdx) {
        let count = 0;
        let idx = afterIdx;
        while (idx < str.length && str[idx] === ch) {
            count++;
            idx++;
        }
        return count;
    }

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
    }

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
    }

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
    }

    getSelectedLineRange(text, selStart, selEnd) {
        const lineStart = selStart > 0 ? text.lastIndexOf('\n', selStart - 1) + 1 : 0;
        const effectiveEnd = (selEnd > selStart && text[selEnd - 1] === '\n') ? selEnd - 1 : selEnd;
        const nextNl = text.indexOf('\n', effectiveEnd);
        const lineEnd = nextNl === -1 ? text.length : nextNl;
        return { lineStart, lineEnd, block: text.slice(lineStart, lineEnd) };
    }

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
    }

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
    }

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
    }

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
    }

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
    }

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
    }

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
    }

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
    }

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
    }

    createFormulaAction() {
        if (this.whiteboard) {
            const c = this.getElementColorPreset('formula');
            this.whiteboard.addFormula(c.color, c.isAuto);
            this.openFormulaEditor();
        }
    }

    openFormulaEditor() {
        const el = this.whiteboard.interaction.selectedElements[0];
        if (!el || el.type !== 'text') return;
        this.state.editingElementId = el.id;
        let content = el.content;
        if (content.startsWith('$$') && content.endsWith('$$')) {
            content = content.substring(2, content.length - 2).trim();
        }
        this.editorUI.showFormulaEditor(content);
        this.focusEditorOverlay(this.dom.formulaOverlay);

        setTimeout(() => {
            this.dom.formulaInput.focus();
            this.scheduleEditorKeyboardSync();
        }, 100);
        this.scheduleRuntimeSnapshot(1000);
    }

    saveAndCloseFormulaEditor() {
        const rawLatex = this.dom.formulaInput.value;
        const elId = this.state.editingElementId;
        if (elId && this.whiteboard) {
            const el = this.whiteboard.elements.find(e => e.id === elId);
            if (el) {
                const before = this.whiteboard.cloneCleanElement(el);
                el.content = `$$ ${rawLatex} $$`;
                if (!el.textAlign) el.textAlign = 'center';
                if (this.whiteboard.releaseRenderedImage) this.whiteboard.releaseRenderedImage(el);
                else el.renderedImage = null;
                const after = this.whiteboard.cloneCleanElement(el);
                if (before.content !== after.content || before.textAlign !== after.textAlign) {
                    this.whiteboard.recordModify([before], [after]);
                }
                if (this.whiteboard.invalidateStaticLayer) this.whiteboard.invalidateStaticLayer();
                if (this.whiteboard.invalidateSelectionLayer) this.whiteboard.invalidateSelectionLayer();
                this.whiteboard.render();
            }
        }
        this.state.editingElementId = null;
        this.editorUI.hideFormulaEditor();
        const isPdfFullOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden') && !this.pdfViewer.isSplit();
        if (!isPdfFullOpen && this.state.boardActive) {
            this.dom.toolbar.classList.remove('hidden');
        }
        this.updateEditBar();
        this.selectTool('select');
        this.scheduleAutoSave();
    }

    handleLatexButton(latex) {
        const input = this.dom.formulaInput;
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const selected = input.value.substring(start, end);
        
        let insertText = latex;
        let cursorOffset = latex.length;

        if (selected.length > 0 && latex.includes('{}')) {
            insertText = latex.replace('{}', `{${selected}}`);
            cursorOffset = insertText.length;
        } else if (latex.includes('{}')) {
            cursorOffset = latex.indexOf('{}') + 1;
        } else if (latex.includes('  ')) {
            cursorOffset = latex.indexOf('  ') + 1;
        } else if (latex.endsWith('{}')) {
            cursorOffset = latex.length - 1;
        }

        input.setRangeText(insertText, start, end, 'end');
        input.focus();
        input.setSelectionRange(start + cursorOffset, start + cursorOffset);
    }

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

    // --- UI HELPERS ---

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
        const c = v * s;
        const hh = (((h % 360) + 360) % 360) / 60;
        const x = c * (1 - Math.abs((hh % 2) - 1));
        const m = v - c;
        let r = 0, g = 0, b = 0;
        if (hh >= 0 && hh < 1) { r = c; g = x; b = 0; }
        else if (hh >= 1 && hh < 2) { r = x; g = c; b = 0; }
        else if (hh >= 2 && hh < 3) { r = 0; g = c; b = x; }
        else if (hh >= 3 && hh < 4) { r = 0; g = x; b = c; }
        else if (hh >= 4 && hh < 5) { r = x; g = 0; b = c; }
        else { r = c; g = 0; b = x; }
        const toHex = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    }

    hexToHsv(hex) {
        if (!hex || typeof hex !== 'string') return null;
        let clean = hex.trim().replace(/^#/, '');
        if (clean.length === 3) {
            clean = clean.split('').map(ch => ch + ch).join('');
        }
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
        const r = parseInt(clean.slice(0, 2), 16) / 255;
        const g = parseInt(clean.slice(2, 4), 16) / 255;
        const b = parseInt(clean.slice(4, 6), 16) / 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const d = max - min;
        let h = 0;
        if (d !== 0) {
            if (max === r) h = 60 * (((g - b) / d) % 6);
            else if (max === g) h = 60 * (((b - r) / d) + 2);
            else h = 60 * (((r - g) / d) + 4);
        }
        if (h < 0) h += 360;
        const s = max === 0 ? 0 : d / max;
        const v = max;
        return { h, s, v, hex: `#${clean.toLowerCase()}` };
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
        const isFormulaOpen = this.dom.formulaOverlay && !this.dom.formulaOverlay.classList.contains('hidden');
        if (isFormulaOpen || (isMdOpen && !this.isEditorSplit()) || (isPdfOpen && !this.pdfViewer.isSplit()) || (isMdOpen && isPdfOpen)) {
            this.ui.hideEditBar();
            return;
        }

        if (!this.whiteboard) return;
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

    // --- TOOL ACTIONS ---

    // --- COPY & PASTE SYSTEM ---

    showToast(message) {
        this.ui.showToast(message);
    }

    async copySelectedElements() {
        if (!this.whiteboard || this.whiteboard.interaction.selectedElements.length === 0) {
            this.showToast(t('app.toast.selectToCopy'));
            return;
        }

        const selected = this.whiteboard.interaction.selectedElements;
        const cleaned = selected.map(el => this.whiteboard.cleanElementForHistory(el));

        const payload = {
            type: 'flux_elements',
            version: 1,
            sourceBoardId: this.state.activeBoardId,
            timestamp: Date.now(),
            elements: JSON.parse(JSON.stringify(cleaned))
        };

        const jsonStr = JSON.stringify(payload);
        this.clipboardCache = payload;

        // Primary cross-workspace storage (robust on all mobile devices and desktop)
        try {
            localStorage.setItem('flux_clipboard_data', jsonStr);
        } catch (e) {
            console.warn("Could not save to localStorage:", e);
        }

        // Secondary asynchronous write to system clipboard if allowed
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try {
                await navigator.clipboard.writeText(jsonStr);
            } catch (_) {}
        }

        this.showToast(selected.length === 1 ? t('app.toast.copiedOne') : t('app.toast.copiedMany', { count: selected.length }));
    }

    async pasteElements() {
        if (!this.whiteboard || !this.state.boardActive) return;

        let clipboardReadHandled = false;

        // 1. Try rich system clipboard (supports PDF, images, Flux JSON, and plain text)
        if (navigator.clipboard && navigator.clipboard.read) {
            try {
                const clipboardItems = await navigator.clipboard.read();

                // Priority A: PDF
                for (const item of clipboardItems) {
                    const pdfType = item.types.find(type => type === 'application/pdf' || type === 'web application/pdf');
                    if (pdfType) {
                        const blob = await item.getType(pdfType);
                        await this.addPastedPdfBlob(blob);
                        return;
                    }
                }

                // Priority B: Image
                for (const item of clipboardItems) {
                    const imageType = item.types.find(type => type.startsWith('image/'));
                    if (imageType) {
                        const blob = await item.getType(imageType);
                        this.readBlobAndAddImage(blob);
                        this.showToast(t('app.toast.imagePasted'));
                        return;
                    }
                }

                // Priority C: Text (Flux elements JSON or plain text)
                for (const item of clipboardItems) {
                    if (item.types.includes('text/plain')) {
                        const textBlob = await item.getType('text/plain');
                        const text = await textBlob.text();
                        if (await this.handlePastedTextPayload(text)) {
                            return;
                        }
                    }
                }
                clipboardReadHandled = true;
            } catch (_) {
                // Clipboard read() unavailable or permission denied; try readText() or internal fallback
            }
        }

        // 2. Fallback to navigator.clipboard.readText()
        if (!clipboardReadHandled && navigator.clipboard && navigator.clipboard.readText) {
            try {
                const text = await navigator.clipboard.readText();
                if (await this.handlePastedTextPayload(text)) {
                    return;
                }
            } catch (_) {
                // Clipboard read permissions denied -> fall back to internal storage
            }
        }

        // 3. Fallback to internal Flux clipboard (localStorage / memory)
        if (this.pasteFromInternalClipboard()) {
            return;
        }

        this.showToast(t('app.toast.clipboardEmpty'));
    }

    createLineAction() {
        if(this.whiteboard){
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
        if(this.whiteboard){ 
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
            this.whiteboard.history.undoStack = []; this.whiteboard.history.redoStack = [];
            this.syncHistoryUI(); this.updateEditBar(); this.whiteboard.render();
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

    async checkForStartupUpdate() {
        if (!navigator.onLine || !('serviceWorker' in navigator)) return;

        try {
            const reg = await navigator.serviceWorker.ready;
            if (!reg) return;

            // 1. If an updated worker is already downloaded and waiting
            if (reg.waiting) {
                this.pendingWorker = reg.waiting;
                this.showUpdateModal();
                return;
            }

            // 2. Track worker if it is currently installing in the background
            if (reg.installing) {
                this.trackInstallingWorker(reg.installing);
            }

            // 3. Listen for future updates discovered
            reg.addEventListener('updatefound', () => {
                if (reg.installing) {
                    this.trackInstallingWorker(reg.installing);
                }
            });

            // 4. Query the deployed origin for updates
            await reg.update().catch(() => {});

            // Re-check if waiting was populated after update check
            if (reg.waiting) {
                this.pendingWorker = reg.waiting;
                this.showUpdateModal();
            }
        } catch (err) {
            console.debug("Startup update check skipped:", err);
        }
    }

    trackInstallingWorker(worker) {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                this.pendingWorker = worker;
                this.showUpdateModal();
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
        if (this.dom.btnUpdateConfirm) {
            this.dom.btnUpdateConfirm.disabled = true;
            this.dom.btnUpdateConfirm.innerHTML = `<span class="label">${t('modal.update.updating')}</span>`;
        }

        try {
            this._preserveSnapshotOnUnload = true;
            this.saveRuntimeSnapshot();
            this.autoSaveProject();

            let reloaded = false;
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                if (!reloaded) {
                    reloaded = true;
                    window.location.reload();
                }
            });

            if (this.pendingWorker) {
                this.pendingWorker.postMessage({ action: 'skipWaiting' });
            }

            // Fallback timeout in case controllerchange does not fire immediately
            setTimeout(async () => {
                if (!reloaded) {
                    reloaded = true;
                    if (window.caches) {
                        const keys = await caches.keys();
                        for (const key of keys) {
                            await caches.delete(key);
                        }
                    }
                    window.location.reload();
                }
            }, 600);
        } catch (e) {
            console.error("Failed to apply update:", e);
            window.location.reload();
        }
    }

    async checkForUpdatesAndKeepData() {
        if (!navigator.onLine) {
            alert(t('app.alert.offlineUpdate'));
            return;
        }

        const btn = this.dom.btnSoftUpdate;
        const originalHTML = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<span class="label">${t('app.update.updatingFiles')}</span>`;
        }

        try {
            this._preserveSnapshotOnUnload = true;
            this.saveRuntimeSnapshot();
            this.autoSaveProject();

            if (window.caches) {
                const keys = await caches.keys();
                for (const key of keys) {
                    await caches.delete(key);
                }
            }

            if (navigator.serviceWorker) {
                const regs = await navigator.serviceWorker.getRegistrations();
                for (const reg of regs) {
                    await reg.update().catch(() => {});
                }
            }

            if (btn) {
                btn.innerHTML = `<span class="label">${t('app.update.reloading')}</span>`;
            }
            setTimeout(() => {
                location.reload(true);
            }, 400);
        } catch (e) {
            console.error("Update check failed:", e);
            alert(t('app.alert.updateFailed', { error: e.message || e }));
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHTML;
            }
        }
    }

    setTopBarLayout(layout, persist = true) {
        const validLayout = layout === 'swapped' ? 'swapped' : 'default';
        this.state.topBarLayout = validLayout;
        this.ui.setTopBarLayoutUI(validLayout);
        if (persist) {
            localStorage.setItem('flux-top-bar-layout', validLayout);
        }
    }

    setTopMarginEnabled(enabled) {
        this.ui.setTopMarginEnabledUI(enabled);
        localStorage.setItem('flux-top-margin-enabled', enabled ? 'true' : 'false');
        this.refreshViewportAfterMarginChange();
    }

    setTopMarginMode(mode) {
        const validMode = (mode === 'landscape' || mode === 'both') ? mode : 'portrait';
        this.state.topMarginMode = validMode;
        this.ui.setTopMarginModeUI(validMode);
        localStorage.setItem('flux-top-margin-mode', validMode);
        this.refreshViewportAfterMarginChange();
    }

    applyEffectiveGrid(board = this.getActiveBoard()) {
        if (!this.whiteboard) return;
        const override = board && board.gridStyle ? board.gridStyle : null;
        if (override === 'none') {
            this.whiteboard.setGridEnabled(false);
        } else if (override === 'dots' || override === 'squares' || override === 'lines') {
            this.whiteboard.setGridEnabled(true);
            this.whiteboard.setGridStyle(override);
        } else {
            const globalEnabled = this.state.gridEnabled !== false;
            this.whiteboard.setGridEnabled(globalEnabled);
            if (globalEnabled) {
                this.whiteboard.setGridStyle(this.state.gridStyle || 'dots');
            }
        }
    }

    setGridEnabled(enabled) {
        const isEnabled = !!enabled;
        this.state.gridEnabled = isEnabled;
        this.ui.setGridEnabledUI(isEnabled);
        localStorage.setItem('flux-grid', isEnabled ? 'true' : 'false');
        this.applyEffectiveGrid();
    }

    setGridStyle(style) {
        const validStyle = (style === 'squares' || style === 'lines') ? style : 'dots';
        this.state.gridStyle = validStyle;
        localStorage.setItem('flux-grid-style', validStyle);

        const spacing = this.state.gridSpacings[validStyle] || (validStyle === 'lines' ? 36 : 40);
        const opacity = (this.state.gridOpacities && this.state.gridOpacities[validStyle] !== undefined)
            ? this.state.gridOpacities[validStyle]
            : 10;

        this.ui.setGridStyleUI(validStyle, spacing, opacity);
        this.applyEffectiveGrid();
    }

    setGridSpacing(val) {
        const style = this.state.gridStyle || 'dots';
        const fallback = style === 'lines' ? 36 : 40;
        const parsed = parseInt(val, 10);
        const num = Math.min(Math.max(Number.isFinite(parsed) ? parsed : fallback, 15), 150);

        this.state.gridSpacings[style] = num;
        localStorage.setItem(`flux-grid-gap-${style}`, num);

        this.ui.setGridSpacingUI(num);
        if (this.whiteboard) {
            this.whiteboard.setGridSpacing(style, num);
        }
    }

    setGridOpacity(val) {
        const style = this.state.gridStyle || 'dots';
        const fallback = 10;
        const parsed = parseInt(val, 10);
        const num = Math.min(Math.max(Number.isFinite(parsed) ? parsed : fallback, 5), 100);

        this.state.gridOpacities[style] = num;
        localStorage.setItem(`flux-grid-opacity-${style}`, num);

        this.ui.setGridOpacityUI(num);
        if (this.whiteboard) {
            this.whiteboard.setGridOpacity(style, num);
        }
    }

    setTopMarginValue(val) {
        const num = Math.min(Math.max(parseInt(val, 10) || 0, 0), 250);
        this.ui.setTopMarginValueUI(num);
        localStorage.setItem('flux-top-margin-value', num);
        this.refreshViewportAfterMarginChange();
    }

    refreshViewportAfterMarginChange() {
        if (this.whiteboard) this.whiteboard.resize();
        if (this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden')) {
            this.pdfViewer.clampPan();
            this.pdfViewer.updateTransform();
        }
    }

    syncProjectThemeColors(project) {
        if (!project || !project.boards) return;
        const autoColor = this.getAutoColor();
        project.boards.forEach(board => {
            if (board.elements) {
                board.elements.forEach(el => {
                    if (el.type === 'pdf' && el.isAutoColor === undefined && !el.color) {
                        el.isAutoColor = true;
                    }
                    if (el.isAutoColor) el.color = autoColor;
                    if (el.isAutoFill) el.fillColor = autoColor;
                    if (el.type === 'text' || el.type === 'pdf') el.renderedImage = null;
                });
            }
        });
    }

    resolveIsLightTheme(mode) {
        if (window.fluxTheme) return window.fluxTheme.resolveIsLight(mode);
        return mode === 'light';
    }

    syncThemeModeButtons(mode) {
        this.ui.syncThemeModeButtons(mode);
    }

    renderUIStyleSelector() {
        this.ui.renderUIStyleSelector();
    }

    syncUIStyleButtons() {
        this.ui.syncUIStyleButtons();
    }

    setThemeMode(mode, persist = true, isInitialLoad = false) {
        const validMode = (mode === 'light' || mode === 'system') ? mode : 'dark';
        this.state.themeMode = validMode;
        this.syncThemeModeButtons(validMode);

        let isLight;
        if (window.fluxTheme) {
            isLight = window.fluxTheme.setMode(validMode, persist, true);
        } else {
            isLight = validMode === 'light';
            if (persist) localStorage.setItem('flux-theme', validMode);
            document.body.classList.toggle('light-mode', isLight);
        }

        if (isInitialLoad) {
            if (this.whiteboard && this.whiteboard.refreshThemeColors) {
                this.whiteboard.refreshThemeColors();
            }
            this.renderUIStyleSelector();
        } else {
            this.applyTheme(isLight);
            this.renderUIStyleSelector();
        }
    }

    applyTheme(isL) {
        if (window.fluxTheme) {
            window.fluxTheme.applyThemeDOM(isL);
        } else {
            document.body.classList.toggle('light-mode', isL);
        }

        const autoColor = this.getAutoColor();

        // 1. Update active whiteboard
        if (this.whiteboard) {
            this.whiteboard.updateThemeColors(isL);
        }

        // 2. Update all boards in active project
        if (this.project && this.project.boards) {
            this.project.boards.forEach(board => {
                if (board.elements) {
                    board.elements.forEach(el => {
                        if (el.isAutoColor) el.color = autoColor;
                        if (el.isAutoFill) el.fillColor = autoColor;
                        if (el.type === 'text' || el.type === 'pdf') el.renderedImage = null;
                    });
                }
            });
        }

        if (this.state.boardActive) {
            this.autoSaveProject(true);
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
        if (this.dom.formulaOverlay) this.dom.formulaOverlay.classList.add('hidden');
        this.state.editingElementId = null;
        this.closeLinkConfirmModal();
        this.updateEditorKeyboardViewport();
        this.clearRuntimeSnapshot();
        this._dirtyBoardIds.clear();
        this._deletedBoardIds.clear();
        this._projectDirty = false;
        this._projectMetaDirty = false;
        this.project = { name: "Untitled Project", boards: [], contentUpdatedAt: null, elementCount: 0 };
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
        if (!this._skipSaveOnReturn && this.state.boardActive) {
            this.saveCurrentBoardState();
            await this.autoSaveProject(true);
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
        if(!confirm(t('app.confirm.hardReset'))) return; 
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
            this.project = { name: "Untitled Project", boards: [], contentUpdatedAt: null, elementCount: 0 };
            this.savedProject = null;

            await FluxDB.deleteDatabase();
            if(navigator.serviceWorker){ 
                const rs = await navigator.serviceWorker.getRegistrations(); 
                for(let r of rs) await r.unregister(); 
            } 
            if(window.caches){ 
                const ns = await caches.keys(); 
                for(let n of ns) await caches.delete(n); 
            } 
            localStorage.clear(); 
            sessionStorage.clear(); 
            location.reload(true); 
        } catch(e){ 
            location.reload(); 
        } 
    }
}

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js')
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