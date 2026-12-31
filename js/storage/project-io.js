/**
 * @object FluxProjectIO
 * @description Mixin handling .flux/.zip/.json import, export, legacy asset migration,
 * workspace update-from-file comparison, and image/PDF file uploads for FluxApp.
 */
window.FluxProjectIO = {
    handleFileUpload(e) {
        const file = e.target.files[0];
        if (!file) return;
        this.loadProjectFile(file);
        e.target.value = "";
    },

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
    },

    async migrateLegacyEmbeddedPdfs(project) {
        return this.migrateLegacyEmbeddedAssets(project);
    },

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
    },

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
    },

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
            elementCount: incomingCount,
            workspaceState: parsed.data.workspaceState
                ? JSON.parse(JSON.stringify(parsed.data.workspaceState))
                : ((localProject && localProject.workspaceState) || null)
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
    },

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
                    elementCount: data.elementCount,
                    workspaceState: data.workspaceState || null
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
    },

    async downloadProjectZip(workspaceId = null) {
        return this.exportWorkspaceAsFlux(workspaceId);
    },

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
                elementCount,
                workspaceState: projectDataObj.workspaceState
                    ? JSON.parse(JSON.stringify(projectDataObj.workspaceState))
                    : null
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
    },

    handleImageUpload(e) {
        const file = e.target.files[0];
        if (!file) return;
        this.readBlobAndAddImage(file);
        e.target.value = "";
    },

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
};