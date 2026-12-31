/**
 * @object FluxWBRenderer
 * @description Mixin providing the 2-layer Canvas rendering pipeline, viewport resize handling,
 * grid pattern caching, selection layer caching, and primitive/PDF/text drawing for FluxWhiteboard.
 */
window.FluxWBRenderer = {
    invalidateStaticLayer() {
        this.staticCacheValid = false;
    },

    invalidateSelectionLayer(clearBuffer = false) {
        this.selectionCache.valid = false;
        if (clearBuffer && this.selectionCanvas) {
            this.selectionCanvas.width = 0;
            this.selectionCanvas.height = 0;
            this.selectionCache.bounds = null;
            this.selectionCache.fullBounds = null;
            this.selectionCache.signature = '';
        }
    },

    resetActiveStrokeBuffer() {
        if (this.activeStrokeCanvas) {
            this.activeStrokeCanvas.width = 0;
            this.activeStrokeCanvas.height = 0;
        }
        this.activeStroke.element = null;
        this.activeStroke.committedIndex = 0;
        this.activeStroke.lastPoint = null;
    },

    initActiveStrokeBuffer(el) {
        const dpr = window.devicePixelRatio || 1;
        if (this.activeStrokeCanvas.width !== this.canvas.width || this.activeStrokeCanvas.height !== this.canvas.height) {
            this.activeStrokeCanvas.width = this.canvas.width;
            this.activeStrokeCanvas.height = this.canvas.height;
        }
        this.activeStrokeCtx.setTransform(1, 0, 0, 1, 0, 0);
        this.activeStrokeCtx.clearRect(0, 0, this.activeStrokeCanvas.width, this.activeStrokeCanvas.height);
        this.activeStrokeCtx.scale(dpr, dpr);

        this.activeStroke.element = el;
        this.activeStroke.committedIndex = 0;
        this.activeStroke.lastPoint = null;
        this.activeStroke.scale = this.view.scale;
        this.activeStroke.offsetX = this.view.offsetX;
        this.activeStroke.offsetY = this.view.offsetY;
        this.activeStroke.dpr = dpr;
    },

    clearResizeTimers() {
        if (this._resizeRafId !== null && this._resizeRafId !== undefined) {
            cancelAnimationFrame(this._resizeRafId);
            this._resizeRafId = null;
        }
        if (Array.isArray(this._resizeTimers)) {
            for (let i = 0; i < this._resizeTimers.length; i++) {
                clearTimeout(this._resizeTimers[i]);
            }
            this._resizeTimers.length = 0;
        }
        if (this._resizeTimer) {
            clearTimeout(this._resizeTimer);
            this._resizeTimer = null;
        }
    },

    resize() {
        if (document.hidden || document.visibilityState === 'hidden') return;
        this.clearResizeTimers();
        this.performResize();
        // Run on next animation frame and cancellable timeouts to handle orientation animation transitions gracefully
        this._resizeRafId = requestAnimationFrame(() => {
            this._resizeRafId = null;
            this.performResize();
        });
        this._resizeTimers = [
            setTimeout(() => this.performResize(), 120),
            setTimeout(() => {
                this._resizeTimers = [];
                this.performResize();
            }, 350)
        ];
    },

    performResize(forceRedraw = false) {
        if (document.hidden || document.visibilityState === 'hidden') return;
        const dpr = window.devicePixelRatio || 1;

        // Force the layout engine to determine dimensions instead of manually feeding them
        this.canvas.style.width = '100%';
        this.canvas.style.height = '100%';

        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;

        if (width === 0 || height === 0) return;

        const targetPxW = Math.round(width * dpr);
        const targetPxH = Math.round(height * dpr);
        const logicalSizeChanged = (width !== this._lastWindowWidth || height !== this._lastWindowHeight);
        const canvasPxChanged = (this.canvas.width !== targetPxW || this.canvas.height !== targetPxH);
        const staticPxChanged = !!(this.staticCanvas && this.staticCtx && (this.staticCanvas.width !== targetPxW || this.staticCanvas.height !== targetPxH));
        const dprChanged = (this._lastDpr !== undefined && this._lastDpr !== dpr);
        const needsRealloc = canvasPxChanged || staticPxChanged || dprChanged;

        // Keep the world point currently centered on screen stationary only when logical dimensions changed
        if (logicalSizeChanged) {
            if (this._lastWindowWidth && this._lastWindowHeight) {
                const dx = (width - this._lastWindowWidth) / 2;
                const dy = (height - this._lastWindowHeight) / 2;
                this.view.offsetX += dx;
                this.view.offsetY += dy;
            }
            this._lastWindowWidth = width;
            this._lastWindowHeight = height;
        }

        if (!needsRealloc && !logicalSizeChanged) {
            if (forceRedraw) {
                if (!this.staticCacheValid || !this.staticCanvas || this.staticCanvas.width !== targetPxW || this.staticCanvas.height !== targetPxH) {
                    this.invalidateStaticLayer();
                }
                this.render();
            }
            return;
        }

        if (needsRealloc) {
            this._lastDpr = dpr;
            if (canvasPxChanged || dprChanged) {
                this.canvas.width = targetPxW;
                this.canvas.height = targetPxH;
                this.ctx.setTransform(1, 0, 0, 1, 0, 0); // Reset transform before applying new DPR scale
                this.ctx.scale(dpr, dpr);
                this.ctx.imageSmoothingEnabled = true;
            }

            if (this.staticCanvas && this.staticCtx && (staticPxChanged || dprChanged)) {
                this.staticCanvas.width = targetPxW;
                this.staticCanvas.height = targetPxH;
                this.staticCtx.setTransform(1, 0, 0, 1, 0, 0);
                this.staticCtx.scale(dpr, dpr);
                this.staticCtx.imageSmoothingEnabled = true;
            }

            this.resetActiveStrokeBuffer();
        }

        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        // Rebuild static layer and blit onto primary canvas synchronously in the same frame
        this.render();
    },

    getStaticExcludedSet() {
        const selected = this.interaction.selectedElements;
        const liveEl = (this.liveEditingElement && this.elements.includes(this.liveEditingElement))
            ? this.liveEditingElement
            : null;
        if ((!selected || selected.length === 0) && !liveEl) return null;
        const set = new Set(selected || []);
        if (liveEl) set.add(liveEl);
        return set;
    },

    setLiveEditingElement(el) {
        if (this.liveEditingElement && this.liveEditingElement !== el) {
            this.liveEditingElement._liveDirty = false;
        }
        this.liveEditingElement = (el && this.elements.includes(el)) ? el : null;
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render();
    },

    refreshLiveTextElement(el) {
        if (!el || !this.elements.includes(el)) return;
        const isLowDetail = this.view.scale < this.config.lodThreshold;
        const inView = !isLowDetail && this.isElementInView(el);

        if (!inView) {
            el._liveDirty = true;
            return;
        }

        el._liveDirty = false;
        this.renderMarkdownToImage(el);
        this.requestRender();
    },

    getExcludedSignature(excludedSet) {
        if (!excludedSet || excludedSet.size === 0) return '';
        const ids = [];
        for (const el of excludedSet) {
            ids.push(el.id);
        }
        if (ids.length > 1) ids.sort();
        return ids.join(',');
    },

    requestRender() {
        if (this._rafPending) return;
        this._rafPending = true;
        this._rafId = requestAnimationFrame(() => {
            this._rafPending = false;
            this._rafId = null;
            this.render();
        });
    },

    cancelPendingRender() {
        if (this._rafId !== null) {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
        this._rafPending = false;
    },

    render() {
        this.cancelPendingRender();
        this._renderFrameId++;
        const dpr = window.devicePixelRatio || 1;
        const logicalW = (this.canvas.width / dpr) || this._lastWindowWidth;
        const logicalH = (this.canvas.height / dpr) || this._lastWindowHeight;
        if (!logicalW || !logicalH || this.canvas.width === 0 || this.canvas.height === 0) return;

        // Elements excluded from the static cache (selected/dragged/resized elements)
        const excludedSet = this.getStaticExcludedSet();
        const excludedSignature = this.getExcludedSignature(excludedSet);
        if (excludedSignature !== this._lastExcludedSignature) {
            this.staticCacheValid = false;
            this._lastExcludedSignature = excludedSignature;
        }

        // 1. Rebuild Static Cache Layer ONLY when invalidated (pan, zoom, element add/edit/delete, theme, resize)
        if (
            !this.staticCacheValid ||
            this.staticCanvas.width !== this.canvas.width ||
            this.staticCanvas.height !== this.canvas.height
        ) {
            this.renderStaticLayer(excludedSet);
            this.staticCacheValid = true;
        }

        // 2. Blit Static Cache Layer onto the primary canvas (1:1 pixel copy, zero resampling)
        this.ctx.save();
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.drawImage(this.staticCanvas, 0, 0);
        this.ctx.restore();

        // 3. Active Interaction Layer: live stroke, selected/moving elements, marquee, indicators, HUD
        this.renderActiveLayer(excludedSet);
    },

    renderStaticLayer(excludedSet) {
        const dpr = window.devicePixelRatio || 1;
        if (this.staticCanvas.width !== this.canvas.width || this.staticCanvas.height !== this.canvas.height) {
            this.staticCanvas.width = this.canvas.width;
            this.staticCanvas.height = this.canvas.height;
        }
        this.staticCtx.setTransform(1, 0, 0, 1, 0, 0);
        this.staticCtx.scale(dpr, dpr);
        this.staticCtx.imageSmoothingEnabled = true;

        const logicalW = (this.staticCanvas.width / dpr) || this._lastWindowWidth;
        const logicalH = (this.staticCanvas.height / dpr) || this._lastWindowHeight;

        const prevCtx = this.ctx;
        this.ctx = this.staticCtx;
        try {
            // Clear exact viewport using cached theme background color
            this.ctx.fillStyle = this.themeColors.bg;
            this.ctx.fillRect(0, 0, logicalW, logicalH);

            // 1. Calculate active blocks (ON) vs inactive blocks (OFF)
            const blockState = this.updateActiveBlocks();
            this._lastBlockState = blockState;
            const activeBlocks = blockState.activeBlocks;
            this._staticRenderFrameId = this._renderFrameId;

            // 2. Render dot grid across visible viewport
            const isLowDetail = this.view.scale < this.config.lodThreshold;
            if (this.config.gridEnabled && !isLowDetail) {
                this.drawBlockGrid(blockState.visibleBounds);
            }

            // 3. Render block borders if enabled
            if (this.config.showBlockBorders) {
                this.drawBlockBorders(activeBlocks, blockState.visibleBounds);
            }

            // 4. Render all non-active/non-excluded elements belonging to active blocks
            this.drawElements(activeBlocks, excludedSet);
        } finally {
            this.ctx = prevCtx;
        }
    },

    ensureSelectionCacheLayer(cacheCandidates, isBulkSelection, hasMixedLockDrag, isLowDetail, dx, dy) {
        const dpr = window.devicePixelRatio || 1;
        const sigParts = new Array(cacheCandidates.length);
        for (let i = 0; i < cacheCandidates.length; i++) {
            sigParts[i] = cacheCandidates[i].id;
        }
        const signature = `${sigParts.join(',')}|b:${isBulkSelection ? 1 : 0}|m:${hasMixedLockDrag ? 1 : 0}|ms:${this.interaction.isMultiSelectMode ? 1 : 0}`;
        const isActivelyZooming = this.interaction.isPinching || this.interaction.isZooming;

        if (
            this.selectionCache.signature !== signature ||
            this.selectionCache.hasMixedLockDrag !== hasMixedLockDrag
        ) {
            this.selectionCache.valid = false;
        } else if (
            !isActivelyZooming &&
            (this.selectionCache.scale !== this.view.scale ||
             this.selectionCache.dpr !== dpr ||
             this.selectionCache.isLowDetail !== isLowDetail)
        ) {
            this.selectionCache.valid = false;
        }

        const logicalW = (this.canvas.width / dpr) || this._lastWindowWidth || window.innerWidth;
        const logicalH = (this.canvas.height / dpr) || this._lastWindowHeight || window.innerHeight;

        if (this.selectionCache.valid && this.selectionCache.isViewportClamped && this.selectionCache.fullBounds) {
            const vpMinX = (0 - this.view.offsetX) / this.view.scale - dx;
            const vpMaxX = (logicalW - this.view.offsetX) / this.view.scale - dx;
            const vpMinY = (0 - this.view.offsetY) / this.view.scale - dy;
            const vpMaxY = (logicalH - this.view.offsetY) / this.view.scale - dy;
            const fb = this.selectionCache.fullBounds;
            const needMinX = Math.max(fb.minX, vpMinX);
            const needMaxX = Math.min(fb.maxX, vpMaxX);
            const needMinY = Math.max(fb.minY, vpMinY);
            const needMaxY = Math.min(fb.maxY, vpMaxY);

            if (needMaxX > needMinX && needMaxY > needMinY) {
                const cb = this.selectionCache.bounds;
                if (!cb || needMinX < cb.minX - 0.5 || needMaxX > cb.maxX + 0.5 || needMinY < cb.minY - 0.5 || needMaxY > cb.maxY + 0.5) {
                    this.selectionCache.valid = false;
                }
            }
        }

        if (this.selectionCache.valid) return;

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < cacheCandidates.length; i++) {
            const b = this.getElementBounds(cacheCandidates[i]);
            if (!b) continue;
            if (b.minX < minX) minX = b.minX;
            if (b.minY < minY) minY = b.minY;
            if (b.maxX > maxX) maxX = b.maxX;
            if (b.maxY > maxY) maxY = b.maxY;
        }
        if (minX === Infinity) {
            this.selectionCache.valid = false;
            return;
        }

        const screenPadWorld = (!isBulkSelection ? (this.config.handleRadius + 10) : 6) / Math.max(0.1, this.view.scale);
        const fullBounds = {
            minX: minX - screenPadWorld,
            minY: minY - screenPadWorld,
            maxX: maxX + screenPadWorld,
            maxY: maxY + screenPadWorld
        };

        const isMobile = this.isMobileOrLowMem();
        const maxDim = isMobile ? 2048 : 3072;
        const maxPixels = isMobile ? (1024 * 1024) : (2 * 1024 * 1024);
        const desiredScale = this.view.scale * dpr;

        const fullW = fullBounds.maxX - fullBounds.minX;
        const fullH = fullBounds.maxY - fullBounds.minY;
        const fullReqW = fullW * desiredScale;
        const fullReqH = fullH * desiredScale;

        let isViewportClamped = false;
        let targetBounds = fullBounds;
        let rasterScale = desiredScale;

        if (fullReqW > maxDim || fullReqH > maxDim || (Math.ceil(fullReqW) * Math.ceil(fullReqH)) > maxPixels) {
            isViewportClamped = true;
            const vpMinX = (0 - this.view.offsetX) / this.view.scale - dx;
            const vpMaxX = (logicalW - this.view.offsetX) / this.view.scale - dx;
            const vpMinY = (0 - this.view.offsetY) / this.view.scale - dy;
            const vpMaxY = (logicalH - this.view.offsetY) / this.view.scale - dy;
            const vpW = Math.max(1, vpMaxX - vpMinX);
            const vpH = Math.max(1, vpMaxY - vpMinY);

            const tMinX = Math.max(fullBounds.minX, vpMinX - vpW * 0.35);
            const tMaxX = Math.min(fullBounds.maxX, vpMaxX + vpW * 0.35);
            const tMinY = Math.max(fullBounds.minY, vpMinY - vpH * 0.35);
            const tMaxY = Math.min(fullBounds.maxY, vpMaxY + vpH * 0.35);

            if (tMaxX <= tMinX || tMaxY <= tMinY) {
                this.selectionCache = {
                    valid: true,
                    signature,
                    bounds: null,
                    fullBounds,
                    scale: this.view.scale,
                    dpr,
                    rasterScale,
                    pxW: 0,
                    pxH: 0,
                    isLowDetail,
                    isViewportClamped: true,
                    hasMixedLockDrag
                };
                return;
            }

            targetBounds = { minX: tMinX, minY: tMinY, maxX: tMaxX, maxY: tMaxY };
            const tW = targetBounds.maxX - targetBounds.minX;
            const tH = targetBounds.maxY - targetBounds.minY;
            const tReqW = tW * desiredScale;
            const tReqH = tH * desiredScale;

            if (tReqW > maxDim || tReqH > maxDim || (Math.ceil(tReqW) * Math.ceil(tReqH)) > maxPixels) {
                const dimFactor = Math.min(maxDim / Math.max(1, tReqW), maxDim / Math.max(1, tReqH));
                const areaFactor = Math.sqrt(maxPixels / Math.max(1, tReqW * tReqH));
                const clampFactor = Math.min(1, dimFactor, areaFactor) * 0.998;
                rasterScale = desiredScale * clampFactor;
            }
        }

        const worldW = Math.max(0.001, targetBounds.maxX - targetBounds.minX);
        const worldH = Math.max(0.001, targetBounds.maxY - targetBounds.minY);
        const pxW = Math.max(1, Math.min(maxDim, Math.ceil(worldW * rasterScale)));
        const pxH = Math.max(1, Math.min(maxDim, Math.ceil(worldH * rasterScale)));

        if (this.selectionCanvas.width !== pxW || this.selectionCanvas.height !== pxH) {
            this.selectionCanvas.width = pxW;
            this.selectionCanvas.height = pxH;
        }

        const sCtx = this.selectionCtx;
        const pixelScale = rasterScale / this.view.scale;
        sCtx.setTransform(1, 0, 0, 1, 0, 0);
        sCtx.clearRect(0, 0, pxW, pxH);
        sCtx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
        sCtx.imageSmoothingEnabled = true;

        const ordered = cacheCandidates.length > 1
            ? [...cacheCandidates].sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0))
            : cacheCandidates;

        const prevCtx = this.ctx;
        const prevOffX = this.view.offsetX;
        const prevOffY = this.view.offsetY;
        this.ctx = sCtx;
        this.view.offsetX = -targetBounds.minX * this.view.scale;
        this.view.offsetY = -targetBounds.minY * this.view.scale;
        this._isBuildingSelectionCache = true;
        try {
            const showSel = !isBulkSelection;
            for (let i = 0; i < ordered.length; i++) {
                const el = ordered[i];
                if (isViewportClamped) {
                    const b = this.getElementBounds(el);
                    if (b && (b.maxX < targetBounds.minX || b.minX > targetBounds.maxX || b.maxY < targetBounds.minY || b.minY > targetBounds.maxY)) {
                        continue;
                    }
                }
                this.renderSingleElement(el, isLowDetail, showSel);
            }
        } finally {
            this._isBuildingSelectionCache = false;
            this.ctx = prevCtx;
            this.view.offsetX = prevOffX;
            this.view.offsetY = prevOffY;
        }

        this.selectionCache = {
            valid: true,
            signature,
            bounds: targetBounds,
            fullBounds,
            scale: this.view.scale,
            dpr,
            rasterScale,
            pxW,
            pxH,
            isLowDetail,
            isViewportClamped,
            hasMixedLockDrag
        };
    },

    renderActiveLayer(excludedSet) {
        const isLowDetail = this.view.scale < this.config.lodThreshold;

        // 1. Render selected / dragged / resized / live-edited elements on top of the static cache
        const selected = this.interaction.selectedElements;
        const isBulkSelection = selected.length > this.config.bulkSelectionThreshold;
        const liveEl = (this.liveEditingElement && this.elements.includes(this.liveEditingElement))
            ? this.liveEditingElement
            : null;

        let totalPenPoints = 0;
        let hasLocked = false;
        let hasUnlocked = false;
        const nonLiveSelected = [];
        for (let i = 0; i < selected.length; i++) {
            const el = selected[i];
            if (el === liveEl) continue;
            nonLiveSelected.push(el);
            if (el.locked) hasLocked = true;
            else hasUnlocked = true;
            if (el.type === 'pen' && el.points) {
                totalPenPoints += el.points.length;
            }
        }

        const hasMixedLockDrag = !!(this.interaction.isDraggingElements && hasLocked && hasUnlocked);
        const cacheCandidates = hasMixedLockDrag
            ? nonLiveSelected.filter(el => !el.locked)
            : nonLiveSelected;

        const useSelectionCache = !this.interaction.isDrawingPath && cacheCandidates.length > 0 && (
            selected.length > 8 ||
            totalPenPoints > 300 ||
            (this.interaction.isDraggingElements && selected.length > 1)
        );

        if (excludedSet && excludedSet.size > 0) {
            const selectedSet = new Set(selected);
            const dragOffset = this.interaction.dragOffset;
            const dx = (this.interaction.isDraggingElements && dragOffset) ? dragOffset.x : 0;
            const dy = (this.interaction.isDraggingElements && dragOffset) ? dragOffset.y : 0;
            const hasDragOffset = (dx !== 0 || dy !== 0);

            if (useSelectionCache) {
                const cacheSet = new Set(cacheCandidates);

                // Render stationary excluded items (e.g. locked items during mixed drag, or liveEditingElement)
                const uncached = [];
                for (const el of excludedSet) {
                    if (!cacheSet.has(el)) uncached.push(el);
                }
                if (uncached.length > 1) {
                    uncached.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
                }
                for (let i = 0; i < uncached.length; i++) {
                    const el = uncached[i];
                    if (this.interaction.isDrawingPath && el === this.interaction.draggedElement) continue;
                    if (el.locked && this.isElementInView(el)) {
                        this.renderSingleElement(el, isLowDetail, !isBulkSelection && selectedSet.has(el));
                    }
                }

                this.ensureSelectionCacheLayer(cacheCandidates, isBulkSelection, hasMixedLockDrag, isLowDetail, dx, dy);
                if (this.selectionCache.valid && this.selectionCache.bounds && this.selectionCanvas.width > 0 && this.selectionCanvas.height > 0) {
                    const cb = this.selectionCache.bounds;
                    const blitWorldW = this.selectionCache.pxW / this.selectionCache.rasterScale;
                    const blitWorldH = this.selectionCache.pxH / this.selectionCache.rasterScale;
                    const sx = (cb.minX + dx) * this.view.scale + this.view.offsetX;
                    const sy = (cb.minY + dy) * this.view.scale + this.view.offsetY;
                    const sw = blitWorldW * this.view.scale;
                    const sh = blitWorldH * this.view.scale;
                    this.ctx.drawImage(this.selectionCanvas, sx, sy, sw, sh);
                }

                for (let i = 0; i < uncached.length; i++) {
                    const el = uncached[i];
                    if (el.locked) continue;
                    if (this.interaction.isDrawingPath && el === this.interaction.draggedElement) continue;
                    const elDx = (hasDragOffset && selectedSet.has(el)) ? dx : 0;
                    const elDy = (hasDragOffset && selectedSet.has(el)) ? dy : 0;
                    if (this.isElementInView(el, null, null, elDx, elDy)) {
                        const showSel = !isBulkSelection && selectedSet.has(el);
                        if (elDx !== 0 || elDy !== 0) {
                            this.ctx.save();
                            this.ctx.translate(elDx * this.view.scale, elDy * this.view.scale);
                            this.renderSingleElement(el, isLowDetail, showSel);
                            this.ctx.restore();
                        } else {
                            this.renderSingleElement(el, isLowDetail, showSel);
                        }
                    }
                }
            } else {
                if (this.selectionCanvas && this.selectionCanvas.width > 0) {
                    this.invalidateSelectionLayer(true);
                }
                const activeSelected = Array.from(excludedSet);
                if (activeSelected.length > 1) {
                    activeSelected.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
                }
                for (let i = 0; i < activeSelected.length; i++) {
                    const el = activeSelected[i];
                    if (this.interaction.isDrawingPath && el === this.interaction.draggedElement) continue;
                    const elDx = (!el.locked && hasDragOffset && selectedSet.has(el)) ? dx : 0;
                    const elDy = (!el.locked && hasDragOffset && selectedSet.has(el)) ? dy : 0;
                    if (this.isElementInView(el, null, null, elDx, elDy)) {
                        const showSel = !isBulkSelection && selectedSet.has(el);
                        if (elDx !== 0 || elDy !== 0) {
                            this.ctx.save();
                            this.ctx.translate(elDx * this.view.scale, elDy * this.view.scale);
                            this.renderSingleElement(el, isLowDetail, showSel);
                            this.ctx.restore();
                        } else {
                            this.renderSingleElement(el, isLowDetail, showSel);
                        }
                    }
                }
            }
        } else if (this.selectionCanvas && this.selectionCanvas.width > 0) {
            this.invalidateSelectionLayer(true);
        }

        if (isBulkSelection || (this.interaction.isMultiSelectMode && selected.length > 0)) {
            this.drawGroupSelectionBox(this.interaction.selectedElements);
        }

        // 2. Render active pen stroke incrementally
        if (this.interaction.isDrawingPath && this.interaction.draggedElement) {
            this.drawIncrementalPenStroke(this.interaction.draggedElement);
        }

        // 2B. Render active highlighter live preview
        if (this.interaction.isDrawingHighlight && this.interaction.highlightDraft) {
            const draft = this.interaction.highlightDraft;
            const autoColor = this.themeColors.autoColor;
            const fillColor = draft.isAutoColor ? autoColor : (draft.color || '#facc15');

            const previewRects = (draft.highlightMode === 'text')
                ? (Array.isArray(draft.rects) ? draft.rects : [])
                : ((draft.width > 0 && draft.height > 0) ? [draft] : []);

            if (previewRects.length > 0) {
                this.ctx.save();
                for (let i = 0; i < previewRects.length; i++) {
                    const pr = previewRects[i];
                    if (pr.width <= 0 || pr.height <= 0) continue;
                    const sPos = this.worldToScreen(pr.x, pr.y);
                    const sW = pr.width * this.view.scale;
                    const sH = pr.height * this.view.scale;
                    const radius = Math.min(6 * this.view.scale, sW * 0.2, sH * 0.2);

                    this.ctx.beginPath();
                    if (typeof this.ctx.roundRect === 'function' && radius > 0.5) {
                        this.ctx.roundRect(sPos.x, sPos.y, sW, sH, radius);
                    } else {
                        this.ctx.rect(sPos.x, sPos.y, sW, sH);
                    }
                    this.ctx.globalAlpha = draft.opacity;
                    this.ctx.fillStyle = fillColor;
                    this.ctx.fill();

                    this.ctx.globalAlpha = Math.min(1, draft.opacity + 0.35);
                    this.ctx.strokeStyle = fillColor;
                    this.ctx.lineWidth = 1;
                    this.ctx.setLineDash([4, 4]);
                    this.ctx.stroke();
                }
                this.ctx.restore();
            }
        }

        // 2C. Render long-press selection progress ring
        if (this.interaction.longPress && !this.interaction.longPress.triggered) {
            const lp = this.interaction.longPress;
            const mode = lp.indicatorMode || this.config.longPressIndicatorMode || 'fade';
            if (mode !== 'none') {
                const elapsed = Date.now() - lp.startTime;
                const graceDelay = mode === 'instant' ? 0 : Math.min(80, Math.round(lp.delay * 0.25));
                if (elapsed >= graceDelay) {
                    let alpha = 1;
                    if (mode === 'fade') {
                        const fadeEnd = lp.delay * 0.75;
                        const fadeDuration = Math.max(1, fadeEnd - graceDelay);
                        const t = Math.min(1, (elapsed - graceDelay) / fadeDuration);
                        alpha = t * t;
                    }
                    const progress = Math.min(1, (elapsed - graceDelay) / Math.max(1, lp.delay - graceDelay));
                    const sp = this.worldToScreen(lp.startWorld.x, lp.startWorld.y);
                    const radius = 22;
                    this.ctx.save();
                    this.ctx.globalAlpha = alpha;
                    this.ctx.beginPath();
                    this.ctx.arc(sp.x, sp.y, radius, 0, Math.PI * 2);
                    this.ctx.strokeStyle = this.themeColors.lpTrack;
                    this.ctx.lineWidth = 3;
                    this.ctx.stroke();

                    if (progress > 0) {
                        this.ctx.beginPath();
                        this.ctx.arc(sp.x, sp.y, radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
                        this.ctx.strokeStyle = this.themeColors.accent;
                        this.ctx.lineWidth = 3.5;
                        this.ctx.lineCap = 'round';
                        this.ctx.stroke();
                    }
                    this.ctx.restore();
                }
            }
        }

        // 3. Render marquee selection box
        this.drawSelectionMarquee();

        // 4. Render magnetic snap indicator
        if (this.interaction.snappedPoint) {
            const sp = this.worldToScreen(this.interaction.snappedPoint.x, this.interaction.snappedPoint.y);
            this.ctx.save();
            this.ctx.beginPath();
            this.ctx.arc(sp.x, sp.y, 8, 0, Math.PI * 2);
            this.ctx.fillStyle = this.themeColors.snapFill;
            this.ctx.fill();
            this.ctx.strokeStyle = this.themeColors.snapStroke;
            this.ctx.lineWidth = 2;
            this.ctx.stroke();
            this.ctx.restore();
        }

        // 5. Stroke eraser contact indicator
        if (this.interaction.isErasingPath && this.interaction.eraserCursorWorld) {
            const ep = this.worldToScreen(this.interaction.eraserCursorWorld.x, this.interaction.eraserCursorWorld.y);
            this.ctx.save();
            this.ctx.beginPath();
            this.ctx.arc(ep.x, ep.y, 12, 0, Math.PI * 2);
            this.ctx.fillStyle = this.themeColors.eraserFill;
            this.ctx.fill();
            this.ctx.strokeStyle = this.themeColors.eraserStroke;
            this.ctx.lineWidth = 1.5;
            this.ctx.stroke();
            this.ctx.restore();
        }

        // 6. Real-time spatial monitor HUD
        if (this.config.showBlockBorders && this._lastBlockState) {
            const bs = this._lastBlockState;
            this.drawBlockHUD(bs.activeBlocks.length, bs.inactiveCount, bs.emptyVisibleCount);
        }
    },

    drawIncrementalPenStroke(el) {
        if (!el || !el.points || el.points.length === 0) return;
        const pts = el.points;
        const autoColor = this.themeColors.autoColor;
        const strokeColor = el.isAutoColor ? autoColor : (el.color || autoColor);
        const lineW = (el.strokeWidth || el.width || 3) * this.view.scale;

        const elOpacity = (typeof el.opacity === 'number' && Number.isFinite(el.opacity))
            ? Math.min(1, Math.max(0.05, el.opacity))
            : 1;

        // Dashed/dotted or semi-transparent strokes render as a single unified path so opacity never compounds at overlaps
        if (elOpacity < 0.999 || el.dashStyle === 'dashed' || el.dashStyle === 'dotted') {
            this.renderSingleElement(el, false, false);
            return;
        }

        // Single dot before stroke moves
        if (pts.length === 1) {
            const s0 = this.worldToScreen(pts[0].x, pts[0].y);
            const r = Math.max(0.5, lineW / 2);
            this.ctx.save();
            this.ctx.beginPath();
            this.ctx.arc(s0.x, s0.y, r, 0, Math.PI * 2);
            this.ctx.fillStyle = strokeColor;
            this.ctx.fill();
            this.ctx.restore();
            return;
        }

        // If viewport or DPR changed mid-stroke, reset incremental buffer so it catches up cleanly
        const dpr = window.devicePixelRatio || 1;
        if (
            this.activeStroke.element !== el ||
            this.activeStroke.scale !== this.view.scale ||
            this.activeStroke.offsetX !== this.view.offsetX ||
            this.activeStroke.offsetY !== this.view.offsetY ||
            this.activeStroke.dpr !== dpr ||
            this.activeStrokeCanvas.width !== this.canvas.width ||
            this.activeStrokeCanvas.height !== this.canvas.height
        ) {
            this.initActiveStrokeBuffer(el);
        }

        // Commit only newly finalized quadratic Bezier segments (1..pts.length-2) onto activeStrokeCanvas
        if (pts.length >= 3 && this.activeStroke.committedIndex < pts.length - 2) {
            const aCtx = this.activeStrokeCtx;
            aCtx.save();
            aCtx.strokeStyle = strokeColor;
            aCtx.lineWidth = lineW;
            aCtx.lineCap = 'round';
            aCtx.lineJoin = 'round';
            aCtx.beginPath();

            let startIdx = Math.max(1, this.activeStroke.committedIndex + 1);
            let prevEnd = (startIdx === 1)
                ? this.worldToScreen(pts[0].x, pts[0].y)
                : this.activeStroke.lastPoint;

            aCtx.moveTo(prevEnd.x, prevEnd.y);
            for (let i = startIdx; i < pts.length - 1; i++) {
                const pCurr = this.worldToScreen(pts[i].x, pts[i].y);
                const pNext = this.worldToScreen(pts[i + 1].x, pts[i + 1].y);
                const midX = (pCurr.x + pNext.x) / 2;
                const midY = (pCurr.y + pNext.y) / 2;
                aCtx.quadraticCurveTo(pCurr.x, pCurr.y, midX, midY);
                this.activeStroke.lastPoint = { x: midX, y: midY };
                this.activeStroke.committedIndex = i;
            }
            aCtx.stroke();
            aCtx.restore();
        }

        // Blit committed stroke buffer 1:1 onto main canvas
        if (this.activeStroke.committedIndex >= 1) {
            this.ctx.save();
            this.ctx.setTransform(1, 0, 0, 1, 0, 0);
            this.ctx.drawImage(this.activeStrokeCanvas, 0, 0);
            this.ctx.restore();
        }

        // Draw only the transient tail from last committed midpoint (or p0) to the newest point
        const tailStart = (this.activeStroke.committedIndex >= 1 && this.activeStroke.lastPoint)
            ? this.activeStroke.lastPoint
            : this.worldToScreen(pts[0].x, pts[0].y);
        const sLast = this.worldToScreen(pts[pts.length - 1].x, pts[pts.length - 1].y);

        this.ctx.save();
        this.ctx.strokeStyle = strokeColor;
        this.ctx.lineWidth = lineW;
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';
        this.ctx.beginPath();
        this.ctx.moveTo(tailStart.x, tailStart.y);
        this.ctx.lineTo(sLast.x, sLast.y);
        this.ctx.stroke();
        this.ctx.restore();
    },

    drawBlockGrid(visibleBounds) {
        // Disappear if zoom optimization threshold is exceeded
        if (this.view.scale < this.config.lodThreshold) return;

        const gridStyle = this.config.gridStyle || 'dots';
        const gap = (this.config.gridSpacings && this.config.gridSpacings[gridStyle]) || this.config.dotGap || 40;
        const screenGap = gap * this.view.scale;
        if (screenGap < 8) return; // Prevent dense moire patterns

        const dpr = window.devicePixelRatio || 1;
        const defaultOpacity = gridStyle === 'dots' ? 30 : 15;
        const opacityPct = (this.config.gridOpacities && this.config.gridOpacities[gridStyle] !== undefined)
            ? this.config.gridOpacities[gridStyle]
            : defaultOpacity;
        const alpha = Math.min(1, Math.max(0.05, opacityPct / 100));
        const rgb = this.themeColors.gridRgb || (this.themeColors.isLight ? '0, 0, 0' : '255, 255, 255');
        const activeColor = `rgba(${rgb}, ${alpha})`;
        const cache = this._gridPatternCache;

        if (
            !cache.pattern ||
            cache.gridStyle !== gridStyle ||
            cache.scale !== this.view.scale ||
            cache.dpr !== dpr ||
            cache.color !== activeColor ||
            cache.dotGap !== gap ||
            cache.dotRadius !== this.config.dotRadius
        ) {
            const physicalGap = screenGap * dpr;
            let gridCount = 1;
            if (physicalGap < 24) gridCount = 4;
            else if (physicalGap < 56) gridCount = 2;

            const cellPx = Math.min(256, Math.max(4, Math.round(physicalGap)));
            const tilePx = cellPx * gridCount;
            const patternScale = screenGap / cellPx;

            if (!cache.canvas) {
                cache.canvas = document.createElement('canvas');
            }
            cache.canvas.width = tilePx;
            cache.canvas.height = tilePx;

            const tileCtx = cache.canvas.getContext('2d');
            tileCtx.clearRect(0, 0, tilePx, tilePx);
            tileCtx.fillStyle = activeColor;

            if (gridStyle === 'dots') {
                const dotRadius = this.config.dotRadius * Math.sqrt(this.view.scale);
                const tileDotRadius = dotRadius / patternScale;

                if (tileDotRadius <= 1.1) {
                    const size = Math.max(1, tileDotRadius * 2);
                    const half = size / 2;
                    for (let ix = 0; ix < gridCount; ix++) {
                        const cx = (ix + 0.5) * cellPx;
                        for (let iy = 0; iy < gridCount; iy++) {
                            const cy = (iy + 0.5) * cellPx;
                            tileCtx.fillRect(cx - half, cy - half, size, size);
                        }
                    }
                } else {
                    tileCtx.beginPath();
                    for (let ix = 0; ix < gridCount; ix++) {
                        const cx = (ix + 0.5) * cellPx;
                        for (let iy = 0; iy < gridCount; iy++) {
                            const cy = (iy + 0.5) * cellPx;
                            tileCtx.moveTo(cx + tileDotRadius, cy);
                            tileCtx.arc(cx, cy, tileDotRadius, 0, Math.PI * 2);
                        }
                    }
                    tileCtx.fill();
                }
            } else {
                const lineThickness = Math.max(1 / (patternScale * dpr), 0.9 / patternScale);
                const half = lineThickness / 2;

                if (gridStyle === 'squares') {
                    for (let ix = 0; ix < gridCount; ix++) {
                        const cx = (ix + 0.5) * cellPx;
                        tileCtx.fillRect(cx - half, 0, lineThickness, tilePx);
                    }
                }
                for (let iy = 0; iy < gridCount; iy++) {
                    const cy = (iy + 0.5) * cellPx;
                    tileCtx.fillRect(0, cy - half, tilePx, lineThickness);
                }
            }

            cache.pattern = this.ctx.createPattern(cache.canvas, 'repeat');
            cache.gridStyle = gridStyle;
            cache.scale = this.view.scale;
            cache.dpr = dpr;
            cache.color = activeColor;
            cache.dotGap = gap;
            cache.dotRadius = this.config.dotRadius;
            cache.cellPx = cellPx;
            cache.gridCount = gridCount;
        }

        if (!cache.pattern) return;

        const patternScale = screenGap / cache.cellPx;
        const tileScreenSize = cache.gridCount * screenGap;
        const rawX = this.view.offsetX - 0.5 * screenGap;
        const rawY = this.view.offsetY - 0.5 * screenGap;
        const originX = ((rawX % tileScreenSize) + tileScreenSize) % tileScreenSize - tileScreenSize;
        const originY = ((rawY % tileScreenSize) + tileScreenSize) % tileScreenSize - tileScreenSize;

        const logicalW = (this.canvas.width / dpr) || this._lastWindowWidth;
        const logicalH = (this.canvas.height / dpr) || this._lastWindowHeight;
        const pad = 2 / patternScale;

        this.ctx.save();
        this.ctx.translate(originX, originY);
        this.ctx.scale(patternScale, patternScale);
        this.ctx.fillStyle = cache.pattern;
        this.ctx.fillRect(
            -originX / patternScale - pad,
            -originY / patternScale - pad,
            logicalW / patternScale + pad * 2,
            logicalH / patternScale + pad * 2
        );
        this.ctx.restore();
    },

    drawBlockBorders(activeBlocks, visibleBounds) {
        if (!this.config.showBlockBorders) return;

        const bs = this.config.blockSize;
        const activeMap = new Map();
        for (let i = 0; i < activeBlocks.length; i++) {
            activeMap.set(activeBlocks[i].id, activeBlocks[i]);
        }

        const { minBx, maxBx, minBy, maxBy } = visibleBounds;

        this.ctx.save();

        for (let bx = minBx; bx <= maxBx; bx++) {
            for (let by = minBy; by <= maxBy; by++) {
                const key = this.getBlockKey(bx, by);
                const block = activeMap.get(key);
                const screenPos = this.worldToScreen(bx * bs, by * bs);
                const sW = bs * this.view.scale;
                const sH = bs * this.view.scale;

                if (block && block.elements && block.elements.size > 0) {
                    this.ctx.fillStyle = this.themeColors.blockFill;
                    this.ctx.fillRect(screenPos.x, screenPos.y, sW, sH);

                    this.ctx.strokeStyle = this.themeColors.blockBorder;
                    this.ctx.lineWidth = 1.5;
                    this.ctx.setLineDash([5, 5]);
                    this.ctx.strokeRect(screenPos.x, screenPos.y, sW, sH);

                    this.ctx.font = '10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
                    this.ctx.fillStyle = this.themeColors.selectionColor;
                    const count = block.elements.size;
                    const unitWord = typeof window.t === 'function'
                        ? window.t(count === 1 ? 'canvas.hud.blockItemOne' : 'canvas.hud.blockItemMany')
                        : (count === 1 ? 'item' : 'items');
                    const label = `[ ${bx},${by} ]  ·  ${count} ${unitWord}`;
                    this.ctx.fillText(label, screenPos.x + 8, screenPos.y + 16);
                } else {
                    this.ctx.strokeStyle = this.themeColors.blockEmptyBorder;
                    this.ctx.lineWidth = 1;
                    this.ctx.setLineDash([3, 6]);
                    this.ctx.strokeRect(screenPos.x, screenPos.y, sW, sH);
                }
            }
        }

        this.ctx.restore();
    },

    drawBlockHUD(activeCount, inactiveCount, emptyCount) {
        const bg = this.themeColors.hudBg;
        const border = this.themeColors.hudBorder;
        const textMain = this.themeColors.hudText;
        const textMuted = this.themeColors.hudMuted;
        const accent = this.themeColors.hudAccent;
        const dotColor = activeCount > 0 ? this.themeColors.hudDotActive : this.themeColors.hudDotIdle;

        const renderedEl = this.metrics.renderedElements;
        const culledEl = this.metrics.culledElements;

        const tr = typeof window.t === 'function' ? window.t : null;
        const hudTitle = tr ? tr('canvas.hud.title') : 'SPATIAL ENGINE';
        const hudActive = tr ? tr('canvas.hud.active', { count: activeCount }) : `${activeCount} active`;
        const hudOff = tr ? tr('canvas.hud.off', { count: inactiveCount }) : `· ${inactiveCount} off`;
        const hudItems = tr ? tr('canvas.hud.items') : 'Items: ';
        const hudRendered = tr ? tr('canvas.hud.rendered', { count: renderedEl }) : `${renderedEl} rendered`;
        const hudCulled = tr ? tr('canvas.hud.culled', { count: culledEl }) : `· ${culledEl} culled`;
        const hudTotal = tr ? tr('canvas.hud.total', { count: this.elements.length }) : `(total ${this.elements.length})`;

        const padX = 14;
        const padY = 10;
        const height = 54;
        const x = 16;
        const y = this._lastWindowHeight - 80 - height;

        const dpr = window.devicePixelRatio || 1;

        this.ctx.save();
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const titleFont = '600 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        const metricFont = '500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
        const subFont = '400 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

        this.ctx.font = titleFont;
        const titleW = this.ctx.measureText(hudTitle).width;
        this.ctx.font = metricFont;
        const activeW = this.ctx.measureText(hudActive).width;
        const offW = this.ctx.measureText(hudOff).width;
        const topRowW = 13 + titleW + 10 + activeW + 6 + offW;

        this.ctx.font = subFont;
        const itemsW = this.ctx.measureText(hudItems).width;
        const renderedW = this.ctx.measureText(hudRendered).width;
        const culledW = this.ctx.measureText(hudCulled).width;
        const totalW = this.ctx.measureText(hudTotal).width;
        const subRowW = itemsW + renderedW + 5 + culledW + 5 + totalW;

        const width = Math.max(248, Math.ceil(Math.max(topRowW, subRowW) + padX * 2));

        // Backdrop panel
        this.ctx.fillStyle = bg;
        this.ctx.strokeStyle = border;
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        if (typeof this.ctx.roundRect === 'function') {
            this.ctx.roundRect(x, y, width, height, 10);
        } else {
            this.ctx.rect(x, y, width, height);
        }
        this.ctx.fill();
        this.ctx.stroke();

        // Status indicator dot
        this.ctx.beginPath();
        this.ctx.arc(x + padX + 3, y + padY + 6, 3.5, 0, Math.PI * 2);
        this.ctx.fillStyle = dotColor;
        this.ctx.fill();

        // Header
        this.ctx.font = titleFont;
        this.ctx.fillStyle = accent;
        this.ctx.fillText(hudTitle, x + padX + 13, y + padY + 9);

        // Blocks metric on the right
        let metricX = x + padX + 13 + titleW + 10;
        this.ctx.font = metricFont;
        this.ctx.fillStyle = textMain;
        this.ctx.fillText(hudActive, metricX, y + padY + 9);
        metricX += activeW + 6;
        this.ctx.fillStyle = textMuted;
        this.ctx.fillText(hudOff, metricX, y + padY + 9);

        // Subline: Element metrics
        let subX = x + padX;
        this.ctx.font = subFont;
        this.ctx.fillStyle = textMuted;
        this.ctx.fillText(hudItems, subX, y + padY + 28);
        subX += itemsW;
        this.ctx.fillStyle = textMain;
        this.ctx.fillText(hudRendered, subX, y + padY + 28);
        subX += renderedW + 5;
        this.ctx.fillStyle = textMuted;
        this.ctx.fillText(hudCulled, subX, y + padY + 28);
        subX += culledW + 5;
        this.ctx.fillText(hudTotal, subX, y + padY + 28);

        this.ctx.restore();
    },

    isElementInView(el, viewTopLeft = null, viewBottomRight = null, dx = 0, dy = 0) {
        if (!viewTopLeft || !viewBottomRight) {
            const margin = 50;
            viewTopLeft = this.screenToWorld(-margin, -margin);
            viewBottomRight = this.screenToWorld(this._lastWindowWidth + margin, this._lastWindowHeight + margin);
        }

        const bounds = this.getElementBounds(el);
        if (!bounds) return true;

        return !(bounds.maxX + dx < viewTopLeft.x || bounds.minX + dx > viewBottomRight.x ||
                 bounds.maxY + dy < viewTopLeft.y || bounds.minY + dy > viewBottomRight.y);
    },

    drawElements(activeBlocks, excludedSet = null) {
        const isLowDetail = this.view.scale < this.config.lodThreshold;
        const margin = 50;
        const viewTopLeft = this.screenToWorld(-margin, -margin);
        const viewBottomRight = this.screenToWorld(this._lastWindowWidth + margin, this._lastWindowHeight + margin);
        const activeDrawEl = this.interaction.isDrawingPath ? this.interaction.draggedElement : null;

        // Collect only unique, in-view static elements from active blocks (O(visible) instead of O(total))
        const seen = new Set();
        const visibleElements = [];
        for (let i = 0; i < activeBlocks.length; i++) {
            for (const el of activeBlocks[i].elements) {
                if (seen.has(el)) continue;
                seen.add(el);
                if (el === activeDrawEl) continue;
                if (excludedSet && excludedSet.has(el)) continue;
                if (this.isElementInView(el, viewTopLeft, viewBottomRight)) {
                    visibleElements.push(el);
                }
            }
        }

        if (visibleElements.length > 1) {
            visibleElements.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
        }

        for (let i = 0; i < visibleElements.length; i++) {
            this.renderSingleElement(visibleElements[i], isLowDetail, false);
        }

        this.evictBitmapCache();
        const extraActiveCount = (excludedSet ? excludedSet.size : 0) + (activeDrawEl ? 1 : 0);
        this.metrics.renderedElements = visibleElements.length + extraActiveCount;
        this.metrics.culledElements = Math.max(0, this.elements.length - this.metrics.renderedElements);
    },

    renderSingleElement(el, isLowDetail, isSelected) {
        this.ctx.save();

        const showIndividualSelection = isSelected && this.interaction.selectedElements.length <= this.config.bulkSelectionThreshold;
        const autoColor = this.themeColors.autoColor;
        const elOpacity = (typeof el.opacity === 'number' && Number.isFinite(el.opacity))
            ? Math.min(1, Math.max(0.05, el.opacity))
            : 1;

        // Lines and pen lines
        if (el.type === 'line' || el.type === 'pen') {
            const strokeColor = el.isAutoColor ? autoColor : (el.color || autoColor);
            this.ctx.strokeStyle = strokeColor;
            this.ctx.lineWidth = (el.strokeWidth || el.width || 3) * this.view.scale;
            this.ctx.lineCap = 'round';
            this.ctx.lineJoin = 'round';

            if (!isLowDetail) {
                if (el.dashStyle === 'dashed') this.ctx.setLineDash([15 * this.view.scale, 10 * this.view.scale]);
                else if (el.dashStyle === 'dotted') this.ctx.setLineDash([2 * this.view.scale, 8 * this.view.scale]);
            }

            if (el.type === 'line') {
                const sP1 = this.worldToScreen(el.p1.x, el.p1.y);
                const sP2 = this.worldToScreen(el.p2.x, el.p2.y);
                const strokeVal = el.strokeWidth || el.width || 3;
                const hL = (strokeVal * 4 + 6) * this.view.scale;
                const arrowAltitude = hL * Math.cos(Math.PI / 6);

                const dx = sP2.x - sP1.x;
                const dy = sP2.y - sP1.y;
                const len = Math.hypot(dx, dy);

                let startTrim = 0;
                let endTrim = 0;

                if (!isLowDetail) {
                    if (el.arrowStart) startTrim = arrowAltitude;
                    if (el.arrowEnd) endTrim = arrowAltitude;
                }

                if (isSelected) {
                    this.ctx.save();
                    this.ctx.globalAlpha = 1;
                    const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                    this.ctx.strokeStyle = el.locked ? this.themeColors.lockedGlow : this.themeColors.selectionGlow;
                    this.ctx.lineWidth = (strokeVal * this.view.scale) + (9 * Math.sqrt(this.view.scale));
                    this.ctx.shadowColor = glowColor;
                    this.ctx.shadowBlur = 14 * Math.sqrt(Math.max(0.2, this.view.scale));
                    this.ctx.setLineDash([]);
                    this.ctx.beginPath();
                    this.ctx.moveTo(sP1.x, sP1.y);
                    this.ctx.lineTo(sP2.x, sP2.y);
                    this.ctx.stroke();
                    this.ctx.restore();
                }

                if (showIndividualSelection) {
                    this.ctx.save();
                    const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                    this.ctx.shadowBlur = 0;
                    this.ctx.globalAlpha = 0.25;
                    this.ctx.strokeStyle = glowColor;
                    this.ctx.lineWidth = (strokeVal * this.view.scale) + (9 * Math.sqrt(this.view.scale));
                    this.ctx.setLineDash([]);
                    this.ctx.beginPath();
                    this.ctx.moveTo(sP1.x, sP1.y);
                    this.ctx.lineTo(sP2.x, sP2.y);
                    this.ctx.stroke();
                    this.ctx.restore();
                }

                if (len > 0.001) {
                    const ux = dx / len;
                    const uy = dy / len;

                    if (startTrim + endTrim < len) {
                        const startX = sP1.x + ux * startTrim;
                        const startY = sP1.y + uy * startTrim;
                        const endX = sP2.x - ux * endTrim;
                        const endY = sP2.y - uy * endTrim;

                        this.ctx.beginPath();
                        this.ctx.moveTo(startX, startY);
                        this.ctx.lineTo(endX, endY);
                        this.ctx.stroke();
                    }
                }

                if (!isLowDetail) {
                    if (el.arrowStart) this.drawArrowhead(el.p2, el.p1, strokeColor, strokeVal);
                    if (el.arrowEnd) this.drawArrowhead(el.p1, el.p2, strokeColor, strokeVal);
                }
                if (showIndividualSelection && !el.locked && !this.interaction.isMultiSelectMode) {
                    this.ctx.globalAlpha = 1;
                    this.drawHandle(sP1.x, sP1.y, strokeColor);
                    this.drawHandle(sP2.x, sP2.y, strokeColor);
                }
            } else {
                if (el.points && el.points.length > 0) {
                    const strokeVal = el.strokeWidth || el.width || 3;
                    if (el.points.length === 1) {
                        const s0 = this.worldToScreen(el.points[0].x, el.points[0].y);
                        const r = Math.max(0.5, (strokeVal * this.view.scale) / 2);
                        if (showIndividualSelection) {
                            this.ctx.save();
                            const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                            this.ctx.shadowBlur = 0;
                            this.ctx.globalAlpha = 0.25;
                            this.ctx.fillStyle = glowColor;
                            this.ctx.beginPath();
                            this.ctx.arc(s0.x, s0.y, r + 4.5 * Math.sqrt(this.view.scale), 0, Math.PI * 2);
                            this.ctx.fill();
                            this.ctx.restore();
                        }
                        this.ctx.globalAlpha = elOpacity;
                        this.ctx.beginPath();
                        this.ctx.arc(s0.x, s0.y, r, 0, Math.PI * 2);
                        this.ctx.fillStyle = strokeColor;
                        this.ctx.fill();
                    } else {
                        const step = isLowDetail ? 3 : 1;
                        const worldPath = (!isLowDetail && step === 1) ? this.getPenWorldPath2D(el) : null;

                        if (worldPath) {
                            this.ctx.save();
                            this.ctx.translate(this.view.offsetX, this.view.offsetY);
                            this.ctx.scale(this.view.scale, this.view.scale);
                            this.ctx.lineCap = 'round';
                            this.ctx.lineJoin = 'round';

                            if (showIndividualSelection) {
                                this.ctx.save();
                                const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                                this.ctx.shadowBlur = 0;
                                this.ctx.globalAlpha = 0.25;
                                this.ctx.strokeStyle = glowColor;
                                this.ctx.lineWidth = strokeVal + (9 / Math.sqrt(this.view.scale));
                                this.ctx.setLineDash([]);
                                this.ctx.stroke(worldPath);
                                this.ctx.restore();
                            }

                            this.ctx.globalAlpha = elOpacity;
                            this.ctx.strokeStyle = strokeColor;
                            this.ctx.lineWidth = strokeVal;
                            if (el.dashStyle === 'dashed') this.ctx.setLineDash([15, 10]);
                            else if (el.dashStyle === 'dotted') this.ctx.setLineDash([2, 8]);
                            else this.ctx.setLineDash([]);
                            this.ctx.stroke(worldPath);
                            this.ctx.restore();
                        } else {
                            if (showIndividualSelection) {
                                this.ctx.save();
                                const glowColor = el.locked ? this.themeColors.lockedColor : this.themeColors.selectionColor;
                                this.ctx.shadowBlur = 0;
                                this.ctx.globalAlpha = 0.25;
                                this.ctx.strokeStyle = glowColor;
                                this.ctx.lineWidth = (strokeVal * this.view.scale) + (9 * Math.sqrt(this.view.scale));
                                this.ctx.setLineDash([]);
                                this.ctx.beginPath();
                                this.buildSmoothPenPath(el.points, step);
                                this.ctx.stroke();
                                this.ctx.restore();
                            }

                            this.ctx.globalAlpha = elOpacity;
                            this.ctx.beginPath();
                            this.buildSmoothPenPath(el.points, step);
                            this.ctx.stroke();
                        }
                    }
                }
            }
        }
        // Shapes, text and PDFs
        else {
            const sPos = this.worldToScreen(el.x, el.y);
            const sW = el.width * this.view.scale;
            const sH = el.height * this.view.scale;

            if (isLowDetail && (el.type === 'text' || el.type === 'pdf' || el.type === 'image')) {
                if (el.type === 'pdf') {
                    const isAutoBorder = (el.isAutoColor !== false && !el.color) || !!el.isAutoColor;
                    const borderColor = isAutoBorder ? this.themeColors.pdfCardBorder : el.color;
                    this.ctx.fillStyle = this.themeColors.surface;
                    this.ctx.globalAlpha = elOpacity;
                    this.ctx.fillRect(sPos.x, sPos.y, sW, sH);
                    this.ctx.lineWidth = isAutoBorder ? 1 : 2;
                    this.ctx.strokeStyle = borderColor;
                    this.ctx.strokeRect(sPos.x, sPos.y, sW, sH);
                } else {
                    const placeholderColor = el.color || this.themeColors.textSecondary;
                    this.ctx.fillStyle = placeholderColor;
                    this.ctx.globalAlpha = 0.15 * elOpacity;
                    this.ctx.fillRect(sPos.x, sPos.y, sW, sH);
                    this.ctx.globalAlpha = elOpacity;
                    this.ctx.lineWidth = 1;
                    this.ctx.strokeStyle = placeholderColor;
                    this.ctx.strokeRect(sPos.x, sPos.y, sW, sH);
                }
            }
            else if (el.type === 'shape') {
                const strokeColor = el.isAutoColor ? autoColor : (el.color || autoColor);
                const fillColor = el.isAutoFill ? autoColor : (el.fillColor || 'transparent');
                this.ctx.globalAlpha = elOpacity;
                this.ctx.strokeStyle = strokeColor;
                this.ctx.lineWidth = (el.strokeWidth || 3) * this.view.scale;
                if (!isLowDetail) {
                    if (el.dashStyle === 'dashed') this.ctx.setLineDash([15 * this.view.scale, 10 * this.view.scale]);
                    else if (el.dashStyle === 'dotted') this.ctx.setLineDash([2 * this.view.scale, 8 * this.view.scale]);
                    else this.ctx.setLineDash([]);
                }
                this.ctx.beginPath();
                this.drawShapePath(el.shapeType, sPos.x, sPos.y, sW, sH);
                if (fillColor !== 'transparent') { this.ctx.fillStyle = fillColor; this.ctx.fill(); }
                if (strokeColor !== 'transparent') this.ctx.stroke();
            }
            else if (el.type === 'text') {
                this.ctx.globalAlpha = elOpacity;
                this.drawTextElement(el, showIndividualSelection);
            }
            else if (el.type === 'image') {
                this.ctx.globalAlpha = elOpacity;
                this.drawImageElement(el, showIndividualSelection);
            }
            else if (el.type === 'pdf') {
                this.ctx.globalAlpha = elOpacity;
                this.drawPDFElement(el, showIndividualSelection);
            }
            else if (el.type === 'highlight') {
                const fillColor = el.isAutoColor ? autoColor : (el.color || '#facc15');
                const radius = Math.min(6 * this.view.scale, sW * 0.2, sH * 0.2);
                this.ctx.globalAlpha = elOpacity;
                this.ctx.fillStyle = fillColor;
                this.ctx.beginPath();
                if (typeof this.ctx.roundRect === 'function' && radius > 0.5) {
                    this.ctx.roundRect(sPos.x, sPos.y, sW, sH, radius);
                } else {
                    this.ctx.rect(sPos.x, sPos.y, sW, sH);
                }
                this.ctx.fill();
            }

            if (showIndividualSelection) this.drawSelectionBox(sPos, sW, sH, el);
        }
        this.ctx.restore();
    },

    drawImageElement(el, isSelected) {
        const sPos = this.worldToScreen(el.x, el.y);
        const sW = el.width * this.view.scale;
        const sH = el.height * this.view.scale;

        const isValidCanvas = el.imgObj instanceof HTMLCanvasElement && el.imgObj.width > 0 && el.imgObj.height > 0;
        const isValidImage = el.imgObj instanceof HTMLImageElement && el.imgObj.complete && el.imgObj.naturalWidth > 0;
        const isValidBitmap = typeof ImageBitmap !== 'undefined' && el.imgObj instanceof ImageBitmap && el.imgObj.width > 0;

        if (isValidCanvas || isValidImage || isValidBitmap) {
            const isActivelyZooming = this.interaction.isPinching || this.interaction.isZooming || this._isBuildingSelectionCache;
            if (!isActivelyZooming && !el.isLoadingImg && el.imgNaturalWidth && el.imgDecodedWidth && (el.assetId || el.src)) {
                const desiredW = this.getImageTargetWidth(el);
                if (desiredW > el.imgDecodedWidth * 1.5 && el.imgDecodedWidth < el.imgNaturalWidth) {
                    this.loadImageElementBitmap(el);
                }
            }
            this.touchBitmapCache(el, el.imgObj);
            this.ctx.drawImage(el.imgObj, sPos.x, sPos.y, sW, sH);
        } else if (!el.isLoadingImg && (el.assetId || el.src)) {
            this.loadImageElementBitmap(el);
        }

        if (isSelected) this.drawSelectionBox(sPos, sW, sH, el);
    },

    drawPDFElement(el, isSelected) {
        const sPos = this.worldToScreen(el.x, el.y);
        const sW = el.width * this.view.scale;
        const sH = el.height * this.view.scale;

        const isValidCanvas = el.renderedImage instanceof HTMLCanvasElement && el.renderedImage.width > 0 && el.renderedImage.height > 0;
        const isValidImage = el.renderedImage instanceof HTMLImageElement && el.renderedImage.complete && el.renderedImage.naturalWidth > 0;

        if (isValidCanvas || isValidImage) {
            this.touchBitmapCache(el, el.renderedImage);
            this.ctx.drawImage(el.renderedImage, sPos.x, sPos.y, sW, sH);
        } else if (!el.isRendering) {
            if (el.renderedImage) this.releaseRenderedImage(el);
            this.renderPDFToImage(el);
        }

        if (isSelected) {
            this.ctx.save();
            this.ctx.globalAlpha = 1;
            const isLocked = !!el.locked;
            const accent = this.themeColors.selectionColor;
            const lockedColor = this.themeColors.lockedColor;
            this.ctx.lineWidth = 1;
            this.ctx.strokeStyle = isLocked ? lockedColor : accent;
            this.ctx.setLineDash(isLocked ? [2, 4] : [5, 5]);
            this.ctx.strokeRect(sPos.x, sPos.y, sW, sH);
            this.ctx.setLineDash([]);
            if (!isLocked && !this.interaction.isMultiSelectMode) {
                this.getElementHandles(el).forEach(h => {
                    const sh = this.worldToScreen(h.x, h.y);
                    this.drawHandle(sh.x, sh.y, accent);
                });
            }
            this.ctx.restore();
        }
    },

    /**
     * @method renderPDFToImage
     * @description Generates an SVG representation of the PDF Preview Card and rasterizes it to Canvas.
     * Uses foreignObject to embed HTML styled via inline CSS, then releases the SVG DOM immediately.
     */
    renderPDFToImage(el) {
        if (el.isRendering) return;
        el.isRendering = true;

        const fontFamily = this.themeColors.noteFont || "Arial, Helvetica, sans-serif";

        // Colors & radii derived from Theme Bridge design tokens
        const bgColor = this.themeColors.surface;
        const isAutoBorder = (el.isAutoColor !== false && !el.color) || !!el.isAutoColor;
        const borderColor = isAutoBorder ? this.themeColors.pdfCardBorder : el.color;
        const textColor = this.themeColors.textPrimary || this.themeColors.autoColor;
        const btnColor = textColor;
        const btnBorderColor = this.themeColors.pdfCardBtnBorder;

        // Dynamic scaling of UI elements inside SVG based on size
        const baseWidth = 310;
        const scale = el.width / baseWidth;

        const fontSize = 14 * scale;
        const btnFontSize = 11 * scale;
        const paddingY = 12 * scale;
        const paddingX = 16 * scale;
        const gap = 14 * scale;
        const iconSize = 32 * scale;
        const iconWrapperSize = 40 * scale;
        const borderRadius = (this.themeColors.pdfCardRadius || 18) * scale;
        const btnPaddingY = 6 * scale;
        const btnPaddingX = 16 * scale;
        const btnBorderRadius = 8 * scale;
        const borderWidth = isAutoBorder ? Math.max(1, 1 * scale) : Math.max(1.5, 2 * scale);

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));

        const svgString = `
        <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
            <foreignObject x="0" y="0" width="${w}" height="${h}">
                <html xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;width:100%;height:100%;">
                <head>
                    <style>
                        html, body {
                            margin: 0 !important;
                            padding: 0 !important;
                            border: 0 !important;
                            width: 100% !important;
                            height: 100% !important;
                            overflow: hidden !important;
                            background: transparent !important;
                        }
                        * {
                            box-sizing: border-box;
                            -webkit-text-size-adjust: none !important;
                            text-size-adjust: none !important;
                            letter-spacing: 0px !important;
                            word-spacing: 0px !important;
                            font-variant-ligatures: none !important;
                        }
                        .pdf-card {
                            font-family: ${fontFamily};
                            width: ${w}px;
                            height: ${h}px;
                            display: flex;
                            align-items: center;
                            background: ${bgColor};
                            border: ${borderWidth}px solid ${borderColor};
                            border-radius: ${borderRadius}px;
                            padding: ${paddingY}px ${paddingX}px;
                            box-sizing: border-box;
                            gap: ${gap}px;
                            overflow: hidden;
                        }
                        .icon-wrapper {
                            display: flex; align-items: center; justify-content: center;
                            background: transparent; height: 100%; width: ${iconWrapperSize}px;
                            flex-shrink: 0; color: ${textColor};
                        }
                        .content {
                            display: flex; flex-direction: column; justify-content: center;
                            gap: ${7 * scale}px; overflow: hidden; flex: 1;
                        }
                        .title {
                            color: ${textColor}; font-size: ${fontSize}px; font-weight: 500;
                            margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
                            line-height: 1.25;
                        }
                        .btn {
                            background: transparent; color: ${btnColor};
                            border: ${borderWidth}px solid ${btnBorderColor};
                            border-radius: ${btnBorderRadius}px; padding: ${btnPaddingY}px ${btnPaddingX}px;
                            font-size: ${btnFontSize}px; font-weight: 600; text-transform: uppercase;
                            letter-spacing: ${0.6 * scale}px; width: fit-content;
                            line-height: 1.2;
                        }
                    </style>
                </head>
                <body style="margin:0;padding:0;width:100%;height:100%;background:transparent;">
                    <div class="pdf-card">
                        <div class="icon-wrapper">
                            <svg xmlns="http://www.w3.org/2000/svg" width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/>
                                <path d="M14 2v5a1 1 0 0 0 1 1h5"/>
                                <path d="M10 9H8"/>
                                <path d="M16 13H8"/>
                                <path d="M16 17H8"/>
                            </svg>
                        </div>
                        <div class="content">
                            <div class="title">${FluxMarkdownParser.escapeXml(el.name)}</div>
                            <div class="btn">${FluxMarkdownParser.escapeXml(typeof window.t === 'function' ? window.t('canvas.pdfPreview') : 'Preview')}</div>
                        </div>
                    </div>
                </body>
                </html>
            </foreignObject>
        </svg>`;

        const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            if (!this.elements.includes(el)) {
                this.disposeBitmapRef(img);
                el.isRendering = false;
                return;
            }
            const renderScale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
            const offCanvas = document.createElement('canvas');
            offCanvas.width = Math.max(1, Math.round(w * renderScale));
            offCanvas.height = Math.max(1, Math.round(h * renderScale));
            const oCtx = offCanvas.getContext('2d');
            if (oCtx) {
                oCtx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
                oCtx.drawImage(img, 0, 0, w, h);
            }
            this.disposeBitmapRef(img);

            el.renderedImage = offCanvas;
            el.renderedScale = renderScale;
            el.isRendering = false;
            this.registerBitmapCache(el, offCanvas);
            this.invalidateStaticLayer();
            if (this.interaction.selectedElements.includes(el)) {
                this.invalidateSelectionLayer();
            }
            this.render();
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            this.disposeBitmapRef(img);
            el.isRendering = false;
        };
        img.src = url;
    },

    drawTextElement(el, isSelected) {
        const sPos = this.worldToScreen(el.x, el.y);
        const sW = el.width * this.view.scale;
        const sH = el.height * this.view.scale;

        if (isSelected) this.drawSelectionBox(sPos, sW, sH, el);

        if (el._liveDirty && !el.isRendering) {
            el._liveDirty = false;
            this.renderMarkdownToImage(el);
        }

        if (el.renderedImage instanceof HTMLCanvasElement && el.renderedImage.width > 0 && el.renderedImage.height > 0) {
            const isActivelyZooming = this.interaction.isPinching || this.interaction.isZooming || this._isBuildingSelectionCache;
            if (!isActivelyZooming && !el.isRendering) {
                const spec = this.getTextRenderSpec(el);
                if (spec) {
                    const cropUncovered = !this.isTextCropCoveringViewport(el);
                    const scaleMismatch = !el.renderedScale || spec.scale > el.renderedScale * 1.15 || spec.scale < el.renderedScale * 0.65;
                    if (cropUncovered || scaleMismatch) {
                        this.renderMarkdownToImage(el, spec);
                    }
                }
            }
            if (el.renderedImage instanceof HTMLCanvasElement && el.renderedImage.width > 0) {
                this.touchBitmapCache(el, el.renderedImage);
                const crop = el.renderedCrop || { x: 0, y: 0, width: el.width, height: el.height };
                const cPos = this.worldToScreen(el.x + crop.x, el.y + crop.y);
                const cW = crop.width * this.view.scale;
                const cH = crop.height * this.view.scale;
                this.ctx.drawImage(el.renderedImage, cPos.x, cPos.y, cW, cH);
                return;
            }
        }

        if (el.renderedImage instanceof HTMLImageElement && el.renderedImage.complete && el.renderedImage.naturalWidth > 0) {
            this.touchBitmapCache(el, el.renderedImage);
            const crop = el.renderedCrop || { x: 0, y: 0, width: el.width, height: el.height };
            const cPos = this.worldToScreen(el.x + crop.x, el.y + crop.y);
            const cW = crop.width * this.view.scale;
            const cH = crop.height * this.view.scale;
            this.ctx.drawImage(el.renderedImage, cPos.x, cPos.y, cW, cH);
        } else if (!el.isRendering) {
            if (el.renderedImage) this.releaseRenderedImage(el);
            this.renderMarkdownToImage(el);
            if (el.renderedImage instanceof HTMLCanvasElement && el.renderedImage.width > 0) {
                this.touchBitmapCache(el, el.renderedImage);
                const crop = el.renderedCrop || { x: 0, y: 0, width: el.width, height: el.height };
                const cPos = this.worldToScreen(el.x + crop.x, el.y + crop.y);
                const cW = crop.width * this.view.scale;
                const cH = crop.height * this.view.scale;
                this.ctx.drawImage(el.renderedImage, cPos.x, cPos.y, cW, cH);
            }
        }
    },

    drawShapePath(t, x, y, w, h) {
        switch(t) {
            case 'rect': this.ctx.rect(x,y,w,h); break;
            case 'circle': this.ctx.ellipse(x+w/2, y+h/2, w/2, h/2, 0, 0, Math.PI*2); break;
            case 'triangle': this.ctx.moveTo(x+w/2,y); this.ctx.lineTo(x+w,y+h); this.ctx.lineTo(x,y+h); this.ctx.closePath(); break;
            case 'diamond': this.ctx.moveTo(x+w/2,y); this.ctx.lineTo(x+w,y+h/2); this.ctx.lineTo(x+w/2,y+h); this.ctx.lineTo(x,y+h/2); this.ctx.closePath(); break;
            case 'hexagon': const hx=w*0.25; this.ctx.moveTo(x+hx,y); this.ctx.lineTo(x+w-hx,y); this.ctx.lineTo(x+w,y+h/2); this.ctx.lineTo(x+w-hx,y+h); this.ctx.lineTo(x+hx,y+h); this.ctx.lineTo(x,y+h/2); this.ctx.closePath(); break;
            case 'star': const cx=x+w/2,cy=y+h/2,sp=5,oR=w/2,iR=w/4; let rot=Math.PI/2*3,st=Math.PI/sp; this.ctx.moveTo(cx,cy-oR); for(let i=0;i<sp;i++){ this.ctx.lineTo(cx+Math.cos(rot)*oR,cy+Math.sin(rot)*oR); rot+=st; this.ctx.lineTo(cx+Math.cos(rot)*iR,cy+Math.sin(rot)*iR); rot+=st; } this.ctx.closePath(); break;
        }
    },

    drawArrowhead(f, t, c, w) {
        const strokeVal = w || 3;
        const hL = (strokeVal * 4 + 6) * this.view.scale;
        const a = Math.atan2(t.y - f.y, t.x - f.x);
        const sT = this.worldToScreen(t.x, t.y);
        this.ctx.beginPath();
        this.ctx.moveTo(sT.x, sT.y);
        this.ctx.lineTo(sT.x - hL * Math.cos(a - Math.PI / 6), sT.y - hL * Math.sin(a - Math.PI / 6));
        this.ctx.lineTo(sT.x - hL * Math.cos(a + Math.PI / 6), sT.y - hL * Math.sin(a + Math.PI / 6));
        this.ctx.closePath();
        this.ctx.fillStyle = c;
        this.ctx.fill();
    },

    drawSelectionBox(sPos, sW, sH, el) {
        this.ctx.save();
        this.ctx.globalAlpha = 1;
        const isLocked = !!(el && el.locked);
        const accent = this.themeColors.selectionColor;
        const lockedColor = this.themeColors.lockedColor;
        this.ctx.lineWidth = 1;
        this.ctx.strokeStyle = isLocked ? lockedColor : accent;
        this.ctx.setLineDash(isLocked ? [2, 4] : [5, 5]);
        this.ctx.strokeRect(sPos.x, sPos.y, sW, sH);
        this.ctx.setLineDash([]);
        if (!isLocked && !this.interaction.isMultiSelectMode) {
            this.getElementHandles(el).forEach(h => {
                const sh = this.worldToScreen(h.x, h.y);
                this.drawHandle(sh.x, sh.y, accent);
            });
        }
        this.ctx.restore();
    },

    getSelectionWorldBounds(elements = this.interaction.selectedElements, dragOffset = this.interaction.dragOffset) {
        if (!elements || elements.length === 0) return null;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const hasOffset = !!(dragOffset && (dragOffset.x !== 0 || dragOffset.y !== 0));

        for (let i = 0; i < elements.length; i++) {
            const el = elements[i];
            const b = this.getElementBounds(el);
            if (!b) continue;
            const dx = (hasOffset && !el.locked) ? dragOffset.x : 0;
            const dy = (hasOffset && !el.locked) ? dragOffset.y : 0;
            if (b.minX + dx < minX) minX = b.minX + dx;
            if (b.minY + dy < minY) minY = b.minY + dy;
            if (b.maxX + dx > maxX) maxX = b.maxX + dx;
            if (b.maxY + dy > maxY) maxY = b.maxY + dy;
        }

        if (minX === Infinity) return null;
        return { minX, minY, maxX, maxY };
    },

    drawGroupSelectionBox(elements = this.interaction.selectedElements) {
        const bounds = this.getSelectionWorldBounds(elements, this.interaction.dragOffset);
        if (!bounds) return;

        const isMultiMode = !!this.interaction.isMultiSelectMode;
        const pad = isMultiMode ? 6 : 0;
        const sTL = this.worldToScreen(bounds.minX, bounds.minY);
        const sBR = this.worldToScreen(bounds.maxX, bounds.maxY);
        const sX = sTL.x - pad;
        const sY = sTL.y - pad;
        const sW = (sBR.x - sTL.x) + pad * 2;
        const sH = (sBR.y - sTL.y) + pad * 2;

        let allLocked = elements.length > 0;
        for (let i = 0; i < elements.length; i++) {
            if (!elements[i].locked) {
                allLocked = false;
                break;
            }
        }

        this.ctx.save();
        this.ctx.globalAlpha = 1;
        this.ctx.lineWidth = isMultiMode ? 1.5 : 1;
        const strokeCol = (allLocked && !isMultiMode) ? this.themeColors.lockedColor : this.themeColors.selectionColor;
        if (isMultiMode) {
            this.ctx.save();
            this.ctx.globalAlpha = 0.06;
            this.ctx.fillStyle = strokeCol;
            this.ctx.fillRect(sX, sY, sW, sH);
            this.ctx.restore();
        }
        this.ctx.strokeStyle = strokeCol;
        this.ctx.setLineDash((allLocked && !isMultiMode) ? [2, 4] : [6, 5]);
        this.ctx.strokeRect(sX, sY, sW, sH);
        this.ctx.restore();
    },

    formatSelectionDimensions(worldW, worldH) {
        const unitKey = this.config.measurementUnit || 'px';
        const unit = FluxWhiteboard.MEASUREMENT_UNITS[unitKey] || FluxWhiteboard.MEASUREMENT_UNITS.px;
        const wVal = worldW / unit.pxPerUnit;
        const hVal = worldH / unit.pxPerUnit;
        const wStr = unit.decimals === 0 ? String(Math.round(wVal)) : wVal.toFixed(unit.decimals);
        const hStr = unit.decimals === 0 ? String(Math.round(hVal)) : hVal.toFixed(unit.decimals);
        return `${wStr} × ${hStr} ${unit.label}`;
    },

    drawSelectionDimensionBadge(rx, ry, rw, rh, label) {
        const dpr = window.devicePixelRatio || 1;
        const logicalW = (this.canvas.width / dpr) || this._lastWindowWidth || window.innerWidth;
        const logicalH = (this.canvas.height / dpr) || this._lastWindowHeight || window.innerHeight;

        this.ctx.save();
        this.ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
        const textMetrics = this.ctx.measureText(label);
        const padX = 10;
        const boxW = Math.ceil(textMetrics.width + padX * 2);
        const boxH = 24;
        const gap = 8;

        let bx = rx + rw / 2 - boxW / 2;
        let by = ry + rh + gap;

        if (by + boxH > logicalH - 86) {
            by = ry - boxH - gap;
        }

        bx = Math.max(8, Math.min(logicalW - boxW - 8, bx));
        by = Math.max(8, Math.min(logicalH - boxH - 8, by));

        this.ctx.fillStyle = this.themeColors.badgeBg;
        this.ctx.strokeStyle = this.themeColors.accent;
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        if (typeof this.ctx.roundRect === 'function') {
            this.ctx.roundRect(bx, by, boxW, boxH, 8);
        } else {
            this.ctx.rect(bx, by, boxW, boxH);
        }
        this.ctx.fill();
        this.ctx.stroke();

        this.ctx.fillStyle = this.themeColors.textPrimary || this.themeColors.autoColor;
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this.ctx.fillText(label, bx + boxW / 2, by + boxH / 2 + 0.5);
        this.ctx.restore();
    },

    drawSelectionMarquee() {
        if (!this.interaction.isSelecting || !this.interaction.selectionBox) return;
        const b = this.interaction.selectionBox;
        if (this.interaction.pendingTapElement) {
            const screenDist = Math.hypot((b.currentX - b.startX) * this.view.scale, (b.currentY - b.startY) * this.view.scale);
            if (screenDist <= 8) return;
        }
        const p1 = this.worldToScreen(b.startX, b.startY);
        const p2 = this.worldToScreen(b.currentX, b.currentY);
        const rx = Math.min(p1.x, p2.x);
        const ry = Math.min(p1.y, p2.y);
        const rw = Math.abs(p2.x - p1.x);
        const rh = Math.abs(p2.y - p1.y);

        this.ctx.save();
        this.ctx.setLineDash([5, 5]);
        this.ctx.strokeStyle = this.themeColors.accent;
        this.ctx.lineWidth = 1;
        this.ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
        this.ctx.globalAlpha = 0.1;
        this.ctx.fillStyle = this.ctx.strokeStyle;
        this.ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
        this.ctx.restore();

        if (rw > 4 || rh > 4) {
            const worldW = Math.abs(b.currentX - b.startX);
            const worldH = Math.abs(b.currentY - b.startY);
            const label = this.formatSelectionDimensions(worldW, worldH);
            this.drawSelectionDimensionBadge(rx, ry, rw, rh, label);
        }
    },

    drawHandle(x,y,c) {
        this.ctx.beginPath();
        this.ctx.arc(x,y,this.config.handleRadius,0,Math.PI*2);
        this.ctx.fillStyle = this.themeColors.surface;
        this.ctx.fill();
        this.ctx.strokeStyle=c;
        this.ctx.lineWidth=2;
        this.ctx.stroke();
    },

    getPenWorldPath2D(el) {
        if (!el || !el.points || el.points.length < 2 || typeof Path2D === 'undefined') return null;
        if (el._path2d) return el._path2d;

        const pts = el.points;
        const len = pts.length;
        const path = new Path2D();
        path.moveTo(pts[0].x, pts[0].y);

        if (len === 2) {
            path.lineTo(pts[1].x, pts[1].y);
        } else {
            for (let i = 1; i < len - 1; i++) {
                const curr = pts[i];
                const next = pts[i + 1];
                path.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
            }
            const last = pts[len - 1];
            path.lineTo(last.x, last.y);
        }

        el._path2d = path;
        return path;
    },

    buildSmoothPenPath(points, step = 1) {
        if (!points || points.length === 0) return;
        const scale = this.view.scale;
        const ox = this.view.offsetX;
        const oy = this.view.offsetY;
        const len = points.length;

        this.ctx.moveTo(points[0].x * scale + ox, points[0].y * scale + oy);

        if (len === 2 || step > 1) {
            for (let i = step; i < len; i += step) {
                this.ctx.lineTo(points[i].x * scale + ox, points[i].y * scale + oy);
            }
            const last = points[len - 1];
            this.ctx.lineTo(last.x * scale + ox, last.y * scale + oy);
            return;
        }

        // Quadratic Bezier smoothing through midpoints for fluid, natural handwriting
        for (let i = 1; i < len - 1; i++) {
            const curr = points[i];
            const next = points[i + 1];
            const cx = curr.x * scale + ox;
            const cy = curr.y * scale + oy;
            const midX = (cx + (next.x * scale + ox)) * 0.5;
            const midY = (cy + (next.y * scale + oy)) * 0.5;
            this.ctx.quadraticCurveTo(cx, cy, midX, midY);
        }
        const last = points[len - 1];
        this.ctx.lineTo(last.x * scale + ox, last.y * scale + oy);
    }
};