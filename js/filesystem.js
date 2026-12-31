/**
 * @class FluxFileSystem
 * @description Internal Virtual File System (VFS) controller for managing
 * nested folders and isolated workspaces backed by FluxDB (IndexedDB v3).
 */
class FluxFileSystem {
    constructor(app = null) {
        this.app = app;
        this.nodes = [];
        this.nodeMap = new Map();
        this.currentFolderId = null;
        this.lastActiveWorkspaceId = null;
        this.searchQuery = '';
        this.sortBy = 'updatedDesc'; // 'updatedDesc' | 'nameAsc'
        this.viewMode = 'grid'; // 'grid' | 'list'
        this._initialized = false;
    }

    _generateId(prefix) {
        return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }

    _syncNodeMap() {
        this.nodeMap.clear();
        for (const node of this.nodes) {
            if (node && node.id) {
                this.nodeMap.set(node.id, node);
            }
        }
    }

    _upsertMemoryNode(node) {
        if (!node || !node.id) return;
        const idx = this.nodes.findIndex(n => n.id === node.id);
        if (idx >= 0) {
            this.nodes[idx] = node;
        } else {
            this.nodes.push(node);
        }
        this.nodeMap.set(node.id, node);
    }

    _removeMemoryNode(nodeId) {
        this.nodes = this.nodes.filter(n => n.id !== nodeId);
        this.nodeMap.delete(nodeId);
    }

    async init() {
        await FluxDB.migrateLegacyWorkspaceIfNeeded();
        await this.refresh();
        const meta = await FluxDB.getFsMeta('vfs_state');
        if (meta) {
            const candidateFolderId = meta.currentFolderId ?? null;
            this.currentFolderId = (candidateFolderId && this.isValidFolder(candidateFolderId))
                ? candidateFolderId
                : null;
            const candidateWsId = meta.lastActiveWorkspaceId ?? null;
            this.lastActiveWorkspaceId = (candidateWsId && this.getWorkspaceNode(candidateWsId))
                ? candidateWsId
                : null;
            this.sortBy = meta.sortBy === 'nameAsc' ? 'nameAsc' : 'updatedDesc';
            this.viewMode = meta.viewMode === 'list' ? 'list' : 'grid';
        }
        this._initialized = true;
        return this.nodes;
    }

    async refresh() {
        const all = await FluxDB.getAllFsNodes();
        this.nodes = Array.isArray(all) ? all : [];
        this._syncNodeMap();
        if (this.currentFolderId && !this.isValidFolder(this.currentFolderId)) {
            this.currentFolderId = null;
        }
        if (this.lastActiveWorkspaceId && !this.getWorkspaceNode(this.lastActiveWorkspaceId)) {
            this.lastActiveWorkspaceId = null;
        }
        return this.nodes;
    }

    async _saveMeta() {
        await FluxDB.setFsMeta({
            currentFolderId: this.currentFolderId ?? null,
            lastActiveWorkspaceId: this.lastActiveWorkspaceId ?? null,
            sortBy: this.sortBy || 'updatedDesc',
            viewMode: this.viewMode || 'grid'
        }, 'vfs_state');
    }

    getNode(id) {
        if (!id) return null;
        return this.nodeMap.get(id) || null;
    }

    getFolderNode(id) {
        const node = this.getNode(id);
        return (node && node.type === 'folder') ? node : null;
    }

    getWorkspaceNode(id) {
        const node = this.getNode(id);
        return (node && node.type === 'workspace') ? node : null;
    }

    isValidFolder(id) {
        return id === null || !!this.getFolderNode(id);
    }

    async setCurrentFolder(folderId) {
        const target = (folderId && this.isValidFolder(folderId)) ? folderId : null;
        this.currentFolderId = target;
        await this._saveMeta();
        return target;
    }

    async setLastActiveWorkspace(workspaceId) {
        this.lastActiveWorkspaceId = (workspaceId && this.getWorkspaceNode(workspaceId))
            ? workspaceId
            : null;
        await this._saveMeta();
        return this.lastActiveWorkspaceId;
    }

    async setSortBy(sortBy) {
        this.sortBy = sortBy === 'nameAsc' ? 'nameAsc' : 'updatedDesc';
        await this._saveMeta();
        return this.sortBy;
    }

    async setViewMode(viewMode) {
        this.viewMode = viewMode === 'list' ? 'list' : 'grid';
        await this._saveMeta();
        return this.viewMode;
    }

    setSearchQuery(query) {
        this.searchQuery = (query || '').trim();
    }

    getUniqueName(baseName, parentId = this.currentFolderId, type = 'workspace', excludeId = null, isCopy = false) {
        const fallback = type === 'folder' ? t('fs.newFolderDefault') : t('common.untitledProject');
        const cleanBase = (baseName || fallback).trim() || fallback;
        const targetParent = parentId ?? null;

        const siblingNames = new Set(
            this.nodes
                .filter(n => (n.parentId ?? null) === targetParent && n.type === type && n.id !== excludeId)
                .map(n => (n.name || '').trim().toLowerCase())
        );

        if (!isCopy) {
            if (!siblingNames.has(cleanBase.toLowerCase())) {
                return cleanBase;
            }
            let counter = 2;
            while (siblingNames.has(`${cleanBase} (${counter})`.toLowerCase())) {
                counter++;
            }
            return `${cleanBase} (${counter})`;
        }

        const copyBase = t('fs.copySuffix', { name: cleanBase });
        if (!siblingNames.has(copyBase.toLowerCase())) {
            return copyBase;
        }
        let counter = 2;
        while (siblingNames.has(t('fs.copySuffixN', { name: cleanBase, n: counter }).toLowerCase())) {
            counter++;
        }
        return t('fs.copySuffixN', { name: cleanBase, n: counter });
    }

    async createFolder(name, parentId = this.currentFolderId) {
        const targetParent = (parentId && this.isValidFolder(parentId)) ? parentId : null;
        const folderName = this.getUniqueName(name || t('fs.newFolderDefault'), targetParent, 'folder');
        const now = Date.now();
        const node = {
            id: this._generateId('fld'),
            type: 'folder',
            parentId: targetParent,
            name: folderName,
            createdAt: now,
            updatedAt: now
        };
        await FluxDB.putFsNode(node);
        this._upsertMemoryNode(node);
        return node;
    }

    async createWorkspace(name, parentId = this.currentFolderId, initialProjectData = null) {
        const targetParent = (parentId && this.isValidFolder(parentId)) ? parentId : null;
        const wsName = this.getUniqueName(name || t('common.untitledProject'), targetParent, 'workspace');
        const wsId = this._generateId('ws');
        const now = Date.now();

        let boards;
        let activeBoardId;
        if (initialProjectData && Array.isArray(initialProjectData.boards) && initialProjectData.boards.length > 0) {
            boards = initialProjectData.boards;
            activeBoardId = (initialProjectData.activeBoardId && boards.some(b => b.id === initialProjectData.activeBoardId))
                ? initialProjectData.activeBoardId
                : boards[0].id;
        } else {
            const initialBoardId = Date.now();
            const initialBoard = {
                id: initialBoardId,
                name: t('common.initialBoard'),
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
            boards = [initialBoard];
            activeBoardId = initialBoardId;
        }

        const elementCount = FluxDB.countElements(boards);
        const contentUpdatedAt = (initialProjectData && typeof initialProjectData.contentUpdatedAt === 'number' && initialProjectData.contentUpdatedAt > 0)
            ? initialProjectData.contentUpdatedAt
            : now;

        const workspaceState = (initialProjectData && initialProjectData.workspaceState)
            ? JSON.parse(JSON.stringify(initialProjectData.workspaceState))
            : null;

        const node = {
            id: wsId,
            type: 'workspace',
            parentId: targetParent,
            name: wsName,
            activeBoardId,
            boardIds: boards.map(b => b.id),
            boardCount: boards.length,
            elementCount,
            createdAt: now,
            updatedAt: now,
            contentUpdatedAt,
            workspaceState
        };

        await FluxDB.putFsNode(node);
        const saved = await FluxDB.saveWorkspaceProject(wsId, {
            id: wsId,
            parentId: targetParent,
            name: wsName,
            activeBoardId,
            boards,
            createdAt: now,
            contentUpdatedAt,
            elementCount,
            workspaceState
        }, null, null);

        if (!saved) {
            await FluxDB.deleteWorkspaceStorage(wsId);
            return null;
        }

        const storedNode = (await FluxDB.getFsNode(wsId)) || node;
        this._upsertMemoryNode(storedNode);
        return storedNode;
    }

    async renameNode(nodeId, newName) {
        const node = this.getNode(nodeId);
        const trimmed = (newName || '').trim();
        if (!node || !trimmed) return null;

        const uniqueName = this.getUniqueName(trimmed, node.parentId ?? null, node.type, node.id);
        const updated = {
            ...node,
            name: uniqueName,
            updatedAt: Date.now()
        };

        await FluxDB.putFsNode(updated);
        this._upsertMemoryNode(updated);

        if (node.type === 'workspace' && this.app && this.app.state && this.app.state.activeWorkspaceId === nodeId) {
            if (this.app.project) {
                this.app.project.name = uniqueName;
            }
            this.app._projectMetaDirty = true;
            if (typeof this.app.scheduleRuntimeSnapshot === 'function') {
                this.app.scheduleRuntimeSnapshot(500);
            }
        }

        return updated;
    }

    isDescendantOrSelf(candidateParentId, folderId) {
        if (!folderId || !candidateParentId) return false;
        let cursor = candidateParentId;
        const visited = new Set();
        while (cursor) {
            if (cursor === folderId) return true;
            if (visited.has(cursor)) return true;
            visited.add(cursor);
            const node = this.getNode(cursor);
            cursor = node ? (node.parentId ?? null) : null;
        }
        return false;
    }

    async moveNode(nodeId, targetFolderId = null) {
        const node = this.getNode(nodeId);
        if (!node) return null;

        const targetParent = targetFolderId ?? null;
        if (targetParent !== null && !this.isValidFolder(targetParent)) {
            return null;
        }
        if (node.type === 'folder' && this.isDescendantOrSelf(targetParent, node.id)) {
            return null;
        }
        if ((node.parentId ?? null) === targetParent) {
            return node;
        }

        const uniqueName = this.getUniqueName(node.name, targetParent, node.type, node.id);
        const updated = {
            ...node,
            parentId: targetParent,
            name: uniqueName,
            updatedAt: Date.now()
        };

        await FluxDB.putFsNode(updated);
        this._upsertMemoryNode(updated);

        if (node.type === 'workspace' && this.app && this.app.state && this.app.state.activeWorkspaceId === node.id && this.app.project) {
            this.app.project.name = uniqueName;
            if (typeof this.app.scheduleRuntimeSnapshot === 'function') {
                this.app.scheduleRuntimeSnapshot(500);
            }
        }

        return updated;
    }

    _cloneBoardDeep(board) {
        const cloned = JSON.parse(JSON.stringify(board));
        if (Array.isArray(cloned.elements)) {
            for (const el of cloned.elements) {
                if (el) {
                    delete el.renderedImage;
                    delete el._liveContent;
                    delete el._liveTextAlign;
                    delete el._liveDirty;
                }
            }
        }
        return cloned;
    }

    async duplicateWorkspace(sourceWorkspaceId, targetParentId = null, customName = null) {
        const sourceNode = this.getWorkspaceNode(sourceWorkspaceId);
        if (!sourceNode) return null;

        if (this.app && this.app.state && this.app.state.activeWorkspaceId === sourceWorkspaceId && this.app.state.boardActive) {
            if (typeof this.app.flushActiveWorkspace === 'function') {
                await this.app.flushActiveWorkspace();
            } else if (typeof this.app.autoSaveProject === 'function') {
                await this.app.autoSaveProject(true);
            }
        }

        const sourceProject = await FluxDB.loadWorkspaceProject(sourceWorkspaceId);
        if (!sourceProject) return null;

        const resolvedParent = (targetParentId && this.isValidFolder(targetParentId)) ? targetParentId : null;
        const baseName = customName || sourceProject.name || sourceNode.name || t('common.untitledProject');
        const newName = customName
            ? this.getUniqueName(customName, resolvedParent, 'workspace', null, false)
            : this.getUniqueName(baseName, resolvedParent, 'workspace', null, true);

        const assetMap = new Map();
        const clonedBoards = [];
        for (const srcBoard of (sourceProject.boards || [])) {
            const clonedBoard = this._cloneBoardDeep(srcBoard);
            if (Array.isArray(clonedBoard.elements)) {
                for (const el of clonedBoard.elements) {
                    if ((el.type === 'pdf' || el.type === 'image') && el.assetId) {
                        let newAssetId = assetMap.get(el.assetId);
                        if (!newAssetId) {
                            newAssetId = await FluxDB.cloneAsset(el.assetId);
                            if (newAssetId) {
                                assetMap.set(el.assetId, newAssetId);
                            }
                        }
                        if (newAssetId) {
                            el.assetId = newAssetId;
                        }
                    }
                }
            }
            clonedBoards.push(clonedBoard);
        }

        const newWsId = this._generateId('ws');
        const now = Date.now();
        const activeBoardId = (sourceProject.activeBoardId && clonedBoards.some(b => b.id === sourceProject.activeBoardId))
            ? sourceProject.activeBoardId
            : (clonedBoards[0] ? clonedBoards[0].id : null);

        const elementCount = FluxDB.countElements(clonedBoards);
        const contentUpdatedAt = sourceProject.contentUpdatedAt || sourceNode.contentUpdatedAt || now;

        const workspaceState = sourceProject.workspaceState
            ? JSON.parse(JSON.stringify(sourceProject.workspaceState))
            : null;

        const newNode = {
            id: newWsId,
            type: 'workspace',
            parentId: resolvedParent,
            name: newName,
            activeBoardId,
            boardIds: clonedBoards.map(b => b.id),
            boardCount: clonedBoards.length,
            elementCount,
            createdAt: now,
            updatedAt: now,
            contentUpdatedAt,
            workspaceState
        };

        await FluxDB.putFsNode(newNode);
        const saved = await FluxDB.saveWorkspaceProject(newWsId, {
            id: newWsId,
            parentId: resolvedParent,
            name: newName,
            activeBoardId,
            boards: clonedBoards,
            createdAt: now,
            contentUpdatedAt,
            elementCount,
            workspaceState
        }, null, null);

        if (!saved) {
            await FluxDB.deleteWorkspaceStorage(newWsId);
            return null;
        }

        const storedNode = (await FluxDB.getFsNode(newWsId)) || newNode;
        this._upsertMemoryNode(storedNode);
        return storedNode;
    }

    async copyWorkspaceTo(sourceWorkspaceId, targetFolderId = null, customName = null) {
        const sourceNode = this.getWorkspaceNode(sourceWorkspaceId);
        if (!sourceNode) return null;
        const baseName = customName || sourceNode.name || t('common.untitledProject');
        const isSameParent = (sourceNode.parentId ?? null) === (targetFolderId ?? null);
        return this.duplicateWorkspace(
            sourceWorkspaceId,
            targetFolderId,
            (isSameParent && !customName) ? null : baseName
        );
    }

    async copyFolder(sourceFolderId, targetParentId = null) {
        const sourceFolder = this.getFolderNode(sourceFolderId);
        if (!sourceFolder) return null;

        const resolvedTarget = (targetParentId && this.isValidFolder(targetParentId)) ? targetParentId : null;
        if (this.isDescendantOrSelf(resolvedTarget, sourceFolderId)) {
            return null;
        }

        const isSameParent = (sourceFolder.parentId ?? null) === resolvedTarget;
        const folderName = this.getUniqueName(sourceFolder.name, resolvedTarget, 'folder', null, isSameParent);
        const now = Date.now();
        const newRootFolder = {
            id: this._generateId('fld'),
            type: 'folder',
            parentId: resolvedTarget,
            name: folderName,
            createdAt: now,
            updatedAt: now
        };

        await FluxDB.putFsNode(newRootFolder);
        this._upsertMemoryNode(newRootFolder);

        const copyChildrenRecursive = async (oldParentId, newParentId) => {
            const children = this.nodes.filter(n => (n.parentId ?? null) === oldParentId);
            for (const child of children) {
                if (child.type === 'workspace') {
                    await this.duplicateWorkspace(child.id, newParentId, child.name);
                } else if (child.type === 'folder') {
                    const childFolder = {
                        id: this._generateId('fld'),
                        type: 'folder',
                        parentId: newParentId,
                        name: child.name,
                        createdAt: Date.now(),
                        updatedAt: Date.now()
                    };
                    await FluxDB.putFsNode(childFolder);
                    this._upsertMemoryNode(childFolder);
                    await copyChildrenRecursive(child.id, childFolder.id);
                }
            }
        };

        await copyChildrenRecursive(sourceFolderId, newRootFolder.id);
        return newRootFolder;
    }

    _collectDescendantIds(folderId) {
        const folderIds = [folderId];
        const workspaceIds = [];
        const queue = [folderId];
        const visited = new Set([folderId]);

        while (queue.length > 0) {
            const currentId = queue.shift();
            for (const node of this.nodes) {
                if ((node.parentId ?? null) === currentId) {
                    if (node.type === 'folder') {
                        if (!visited.has(node.id)) {
                            visited.add(node.id);
                            folderIds.push(node.id);
                            queue.push(node.id);
                        }
                    } else if (node.type === 'workspace') {
                        workspaceIds.push(node.id);
                    }
                }
            }
        }
        return { folderIds, workspaceIds };
    }

    async deleteNode(nodeId) {
        const node = this.getNode(nodeId);
        if (!node) return false;

        let folderIdsToDelete = [];
        let workspaceIdsToDelete = [];

        if (node.type === 'workspace') {
            workspaceIdsToDelete = [node.id];
        } else {
            const collected = this._collectDescendantIds(node.id);
            folderIdsToDelete = collected.folderIds;
            workspaceIdsToDelete = collected.workspaceIds;
        }

        const deletedIdSet = new Set([...folderIdsToDelete, ...workspaceIdsToDelete]);
        const activeWsId = this.app && this.app.state ? this.app.state.activeWorkspaceId : null;
        const wasActiveDeleted = !!(activeWsId && deletedIdSet.has(activeWsId));

        if (wasActiveDeleted && this.app) {
            if (typeof this.app.closeActiveWorkspaceWithoutSave === 'function') {
                this.app.closeActiveWorkspaceWithoutSave();
            } else if (typeof this.app.returnToHome === 'function') {
                this.app._skipSaveOnReturn = true;
                await this.app.returnToHome();
                this.app._skipSaveOnReturn = false;
            }
        }

        for (const wsId of workspaceIdsToDelete) {
            await FluxDB.deleteWorkspaceStorage(wsId);
            this._removeMemoryNode(wsId);
        }
        for (const fldId of folderIdsToDelete) {
            await FluxDB.deleteFsNode(fldId);
            this._removeMemoryNode(fldId);
        }

        let metaChanged = false;
        if (this.currentFolderId && deletedIdSet.has(this.currentFolderId)) {
            this.currentFolderId = node.parentId ?? null;
            if (this.currentFolderId && !this.isValidFolder(this.currentFolderId)) {
                this.currentFolderId = null;
            }
            metaChanged = true;
        }
        if (this.lastActiveWorkspaceId && deletedIdSet.has(this.lastActiveWorkspaceId)) {
            this.lastActiveWorkspaceId = null;
            metaChanged = true;
        }
        if (metaChanged) {
            await this._saveMeta();
        }

        if (this.app && typeof this.app.cleanupUnusedAssets === 'function') {
            await this.app.cleanupUnusedAssets();
        }

        return true;
    }

    getBreadcrumbs(folderId = this.currentFolderId) {
        const crumbs = [];
        let cursor = folderId;
        const visited = new Set();
        while (cursor) {
            if (visited.has(cursor)) break;
            visited.add(cursor);
            const folder = this.getFolderNode(cursor);
            if (!folder) break;
            crumbs.unshift({ id: folder.id, name: folder.name });
            cursor = folder.parentId ?? null;
        }
        return [{ id: null, name: t('fs.home') }, ...crumbs];
    }

    getFolderStats(folderId) {
        let folderCount = 0;
        let workspaceCount = 0;
        const target = folderId ?? null;
        for (const node of this.nodes) {
            if ((node.parentId ?? null) === target) {
                if (node.type === 'folder') folderCount++;
                else if (node.type === 'workspace') workspaceCount++;
            }
        }
        return { folderCount, workspaceCount, total: folderCount + workspaceCount };
    }

    getNodePathString(nodeId) {
        const node = this.getNode(nodeId);
        if (!node) return '';
        const crumbs = this.getBreadcrumbs(node.parentId ?? null);
        return crumbs.map(c => c.name).join(' / ');
    }

    getVisibleChildren(folderId = this.currentFolderId, searchQuery = this.searchQuery, sortBy = this.sortBy) {
        const query = (searchQuery || '').trim().toLowerCase();
        const targetFolder = folderId ?? null;
        const mode = sortBy === 'nameAsc' ? 'nameAsc' : 'updatedDesc';

        let items;
        if (query.length > 0) {
            if (targetFolder === null) {
                items = this.nodes.filter(n => (n.name || '').toLowerCase().includes(query));
            } else {
                const { folderIds, workspaceIds } = this._collectDescendantIds(targetFolder);
                const allowed = new Set([...folderIds.filter(id => id !== targetFolder), ...workspaceIds]);
                items = this.nodes.filter(n => allowed.has(n.id) && (n.name || '').toLowerCase().includes(query));
            }
        } else {
            items = this.nodes.filter(n => (n.parentId ?? null) === targetFolder);
        }

        items.sort((a, b) => {
            if (a.type !== b.type) {
                return a.type === 'folder' ? -1 : 1;
            }
            if (mode === 'nameAsc') {
                return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base', numeric: true });
            }
            const tDiff = (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
            if (tDiff !== 0) return tDiff;
            return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base', numeric: true });
        });

        return items;
    }

    getFolderTreeList(excludeFolderId = null) {
        const folders = this.nodes
            .filter(n => n.type === 'folder')
            .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base', numeric: true }));

        const result = [];
        const walk = (parentId, depth) => {
            const children = folders.filter(f => (f.parentId ?? null) === parentId);
            for (const folder of children) {
                const disabled = !!(excludeFolderId && this.isDescendantOrSelf(folder.id, excludeFolderId));
                result.push({ folder, depth, disabled });
                walk(folder.id, depth + 1);
            }
        };
        walk(null, 0);
        return result;
    }
}

window.FluxFileSystem = FluxFileSystem;