/**
 * @object FluxWBElements
 * @description Mixin providing element creation, manipulation, hit testing, selection,
 * erasing, link opening, and PDF card preview hit detection for FluxWhiteboard.
 */
window.FluxWBElements = {
    getVisibleCenterScreen() {
        const w = this.canvas.clientWidth || this._lastWindowWidth || window.innerWidth;
        const h = this.canvas.clientHeight || this._lastWindowHeight || window.innerHeight;
        let sx = w / 2;
        let sy = h / 2;

        if (window.flux && window.flux.pdfViewer && window.flux.pdfViewer.isSplit()) {
            const sm = window.flux.pdfViewer.state.splitMode;
            if (sm === 'left') sx = w * 0.75;
            else if (sm === 'right') sx = w * 0.25;
            else if (sm === 'top') sy = h * 0.75;
            else if (sm === 'bottom') sy = h * 0.25;
        } else if (window.flux && window.flux.isEditorSplit && window.flux.isEditorSplit()) {
            const sm = window.flux.state.editorSplitMode;
            if (sm === 'left') sx = w * 0.75;
            else if (sm === 'right') sx = w * 0.25;
            else if (sm === 'top') sy = h * 0.75;
            else if (sm === 'bottom') sy = h * 0.25;
        }

        return { x: sx, y: sy };
    },

    addLine(color, snapAngle = false, snapEndpoints = false, isAutoColor = true) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newLine = {
            id: this.generateElementId(),
            type: 'line',
            p1: { x: center.x - 50, y: center.y },
            p2: { x: center.x + 50, y: center.y },
            color,
            isAutoColor: !!isAutoColor,
            width: 3,
            strokeWidth: 3,
            dashStyle: 'solid',
            arrowStart: false,
            arrowEnd: false,
            snapAngle: !!snapAngle,
            snapEndpoints: !!snapEndpoints
        };

        this.elements.push(newLine);
        newLine._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newLine);
        this.recordAdd([newLine]);
        this.interaction.selectedElements = [newLine];
        this.invalidateStaticLayer();
        this.render();

        if(window.flux) window.flux.updateEditBar();
    },

    snapLineEndpoints(el) {
        if (!el || el.type !== 'line' || el.locked) return;
        const snapThreshold = 30 / this.view.scale;

        ['p1', 'p2'].forEach(key => {
            let closestDist = Infinity;
            let bestTarget = null;
            for (let i = 0; i < this.elements.length; i++) {
                const other = this.elements[i];
                if (other === el || other.type !== 'line') continue;
                [other.p1, other.p2].forEach(pt => {
                    const d = Math.hypot(el[key].x - pt.x, el[key].y - pt.y);
                    if (d <= snapThreshold && d < closestDist) {
                        closestDist = d;
                        bestTarget = pt;
                    }
                });
            }
            if (bestTarget) {
                el[key].x = bestTarget.x;
                el[key].y = bestTarget.y;
            }
        });
    },

    /**
     * @method snapLineTo45
     * @description Snaps a line to the nearest 45-degree angle (horizontal, vertical, or 45° diagonal)
     * keeping p1 as the origin anchor point.
     * @param {Object} el - The line element to snap.
     */
    snapLineTo45(el) {
        if (!el || el.type !== 'line' || el.locked) return;
        const snapped = FluxGeometry.snapPointTo45(el.p1, el.p2);
        el.p2.x = snapped.x;
        el.p2.y = snapped.y;
    },

    startPath(color, isAutoColor = true, width = 3, dashStyle = 'solid', opacity = 1) {
        const cleanOpacity = (typeof opacity === 'number' && Number.isFinite(opacity))
            ? Math.min(1, Math.max(0.05, opacity))
            : 1;
        const newLine = {
            id: this.generateElementId(),
            type: 'pen',
            points: [],
            color,
            isAutoColor: !!isAutoColor,
            width: width,
            strokeWidth: width,
            dashStyle: dashStyle,
            opacity: cleanOpacity
        };

        this.elements.push(newLine);
        newLine._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newLine);
        this.interaction.draggedElement = newLine;
        this.interaction.isDrawingPath = true;
        document.body.classList.add('is-drawing');
    },

    addShape(shapeType, color, isAutoColor = true, fillColor = 'transparent', isAutoFill = false) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newShape = {
            id: this.generateElementId(),
            type: 'shape',
            shapeType,
            x: center.x - 100,
            y: center.y - 100,
            width: 200,
            height: 200,
            color,
            fillColor: fillColor || 'transparent',
            isAutoColor: !!isAutoColor,
            isAutoFill: !!isAutoFill,
            strokeWidth: 3,
            dashStyle: 'solid'
        };

        this.elements.push(newShape);
        newShape._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newShape);
        this.recordAdd([newShape]);
        this.interaction.selectedElements = [newShape];
        this.invalidateStaticLayer();
        this.render();

        if(window.flux) window.flux.updateEditBar();
    },

    addText(color, isAutoColor = true) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newText = {
            id: this.generateElementId(),
            type: 'text',
            content: "",
            placeholder: this.getDefaultTextPlaceholder(),
            x: center.x - 125,
            y: center.y - 75,
            width: 250,
            height: 150,
            color,
            isAutoColor: !!isAutoColor,
            fontSize: 16,
            textAlign: 'left',
            renderedImage: null
        };

        this.elements.push(newText);
        newText._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newText);
        this.recordAdd([newText]);
        this.interaction.selectedElements = [newText];
        this.invalidateStaticLayer();
        this.render();

        if(window.flux) window.flux.updateEditBar();
    },

    addTextWithContent(content, color, isAutoColor = true) {
        const normalized = String(content || '').replace(/\r\n?/g, '\n');
        const trimmed = normalized.trim();
        const isPureMath = trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4 && trimmed.indexOf('$$', 2) === trimmed.length - 2;

        const fontSize = 16;
        const lines = normalized.split('\n');
        const maxLineLen = Math.max(...lines.map(l => l.length), 1);
        const width = Math.min(520, Math.max(250, Math.round(maxLineLen * 9.5 + 32)));
        const charsPerLine = Math.max(20, Math.floor((width - 24) / 9.2));
        let totalLines = 0;
        for (let i = 0; i < lines.length; i++) {
            totalLines += Math.max(1, Math.ceil(lines[i].length / charsPerLine));
        }
        const height = Math.min(600, Math.max(90, Math.round(totalLines * (fontSize * 1.55) + 28)));

        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newText = {
            id: this.generateElementId(),
            type: 'text',
            content: normalized,
            placeholder: this.getDefaultTextPlaceholder(),
            x: center.x - width / 2,
            y: center.y - height / 2,
            width,
            height,
            color,
            isAutoColor: !!isAutoColor,
            fontSize,
            textAlign: isPureMath ? 'center' : 'left',
            renderedImage: null
        };

        this.elements.push(newText);
        newText._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newText);
        this.recordAdd([newText]);
        this.interaction.selectedElements = [newText];
        this.invalidateStaticLayer();
        this.render();

        if (window.flux) window.flux.updateEditBar();
    },

    addImage(src, assetId = null, blob = null) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);
        const newImg = {
            id: this.generateElementId(),
            type: 'image',
            assetId: assetId || null,
            x: center.x - 150,
            y: center.y - 150,
            width: 300,
            height: 300,
            imgObj: null,
            imgObjectUrl: null
        };
        if (!assetId && src) {
            newImg.src = src;
        }

        let objectUrl = null;
        let imgSource = src || null;
        if (blob instanceof Blob) {
            objectUrl = URL.createObjectURL(blob);
            imgSource = objectUrl;
        }

        if (imgSource) {
            newImg.isLoadingImg = true;
            // Preload image to calculate aspect ratio, downscale for RAM efficiency, and keep centered
            const temp = new Image();
            temp.onload = () => {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                if (!this.elements.includes(newImg)) {
                    this.disposeBitmapRef(temp);
                    newImg.isLoadingImg = false;
                    return;
                }
                const ratio = (temp.naturalWidth || temp.width) / Math.max(1, temp.naturalHeight || temp.height);
                if (ratio > 1) newImg.height = newImg.width / ratio;
                else newImg.width = newImg.height * ratio;
                newImg.x = center.x - newImg.width / 2;
                newImg.y = center.y - newImg.height / 2;

                const targetW = this.getImageTargetWidth(newImg);
                const downscaled = this.createDownscaledBitmapFromImage(temp, targetW);
                if (downscaled && downscaled.ref) {
                    if (downscaled.ref !== temp) {
                        this.disposeBitmapRef(temp);
                    }
                    newImg.imgObj = downscaled.ref;
                    newImg.imgNaturalWidth = downscaled.natW;
                    newImg.imgDecodedWidth = downscaled.decodedW;
                    this.registerBitmapCache(newImg, downscaled.ref);
                } else {
                    newImg.imgObj = temp;
                    this.registerBitmapCache(newImg, temp);
                }
                newImg.imgObjectUrl = null;
                newImg.isLoadingImg = false;
                this.updateElementInBlocks(newImg);
                this.invalidateStaticLayer();
                this.render();
            };
            temp.onerror = () => {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                this.disposeBitmapRef(temp);
                newImg.isLoadingImg = false;
            };
            temp.src = imgSource;
        }

        this.elements.push(newImg);
        newImg._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newImg);
        this.recordAdd([newImg]);
        this.interaction.selectedElements = [newImg];
        this.invalidateStaticLayer();
        this.render();
        if(window.flux) window.flux.updateEditBar();
    },

    /**
     * @method addPDF
     * @description Creates a PDF element wrapper.
     * Note: This does NOT render the PDF pages on the board directly to avoid memory issues.
     * It renders a preview card, and opens the full reader on double click.
     */
    addPDF(fileName, fileUrl, assetId = null, color = null, isAutoColor = true) {
        const vCenter = this.getVisibleCenterScreen();
        const center = this.screenToWorld(vCenter.x, vCenter.y);

        const autoColor = this.themeColors.autoColor;
        const newPDF = {
            id: this.generateElementId(),
            type: 'pdf',
            name: fileName,
            assetId: assetId || null,
            src: fileUrl || null,
            x: center.x - 155,
            y: center.y - 45,
            width: 310,
            height: 90,
            color: color || autoColor,
            isAutoColor: !!isAutoColor,
            renderedImage: null,
            annotations: [] // Stores highlights/drawings relative to the PDF pages
        };

        this.elements.push(newPDF);
        newPDF._zIndex = this.elements.length - 1;
        this.updateElementInBlocks(newPDF);
        this.recordAdd([newPDF]);
        this.interaction.selectedElements = [newPDF];
        this.invalidateStaticLayer();
        this.render();
        if(window.flux) window.flux.updateEditBar();
    },

    /**
     * @method pasteElements
     * @description Inserts elements into the board with fresh IDs.
     * Centers them in current viewport when pasted from another board/workspace.
     */
    pasteElements(rawElements, isSameBoard) {
        if (!rawElements || rawElements.length === 0) return;

        const newSelected = [];
        const autoColor = this.themeColors.autoColor;

        // Calculate bounding box of source elements
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const el of rawElements) {
            const b = this.getElementBounds(el);
            if (b) {
                if (b.minX < minX) minX = b.minX;
                if (b.maxX > maxX) maxX = b.maxX;
                if (b.minY < minY) minY = b.minY;
                if (b.maxY > maxY) maxY = b.maxY;
            }
        }

        let shiftX = 0;
        let shiftY = 0;

        if (minX !== Infinity && maxX !== -Infinity) {
            const vCenter = this.getVisibleCenterScreen();
            const worldCenter = this.screenToWorld(vCenter.x, vCenter.y);
            const sourceCenterX = (minX + maxX) / 2;
            const sourceCenterY = (minY + maxY) / 2;
            shiftX = worldCenter.x - sourceCenterX;
            shiftY = worldCenter.y - sourceCenterY;
        }

        for (const raw of rawElements) {
            const clone = JSON.parse(JSON.stringify(raw));
            delete clone._bounds;
            delete clone._zIndex;
            delete clone._path2d;
            clone.id = this.generateElementId();
            clone.locked = false;

            if (clone.isAutoColor) clone.color = autoColor;
            if (clone.isAutoFill) clone.fillColor = autoColor;

            if (clone.type === 'line') {
                clone.p1.x += shiftX; clone.p1.y += shiftY;
                clone.p2.x += shiftX; clone.p2.y += shiftY;
            } else if (clone.type === 'pen') {
                clone.points.forEach(p => { p.x += shiftX; p.y += shiftY; });
            } else if (clone.type === 'shape' || clone.type === 'text' || clone.type === 'image' || clone.type === 'pdf' || clone.type === 'highlight') {
                clone.x += shiftX; clone.y += shiftY;
            }

            if (clone.type === 'text' || clone.type === 'pdf') {
                clone.renderedImage = null;
                clone.renderedScale = null;
                clone.renderedCrop = null;
            }
            if (clone.type === 'image') {
                clone.imgObj = null;
                clone.imgObjectUrl = null;
                clone.isLoadingImg = false;
                if (clone.assetId && clone.src) delete clone.src;
            }
            if (clone.type === 'pdf' && !clone.annotations) clone.annotations = [];

            this.elements.push(clone);
            clone._zIndex = this.elements.length - 1;
            this.updateElementInBlocks(clone);
            newSelected.push(clone);
        }

        this.recordAdd(newSelected);
        this.interaction.selectedElements = newSelected;
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render();
        if (window.flux) window.flux.updateEditBar();
    },

    duplicateSelected() {
        if (this.interaction.selectedElements.length === 0) return;
        const newSelected = [];

        this.interaction.selectedElements.forEach(el => {
            const clone = this.cloneCleanElement(el);
            clone.id = this.generateElementId();
            clone.locked = false;

            const offset = 20 / this.view.scale;

            // Offset positions so duplicates don't stack perfectly on top
            if (clone.type === 'line') {
                clone.p1.x += offset; clone.p1.y += offset;
                clone.p2.x += offset; clone.p2.y += offset;
            } else if (clone.type === 'pen') {
                clone.points.forEach(p => { p.x += offset; p.y += offset; });
            } else if (clone.type === 'shape' || clone.type === 'text' || clone.type === 'image' || clone.type === 'pdf' || clone.type === 'highlight') {
                clone.x += offset; clone.y += offset;
            }

            // Invalidate render caches
            if (clone.type === 'text' || clone.type === 'pdf') {
                clone.renderedImage = null;
                clone.renderedScale = null;
                clone.renderedCrop = null;
            }

            if (clone.type === 'pdf' && !clone.annotations) {
                clone.annotations = [];
            }

            this.elements.push(clone);
            clone._zIndex = this.elements.length - 1;
            this.updateElementInBlocks(clone);
            newSelected.push(clone);
        });

        this.recordAdd(newSelected);
        this.interaction.selectedElements = newSelected;
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer();
        this.render();
        if (window.flux) window.flux.updateEditBar();
    },

    deleteSelected() {
        if (this.interaction.selectedElements.length === 0) return;
        const selectedSet = new Set(this.interaction.selectedElements);
        const deletedItems = [];

        // Remove in descending index order so undo re-insert in reverse restores exact indices
        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (selectedSet.has(el)) {
                deletedItems.push({ index: i, el: this.cloneCleanElement(el) });
                this.removeElementFromBlocks(el);
                this.releaseElementBitmap(el);
                this.elements.splice(i, 1);
            }
        }

        if (deletedItems.length > 0) {
            this.updateZIndices();
            this.pushHistory({ type: 'delete', items: deletedItems });
        }

        this.interaction.selectedElements = [];
        this.invalidateStaticLayer();
        this.invalidateSelectionLayer(true);
        this.render();
        if(window.flux) window.flux.updateEditBar();
    },

    /**
     * @method getPdfPreviewHit
     * @description Detects if the click or touch hits the "Preview" button inside a PDF element card.
     */
    getPdfPreviewHit(mouse) {
        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (el.type === 'pdf') {
                const scale = el.width / 310;
                const btnXStart = el.x + (66 * scale);
                const btnXEnd = el.x + (164 * scale);
                const btnYStart = el.y + (42 * scale);
                const btnYEnd = el.y + (74 * scale);

                if (mouse.x >= btnXStart && mouse.x <= btnXEnd &&
                    mouse.y >= btnYStart && mouse.y <= btnYEnd) {
                    return el;
                }
            }
        }
        return null;
    },

    getLinkHit(mouse) {
        if (this.view.scale < this.config.lodThreshold) return null;

        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (el.type === 'text') {
                if (!el._linkRegions || el._linkRegions.length === 0) continue;
                if (mouse.x < el.x || mouse.x > el.x + el.width || mouse.y < el.y || mouse.y > el.y + el.height) continue;

                const localX = mouse.x - el.x;
                const localY = mouse.y - el.y;
                for (let j = 0; j < el._linkRegions.length; j++) {
                    const r = el._linkRegions[j];
                    if (localX >= r.x && localX <= r.x + r.width && localY >= r.y && localY <= r.y + r.height) {
                        return { element: el, url: r.url };
                    }
                }
            } else if (
                el.type === 'image' ||
                el.type === 'pdf' ||
                (el.type === 'shape' && el.fillColor && el.fillColor !== 'transparent')
            ) {
                if (this.isPointInElement(mouse, el)) {
                    return null;
                }
            }
        }
        return null;
    },

    openExternalLink(url) {
        const safeUrl = FluxMarkdownParser.sanitizeLinkUrl(url);
        if (!safeUrl) return;

        if (window.flux && typeof window.flux.requestOpenLink === 'function') {
            window.flux.requestOpenLink(safeUrl);
            return;
        }

        this.launchExternalLink(safeUrl);
    },

    launchExternalLink(safeUrl) {
        if (!safeUrl) return;

        if (/^(mailto:|tel:)/i.test(safeUrl)) {
            const a = document.createElement('a');
            a.href = safeUrl;
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            a.remove();
            return;
        }

        const win = window.open(safeUrl, '_blank');
        if (win) {
            try { win.opener = null; } catch (_) {}
        } else {
            const a = document.createElement('a');
            a.href = safeUrl;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            a.remove();
        }
    },

    commitPendingDragOffset() {
        const dragOffset = this.interaction.dragOffset;
        const dx = dragOffset ? dragOffset.x : 0;
        const dy = dragOffset ? dragOffset.y : 0;

        if (
            this.interaction.isDraggingElements &&
            this.interaction.hasMovedDuringDrag &&
            this.interaction.pendingModifyElements &&
            this.interaction.pendingModifyElements.length > 0 &&
            (dx !== 0 || dy !== 0)
        ) {
            const movable = this.interaction.pendingModifyElements;
            for (let i = 0; i < movable.length; i++) {
                const el = movable[i];
                if (el.type === 'line') {
                    el.p1.x += dx; el.p1.y += dy;
                    el.p2.x += dx; el.p2.y += dy;
                } else if (el.type === 'pen') {
                    const pts = el.points;
                    for (let j = 0; j < pts.length; j++) {
                        pts[j].x += dx;
                        pts[j].y += dy;
                    }
                    el._path2d = null;
                } else if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'pdf' || el.type === 'highlight') {
                    el.x += dx;
                    el.y += dy;
                }

                if (el._bounds) {
                    el._bounds.minX += dx;
                    el._bounds.maxX += dx;
                    el._bounds.minY += dy;
                    el._bounds.maxY += dy;
                    this.updateElementInBlocks(el, true);
                } else {
                    this.updateElementInBlocks(el);
                }
            }

            if (this.interaction.pendingModifyBefore) {
                this.recordModify(
                    this.interaction.pendingModifyBefore,
                    movable.map(el => this.cloneCleanElement(el))
                );
            }
            this.invalidateSelectionLayer();
        }

        this.interaction.dragOffset = { x: 0, y: 0 };
        this.interaction.pendingModifyBefore = null;
        this.interaction.pendingModifyElements = null;
        this.interaction.hasMovedDuringDrag = false;
    },

    getElementHandles(el) {
        if (el.type === 'line') return [el.p1, el.p2];

        // PDF has handles only on corners (resize constrain preferred)
        if (el.type === 'pdf') {
            const {x, y, width: w, height: h} = el;
            return [
                {x, y, id: 0},
                {x: x+w, y, id: 2},
                {x: x+w, y: y+h, id: 4},
                {x, y: y+h, id: 6}
            ];
        }

        // Horizontal line highlights only expose left/right width handles
        if (el.type === 'highlight' && el.highlightMode === 'line') {
            const {x, y, width: w, height: h} = el;
            return [
                {x: x + w, y: y + h / 2, id: 3},
                {x, y: y + h / 2, id: 7}
            ];
        }

        // Box elements (Text, Shape, Image, Rectangle Highlight) have 8 handles
        if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'highlight') {
            const {x, y, width: w, height: h} = el;
            return [
                {x, y, id: 0}, {x: x+w/2, y, id: 1}, {x: x+w, y, id: 2},
                {x: x+w, y: y+h/2, id: 3}, {x: x+w, y: y+h, id: 4}, {x: x+w/2, y: y+h, id: 5},
                {x, y: y+h, id: 6}, {x, y: y+h/2, id: 7}
            ];
        }
        return [];
    },

    resizeElement(el, handleIdx, mouse) {
        if (!el || el.locked) return;
        this.invalidateSelectionLayer();
        if (el.renderedImage) this.releaseRenderedImage(el); // Invalidate & free cache

        if (el.type === 'line') {
            const key = handleIdx === 0 ? 'p1' : 'p2';
            const otherKey = handleIdx === 0 ? 'p2' : 'p1';

            let targetX = mouse.x;
            let targetY = mouse.y;
            let didSnapEndpoint = false;

            if (el.snapEndpoints) {
                const snapScreenRadius = 26;
                const snapWorldRadius = snapScreenRadius / this.view.scale;
                let closestDist = Infinity;
                let bestEndpoint = null;

                for (let i = 0; i < this.elements.length; i++) {
                    const other = this.elements[i];
                    if (other === el || other.type !== 'line') continue;

                    const candidates = [other.p1, other.p2];
                    for (let c = 0; c < candidates.length; c++) {
                        const pt = candidates[c];
                        const d = Math.hypot(targetX - pt.x, targetY - pt.y);
                        if (d <= snapWorldRadius && d < closestDist) {
                            closestDist = d;
                            bestEndpoint = pt;
                        }
                    }
                }

                if (bestEndpoint) {
                    targetX = bestEndpoint.x;
                    targetY = bestEndpoint.y;
                    didSnapEndpoint = true;
                    this.interaction.snappedPoint = { x: targetX, y: targetY };
                } else {
                    this.interaction.snappedPoint = null;
                }
            } else {
                this.interaction.snappedPoint = null;
            }

            if (!didSnapEndpoint && el.snapAngle) {
                const anchor = el[otherKey];
                const snapped = FluxGeometry.snapPointTo45(anchor, { x: targetX, y: targetY });
                el[key].x = snapped.x;
                el[key].y = snapped.y;
            } else {
                el[key].x = targetX;
                el[key].y = targetY;
            }
            return;
        }

        if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'pdf' || el.type === 'highlight') {
            const minW = el.type === 'highlight' ? 8 : 20;
            const minH = el.type === 'highlight' ? 4 : 20;
            const right = el.x + el.width;
            const bottom = el.y + el.height;
            const isCorner = [0, 2, 4, 6].includes(handleIdx);
            const proportional = isCorner && el.type !== 'text' && el.type !== 'highlight';
            const ratio = this.interaction.aspectRatio;

            // 1. Calculate new dimensions based on handle direction
            switch(handleIdx) {
                case 0: el.width = right - mouse.x; el.height = bottom - mouse.y; break;
                case 1: el.height = bottom - mouse.y; break;
                case 2: el.width = mouse.x - el.x; el.height = bottom - mouse.y; break;
                case 3: el.width = mouse.x - el.x; break;
                case 4: el.width = mouse.x - el.x; el.height = mouse.y - el.y; break;
                case 5: el.height = mouse.y - el.y; break;
                case 6: el.width = right - mouse.x; el.height = mouse.y - el.y; break;
                case 7: el.width = right - mouse.x; break;
            }

            // 2. Enforce Proportional scaling for Images/PDFs/Shapes on corners
            if (proportional) {
                if (el.width / ratio > el.height) el.height = el.width / ratio;
                else el.width = el.height * ratio;
            }

            // 3. Min size constraints
            if (el.width < minW) {
                el.width = minW;
                if (proportional) el.height = el.width / ratio;
            }
            if (el.height < minH) {
                el.height = minH;
                if (proportional) el.width = el.height * ratio;
            }

            // 4. Adjust Position (Anchor logic)
            if (handleIdx === 0) { el.x = right - el.width; el.y = bottom - el.height; }
            else if (handleIdx === 1) { el.y = bottom - el.height; }
            else if (handleIdx === 2) { el.y = bottom - el.height; }
            else if (handleIdx === 6) { el.x = right - el.width; }
            else if (handleIdx === 7) { el.x = right - el.width; }
        }
    },

    /**
     * @method isPointInElement
     * @description Hit testing logic for selection.
     */
    isPointInElement(p, el) {
        if (el.type === 'line' || el.type === 'pen') {
            const b = this.getElementBounds(el);
            if (b) {
                const hitMargin = Math.max(
                    this.config.hitThreshold / this.view.scale,
                    (el.strokeWidth || el.width || 3) / 2 + 15 / this.view.scale
                );
                if (
                    p.x < b.minX - hitMargin ||
                    p.x > b.maxX + hitMargin ||
                    p.y < b.minY - hitMargin ||
                    p.y > b.maxY + hitMargin
                ) {
                    return false;
                }
            }

            // Calculate distance to segment/polyline
            const effectiveHitThreshold = Math.max(this.config.hitThreshold, ((el.strokeWidth || el.width || 3) * this.view.scale) / 2 + 15);
            if (el.type === 'line') return FluxGeometry.getDistPointToSegment(p, el.p1, el.p2) * this.view.scale < effectiveHitThreshold;
            const pts = el.points;
            if (!pts || pts.length === 0) return false;
            if (pts.length === 1) {
                return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) * this.view.scale < effectiveHitThreshold;
            }
            // For pen, check every segment
            for (let i = 0; i < pts.length - 1; i++) {
                if (FluxGeometry.getDistPointToSegment(p, pts[i], pts[i + 1]) * this.view.scale < effectiveHitThreshold) {
                    return true;
                }
            }
            return false;
        }
        // AABB check for boxes
        if (el.type === 'highlight') {
            const padY = el.highlightMode === 'line'
                ? Math.max(0, (14 / this.view.scale - el.height) / 2)
                : 0;
            return p.x >= el.x && p.x <= el.x + el.width && p.y >= el.y - padY && p.y <= el.y + el.height + padY;
        }
        if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'pdf') {
            return p.x >= el.x && p.x <= el.x + el.width && p.y >= el.y && p.y <= el.y + el.height;
        }
        return false;
    },

    toggleElementInSelection(el) {
        if (!el) return;
        const idx = this.interaction.selectedElements.indexOf(el);
        if (idx !== -1) {
            this.interaction.selectedElements.splice(idx, 1);
        } else {
            this.interaction.selectedElements.push(el);
            if (this.interaction.selectedElements.length > 1) {
                this.interaction.selectedElements.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
            }
        }
    },

    finalizeSelection(additive = false) {
        const box = this.interaction.selectionBox; if (!box) return;
        const x1 = Math.min(box.startX, box.currentX), y1 = Math.min(box.startY, box.currentY);
        const x2 = Math.max(box.startX, box.currentX), y2 = Math.max(box.startY, box.currentY);

        const minBc = this.getBlockCoords(x1, y1);
        const maxBc = this.getBlockCoords(x2, y2);
        const candidateSet = new Set();

        for (let bx = minBc.bx; bx <= maxBc.bx; bx++) {
            for (let by = minBc.by; by <= maxBc.by; by++) {
                const block = this.blocks.get(this.getBlockKey(bx, by));
                if (!block || !block.elements || block.elements.size === 0) continue;
                for (const el of block.elements) {
                    candidateSet.add(el);
                }
            }
        }

        const selected = [];
        for (const el of candidateSet) {
            if (el.type === 'line') {
                if (el.p1.x >= x1 && el.p1.x <= x2 && el.p1.y >= y1 && el.p1.y <= y2) {
                    selected.push(el);
                }
            } else if (el.type === 'pen') {
                const pts = el.points;
                if (!pts || pts.length === 0) continue;
                const b = this.getElementBounds(el);
                if (b) {
                    if (b.maxX < x1 || b.minX > x2 || b.maxY < y1 || b.minY > y2) continue;
                    if (b.minX >= x1 && b.maxX <= x2 && b.minY >= y1 && b.maxY <= y2) {
                        selected.push(el);
                        continue;
                    }
                }
                for (let i = 0; i < pts.length; i++) {
                    const p = pts[i];
                    if (p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2) {
                        selected.push(el);
                        break;
                    }
                }
            } else if (el.type === 'shape' || el.type === 'text' || el.type === 'image' || el.type === 'pdf' || el.type === 'highlight') {
                // Strict containment for box elements
                if (el.x >= x1 && el.x + el.width <= x2 && el.y >= y1 && el.y + el.height <= y2) {
                    selected.push(el);
                }
            }
        }

        if (additive) {
            const existingSet = new Set(this.interaction.selectedElements);
            for (const el of selected) {
                if (!existingSet.has(el)) {
                    this.interaction.selectedElements.push(el);
                    existingSet.add(el);
                }
            }
            if (this.interaction.selectedElements.length > 1) {
                this.interaction.selectedElements.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
            }
        } else {
            if (selected.length > 1) {
                selected.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
            }
            this.interaction.selectedElements = selected;
        }
    },

    erasePenStrokesAlongSegment(p1, p2) {
        const screenRadius = 12;
        const worldRadius = screenRadius / this.view.scale;
        const segMinX = Math.min(p1.x, p2.x) - worldRadius;
        const segMaxX = Math.max(p1.x, p2.x) + worldRadius;
        const segMinY = Math.min(p1.y, p2.y) - worldRadius;
        const segMaxY = Math.max(p1.y, p2.y) + worldRadius;

        const toRemove = [];
        for (let i = 0; i < this.elements.length; i++) {
            const el = this.elements[i];
            if (el.locked) continue;

            if (el.type === 'highlight') {
                const rx1 = el.x - worldRadius;
                const ry1 = el.y - worldRadius;
                const rx2 = el.x + (el.width || 0) + worldRadius;
                const ry2 = el.y + (el.height || 0) + worldRadius;

                if (Math.max(p1.x, p2.x) < rx1 || Math.min(p1.x, p2.x) > rx2 ||
                    Math.max(p1.y, p2.y) < ry1 || Math.min(p1.y, p2.y) > ry2) {
                    continue;
                }

                const p1In = p1.x >= rx1 && p1.x <= rx2 && p1.y >= ry1 && p1.y <= ry2;
                const p2In = p2.x >= rx1 && p2.x <= rx2 && p2.y >= ry1 && p2.y <= ry2;
                let hit = p1In || p2In;
                if (!hit) {
                    const tl = { x: rx1, y: ry1 };
                    const tr = { x: rx2, y: ry1 };
                    const br = { x: rx2, y: ry2 };
                    const bl = { x: rx1, y: ry2 };
                    hit = FluxGeometry.segmentsIntersect(p1, p2, tl, tr) ||
                          FluxGeometry.segmentsIntersect(p1, p2, tr, br) ||
                          FluxGeometry.segmentsIntersect(p1, p2, br, bl) ||
                          FluxGeometry.segmentsIntersect(p1, p2, bl, tl);
                }
                if (hit) {
                    toRemove.push(el);
                }
                continue;
            }

            if (el.type !== 'pen' || !el.points || el.points.length === 0) continue;

            const bounds = this.getElementBounds(el);
            if (bounds) {
                if (bounds.maxX < segMinX || bounds.minX > segMaxX || bounds.maxY < segMinY || bounds.minY > segMaxY) {
                    continue;
                }
            }

            const halfStroke = (el.strokeWidth || el.width || 3) / 2;
            const threshold = worldRadius + halfStroke;

            let hit = false;
            if (el.points.length === 1) {
                if (FluxGeometry.getDistPointToSegment(el.points[0], p1, p2) <= threshold) {
                    hit = true;
                }
            } else {
                for (let j = 0; j < el.points.length - 1; j++) {
                    if (FluxGeometry.getDistSegmentToSegment(p1, p2, el.points[j], el.points[j + 1]) <= threshold) {
                        hit = true;
                        break;
                    }
                }
            }

            if (hit) {
                toRemove.push(el);
            }
        }

        if (toRemove.length > 0) {
            const removeSet = new Set(toRemove);
            if (!this.interaction.pendingErasedItems) {
                this.interaction.pendingErasedItems = [];
            }
            for (let i = this.elements.length - 1; i >= 0; i--) {
                const el = this.elements[i];
                if (removeSet.has(el)) {
                    this.interaction.pendingErasedItems.push({ index: i, el: this.cloneCleanElement(el) });
                    this.removeElementFromBlocks(el);
                    this.elements.splice(i, 1);
                }
            }
            this.updateZIndices();
            this.interaction.selectedElements = this.interaction.selectedElements.filter(el => !removeSet.has(el));
            return true;
        }
        return false;
    }
};