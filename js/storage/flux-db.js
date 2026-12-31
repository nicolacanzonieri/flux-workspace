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
                boardIds: boards.map(b => b.id),
                workspaceState: project.workspaceState || null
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
                                boards: [],
                                workspaceState: meta.workspaceState || null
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
                                        boards: validBoards,
                                        workspaceState: meta.workspaceState || null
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
                                    : ((existing && existing.createdAt) || project.createdAt || now)),
                            workspaceState: project.workspaceState !== undefined
                                ? project.workspaceState
                                : (existing && existing.workspaceState !== undefined ? existing.workspaceState : null)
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
                            elementCount: this.countElements(orderedBoards),
                            workspaceState: node.workspaceState || null
                        };
                    };
                }
            );
        } catch (err) {
            console.warn("FluxDB loadWorkspaceProject failed:", err);
            return null;
        }
    },

    async saveWorkspaceState(workspaceId, workspaceState, activeBoardId = undefined) {
        if (!workspaceId) return false;
        try {
            await this._runTx(this.fsNodesStoreName, 'readwrite', (store) => {
                const req = store.get(workspaceId);
                req.onsuccess = () => {
                    const existing = req.result;
                    if (!existing) return;
                    existing.workspaceState = workspaceState || null;
                    if (activeBoardId !== undefined && activeBoardId !== null) {
                        existing.activeBoardId = activeBoardId;
                    }
                    store.put(existing);
                };
                return req;
            });
            return true;
        } catch (err) {
            console.warn("FluxDB saveWorkspaceState failed:", err);
            return false;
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