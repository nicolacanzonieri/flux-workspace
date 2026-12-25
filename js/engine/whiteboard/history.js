/**
 * @object FluxWBHistory
 * @description Mixin implementing clean element cloning and command-based undo/redo history for FluxWhiteboard.
 */
window.FluxWBHistory = {
    /**
     * @method cleanElementForHistory
     * @description Strips DOM instances (Image, Canvas) and runtime flags so they never
     * serialize to empty `{}` objects or break Canvas rendering upon undo/redo.
     */
    cleanElementForHistory(el) {
        if (!el) return null;
        const copy = { ...el };
        delete copy.renderedImage;
        delete copy.renderedScale;
        delete copy.renderedCrop;
        delete copy.imgObj;
        delete copy.imgObjectUrl;
        delete copy.imgNaturalWidth;
        delete copy.imgDecodedWidth;
        delete copy.isRendering;
        delete copy.isLoadingImg;
        delete copy._bounds;
        delete copy._zIndex;
        delete copy._path2d;
        delete copy._parsedBlocks;
        delete copy._parsedContentKey;
        delete copy._linkRegions;
        delete copy._liveContent;
        delete copy._liveTextAlign;
        delete copy._liveDirty;
        delete copy._renderTicket;
        delete copy._needsRerender;
        // Never duplicate multi-megabyte base64 strings in undo/redo stack for PDFs or images
        if ((copy.type === 'pdf' || copy.type === 'image') && copy.assetId && copy.src) {
            delete copy.src;
        }
        return copy;
    },

    cloneCleanElement(el) {
        if (!el) return null;
        const copy = this.cleanElementForHistory(el);
        if (copy.type === 'line') {
            copy.p1 = { x: copy.p1.x, y: copy.p1.y };
            copy.p2 = { x: copy.p2.x, y: copy.p2.y };
        } else if (copy.type === 'pen' && Array.isArray(copy.points)) {
            const pts = new Array(copy.points.length);
            for (let i = 0; i < copy.points.length; i++) {
                pts[i] = { x: copy.points[i].x, y: copy.points[i].y };
            }
            copy.points = pts;
        } else if (copy.type === 'pdf' && Array.isArray(copy.annotations)) {
            copy.annotations = JSON.parse(JSON.stringify(copy.annotations));
        }
        return copy;
    },

    pushHistory(cmd) {
        if (!cmd) return;
        this.history.undoStack.push(cmd);
        this.history.redoStack = [];
        if (this.history.undoStack.length > this.history.maxDepth) {
            this.history.undoStack.shift();
        }
        if (window.flux) {
            window.flux.syncHistoryUI();
            if (window.flux.markContentModified) window.flux.markContentModified();
            else window.flux.scheduleAutoSave();
        }
    },

    recordAdd(elements) {
        if (!elements || elements.length === 0) return;
        const items = [];
        for (let i = 0; i < elements.length; i++) {
            const el = elements[i];
            const idx = this.elements.indexOf(el);
            if (idx !== -1) {
                items.push({ index: idx, el: this.cloneCleanElement(el) });
            }
        }
        if (items.length > 0) {
            this.pushHistory({ type: 'add', items });
        }
    },

    recordModify(beforeList, afterList) {
        if (!beforeList || !afterList || beforeList.length === 0) return;
        const items = [];
        const len = Math.min(beforeList.length, afterList.length);
        for (let i = 0; i < len; i++) {
            if (beforeList[i] && afterList[i]) {
                items.push({ before: beforeList[i], after: afterList[i] });
            }
        }
        if (items.length > 0) {
            this.pushHistory({ type: 'modify', items });
        }
    },

    recordReorder(fromIndex, toIndex) {
        if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
        this.pushHistory({ type: 'reorder', fromIndex, toIndex });
    },

    applyHistoryCommand(cmd, isUndo) {
        if (!cmd) return;

        if (cmd.type === 'add') {
            if (isUndo) {
                for (let i = cmd.items.length - 1; i >= 0; i--) {
                    const item = cmd.items[i];
                    const idx = this.elements.findIndex(e => e.id === item.el.id);
                    if (idx !== -1) {
                        const liveEl = this.elements[idx];
                        item.index = idx;
                        item.el = this.cloneCleanElement(liveEl);
                        this.removeElementFromBlocks(liveEl);
                        this.releaseElementBitmap(liveEl);
                        this.elements.splice(idx, 1);
                    }
                }
                this.updateZIndices();
            } else {
                for (let i = 0; i < cmd.items.length; i++) {
                    const item = cmd.items[i];
                    const restored = this.cloneCleanElement(item.el);
                    const insertAt = Math.min(Math.max(0, item.index), this.elements.length);
                    this.elements.splice(insertAt, 0, restored);
                    this.updateElementInBlocks(restored);
                }
                this.updateZIndices();
            }
        } else if (cmd.type === 'delete') {
            if (isUndo) {
                for (let i = cmd.items.length - 1; i >= 0; i--) {
                    const item = cmd.items[i];
                    const restored = this.cloneCleanElement(item.el);
                    const insertAt = Math.min(Math.max(0, item.index), this.elements.length);
                    this.elements.splice(insertAt, 0, restored);
                    this.updateElementInBlocks(restored);
                }
                this.updateZIndices();
            } else {
                for (let i = 0; i < cmd.items.length; i++) {
                    const item = cmd.items[i];
                    const idx = this.elements.findIndex(e => e.id === item.el.id);
                    if (idx !== -1) {
                        const liveEl = this.elements[idx];
                        item.index = idx;
                        this.removeElementFromBlocks(liveEl);
                        this.releaseElementBitmap(liveEl);
                        this.elements.splice(idx, 1);
                    }
                }
                this.updateZIndices();
            }
        } else if (cmd.type === 'modify') {
            for (let i = 0; i < cmd.items.length; i++) {
                const item = cmd.items[i];
                const target = isUndo ? item.before : item.after;
                const idx = this.elements.findIndex(e => e.id === target.id);
                if (idx !== -1) {
                    const oldEl = this.elements[idx];
                    this.removeElementFromBlocks(oldEl);
                    this.releaseElementBitmap(oldEl);
                    const restored = this.cloneCleanElement(target);
                    restored._zIndex = idx;
                    this.elements[idx] = restored;
                    this.updateElementInBlocks(restored);
                }
            }
        } else if (cmd.type === 'reorder') {
            const src = isUndo ? cmd.toIndex : cmd.fromIndex;
            const dst = isUndo ? cmd.fromIndex : cmd.toIndex;
            if (src >= 0 && src < this.elements.length && dst >= 0 && dst < this.elements.length) {
                const moved = this.elements.splice(src, 1)[0];
                this.elements.splice(dst, 0, moved);
                this.updateZIndices();
            }
        }
    },

    undo() {
        if (this.history.undoStack.length === 0) return;
        const cmd = this.history.undoStack.pop();
        this.history.redoStack.push(cmd);

        this.applyHistoryCommand(cmd, true);
        this.interaction.selectedElements = [];
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer(true);
        this.render();

        if (window.flux) {
            window.flux.syncHistoryUI();
            window.flux.updateEditBar();
            if (window.flux.markContentModified) window.flux.markContentModified();
            else window.flux.scheduleAutoSave();
        }
    },

    redo() {
        if (this.history.redoStack.length === 0) return;
        const cmd = this.history.redoStack.pop();
        this.history.undoStack.push(cmd);

        this.applyHistoryCommand(cmd, false);
        this.interaction.selectedElements = [];
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer(true);
        this.render();

        if (window.flux) {
            window.flux.syncHistoryUI();
            window.flux.updateEditBar();
            if (window.flux.markContentModified) window.flux.markContentModified();
            else window.flux.scheduleAutoSave();
        }
    }
};