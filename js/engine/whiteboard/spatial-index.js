/**
 * @object FluxWBSpatial
 * @description Mixin providing the spatial chunk block index and viewport culling engine for FluxWhiteboard.
 */
window.FluxWBSpatial = {
    initBlockSystem() {
        /** @type {Map<string, Object>} Stores all known spatial world blocks (both active and inactive) */
        this.blocks = new Map();
        /** @type {Set<string>} Keys of currently active visible blocks */
        this.activeBlockKeys = new Set();
        /** @type {Map<string|number, Set<string>>} Map element IDs to overlapping block keys */
        this.elementBlockMap = new Map();
    },

    getBlockCoords(worldX, worldY) {
        return {
            bx: Math.floor(worldX / this.config.blockSize),
            by: Math.floor(worldY / this.config.blockSize)
        };
    },

    getBlockKey(bx, by) {
        return `${bx},${by}`;
    },

    createBlock(bx, by) {
        return {
            id: this.getBlockKey(bx, by),
            bx: bx,
            by: by,
            x: bx * this.config.blockSize,
            y: by * this.config.blockSize,
            width: this.config.blockSize,
            height: this.config.blockSize,
            active: false,
            rendered: false,
            elements: new Set()
        };
    },

    getOrCreateBlock(bx, by) {
        const key = this.getBlockKey(bx, by);
        let block = this.blocks.get(key);
        if (!block) {
            block = this.createBlock(bx, by);
            this.blocks.set(key, block);
        }
        return block;
    },

    getElementBounds(el) {
        if (!el) return null;
        if (el._bounds) return el._bounds;

        let bounds = null;
        if (el.type === 'line') {
            const minX = Math.min(el.p1.x, el.p2.x);
            const maxX = Math.max(el.p1.x, el.p2.x);
            const minY = Math.min(el.p1.y, el.p2.y);
            const maxY = Math.max(el.p1.y, el.p2.y);
            const pad = ((el.strokeWidth || el.width || 3) / 2) + 20;
            bounds = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
        } else if (el.type === 'pen') {
            if (!el.points || el.points.length === 0) {
                return null;
            }
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (let i = 0; i < el.points.length; i++) {
                const pt = el.points[i];
                if (pt.x < minX) minX = pt.x;
                if (pt.x > maxX) maxX = pt.x;
                if (pt.y < minY) minY = pt.y;
                if (pt.y > maxY) maxY = pt.y;
            }
            const pad = ((el.strokeWidth || el.width || 3) / 2) + 15;
            bounds = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
        } else if (el.type === 'shape') {
            const pad = ((el.strokeWidth || 3) / 2) + 5;
            bounds = {
                minX: el.x - pad,
                minY: el.y - pad,
                maxX: el.x + (el.width || 0) + pad,
                maxY: el.y + (el.height || 0) + pad
            };
        } else if (el.type === 'text' || el.type === 'image' || el.type === 'pdf' || el.type === 'highlight') {
            bounds = {
                minX: el.x,
                minY: el.y,
                maxX: el.x + (el.width || 0),
                maxY: el.y + (el.height || 0)
            };
        }

        if (bounds) {
            el._bounds = bounds;
        }
        return bounds;
    },

    expandPenBounds(el, pt) {
        if (!el || el.type !== 'pen' || !pt) return;
        const pad = ((el.strokeWidth || el.width || 3) / 2) + 15;
        if (!el._bounds) {
            this.getElementBounds(el);
            return;
        }
        if (pt.x - pad < el._bounds.minX) el._bounds.minX = pt.x - pad;
        if (pt.x + pad > el._bounds.maxX) el._bounds.maxX = pt.x + pad;
        if (pt.y - pad < el._bounds.minY) el._bounds.minY = pt.y - pad;
        if (pt.y + pad > el._bounds.maxY) el._bounds.maxY = pt.y + pad;
    },

    updateZIndices() {
        for (let i = 0; i < this.elements.length; i++) {
            this.elements[i]._zIndex = i;
        }
    },

    getElementBlockKeys(el) {
        const bounds = this.getElementBounds(el);
        if (!bounds) return [];
        const bs = this.config.blockSize;
        const minBx = Math.floor(bounds.minX / bs);
        const maxBx = Math.floor(bounds.maxX / bs);
        const minBy = Math.floor(bounds.minY / bs);
        const maxBy = Math.floor(bounds.maxY / bs);

        const keys = [];
        for (let bx = minBx; bx <= maxBx; bx++) {
            for (let by = minBy; by <= maxBy; by++) {
                keys.push(this.getBlockKey(bx, by));
            }
        }
        return keys;
    },

    updateElementInBlocks(el, keepBounds = false) {
        if (!el) return;
        if (!keepBounds) {
            el._bounds = null;
        }
        const currentKeys = this.getElementBlockKeys(el);
        const newKeySet = new Set(currentKeys);
        let oldKeySet = this.elementBlockMap.get(el);

        if (!oldKeySet) {
            oldKeySet = new Set();
            this.elementBlockMap.set(el, oldKeySet);
        }

        // Remove element from blocks it no longer occupies
        for (const oldKey of oldKeySet) {
            if (!newKeySet.has(oldKey)) {
                const block = this.blocks.get(oldKey);
                if (block) {
                    block.elements.delete(el);
                }
            }
        }

        // Add element to newly occupied blocks
        for (const newKey of newKeySet) {
            if (!oldKeySet.has(newKey)) {
                const [bxStr, byStr] = newKey.split(',');
                const bx = parseInt(bxStr, 10);
                const by = parseInt(byStr, 10);
                const block = this.getOrCreateBlock(bx, by);
                block.elements.add(el);
            }
        }

        this.elementBlockMap.set(el, newKeySet);
    },

    removeElementFromBlocks(el) {
        if (!el) return;
        const oldKeySet = this.elementBlockMap.get(el);
        if (oldKeySet) {
            for (const key of oldKeySet) {
                const block = this.blocks.get(key);
                if (block) {
                    block.elements.delete(el);
                }
            }
            this.elementBlockMap.delete(el);
        }
    },

    rebuildSpatialBlocks() {
        this.blocks.clear();
        this.activeBlockKeys.clear();
        this.elementBlockMap.clear();

        for (let i = 0; i < this.elements.length; i++) {
            const el = this.elements[i];
            el._zIndex = i;
            this.updateElementInBlocks(el);
        }
    },

    /**
     * @method updateActiveBlocks
     * @description High-frequency viewport calculator.
     * CRITICAL RULE: Blocks where NOTHING has been drawn (0 elements) are NEVER counted as active!
     * - ACTIVE [ON]: Block contains drawn elements AND intersects current viewport.
     * - INACTIVE [OFF]: Block contains drawn elements BUT is currently off-screen.
     * - EMPTY / IDLE: Sectors where nothing has been drawn are treated as empty background space.
     * @returns {Object} Active blocks, visible bounds, and counts.
     */
    updateActiveBlocks() {
        const topLeft = this.screenToWorld(0, 0);
        const bottomRight = this.screenToWorld(this._lastWindowWidth, this._lastWindowHeight);

        const bs = this.config.blockSize;
        const minBx = Math.floor(topLeft.x / bs);
        const maxBx = Math.floor(bottomRight.x / bs);
        const minBy = Math.floor(topLeft.y / bs);
        const maxBy = Math.floor(bottomRight.y / bs);

        const visibleKeySet = new Set();
        for (let bx = minBx; bx <= maxBx; bx++) {
            for (let by = minBy; by <= maxBy; by++) {
                visibleKeySet.add(this.getBlockKey(bx, by));
            }
        }

        // 1-block hysteresis buffer around the viewport to avoid thrashing on small pans
        const keepWarmKeySet = new Set();
        for (let bx = minBx - 1; bx <= maxBx + 1; bx++) {
            for (let by = minBy - 1; by <= maxBy + 1; by++) {
                keepWarmKeySet.add(this.getBlockKey(bx, by));
            }
        }

        const activeBlocks = [];
        let inactiveContentCount = 0;

        // Evaluate all blocks that actually contain drawn elements
        for (const [key, block] of this.blocks.entries()) {
            const hasDrawnContent = block.elements && block.elements.size > 0;

            if (hasDrawnContent) {
                if (visibleKeySet.has(key)) {
                    // Block has drawn content AND is visible -> ACTIVE [ON]
                    block.active = true;
                    block._warm = true;
                    activeBlocks.push(block);
                } else {
                    // Block has drawn content BUT is off-screen -> INACTIVE [OFF] (Sleeping)
                    block.active = false;
                    block.rendered = false;
                    inactiveContentCount++;

                    if (!keepWarmKeySet.has(key) && block._warm) {
                        for (const el of block.elements) {
                            if (el === this.interaction.draggedElement) continue;
                            const hasUnloadableImage = el.type === 'image' && (el.imgObj || el.imgObjectUrl) && (el.assetId || el.src);
                            const hasUnloadableRender = (el.type === 'text' || el.type === 'pdf') && !!el.renderedImage;
                            if (hasUnloadableImage || hasUnloadableRender) {
                                const keys = this.elementBlockMap.get(el.id);
                                let stillWarm = false;
                                if (keys) {
                                    for (const k of keys) {
                                        if (keepWarmKeySet.has(k)) {
                                            stillWarm = true;
                                            break;
                                        }
                                    }
                                }
                                if (!stillWarm) {
                                    this.releaseElementBitmap(el);
                                }
                            }
                        }
                        block._warm = false;
                    }
                }
            } else {
                // Empty block: NEVER counted as active!
                block.active = false;
                block._warm = false;
                block.rendered = false;
            }
        }

        // Clean up any empty blocks that no longer hold elements
        for (const [key, block] of this.blocks.entries()) {
            if (!block.elements || block.elements.size === 0) {
                this.blocks.delete(key);
            }
        }

        const totalVisibleSectors = (maxBx - minBx + 1) * (maxBy - minBy + 1);
        const emptyVisibleCount = Math.max(0, totalVisibleSectors - activeBlocks.length);

        this.activeBlockKeys = new Set(activeBlocks.map(b => b.id));
        this.metrics.activeBlockCount = activeBlocks.length;
        this.metrics.inactiveBlockCount = inactiveContentCount;
        this.metrics.emptyVisibleCount = emptyVisibleCount;

        return {
            activeBlocks,
            visibleBounds: { minBx, maxBx, minBy, maxBy },
            inactiveCount: inactiveContentCount,
            emptyVisibleCount
        };
    },

    /**
     * @method getBlockStats
     * @description Diagnostic helper to verify block states (active vs inactive and rendered vs culled).
     * Accessible from browser console via `window.flux.whiteboard.getBlockStats()`.
     */
    getBlockStats() {
        let active = 0;
        let inactive = 0;
        const activeList = [];
        const inactiveList = [];

        for (const [key, block] of this.blocks.entries()) {
            if (block.elements && block.elements.size > 0) {
                if (block.active) {
                    active++;
                    activeList.push({ key, items: block.elements.size });
                } else {
                    inactive++;
                    inactiveList.push({ key, items: block.elements.size });
                }
            }
        }

        return {
            contentBlocksTotal: active + inactive,
            activeCount: active,
            inactiveCount: inactive,
            emptyVisibleBlocksCount: this.metrics.emptyVisibleCount,
            activeBlocks: activeList,
            inactiveBlocks: inactiveList,
            renderedElements: this.metrics.renderedElements,
            culledElements: this.metrics.culledElements,
            totalElements: this.elements.length,
            blockSize: this.config.blockSize
        };
    }
};