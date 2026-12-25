/**
 * @object FluxWBCache
 * @description Mixin managing the bounded LRU bitmap/canvas cache and image asset decoding for FluxWhiteboard.
 */
window.FluxWBCache = {
    isMobileOrLowMem() {
        const isTouchDevice = (navigator.maxTouchPoints && navigator.maxTouchPoints > 1) ||
            /iPad|iPhone|iPod|Android/i.test(navigator.userAgent || '');
        return isTouchDevice || window.innerWidth < 1024 ||
            (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4);
    },

    getBitmapCacheLimits() {
        const isMobile = this.isMobileOrLowMem();
        return {
            maxBytes: isMobile ? (32 * 1024 * 1024) : (56 * 1024 * 1024),
            maxItems: isMobile ? 45 : 90
        };
    },

    disposeBitmapRef(ref) {
        if (!ref) return;
        if (ref instanceof HTMLCanvasElement) {
            ref.width = 0;
            ref.height = 0;
        } else if (typeof ImageBitmap !== 'undefined' && ref instanceof ImageBitmap) {
            try { ref.close(); } catch (_) {}
        } else if (ref instanceof HTMLImageElement) {
            ref.onload = null;
            ref.onerror = null;
            ref.src = '';
        }
    },

    estimateBitmapBytes(el, ref) {
        if (!ref) return 0;
        if (ref instanceof HTMLCanvasElement) {
            return Math.max(0, (ref.width || 0) * (ref.height || 0) * 4);
        }
        if (typeof ImageBitmap !== 'undefined' && ref instanceof ImageBitmap) {
            return Math.max(0, (ref.width || 0) * (ref.height || 0) * 4);
        }
        if (ref instanceof HTMLImageElement) {
            const w = ref.naturalWidth || ref.width || Math.round(el ? (el.width || 0) : 0);
            const h = ref.naturalHeight || ref.height || Math.round(el ? (el.height || 0) : 0);
            return Math.max(0, w * h * 4);
        }
        return 0;
    },

    touchBitmapCache(el, ref) {
        if (!el || !ref) return;
        const existing = this.bitmapCache.entries.get(el);
        if (!existing || existing.ref !== ref) {
            this.registerBitmapCache(el, ref);
            return;
        }
        existing.lastUsedFrame = this._renderFrameId;
        this.bitmapCache.entries.delete(el);
        this.bitmapCache.entries.set(el, existing);
    },

    registerBitmapCache(el, ref) {
        if (!el || !ref) return;
        const existing = this.bitmapCache.entries.get(el);
        if (existing) {
            this.bitmapCache.totalBytes = Math.max(0, this.bitmapCache.totalBytes - existing.bytes);
            if (existing.ref && existing.ref !== ref) {
                this.disposeBitmapRef(existing.ref);
            }
            this.bitmapCache.entries.delete(el);
        }

        const bytes = this.estimateBitmapBytes(el, ref);
        const entry = {
            el,
            ref,
            bytes,
            lastUsedFrame: this._renderFrameId
        };
        this.bitmapCache.entries.set(el, entry);
        this.bitmapCache.totalBytes += bytes;
        this.evictBitmapCache();
    },

    unregisterBitmapCache(el) {
        if (!el) return;
        const existing = this.bitmapCache.entries.get(el);
        if (existing) {
            this.bitmapCache.totalBytes = Math.max(0, this.bitmapCache.totalBytes - existing.bytes);
            if (existing.ref && existing.ref !== el.renderedImage && existing.ref !== el.imgObj) {
                this.disposeBitmapRef(existing.ref);
            }
            this.bitmapCache.entries.delete(el);
        }
    },

    evictBitmapCache() {
        const { maxBytes, maxItems } = this.getBitmapCacheLimits();
        const cache = this.bitmapCache;
        if (cache.totalBytes <= maxBytes && cache.entries.size <= maxItems) return;

        let projectedBytes = cache.totalBytes;
        let projectedCount = cache.entries.size;
        const toEvict = [];
        const selectedSet = (this.interaction.selectedElements && this.interaction.selectedElements.length > 0)
            ? new Set(this.interaction.selectedElements)
            : null;

        for (const [el, entry] of cache.entries) {
            if (projectedBytes <= maxBytes && projectedCount <= maxItems) {
                break;
            }
            if (selectedSet && selectedSet.has(el)) {
                continue;
            }
            // Do not evict bitmaps currently visible in the cached static layer or active frame
            const minActiveFrame = this._staticRenderFrameId || this._renderFrameId;
            if (entry.lastUsedFrame >= minActiveFrame) {
                continue;
            }
            toEvict.push(el);
            projectedBytes -= entry.bytes;
            projectedCount--;
        }

        for (let i = 0; i < toEvict.length; i++) {
            this.releaseElementBitmap(toEvict[i]);
        }
    },

    releaseRenderedImage(el) {
        if (!el) return;
        if (el.renderedImage) {
            this.disposeBitmapRef(el.renderedImage);
            el.renderedImage = null;
            el.renderedScale = null;
            el.renderedCrop = null;
        }
        el._linkRegions = null;
        el.isRendering = false;
        this.unregisterBitmapCache(el);
    },

    releaseImageBitmap(el) {
        if (!el || el.type !== 'image') return;
        if (el.imgObjectUrl) {
            URL.revokeObjectURL(el.imgObjectUrl);
            el.imgObjectUrl = null;
        }
        if (el.imgObj) {
            this.disposeBitmapRef(el.imgObj);
            el.imgObj = null;
        }
        el.imgNaturalWidth = null;
        el.imgDecodedWidth = null;
        el.isLoadingImg = false;
        this.unregisterBitmapCache(el);
    },

    releaseElementBitmap(el) {
        if (!el) return;
        if (el.type === 'image') {
            this.releaseImageBitmap(el);
        } else if (el.type === 'text' || el.type === 'pdf') {
            this.releaseRenderedImage(el);
        }
    },

    releaseAllElementBitmaps() {
        if (Array.isArray(this.elements)) {
            for (let i = 0; i < this.elements.length; i++) {
                this.releaseElementBitmap(this.elements[i]);
            }
        }
        for (const el of Array.from(this.bitmapCache.entries.keys())) {
            this.releaseElementBitmap(el);
        }
        this.bitmapCache.entries.clear();
        this.bitmapCache.totalBytes = 0;
    },

    releaseAllImageBitmaps() {
        this.releaseAllElementBitmaps();
    },

    getImageTargetWidth(el) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const isMobile = this.isMobileOrLowMem();
        const maxEdge = isMobile ? 1024 : 1536;
        return Math.min(maxEdge, Math.max(128, Math.round((el.width || 300) * Math.max(1, this.view.scale) * dpr)));
    },

    createDownscaledBitmapFromImage(img, targetW) {
        const natW = img.naturalWidth || img.width || 0;
        const natH = img.naturalHeight || img.height || 0;
        if (!natW || !natH) return null;

        const isMobile = this.isMobileOrLowMem();
        const maxEdge = isMobile ? 1024 : 1536;
        const ratio = natW / natH;
        let outW = natW;
        let outH = natH;

        if (outW > targetW) {
            outW = targetW;
            outH = Math.max(1, Math.round(outW / ratio));
        }
        if (outH > maxEdge) {
            outH = maxEdge;
            outW = Math.max(1, Math.round(outH * ratio));
        }

        if (outW >= natW && outH >= natH) {
            return { ref: img, natW, natH, decodedW: natW };
        }

        const offCanvas = document.createElement('canvas');
        offCanvas.width = outW;
        offCanvas.height = outH;
        const ctx = offCanvas.getContext('2d');
        if (ctx) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, outW, outH);
        }
        return { ref: offCanvas, natW, natH, decodedW: outW };
    },

    async loadImageElementBitmap(el) {
        if (!el || el.isLoadingImg) return;
        el.isLoadingImg = true;

        try {
            let imgSource = null;
            let objectUrl = null;

            if (el.assetId && window.FluxDB) {
                const asset = await window.FluxDB.getAsset(el.assetId);
                if (!this.elements.includes(el)) {
                    el.isLoadingImg = false;
                    return;
                }
                if (asset instanceof Blob) {
                    objectUrl = URL.createObjectURL(asset);
                    imgSource = objectUrl;
                } else if (asset instanceof ArrayBuffer || ArrayBuffer.isView(asset)) {
                    const blob = new Blob([asset]);
                    objectUrl = URL.createObjectURL(blob);
                    imgSource = objectUrl;
                } else if (typeof asset === 'string') {
                    imgSource = asset;
                }
            }

            if (!imgSource && el.src) {
                imgSource = el.src;
            }

            if (!imgSource) {
                el.isLoadingImg = false;
                return;
            }

            const img = new Image();
            img.onload = () => {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                if (!this.elements.includes(el)) {
                    this.disposeBitmapRef(img);
                    el.isLoadingImg = false;
                    return;
                }

                const targetW = this.getImageTargetWidth(el);
                const downscaled = this.createDownscaledBitmapFromImage(img, targetW);
                if (downscaled && downscaled.ref) {
                    if (downscaled.ref !== img) {
                        this.disposeBitmapRef(img);
                    }
                    el.imgObj = downscaled.ref;
                    el.imgNaturalWidth = downscaled.natW;
                    el.imgDecodedWidth = downscaled.decodedW;
                    this.registerBitmapCache(el, downscaled.ref);
                } else {
                    el.imgObj = img;
                    this.registerBitmapCache(el, img);
                }

                el.imgObjectUrl = null;
                el.isLoadingImg = false;
                this.invalidateStaticLayer();
                if (this.interaction.selectedElements.includes(el)) {
                    this.invalidateSelectionLayer();
                }
                this.render();
            };
            img.onerror = () => {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                this.disposeBitmapRef(img);
                el.isLoadingImg = false;
                console.warn("Could not load image element:", el.id);
            };
            img.src = imgSource;
        } catch (err) {
            el.isLoadingImg = false;
            console.warn("Error loading image asset:", err);
        }
    }
};