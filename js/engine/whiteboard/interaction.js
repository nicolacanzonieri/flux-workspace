/**
 * @object FluxWBInteraction
 * @description Mixin handling unified pointer/touch/stylus/wheel/gesture input,
 * palm rejection, hold-to-select, hold-to-straighten, pen stroke capture, and highlighter drafting for FluxWhiteboard.
 */
window.FluxWBInteraction = {
    /**
     * @method getPointerPos
     * @description Normalizes pointer coordinates relative to the canvas DOM element.
     * Handles both MouseEvent and TouchEvent.
     */
    getPointerPos(e) {
        const rect = this.canvas.getBoundingClientRect();
        let clientX = e.clientX;
        let clientY = e.clientY;

        if (e.touches && e.touches.length > 0) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else if (e.changedTouches && e.changedTouches.length > 0) {
            clientX = e.changedTouches[0].clientX;
            clientY = e.changedTouches[0].clientY;
        }

        const dpr = window.devicePixelRatio || 1;
        const logicalWidth = this.canvas.width / dpr;
        const logicalHeight = this.canvas.height / dpr;

        const scaleX = rect.width > 0 ? (logicalWidth / rect.width) : 1;
        const scaleY = rect.height > 0 ? (logicalHeight / rect.height) : 1;

        return {
            x: (clientX - rect.left) * scaleX,
            y: (clientY - rect.top) * scaleY
        };
    },

    simplifyPenPoints(points, tolerance = 0.35, maxSegmentDist = Infinity) {
        return FluxGeometry.simplifyPenPoints(points, tolerance, maxSegmentDist);
    },

    appendSamplesToPenStroke(el, samples, minScreenDist = 1.5) {
        if (!el || !el.points) return false;
        const pts = el.points;
        let added = false;

        for (let i = 0; i < samples.length; i++) {
            const ev = samples[i];
            if (!ev || !Number.isFinite(ev.clientX) || !Number.isFinite(ev.clientY)) continue;
            const pos = this.getPointerPos(ev);
            const worldPt = this.screenToWorld(pos.x, pos.y);
            const lastPt = pts[pts.length - 1];
            if (!lastPt) {
                const newPt = { x: worldPt.x, y: worldPt.y };
                pts.push(newPt);
                this.expandPenBounds(el, newPt);
                added = true;
            } else {
                const screenDist = Math.hypot((worldPt.x - lastPt.x) * this.view.scale, (worldPt.y - lastPt.y) * this.view.scale);
                if (screenDist >= minScreenDist) {
                    const newPt = { x: worldPt.x, y: worldPt.y };
                    pts.push(newPt);
                    this.expandPenBounds(el, newPt);
                    added = true;
                }
            }
        }

        if (added) {
            el._path2d = null;
            this.updateElementInBlocks(el, true);
        }
        return added;
    },

    finalizePenStroke(e) {
        const wasSnapped = !!(this.interaction.holdStraighten && this.interaction.holdStraighten.snapped);
        this.clearHoldStraighten();
        const drawnEl = this.interaction.draggedElement;
        const pts = drawnEl ? drawnEl.points : [];
        if (drawnEl && pts && pts.length > 0) {
            if (wasSnapped && pts.length >= 2) {
                if (e && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
                    const pos = this.getPointerPos(e);
                    const worldPt = this.screenToWorld(pos.x, pos.y);
                    const liftDist = Math.hypot((worldPt.x - pts[1].x) * this.view.scale, (worldPt.y - pts[1].y) * this.view.scale);
                    if (liftDist > 4) {
                        pts[1] = { x: worldPt.x, y: worldPt.y };
                    }
                    drawnEl.points = [pts[0], pts[1]];
                    this.updateElementInBlocks(drawnEl);
                }
            } else {
                if (e) {
                    const coalesced = (typeof e.getCoalescedEvents === 'function') ? e.getCoalescedEvents() : null;
                    if (coalesced && coalesced.length > 0) {
                        this.appendSamplesToPenStroke(drawnEl, coalesced, 0.5);
                    }
                    this.appendSamplesToPenStroke(drawnEl, [e], 0.25);
                }
                if (pts.length > 2) {
                    const tolerance = Math.min(0.35, 0.35 / Math.max(0.5, this.view.scale));
                    const maxSegDist = 6 / Math.max(0.2, this.view.scale);
                    drawnEl.points = this.simplifyPenPoints(pts, tolerance, maxSegDist);
                    this.updateElementInBlocks(drawnEl);
                }
            }
            drawnEl._path2d = null;
            this.recordAdd([drawnEl]);
        }

        this.interaction.isDrawingPath = false;
        this.interaction.isTouchStrokeTentative = false;
        this.interaction.activeDrawPointerId = null;
        this.interaction.activeDrawPointerType = null;
        this.interaction.draggedElement = null;
        this.resetActiveStrokeBuffer();
        this.invalidateStaticLayer();
        document.body.classList.remove('is-drawing');

        this.render();
        if (window.flux) {
            window.flux.updateEditBar();
        }
    },

    updateHighlightDraft(currentWorld) {
        const draft = this.interaction.highlightDraft;
        if (!draft || !currentWorld) return;

        if (draft.highlightMode === 'text') {
            if (!draft.charLayout || draft.charLayout.length === 0) return;
            const endIdx = this.findNearestCharIndex(draft.charLayout, currentWorld);
            if (endIdx !== -1) {
                draft.endIdx = endIdx;
                draft.rects = this.computeTextHighlightRects(draft.charLayout, draft.startIdx, draft.endIdx);
            }
            return;
        }

        if (draft.highlightMode === 'line') {
            const h = Math.max(4, draft.lineHeight || 24);
            draft.x = Math.min(draft.startX, currentWorld.x);
            draft.width = Math.abs(currentWorld.x - draft.startX);
            draft.y = draft.startY - h / 2;
            draft.height = h;
        } else {
            draft.x = Math.min(draft.startX, currentWorld.x);
            draft.y = Math.min(draft.startY, currentWorld.y);
            draft.width = Math.abs(currentWorld.x - draft.startX);
            draft.height = Math.abs(currentWorld.y - draft.startY);
        }
    },

    finalizeHighlightDraft(e) {
        const draft = this.interaction.highlightDraft;
        if (draft && e && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
            const pos = this.getPointerPos(e);
            const worldPt = this.screenToWorld(pos.x, pos.y);
            this.updateHighlightDraft(worldPt);
        }

        const minDragWorld = 2 / Math.max(0.1, this.view.scale);
        if (draft && draft.highlightMode === 'text') {
            const rects = Array.isArray(draft.rects) ? draft.rects : [];
            const createdList = [];
            for (let i = 0; i < rects.length; i++) {
                const r = rects[i];
                if (r.width > minDragWorld && r.height > 0.5) {
                    const hl = {
                        id: this.generateElementId(),
                        type: 'highlight',
                        highlightMode: 'text',
                        x: r.x,
                        y: r.y,
                        width: r.width,
                        height: r.height,
                        color: draft.color,
                        isAutoColor: !!draft.isAutoColor,
                        opacity: draft.opacity
                    };
                    this.elements.push(hl);
                    hl._zIndex = this.elements.length - 1;
                    this.updateElementInBlocks(hl);
                    createdList.push(hl);
                }
            }
            if (createdList.length > 0) {
                this.recordAdd(createdList);
                this.invalidateStaticLayer();
            }
        } else if (draft && draft.width > minDragWorld && (draft.highlightMode === 'line' || draft.height > minDragWorld)) {
            const created = {
                id: this.generateElementId(),
                type: 'highlight',
                highlightMode: draft.highlightMode === 'line' ? 'line' : 'rect',
                x: draft.x,
                y: draft.y,
                width: draft.width,
                height: draft.height,
                color: draft.color,
                isAutoColor: !!draft.isAutoColor,
                opacity: draft.opacity
            };
            this.elements.push(created);
            created._zIndex = this.elements.length - 1;
            this.updateElementInBlocks(created);
            this.recordAdd([created]);
            this.invalidateStaticLayer();
        }

        this.interaction.isDrawingHighlight = false;
        this.interaction.highlightDraft = null;
        this.interaction.isTouchStrokeTentative = false;
        this.interaction.activeDrawPointerId = null;
        this.interaction.activeDrawPointerType = null;
        document.body.classList.remove('is-drawing');

        this.render();
        if (window.flux) {
            window.flux.updateEditBar();
        }
    },

    startPenToolActionAt(worldPt, e, pType, allowLongPress = false) {
        this.interaction.selectedElements = [];

        // 4A. PEN STROKE ERASER MODE (Erase entire stroke/highlight on contact)
        if (window.flux && window.flux.state && window.flux.state.penEraserActive) {
            this.interaction.pendingErasedItems = [];
            this.interaction.isErasingPath = true;
            this.interaction.hasErasedDuringDrag = false;
            this.interaction.activeDrawPointerId = e.pointerId;
            this.interaction.activeDrawPointerType = pType;
            this.interaction.isTouchStrokeTentative = (pType === 'touch');
            this.interaction.touchStrokeStartTime = Date.now();
            this.interaction.prevEraserWorld = { x: worldPt.x, y: worldPt.y };
            this.interaction.eraserCursorWorld = { x: worldPt.x, y: worldPt.y };
            document.body.classList.add('is-drawing');

            if (this.erasePenStrokesAlongSegment(worldPt, worldPt)) {
                this.interaction.hasErasedDuringDrag = true;
                this.invalidateStaticLayer();
            }
            if (allowLongPress && !this.interaction.hasErasedDuringDrag) {
                this.startLongPressWatch(e, worldPt);
            }
            this.render();
            if (window.flux) window.flux.updateEditBar();
            return;
        }

        const autoColor = this.themeColors.autoColor;

        if (window.flux && window.flux.state && window.flux.state.penType === 'highlighter') {
            const fState = window.flux.state;
            const hlColor = fState.highlighterIsAuto
                ? autoColor
                : (fState.highlighterColor || '#facc15');
            const hlAuto = !!fState.highlighterIsAuto;
            const hlOpacity = (typeof fState.highlighterOpacity === 'number' && Number.isFinite(fState.highlighterOpacity))
                ? Math.min(1, Math.max(0.05, fState.highlighterOpacity))
                : 0.4;
            const hlMode = (fState.highlighterMode === 'line' || fState.highlighterMode === 'text')
                ? fState.highlighterMode
                : 'rect';
            const hlHeight = Math.max(4, fState.highlighterHeight || 24);

            if (hlMode === 'text') {
                const targetTextBox = this.findTextBoxAtForHighlight(worldPt);
                const charLayout = targetTextBox ? this.getTextBoxCharLayout(targetTextBox) : [];
                const maxHitDist = targetTextBox ? Math.max(28, (targetTextBox.fontSize || 16) * 1.8) : 0;
                const startIdx = (targetTextBox && charLayout.length > 0)
                    ? this.findNearestCharIndex(charLayout, worldPt, maxHitDist)
                    : -1;

                if (!targetTextBox || startIdx === -1) {
                    if (allowLongPress) {
                        this.interaction.activePrimaryPointerId = e.pointerId;
                        this.startLongPressWatch(e, worldPt);
                    }
                    return;
                }

                this.interaction.isDrawingHighlight = true;
                this.interaction.activeDrawPointerId = e.pointerId;
                this.interaction.activeDrawPointerType = pType;
                this.interaction.isTouchStrokeTentative = (pType === 'touch');
                this.interaction.touchStrokeStartTime = Date.now();
                this.interaction.highlightDraft = {
                    highlightMode: 'text',
                    targetEl: targetTextBox,
                    charLayout,
                    startX: worldPt.x,
                    startY: worldPt.y,
                    startIdx,
                    endIdx: startIdx,
                    rects: [],
                    color: hlColor,
                    isAutoColor: hlAuto,
                    opacity: hlOpacity
                };
                if (allowLongPress) {
                    this.startLongPressWatch(e, worldPt);
                }
                document.body.classList.add('is-drawing');
                this.render();
                window.flux.updateEditBar();
                return;
            }

            this.interaction.isDrawingHighlight = true;
            this.interaction.activeDrawPointerId = e.pointerId;
            this.interaction.activeDrawPointerType = pType;
            this.interaction.isTouchStrokeTentative = (pType === 'touch');
            this.interaction.touchStrokeStartTime = Date.now();
            this.interaction.highlightDraft = {
                highlightMode: hlMode,
                startX: worldPt.x,
                startY: worldPt.y,
                lineHeight: hlHeight,
                x: worldPt.x,
                y: hlMode === 'line' ? (worldPt.y - hlHeight / 2) : worldPt.y,
                width: 0,
                height: hlMode === 'line' ? hlHeight : 0,
                color: hlColor,
                isAutoColor: hlAuto,
                opacity: hlOpacity
            };
            if (allowLongPress) {
                this.startLongPressWatch(e, worldPt);
            }
            document.body.classList.add('is-drawing');
            this.render();
            window.flux.updateEditBar();
            return;
        }

        let penColor = autoColor;
        let isAuto = true;
        let strokeWidth = 3;
        let dashStyle = 'solid';
        let penOpacity = 1;

        if (window.flux && window.flux.state) {
            if (window.flux.state.penIsAuto) {
                penColor = autoColor;
                isAuto = true;
            } else if (window.flux.state.penColor) {
                penColor = window.flux.state.penColor;
                isAuto = false;
            }
            if (window.flux.state.penWidth) strokeWidth = window.flux.state.penWidth;
            if (window.flux.state.penDashStyle) dashStyle = window.flux.state.penDashStyle;
            if (typeof window.flux.state.penOpacity === 'number') penOpacity = window.flux.state.penOpacity;
        }

        this.startPath(penColor, isAuto, strokeWidth, dashStyle, penOpacity);
        this.interaction.activeDrawPointerId = e.pointerId;
        this.interaction.activeDrawPointerType = pType;
        this.interaction.isTouchStrokeTentative = (pType === 'touch');
        this.interaction.touchStrokeStartTime = Date.now();
        const firstPt = { x: worldPt.x, y: worldPt.y };
        this.interaction.draggedElement.points.push(firstPt);
        this.expandPenBounds(this.interaction.draggedElement, firstPt);
        this.updateElementInBlocks(this.interaction.draggedElement, true);
        if (penOpacity >= 0.999 && dashStyle === 'solid') {
            this.initActiveStrokeBuffer(this.interaction.draggedElement);
        }
        this.startHoldStraightenWatch(e);
        if (allowLongPress) {
            this.startLongPressWatch(e, worldPt);
        }
        this.render();
        if (window.flux) window.flux.updateEditBar();
    },

    // --- PALM REJECTION & STYLUS MANAGEMENT ---

    setPalmRejectionMode(mode) {
        const valid = (mode === 'stylus' || mode === 'off') ? mode : 'auto';
        this.config.palmRejectionMode = valid;
        if (valid === 'off') {
            this.config.stylusDetected = false;
        }
    },

    setLongPressSelectEnabled(enabled) {
        this.config.longPressSelectEnabled = !!enabled;
        this.clearLongPress();
    },

    setLongPressDelay(ms) {
        const parsed = parseInt(ms, 10);
        this.config.longPressDelay = Math.min(1200, Math.max(150, Number.isFinite(parsed) ? parsed : 450));
    },

    setLongPressIndicatorMode(mode) {
        const valid = (mode === 'none' || mode === 'instant') ? mode : 'fade';
        this.config.longPressIndicatorMode = valid;
    },

    setMultiSelectHoldDelay(ms) {
        const parsed = parseInt(ms, 10);
        this.config.multiSelectHoldDelay = Math.min(5000, Math.max(500, Number.isFinite(parsed) ? parsed : 2000));
    },

    setHoldStraightenEnabled(enabled) {
        this.config.holdStraightenEnabled = !!enabled;
        if (!enabled) this.clearHoldStraighten();
    },

    setHoldStraightenDelay(ms) {
        const parsed = parseInt(ms, 10);
        this.config.holdStraightenDelay = Math.min(1200, Math.max(200, Number.isFinite(parsed) ? parsed : 500));
    },

    clearHoldStraighten() {
        const hs = this.interaction.holdStraighten;
        if (!hs) return;
        if (hs.timerId) clearTimeout(hs.timerId);
        this.interaction.holdStraighten = null;
    },

    startHoldStraightenWatch(e) {
        this.clearHoldStraighten();
        if (!this.config.holdStraightenEnabled) return;
        const delay = Math.min(1200, Math.max(200, this.config.holdStraightenDelay || 500));
        const hs = {
            pointerId: e.pointerId,
            anchorClientX: e.clientX,
            anchorClientY: e.clientY,
            snapped: false,
            timerId: null
        };
        hs.timerId = setTimeout(() => {
            if (this.interaction.holdStraighten !== hs) return;
            this.snapCurrentStrokeToLine(hs);
        }, delay);
        this.interaction.holdStraighten = hs;
    },

    updateHoldStraightenWatch(e) {
        const hs = this.interaction.holdStraighten;
        if (!hs || hs.snapped || hs.pointerId !== e.pointerId) return;
        const moved = Math.hypot(e.clientX - hs.anchorClientX, e.clientY - hs.anchorClientY);
        if (moved <= 6) return;
        hs.anchorClientX = e.clientX;
        hs.anchorClientY = e.clientY;
        if (hs.timerId) clearTimeout(hs.timerId);
        const delay = Math.min(1200, Math.max(200, this.config.holdStraightenDelay || 500));
        hs.timerId = setTimeout(() => {
            if (this.interaction.holdStraighten !== hs) return;
            this.snapCurrentStrokeToLine(hs);
        }, delay);
    },

    snapCurrentStrokeToLine(hs) {
        if (!this.interaction.isDrawingPath || !this.interaction.draggedElement) return;
        const el = this.interaction.draggedElement;
        const pts = el.points;
        if (!pts || pts.length < 2) return;

        const startPt = pts[0];
        const endPt = pts[pts.length - 1];
        const screenDist = Math.hypot(
            (endPt.x - startPt.x) * this.view.scale,
            (endPt.y - startPt.y) * this.view.scale
        );
        if (screenDist < 12) return;

        hs.snapped = true;
        hs.timerId = null;
        this.interaction.isTouchStrokeTentative = false;

        el.points = [
            { x: startPt.x, y: startPt.y },
            { x: endPt.x, y: endPt.y }
        ];
        el._path2d = null;
        this.updateElementInBlocks(el);
        this.resetActiveStrokeBuffer();

        if (navigator.vibrate) {
            try { navigator.vibrate(10); } catch (_) {}
        }
        this.render();
    },

    clearLongPress() {
        const lp = this.interaction.longPress;
        if (!lp) return;
        if (lp.timerId) clearTimeout(lp.timerId);
        if (lp.rafId) cancelAnimationFrame(lp.rafId);
        this.interaction.longPress = null;
    },

    clearMultiSelectHold() {
        const msHold = this.interaction.multiSelectHold;
        if (!msHold) return;
        if (msHold.timerId) clearTimeout(msHold.timerId);
        this.interaction.multiSelectHold = null;
    },

    startMultiSelectHoldWatch(e, worldPt) {
        this.clearMultiSelectHold();
        if (this.interaction.isMultiSelectMode) return;
        const delay = Math.min(5000, Math.max(500, this.config.multiSelectHoldDelay || 2000));
        const msHold = {
            pointerId: e.pointerId,
            startClientX: e.clientX,
            startClientY: e.clientY,
            startWorld: { x: worldPt.x, y: worldPt.y },
            timerId: null
        };
        msHold.timerId = setTimeout(() => {
            if (this.interaction.multiSelectHold !== msHold) return;
            let hitEl = null;
            for (let i = this.elements.length - 1; i >= 0; i--) {
                const el = this.elements[i];
                if (this.isPointInElement(msHold.startWorld, el)) {
                    hitEl = el;
                    break;
                }
            }
            this.enterMultiSelectMode(hitEl);
        }, delay);
        this.interaction.multiSelectHold = msHold;
    },

    enterMultiSelectMode(initialHitEl = null) {
        this.clearLongPress();
        this.clearMultiSelectHold();

        this.interaction.pendingLinkHit = null;
        this.interaction.pendingLinkDownClient = null;
        this.interaction.pendingTapElement = null;
        this.interaction.isDraggingElements = false;
        this.interaction.isDraggingHandle = false;
        this.interaction.isSelecting = false;
        this.interaction.isMultiSelectGesture = false;
        this.interaction.selectionBox = null;
        this.interaction.isPanning = false;
        this.interaction.activePrimaryPointerId = null;
        this.interaction.draggedElement = null;
        this.interaction.draggedHandle = null;
        this.interaction.pendingModifyBefore = null;
        this.interaction.pendingModifyElements = null;
        this.interaction.preSelectionBackup = null;
        this.interaction.hasMovedDuringDrag = false;
        this.interaction.dragOffset = { x: 0, y: 0 };
        this.canvas.classList.remove('panning');

        if (initialHitEl && !this.interaction.selectedElements.includes(initialHitEl)) {
            this.interaction.selectedElements.push(initialHitEl);
            if (this.interaction.selectedElements.length > 1) {
                this.interaction.selectedElements.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
            }
        }

        this.interaction.isMultiSelectMode = true;

        if (navigator.vibrate) {
            try { navigator.vibrate([16, 40, 16]); } catch (_) {}
        }

        this.invalidateSelectionLayer();
        this.render();
        if (window.flux) {
            window.flux.updateEditBar();
        }
    },

    exitMultiSelectMode() {
        this.clearMultiSelectHold();
        if (!this.interaction.isMultiSelectMode) return;
        this.interaction.isMultiSelectMode = false;
        this.interaction.isSelecting = false;
        this.interaction.isMultiSelectGesture = false;
        this.interaction.selectionBox = null;
        this.interaction.pendingTapElement = null;
        this.interaction.activePrimaryPointerId = null;
        this.invalidateSelectionLayer();
        this.render();
        if (window.flux) {
            window.flux.updateEditBar();
        }
    },

    startLongPressWatch(e, mouse) {
        this.clearLongPress();
        const delay = Math.min(1200, Math.max(150, this.config.longPressDelay || 450));
        const indicatorMode = this.config.longPressIndicatorMode || 'fade';
        const lp = {
            pointerId: e.pointerId,
            pointerType: e.pointerType || 'mouse',
            startClientX: e.clientX,
            startClientY: e.clientY,
            startWorld: { x: mouse.x, y: mouse.y },
            startTime: Date.now(),
            delay,
            indicatorMode,
            triggered: false,
            timerId: null,
            rafId: null
        };

        if (indicatorMode !== 'none') {
            const graceDelay = indicatorMode === 'instant' ? 0 : Math.min(80, Math.round(delay * 0.25));
            const tickRing = () => {
                if (this.interaction.longPress !== lp || lp.triggered) return;
                const elapsed = Date.now() - lp.startTime;
                if (elapsed >= graceDelay) {
                    this.requestRender();
                }
                if (elapsed < lp.delay) {
                    lp.rafId = requestAnimationFrame(tickRing);
                }
            };

            if (indicatorMode === 'instant') {
                this.requestRender();
            }
            lp.rafId = requestAnimationFrame(tickRing);
        }

        lp.timerId = setTimeout(() => {
            if (this.interaction.longPress !== lp) return;
            this.triggerLongPressSelection(lp);
        }, delay);

        this.interaction.longPress = lp;
    },

    triggerLongPressSelection(lp) {
        lp.triggered = true;
        if (lp.rafId) {
            cancelAnimationFrame(lp.rafId);
            lp.rafId = null;
        }
        lp.timerId = null;

        this.interaction.pendingLinkHit = null;
        this.interaction.pendingLinkDownClient = null;
        this.interaction.pendingTouchPan = null;
        this.interaction.pendingDeselectDraw = null;
        this.interaction.isPanning = false;
        this.canvas.classList.remove('panning');

        // Cleanly cancel any tentative stroke/highlight/eraser created while waiting for hold
        if (this.interaction.isDrawingPath) {
            this.clearHoldStraighten();
            const drawnEl = this.interaction.draggedElement;
            if (drawnEl) {
                const idx = this.elements.indexOf(drawnEl);
                if (idx !== -1) this.elements.splice(idx, 1);
                this.removeElementFromBlocks(drawnEl);
                this.updateZIndices();
            }
            this.interaction.isDrawingPath = false;
            this.interaction.draggedElement = null;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.isTouchStrokeTentative = false;
            this.resetActiveStrokeBuffer();
            this.invalidateStaticLayer();
        }
        if (this.interaction.isDrawingHighlight) {
            this.interaction.isDrawingHighlight = false;
            this.interaction.highlightDraft = null;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.isTouchStrokeTentative = false;
        }
        if (this.interaction.isErasingPath) {
            this.interaction.isErasingPath = false;
            this.interaction.hasErasedDuringDrag = false;
            this.interaction.prevEraserWorld = null;
            this.interaction.eraserCursorWorld = null;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.isTouchStrokeTentative = false;
            this.interaction.pendingErasedItems = [];
        }
        document.body.classList.remove('is-drawing');

        this.interaction.activePrimaryPointerId = lp.pointerId;

        if (navigator.vibrate) {
            try { navigator.vibrate(14); } catch (_) {}
        }

        const worldPt = lp.startWorld;
        let hitEl = null;
        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (this.isPointInElement(worldPt, el)) {
                hitEl = el;
                break;
            }
        }

        if (hitEl) {
            this.interaction.selectedElements = [hitEl];
            this.interaction.isSelecting = false;
            this.interaction.selectionBox = null;
            if (!hitEl.locked) {
                this.interaction.isDraggingElements = true;
                this.interaction.dragLastWorldPos = { x: worldPt.x, y: worldPt.y };
                this.interaction.dragStartWorldPos = { x: worldPt.x, y: worldPt.y };
                this.interaction.dragOffset = { x: 0, y: 0 };
                this.interaction.pendingModifyBefore = null;
                this.interaction.pendingModifyElements = null;
                this.interaction.hasMovedDuringDrag = false;
            }
        } else {
            this.interaction.selectedElements = [];
            this.interaction.isSelecting = true;
            this.interaction.pendingTapElement = null;
            this.interaction.selectionBox = {
                startX: worldPt.x,
                startY: worldPt.y,
                currentX: worldPt.x,
                currentY: worldPt.y
            };
        }

        this.interaction.longPress = null;
        this.render();
        if (window.flux) window.flux.updateEditBar();
    },

    notifyStylusActivity(isContact = false) {
        if (isContact) {
            this.interaction.lastPenActivityTime = Date.now();
        }
        if (!this.config.stylusDetected) {
            this.config.stylusDetected = true;
            try { localStorage.setItem('flux-stylus-detected', 'true'); } catch (_) {}
            if (window.flux) {
                window.flux.updateEditBar();
                if (this.config.palmRejectionMode === 'auto' && window.flux.state.activeTool === 'pen' && isContact) {
                    window.flux.showToast(typeof window.t === 'function' ? window.t('canvas.stylusDetected') : 'Stylus detected — Palm Rejection active');
                }
            }
        }
    },

    isPalmRejectionActiveForPen() {
        if (this.config.palmRejectionMode === 'stylus') return true;
        if (this.config.palmRejectionMode === 'auto') return !!this.config.stylusDetected;
        return false;
    },

    isOversizedPalmContact(e) {
        if (this.config.palmRejectionMode === 'off') return false;
        const w = e.width || 0;
        const h = e.height || 0;
        // Fingers and thumbs on iPadOS can report width up to ~75px; flat palms exceed ~95px
        return w > 95 || h > 95;
    },

    getTouchPointers() {
        const list = [];
        for (const p of this.interaction.activePointers.values()) {
            if (p.type === 'touch') list.push(p);
        }
        return list;
    },

    getNonPalmTouchPointers() {
        const list = [];
        for (const p of this.interaction.activePointers.values()) {
            if (p.type === 'touch' && !p.isPalm) list.push(p);
        }
        return list;
    },

    cleanupStaleTouches() {
        for (const [id, ptr] of this.interaction.activePointers.entries()) {
            if (ptr.type === 'touch') {
                this.interaction.activePointers.delete(id);
            }
        }
        this.interaction.isPinching = false;
        this.interaction.pinchPrevDist = 0;
        this.interaction.ignoreTouchesUntilAllUp = false;
        if (this.interaction.pendingTouchPan) {
            this.interaction.pendingTouchPan = null;
            this.canvas.classList.remove('panning');
        }
    },

    abortTentativeTouchStroke() {
        if (this.interaction.isErasingPath) {
            const erased = this.interaction.pendingErasedItems;
            if (erased && erased.length > 0) {
                for (let i = erased.length - 1; i >= 0; i--) {
                    const entry = erased[i];
                    const restored = this.cloneCleanElement(entry.el);
                    const insertAt = Math.min(Math.max(0, entry.index), this.elements.length);
                    this.elements.splice(insertAt, 0, restored);
                    this.updateElementInBlocks(restored);
                }
                this.updateZIndices();
            }
            this.interaction.isErasingPath = false;
            this.interaction.hasErasedDuringDrag = false;
            this.interaction.prevEraserWorld = null;
            this.interaction.eraserCursorWorld = null;
            this.interaction.isTouchStrokeTentative = false;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.pendingErasedItems = [];
            this.invalidateStaticLayer();
            this.render();
            return;
        }
        if (this.interaction.isDrawingHighlight) {
            this.interaction.isDrawingHighlight = false;
            this.interaction.highlightDraft = null;
            this.interaction.isTouchStrokeTentative = false;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            document.body.classList.remove('is-drawing');
            this.render();
            return;
        }
        if (!this.interaction.isDrawingPath) return;
        this.clearHoldStraighten();
        const el = this.interaction.draggedElement;
        if (el) {
            const idx = this.elements.indexOf(el);
            if (idx !== -1) this.elements.splice(idx, 1);
            this.removeElementFromBlocks(el);
            this.updateZIndices();
        }
        this.interaction.isDrawingPath = false;
        this.interaction.isTouchStrokeTentative = false;
        this.interaction.draggedElement = null;
        this.interaction.activeDrawPointerId = null;
        this.interaction.activeDrawPointerType = null;
        this.resetActiveStrokeBuffer();
        document.body.classList.remove('is-drawing');
        this.render();
    },

    resetActivePointers() {
        this.clearLongPress();
        this.clearMultiSelectHold();
        this.clearHoldStraighten();
        if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && this.interaction.activeDrawPointerType === 'touch' && this.interaction.isTouchStrokeTentative) {
            this.abortTentativeTouchStroke();
        } else if (this.interaction.isDrawingHighlight && this.interaction.highlightDraft) {
            this.finalizeHighlightDraft(null);
        } else if (this.interaction.isDrawingPath && this.interaction.draggedElement) {
            const el = this.interaction.draggedElement;
            if (el.points && el.points.length > 2) {
                const tolerance = Math.min(0.35, 0.35 / Math.max(0.5, this.view.scale));
                const maxSegDist = 6 / Math.max(0.2, this.view.scale);
                el.points = this.simplifyPenPoints(el.points, tolerance, maxSegDist);
                this.updateElementInBlocks(el);
            }
            this.recordAdd([el]);
        } else if (this.interaction.isErasingPath && this.interaction.pendingErasedItems && this.interaction.pendingErasedItems.length > 0) {
            this.pushHistory({ type: 'delete', items: this.interaction.pendingErasedItems });
        } else if (this.interaction.isDraggingElements) {
            this.commitPendingDragOffset();
        } else if (this.interaction.hasMovedDuringDrag && this.interaction.pendingModifyBefore && this.interaction.pendingModifyElements) {
            this.recordModify(
                this.interaction.pendingModifyBefore,
                this.interaction.pendingModifyElements.map(item => this.cloneCleanElement(item))
            );
        }
        this._isTrackpadGesturing = false;
        this._gestureLastScale = 1;
        this._lastGestureEventTime = 0;
        this.interaction.activePointers.clear();
        this.interaction.activePenId = null;
        this.interaction.activeDrawPointerId = null;
        this.interaction.activeDrawPointerType = null;
        this.interaction.activePrimaryPointerId = null;
        this.interaction.pendingTouchPan = null;
        this.interaction.pendingDeselectDraw = null;
        this.interaction.isTouchStrokeTentative = false;
        if (this._zoomEndTimer) {
            clearTimeout(this._zoomEndTimer);
            this._zoomEndTimer = null;
        }
        this.interaction.ignoreTouchesUntilAllUp = false;
        this.interaction.isPinching = false;
        this.interaction.isZooming = false;
        this.interaction.isPanning = false;
        this.interaction.isDraggingHandle = false;
        this.interaction.isDraggingElements = false;
        this.interaction.isDrawingPath = false;
        this.interaction.isDrawingHighlight = false;
        this.interaction.highlightDraft = null;
        this.interaction.isErasingPath = false;
        this.interaction.hasErasedDuringDrag = false;
        this.interaction.prevEraserWorld = null;
        this.interaction.eraserCursorWorld = null;
        this.interaction.isSelecting = false;
        this.interaction.isMultiSelectGesture = false;
        this.interaction.selectionBox = null;
        this.interaction.pendingTapElement = null;
        this.interaction.draggedElement = null;
        this.interaction.draggedHandle = null;
        this.interaction.pendingModifyBefore = null;
        this.interaction.pendingModifyElements = null;
        this.interaction.pendingErasedItems = [];
        this.interaction.preSelectionBackup = null;
        this.interaction.pendingLinkHit = null;
        this.interaction.pendingLinkDownClient = null;
        this.interaction.hasMovedDuringDrag = false;
        this.interaction.dragStartWorldPos = { x: 0, y: 0 };
        this.interaction.dragOffset = { x: 0, y: 0 };
        this.interaction.snappedPoint = null;
        this.resetActiveStrokeBuffer();
        document.body.classList.remove('is-drawing');
        this.canvas.classList.remove('panning');
    },

    // --- UNIFIED POINTER & WHEEL EVENT HANDLERS ---

    scheduleZoomEndRefresh(delay = 150) {
        if (this._zoomEndTimer) {
            clearTimeout(this._zoomEndTimer);
        }
        this._zoomEndTimer = setTimeout(() => {
            this._zoomEndTimer = null;
            if (this.interaction.isPinching) return;
            this.interaction.isZooming = false;
            this.invalidateStaticLayer();
            this.invalidateSelectionLayer();
            this.requestRender();
        }, delay);
    },

    handleWheel(e) {
        e.preventDefault();
        const now = Date.now();
        if (this._isTrackpadGesturing && (!this._lastGestureEventTime || now - this._lastGestureEventTime > 400)) {
            this._isTrackpadGesturing = false;
        }
        const modeMult = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 100 : 1);
        const deltaX = e.deltaX * modeMult;
        const deltaY = e.deltaY * modeMult;

        // Control + Wheel = Zoom (also trackpad pinch in Chrome/Firefox/Edge)
        if (e.ctrlKey) {
            if (this._isTrackpadGesturing || (this._lastGestureEventTime && now - this._lastGestureEventTime < 120)) {
                return;
            }
            const factor = Math.max(0.5, Math.min(2.0, Math.exp(-deltaY * this.config.zoomSensitivity)));
            this.interaction.isZooming = true;
            this.applyZoom(factor, e.clientX, e.clientY);
            this.scheduleZoomEndRefresh(150);
        } else {
            if (now - (this._lastGestureEventTime || 0) > 400) {
                this._isTrackpadGesturing = false;
            }
            // Regular Wheel = Pan
            this.view.offsetX -= deltaX;
            this.view.offsetY -= deltaY;
        }
        this.invalidateStaticLayer();
        this.requestRender();
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot();
        }
    },

    isTouchScreenGestureActive() {
        let hasTouchPointer = false;
        for (const ptr of this.interaction.activePointers.values()) {
            if (ptr.type === 'touch') {
                hasTouchPointer = true;
                break;
            }
        }
        if (this.interaction.isPinching || hasTouchPointer) return true;
        return !!(window.__fluxLastTouchTime && (Date.now() - window.__fluxLastTouchTime) < 800);
    },

    getGestureClientPoint(e) {
        if (typeof e.clientX === 'number' && typeof e.clientY === 'number' && (e.clientX !== 0 || e.clientY !== 0)) {
            return { x: e.clientX, y: e.clientY };
        }
        if (this._lastMouseClientPos) {
            return this._lastMouseClientPos;
        }
        const rect = this.canvas.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    },

    handleGestureStart(e) {
        if (e.cancelable) e.preventDefault();
        if (this.isTouchScreenGestureActive()) return;
        this._isTrackpadGesturing = true;
        this._gestureLastScale = (typeof e.scale === 'number' && Number.isFinite(e.scale) && e.scale > 0) ? e.scale : 1;
        this._lastGestureEventTime = Date.now();
        this.interaction.isZooming = true;
    },

    handleGestureChange(e) {
        if (e.cancelable) e.preventDefault();
        if (this.isTouchScreenGestureActive()) return;
        const scale = (typeof e.scale === 'number' && Number.isFinite(e.scale) && e.scale > 0) ? e.scale : 1;
        if (!this._isTrackpadGesturing) {
            this._isTrackpadGesturing = true;
            this._gestureLastScale = scale;
            this._lastGestureEventTime = Date.now();
            return;
        }
        const prevScale = this._gestureLastScale || 1;
        const factor = scale / prevScale;
        this._gestureLastScale = scale;
        this._lastGestureEventTime = Date.now();
        if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 0.0001) return;

        const pt = this.getGestureClientPoint(e);
        this.interaction.isZooming = true;
        this.applyZoom(factor, pt.x, pt.y);
        this.invalidateStaticLayer();
        this.requestRender();
        this.scheduleZoomEndRefresh(150);
    },

    handleGestureEnd(e) {
        if (e.cancelable) e.preventDefault();
        if (!this._isTrackpadGesturing) return;
        this._isTrackpadGesturing = false;
        this._gestureLastScale = 1;
        this._lastGestureEventTime = Date.now();
        this.scheduleZoomEndRefresh(150);
        if (window.flux && window.flux.scheduleRuntimeSnapshot) {
            window.flux.scheduleRuntimeSnapshot();
        }
    },

    applyZoom(factor, x, y) {
        const newScale = Math.min(Math.max(this.view.scale * factor, this.config.minScale), this.config.maxScale);
        if (newScale === this.view.scale) return;

        // Zoom towards pointer logic
        const pointer = this.getPointerPos({ clientX: x, clientY: y });
        const mouseWorld = this.screenToWorld(pointer.x, pointer.y);

        this.view.scale = newScale;

        // Re-calculate offset so that mouseWorld stays under pointer
        this.view.offsetX = pointer.x - mouseWorld.x * this.view.scale;
        this.view.offsetY = pointer.y - mouseWorld.y * this.view.scale;
    },

    handlePointerDown(e) {
        if (e.cancelable) e.preventDefault();
        if (window.getSelection) {
            const sel = window.getSelection();
            if (sel && sel.removeAllRanges) sel.removeAllRanges();
        }

        const pType = e.pointerType || 'mouse';
        const tool = window.flux ? window.flux.state.activeTool : 'select';

        // 1. STYLUS (Apple Pencil / S-Pen / Tablet Pen)
        if (pType === 'pen') {
            this.notifyStylusActivity(true);

            // If a palm/touch started a stroke, erase, or pending pan right before the pen landed, abort it immediately
            if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && this.interaction.activeDrawPointerType === 'touch') {
                this.abortTentativeTouchStroke();
            }
            if (this.interaction.pendingTouchPan) {
                this.interaction.pendingTouchPan = null;
                this.canvas.classList.remove('panning');
            }
            if (this.interaction.isPinching) {
                this.interaction.isPinching = false;
                this.interaction.pinchPrevDist = 0;
            }
            if (this.interaction.isPanning && this.interaction.activePrimaryPointerId !== e.pointerId) {
                this.interaction.isPanning = false;
                this.canvas.classList.remove('panning');
            }

            this.interaction.activePenId = e.pointerId;
            this.interaction.activePointers.set(e.pointerId, {
                id: e.pointerId,
                type: 'pen',
                x: e.clientX,
                y: e.clientY,
                isPalm: false,
                downTime: Date.now()
            });

            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            this.handlePrimaryPointerDown(e);
            return;
        }

        // 2. TOUCH (Finger or Palm)
        if (pType === 'touch') {
            // While stylus is physically touching the screen, strictly ignore all palm/finger touches
            if (this.interaction.activePenId !== null) {
                return;
            }

            this.interaction.activePointers.set(e.pointerId, {
                id: e.pointerId,
                type: 'touch',
                x: e.clientX,
                y: e.clientY,
                isPalm: false,
                downTime: Date.now()
            });

            const touches = this.getTouchPointers();

            // Two-finger Pinch-to-Zoom & 2-Finger Pan (works across all tools, including Pen between strokes)
            if (touches.length >= 2) {
                this.focusCanvas();
                this.clearLongPress();
                this.clearMultiSelectHold();
                if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && this.interaction.activeDrawPointerType === 'touch' && this.interaction.isTouchStrokeTentative) {
                    this.abortTentativeTouchStroke();
                }
                const shouldRestoreSelection = this.interaction.isSelecting ||
                    ((this.interaction.isDraggingElements || this.interaction.isDraggingHandle) && !this.interaction.hasMovedDuringDrag);
                if (this.interaction.isSelecting) {
                    this.interaction.isSelecting = false;
                    this.interaction.isMultiSelectGesture = false;
                    this.interaction.selectionBox = null;
                    this.interaction.pendingTapElement = null;
                }
                if (this.interaction.isDraggingElements || this.interaction.isDraggingHandle) {
                    if (this.interaction.isDraggingElements) {
                        this.commitPendingDragOffset();
                    } else if (this.interaction.hasMovedDuringDrag && this.interaction.pendingModifyBefore && this.interaction.pendingModifyElements) {
                        this.recordModify(
                            this.interaction.pendingModifyBefore,
                            this.interaction.pendingModifyElements.map(item => this.cloneCleanElement(item))
                        );
                    }
                    this.interaction.isDraggingElements = false;
                    this.interaction.isDraggingHandle = false;
                    this.interaction.draggedElement = null;
                    this.interaction.draggedHandle = null;
                    this.interaction.pendingModifyBefore = null;
                    this.interaction.pendingModifyElements = null;
                    this.interaction.hasMovedDuringDrag = false;
                }
                if (shouldRestoreSelection && this.interaction.preSelectionBackup) {
                    this.interaction.selectedElements = this.interaction.preSelectionBackup;
                    this.interaction.preSelectionBackup = null;
                    if (window.flux) window.flux.updateEditBar();
                } else {
                    this.interaction.preSelectionBackup = null;
                }
                if (this.interaction.isPanning) {
                    this.interaction.isPanning = false;
                    this.canvas.classList.remove('panning');
                }
                this.interaction.pendingTouchPan = null;
                this.interaction.activePrimaryPointerId = null;
                this.interaction.ignoreTouchesUntilAllUp = false;

                const t0 = touches[0];
                const t1 = touches[1];
                this.interaction.isPinching = true;
                this.interaction.pinchPrevDist = Math.hypot(t0.x - t1.x, t0.y - t1.y);
                this.interaction.pinchPrevMid = { x: (t0.x + t1.x) / 2, y: (t0.y + t1.y) / 2 };
                this.render();
                return;
            }

            if (this.interaction.ignoreTouchesUntilAllUp) {
                return;
            }

            // Ignore oversized flat palm contacts
            if (this.isOversizedPalmContact(e)) {
                const ptr = this.interaction.activePointers.get(e.pointerId);
                if (ptr) ptr.isPalm = true;
                return;
            }

            // In Pen mode with Palm Rejection active: single touch never draws ink,
            // but deliberate dragging (>= 10px) smoothly pans the view between writing strokes!
            // When Hold-to-Select is active, also allow resizing/moving selected items or holding still to select.
            if (!this.interaction.isMultiSelectMode && tool === 'pen' && this.isPalmRejectionActiveForPen()) {
                if (Date.now() - this.interaction.lastPenActivityTime < 120) {
                    return;
                }
                this.focusCanvas();

                if (this.config.longPressSelectEnabled && this.interaction.selectedElements.length > 0) {
                    const pos = this.getPointerPos(e);
                    const mouse = this.screenToWorld(pos.x, pos.y);
                    const hitHandle = this.interaction.selectedElements.some(el =>
                        !el.locked && this.getElementHandles(el).some(h =>
                            Math.hypot(mouse.x - h.x, mouse.y - h.y) * this.view.scale < this.config.handleHitThreshold
                        )
                    );
                    const hitSelected = this.interaction.selectedElements.some(el => !el.locked && this.isPointInElement(mouse, el));
                    if (hitHandle || hitSelected) {
                        this.handlePrimaryPointerDown(e);
                        return;
                    }
                }

                this.interaction.pendingTouchPan = {
                    pointerId: e.pointerId,
                    startX: e.clientX,
                    startY: e.clientY,
                    lastX: e.clientX,
                    lastY: e.clientY,
                    activated: false
                };
                if (this.config.longPressSelectEnabled) {
                    const pos = this.getPointerPos(e);
                    const mouse = this.screenToWorld(pos.x, pos.y);
                    this.startLongPressWatch(e, mouse);
                }
                return;
            }

            // Brief cooldown after pen lift when finger drawing is allowed (Auto before lock)
            if (this.config.palmRejectionMode !== 'off' && (Date.now() - this.interaction.lastPenActivityTime < 350)) {
                return;
            }

            this.handlePrimaryPointerDown(e);
            return;
        }

        // 3. MOUSE
        if (e.button !== 0 && e.button !== 1) return;
        this.interaction.activePointers.set(e.pointerId, {
            id: e.pointerId,
            type: 'mouse',
            x: e.clientX,
            y: e.clientY,
            isPalm: false,
            downTime: Date.now()
        });
        try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}

        // Enforce "Stylus Only" palm rejection for mouse input in Pen/Highlighter/Eraser mode
        if (!this.interaction.isMultiSelectMode && e.button === 0 && !e.shiftKey && tool === 'pen' && this.config.palmRejectionMode === 'stylus') {
            this.focusCanvas();

            if (this.config.longPressSelectEnabled && this.interaction.selectedElements.length > 0) {
                const pos = this.getPointerPos(e);
                const mouse = this.screenToWorld(pos.x, pos.y);
                const hitHandle = this.interaction.selectedElements.some(el =>
                    !el.locked && this.getElementHandles(el).some(h =>
                        Math.hypot(mouse.x - h.x, mouse.y - h.y) * this.view.scale < this.config.handleHitThreshold
                    )
                );
                const hitSelected = this.interaction.selectedElements.some(el => !el.locked && this.isPointInElement(mouse, el));
                if (hitHandle || hitSelected) {
                    this.handlePrimaryPointerDown(e);
                    return;
                }
            }

            this.interaction.pendingTouchPan = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                lastX: e.clientX,
                lastY: e.clientY,
                activated: false
            };
            if (this.config.longPressSelectEnabled) {
                const pos = this.getPointerPos(e);
                const mouse = this.screenToWorld(pos.x, pos.y);
                this.startLongPressWatch(e, mouse);
            }
            return;
        }

        this.handlePrimaryPointerDown(e);
    },

    focusCanvas() {
        if (window.flux) {
            if (window.flux.blurEditorSplitFocus) {
                window.flux.blurEditorSplitFocus();
            }
            if (window.flux.pdfViewer) {
                if (window.flux.pdfViewer.blurSplitFocus) {
                    window.flux.pdfViewer.blurSplitFocus();
                } else {
                    window.flux.pdfViewer.state.lastInteracted = 'whiteboard';
                    window.flux.syncHistoryUI();
                }
            }
        }
        const active = document.activeElement;
        if (active && active !== this.canvas && active !== document.body && typeof active.blur === 'function') {
            active.blur();
        }
        if (this.canvas && document.activeElement !== this.canvas) {
            try {
                this.canvas.focus({ preventScroll: true });
            } catch (_) {
                this.canvas.focus();
            }
        }
    },

    beginMultiSelectGesture(mouse, e) {
        this.interaction.preSelectionBackup = this.interaction.selectedElements.slice();
        let hitEl = null;
        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (this.isPointInElement(mouse, el)) {
                hitEl = el;
                break;
            }
        }
        this.interaction.isSelecting = true;
        this.interaction.isMultiSelectGesture = true;
        this.interaction.activePrimaryPointerId = e.pointerId;
        this.interaction.pendingTapElement = hitEl || null;
        this.interaction.selectionBox = {
            startX: mouse.x,
            startY: mouse.y,
            currentX: mouse.x,
            currentY: mouse.y
        };
        this.render();
    },

    handlePrimaryPointerDown(e) {
        const pos = this.getPointerPos(e);
        const mouse = this.screenToWorld(pos.x, pos.y);
        const tool = window.flux ? window.flux.state.activeTool : 'select';
        const pType = e.pointerType || 'mouse';

        this.interaction.pendingLinkHit = null;
        this.interaction.pendingLinkDownClient = null;

        this.focusCanvas();

        const isLeftOrContact = pType !== 'mouse' || e.button === 0;
        const isMultiSelect = isLeftOrContact && !!(e.ctrlKey || e.metaKey);

        // Active Multi-Select Mode: every tap toggles an element and every drag draws an additive marquee
        if (this.interaction.isMultiSelectMode && isLeftOrContact && !e.shiftKey) {
            this.beginMultiSelectGesture(mouse, e);
            return;
        }

        // 1. PDF PREVIEW BUTTON DETECTION (works with Select and Pan tools)
        if (isLeftOrContact && !isMultiSelect && (tool === 'select' || tool === 'pan' || !tool)) {
            const pdfEl = this.getPdfPreviewHit(mouse);
            if (pdfEl) {
                this.canvas.dispatchEvent(new CustomEvent('flux-pdf-preview', { detail: { element: pdfEl } }));
                return;
            }
        }

        // 2. PANNING (Middle click, Shift+Drag, or Pan Tool)
        if (e.shiftKey || (pType === 'mouse' && e.button === 1) || tool === 'pan') {
            if (this.config.longPressSelectEnabled && tool === 'pan' && isLeftOrContact && !e.shiftKey) {
                if (isMultiSelect) {
                    this.beginMultiSelectGesture(mouse, e);
                    return;
                }
                // Allow double-click/tap editing on text/formula blocks without a separate Select tool
                const now = Date.now();
                if (now - this.interaction.lastClickTime < 300) {
                    for (let i = this.elements.length - 1; i >= 0; i--) {
                        const el = this.elements[i];
                        if (this.isPointInElement(mouse, el) && el.type === 'text') {
                            this.interaction.lastClickTime = 0;
                            this.canvas.dispatchEvent(new CustomEvent('flux-doubleclick', { detail: { element: el } }));
                            return;
                        }
                    }
                }
                this.interaction.lastClickTime = now;

                // Allow resizing handles of currently selected elements
                if (this.interaction.selectedElements.length <= this.config.bulkSelectionThreshold) {
                    for (const el of this.interaction.selectedElements) {
                        if (el.locked) continue;
                        const handles = this.getElementHandles(el);
                        for (let i = 0; i < handles.length; i++) {
                            const h = handles[i];
                            if (Math.hypot(mouse.x - h.x, mouse.y - h.y) * this.view.scale < this.config.handleHitThreshold) {
                                this.interaction.isDraggingHandle = true;
                                this.interaction.activePrimaryPointerId = e.pointerId;
                                this.interaction.draggedElement = el;
                                this.interaction.draggedHandle = (h.id !== undefined) ? h.id : i;
                                this.interaction.pendingModifyBefore = [this.cloneCleanElement(el)];
                                this.interaction.pendingModifyElements = [el];
                                this.interaction.hasMovedDuringDrag = false;

                                this.interaction.initialWidth = el.width || 0;
                                this.interaction.initialHeight = el.height || 0;
                                this.interaction.aspectRatio = (el.width / el.height) || 1;
                                this.interaction.initialFontSize = el.fontSize || 16;
                                return;
                            }
                        }
                    }
                }

                // Allow dragging an already-selected unlocked element (or tapping links inside it)
                const hitSelected = [...this.interaction.selectedElements]
                    .reverse()
                    .find(el => this.isPointInElement(mouse, el));
                if (hitSelected && !hitSelected.locked) {
                    const linkHit = this.getLinkHit(mouse);
                    if (linkHit) {
                        this.interaction.pendingLinkHit = linkHit;
                        this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                    }
                    this.interaction.isDraggingElements = true;
                    this.interaction.activePrimaryPointerId = e.pointerId;
                    this.interaction.dragLastWorldPos = mouse;
                    this.interaction.dragStartWorldPos = { x: mouse.x, y: mouse.y };
                    this.interaction.dragOffset = { x: 0, y: 0 };
                    this.interaction.pendingModifyBefore = null;
                    this.interaction.pendingModifyElements = null;
                    this.interaction.hasMovedDuringDrag = false;
                    this.startMultiSelectHoldWatch(e, mouse);
                    this.render();
                    return;
                }

                const linkHit = this.getLinkHit(mouse);
                if (linkHit) {
                    this.interaction.pendingLinkHit = linkHit;
                    this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                }
                this.interaction.activePrimaryPointerId = e.pointerId;
                this.interaction.lastMouseX = e.clientX;
                this.interaction.lastMouseY = e.clientY;
                this.startLongPressWatch(e, mouse);
                this.startMultiSelectHoldWatch(e, mouse);
                return;
            }

            if (isLeftOrContact && tool === 'pan' && !e.shiftKey) {
                const linkHit = this.getLinkHit(mouse);
                if (linkHit) {
                    this.interaction.pendingLinkHit = linkHit;
                    this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                }
            }
            this.interaction.isPanning = true;
            this.interaction.activePrimaryPointerId = e.pointerId;
            this.interaction.lastMouseX = e.clientX;
            this.interaction.lastMouseY = e.clientY;
            this.canvas.classList.add('panning');
            this.render();
            return;
        }

        // 3. DOUBLE CLICK DETECTION (Text editing - only in Select mode so fast handwriting doesn't open editor!)
        if (!isMultiSelect && (tool === 'select' || !tool)) {
            const now = Date.now();
            if (now - this.interaction.lastClickTime < 300) {
                for (let i = this.elements.length - 1; i >= 0; i--) {
                    const el = this.elements[i];
                    if (this.isPointInElement(mouse, el)) {
                        if (el.type === 'text') {
                            this.canvas.dispatchEvent(new CustomEvent('flux-doubleclick', { detail: { element: el } }));
                            return;
                        }
                    }
                }
            }
            this.interaction.lastClickTime = now;
        }

        // 4. PEN TOOL
        if (tool === 'pen') {
            if (this.config.longPressSelectEnabled && this.interaction.selectedElements.length > 0) {
                // Allow double-click/tap editing on text/formula blocks
                const now = Date.now();
                if (now - this.interaction.lastClickTime < 300) {
                    for (let i = this.elements.length - 1; i >= 0; i--) {
                        const el = this.elements[i];
                        if (this.isPointInElement(mouse, el) && el.type === 'text') {
                            this.interaction.lastClickTime = 0;
                            this.canvas.dispatchEvent(new CustomEvent('flux-doubleclick', { detail: { element: el } }));
                            return;
                        }
                    }
                }
                this.interaction.lastClickTime = now;

                // Allow resizing handles of currently selected elements
                if (this.interaction.selectedElements.length <= this.config.bulkSelectionThreshold) {
                    for (const el of this.interaction.selectedElements) {
                        if (el.locked) continue;
                        const handles = this.getElementHandles(el);
                        for (let i = 0; i < handles.length; i++) {
                            const h = handles[i];
                            if (Math.hypot(mouse.x - h.x, mouse.y - h.y) * this.view.scale < this.config.handleHitThreshold) {
                                this.interaction.isDraggingHandle = true;
                                this.interaction.activePrimaryPointerId = e.pointerId;
                                this.interaction.draggedElement = el;
                                this.interaction.draggedHandle = (h.id !== undefined) ? h.id : i;
                                this.interaction.pendingModifyBefore = [this.cloneCleanElement(el)];
                                this.interaction.pendingModifyElements = [el];
                                this.interaction.hasMovedDuringDrag = false;
                                this.interaction.initialWidth = el.width || 0;
                                this.interaction.initialHeight = el.height || 0;
                                this.interaction.aspectRatio = (el.width / el.height) || 1;
                                this.interaction.initialFontSize = el.fontSize || 16;
                                return;
                            }
                        }
                    }
                }

                // Allow dragging an already-selected unlocked element
                const hitSelected = [...this.interaction.selectedElements]
                    .reverse()
                    .find(el => this.isPointInElement(mouse, el));
                if (hitSelected && !hitSelected.locked) {
                    const linkHit = this.getLinkHit(mouse);
                    if (linkHit) {
                        this.interaction.pendingLinkHit = linkHit;
                        this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                    }
                    this.interaction.isDraggingElements = true;
                    this.interaction.activePrimaryPointerId = e.pointerId;
                    this.interaction.dragLastWorldPos = mouse;
                    this.interaction.dragStartWorldPos = { x: mouse.x, y: mouse.y };
                    this.interaction.dragOffset = { x: 0, y: 0 };
                    this.interaction.pendingModifyBefore = null;
                    this.interaction.pendingModifyElements = null;
                    this.interaction.hasMovedDuringDrag = false;
                    this.render();
                    return;
                }

                // Tapping outside deselects, holding selects/marquees, dragging immediately deselects & draws
                this.interaction.activePrimaryPointerId = e.pointerId;
                this.interaction.pendingDeselectDraw = {
                    pointerId: e.pointerId,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startWorld: { x: mouse.x, y: mouse.y },
                    pType
                };
                this.startLongPressWatch(e, mouse);
                return;
            }

            this.startPenToolActionAt(mouse, e, pType, !!this.config.longPressSelectEnabled);
            return;
        }

        // 5. RESIZE HANDLES
        if (!isMultiSelect && this.interaction.selectedElements.length <= this.config.bulkSelectionThreshold) {
            for (const el of this.interaction.selectedElements) {
                if (el.locked) continue;
                const handles = this.getElementHandles(el);
                for (let i = 0; i < handles.length; i++) {
                    const h = handles[i];
                    if (Math.hypot(mouse.x - h.x, mouse.y - h.y) * this.view.scale < this.config.handleHitThreshold) {
                        this.interaction.isDraggingHandle = true;
                        this.interaction.activePrimaryPointerId = e.pointerId;
                        this.interaction.draggedElement = el;
                        this.interaction.draggedHandle = (h.id !== undefined) ? h.id : i;
                        this.interaction.pendingModifyBefore = [this.cloneCleanElement(el)];
                        this.interaction.pendingModifyElements = [el];
                        this.interaction.hasMovedDuringDrag = false;

                        this.interaction.initialWidth = el.width || 0;
                        this.interaction.initialHeight = el.height || 0;
                        this.interaction.aspectRatio = (el.width / el.height) || 1;
                        this.interaction.initialFontSize = el.fontSize || 16;
                        return;
                    }
                }
            }
        }

        // 6. ELEMENT SELECTION & DRAGGING
        if (tool === 'select' || !tool) {
            if (isMultiSelect) {
                this.beginMultiSelectGesture(mouse, e);
                return;
            }
            if (isLeftOrContact) {
                const linkHit = this.getLinkHit(mouse);
                if (linkHit) {
                    this.interaction.pendingLinkHit = linkHit;
                    this.interaction.pendingLinkDownClient = { x: e.clientX, y: e.clientY };
                }
            }
            this.interaction.preSelectionBackup = this.interaction.selectedElements.slice();
            let hitEl = null;
            for (let i = this.elements.length - 1; i >= 0; i--) {
                const el = this.elements[i];
                if (this.isPointInElement(mouse, el)) {
                    hitEl = el;
                    break;
                }
            }

            const isAlreadySelected = hitEl && this.interaction.selectedElements.includes(hitEl);
            const allowMarqueeInside = hitEl && (
                hitEl.locked ||
                ((hitEl.type === 'text' || hitEl.type === 'image' || hitEl.type === 'highlight') && !isAlreadySelected)
            );

            if (hitEl && !allowMarqueeInside) {
                if (!isAlreadySelected) {
                    this.interaction.selectedElements = [hitEl];
                }
                this.interaction.isDraggingElements = true;
                this.interaction.activePrimaryPointerId = e.pointerId;
                this.interaction.dragLastWorldPos = mouse;
                this.interaction.dragStartWorldPos = { x: mouse.x, y: mouse.y };
                this.interaction.dragOffset = { x: 0, y: 0 };
                this.interaction.pendingModifyBefore = null;
                this.interaction.pendingModifyElements = null;
                this.interaction.hasMovedDuringDrag = false;
                this.interaction.pendingTapElement = null;
            } else {
                // Defer clearing selectedElements until confirmed single-pointer marquee drag or tap-up
                // so a 2-finger pan/zoom never cancels the active selection when finger 1 lands first.
                this.interaction.isSelecting = true;
                this.interaction.activePrimaryPointerId = e.pointerId;
                this.interaction.pendingTapElement = hitEl || null;
                this.interaction.selectionBox = { startX: mouse.x, startY: mouse.y, currentX: mouse.x, currentY: mouse.y };
            }
            if (isLeftOrContact) {
                this.startMultiSelectHoldWatch(e, mouse);
            }
        }
        this.render();
        if (window.flux) window.flux.updateEditBar();
    },

    handlePointerMove(e) {
        const pType = e.pointerType || 'mouse';
        if (pType === 'mouse' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
            this._lastMouseClientPos = { x: e.clientX, y: e.clientY };
        }

        // Always detect stylus hover / movement so palm rejection engages before tip touches screen
        if (pType === 'pen') {
            this.notifyStylusActivity(e.buttons > 0);
        }

        const tracked = this.interaction.activePointers.get(e.pointerId);
        if (tracked) {
            tracked.x = e.clientX;
            tracked.y = e.clientY;
            if (pType === 'touch' && !tracked.isPalm && this.isOversizedPalmContact(e)) {
                tracked.isPalm = true;
                if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && this.interaction.activeDrawPointerId === e.pointerId) {
                    this.abortTentativeTouchStroke();
                }
            }
        }

        // Handle touch multitouch pinch-to-zoom, 1-finger pan in Pen mode, and palm filtering
        if (pType === 'touch') {
            if (this.interaction.activePenId !== null) return;

            if (this.interaction.isPinching) {
                this.interaction.pendingLinkHit = null;
                this.interaction.pendingLinkDownClient = null;
                const touches = this.getTouchPointers();
                if (touches.length >= 2) {
                    const t0 = touches[0];
                    const t1 = touches[1];
                    const dist = Math.hypot(t0.x - t1.x, t0.y - t1.y);
                    const mid = { x: (t0.x + t1.x) / 2, y: (t0.y + t1.y) / 2 };

                    const rect = this.canvas.getBoundingClientRect();
                    const dpr = window.devicePixelRatio || 1;
                    const scaleX = rect.width > 0 ? ((this.canvas.width / dpr) / rect.width) : 1;
                    const scaleY = rect.height > 0 ? ((this.canvas.height / dpr) / rect.height) : 1;

                    // Pan first by midpoint delta, then zoom around current midpoint for exact anchoring
                    this.view.offsetX += (mid.x - this.interaction.pinchPrevMid.x) * scaleX;
                    this.view.offsetY += (mid.y - this.interaction.pinchPrevMid.y) * scaleY;

                    if (this.interaction.pinchPrevDist > 0 && dist > 0) {
                        this.applyZoom(dist / this.interaction.pinchPrevDist, mid.x, mid.y);
                    }

                    this.interaction.pinchPrevDist = dist;
                    this.interaction.pinchPrevMid = mid;
                    this.invalidateStaticLayer();
                    this.requestRender();
                }
                return;
            }

            if ((tracked && tracked.isPalm) || this.interaction.ignoreTouchesUntilAllUp) return;
        }

        if (this.interaction.pendingTouchPan && e.pointerId === this.interaction.pendingTouchPan.pointerId) {
            const panState = this.interaction.pendingTouchPan;
            if (pType === 'touch' && this.isOversizedPalmContact(e)) {
                if (tracked) tracked.isPalm = true;
                this.interaction.pendingTouchPan = null;
                this.canvas.classList.remove('panning');
                return;
            }

            if (!panState.activated) {
                const moved = Math.hypot(e.clientX - panState.startX, e.clientY - panState.startY);
                if (moved < 10) {
                    return;
                }
                this.clearLongPress();
                panState.activated = true;
                this.canvas.classList.add('panning');
            }

            const rect = this.canvas.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
            const scaleX = rect.width > 0 ? ((this.canvas.width / dpr) / rect.width) : 1;
            const scaleY = rect.height > 0 ? ((this.canvas.height / dpr) / rect.height) : 1;

            this.view.offsetX += (e.clientX - panState.lastX) * scaleX;
            this.view.offsetY += (e.clientY - panState.lastY) * scaleY;
            panState.lastX = e.clientX;
            panState.lastY = e.clientY;
            this.invalidateStaticLayer();
            this.requestRender();
            return;
        }

        if (this.interaction.multiSelectHold && e.pointerId === this.interaction.multiSelectHold.pointerId) {
            const msHold = this.interaction.multiSelectHold;
            if (Math.hypot(e.clientX - msHold.startClientX, e.clientY - msHold.startClientY) > 8) {
                this.clearMultiSelectHold();
            }
        }

        // Cancel Hold-to-Select watch as soon as any active pen/highlighter/eraser/pan pointer moves beyond 8px
        if (this.interaction.longPress && e.pointerId === this.interaction.longPress.pointerId && !this.interaction.longPress.triggered) {
            const lp = this.interaction.longPress;
            const moved = Math.hypot(e.clientX - lp.startClientX, e.clientY - lp.startClientY);
            if (moved > 8) {
                this.clearLongPress();
                if (this.interaction.pendingDeselectDraw && e.pointerId === this.interaction.pendingDeselectDraw.pointerId) {
                    const pending = this.interaction.pendingDeselectDraw;
                    this.interaction.pendingDeselectDraw = null;
                    this.interaction.activePrimaryPointerId = null;
                    this.startPenToolActionAt(pending.startWorld, e, pending.pType, false);
                } else if (!this.interaction.isDrawingPath && !this.interaction.isDrawingHighlight && !this.interaction.isErasingPath) {
                    const activeTool = window.flux ? window.flux.state.activeTool : 'select';
                    if (activeTool === 'pan') {
                        this.interaction.isPanning = true;
                        this.interaction.lastMouseX = lp.startClientX;
                        this.interaction.lastMouseY = lp.startClientY;
                        this.canvas.classList.add('panning');
                    } else {
                        this.interaction.activePrimaryPointerId = null;
                        this.render();
                        return;
                    }
                }
            } else if (!this.interaction.isDrawingPath && !this.interaction.isDrawingHighlight && !this.interaction.isErasingPath) {
                return;
            }
        }

        // 1A. STROKE ERASER (High-frequency coalesced events so fast swipes never miss a stroke)
        if (this.interaction.isErasingPath && e.pointerId === this.interaction.activeDrawPointerId) {
            if (pType === 'pen' && e.buttons === 0) return;

            const events = (typeof e.getCoalescedEvents === 'function') ? e.getCoalescedEvents() : null;
            const samples = (events && events.length > 0) ? events : [e];
            let erasedAny = false;

            for (let i = 0; i < samples.length; i++) {
                const ev = samples[i];
                if (!Number.isFinite(ev.clientX) || !Number.isFinite(ev.clientY)) continue;
                const pos = this.getPointerPos(ev);
                const worldPt = this.screenToWorld(pos.x, pos.y);
                const prevPt = this.interaction.prevEraserWorld || worldPt;
                if (this.erasePenStrokesAlongSegment(prevPt, worldPt)) {
                    erasedAny = true;
                }
                this.interaction.prevEraserWorld = worldPt;
                this.interaction.eraserCursorWorld = worldPt;
            }

            if (erasedAny) {
                this.interaction.hasErasedDuringDrag = true;
                this.invalidateStaticLayer();
            }
            this.requestRender();
            return;
        }

        // 1B. DRAWING (High-frequency coalesced events for crisp handwriting)
        if (this.interaction.isDrawingPath && e.pointerId === this.interaction.activeDrawPointerId) {
            if (pType === 'pen' && e.buttons === 0 && (!e.pressure || e.pressure <= 0)) {
                return;
            }

            const hs = this.interaction.holdStraighten;
            if (hs && hs.snapped) {
                const pos = this.getPointerPos(e);
                const worldPt = this.screenToWorld(pos.x, pos.y);
                const el = this.interaction.draggedElement;
                if (el && el.points && el.points.length >= 2) {
                    el.points[1] = { x: worldPt.x, y: worldPt.y };
                    el._path2d = null;
                    this.updateElementInBlocks(el);
                    this.requestRender();
                }
                return;
            }

            const events = (typeof e.getCoalescedEvents === 'function') ? e.getCoalescedEvents() : null;
            const samples = (events && events.length > 0) ? events : [e];
            const added = this.appendSamplesToPenStroke(this.interaction.draggedElement, samples, 1.5);

            if (pType === 'touch' && this.interaction.isTouchStrokeTentative) {
                const pts = this.interaction.draggedElement ? this.interaction.draggedElement.points : null;
                if (pts && pts.length >= 2) {
                    const p0 = pts[0];
                    const pLast = pts[pts.length - 1];
                    const travelPx = Math.hypot((pLast.x - p0.x) * this.view.scale, (pLast.y - p0.y) * this.view.scale);
                    if (travelPx > 24 || (Date.now() - this.interaction.touchStrokeStartTime) > this.interaction.touchStrokeGraceMs) {
                        this.interaction.isTouchStrokeTentative = false;
                    }
                }
            }

            this.updateHoldStraightenWatch(e);

            if (added) {
                this.requestRender();
            }
            return;
        }

        // 1C. HIGHLIGHTER DRAWING
        if (this.interaction.isDrawingHighlight && e.pointerId === this.interaction.activeDrawPointerId) {
            if (pType === 'pen' && e.buttons === 0 && (!e.pressure || e.pressure <= 0)) {
                return;
            }

            const pos = this.getPointerPos(e);
            const worldPt = this.screenToWorld(pos.x, pos.y);
            this.updateHighlightDraft(worldPt);

            if (pType === 'touch' && this.interaction.isTouchStrokeTentative && this.interaction.highlightDraft) {
                const draft = this.interaction.highlightDraft;
                const travelPx = Math.hypot((worldPt.x - draft.startX) * this.view.scale, (worldPt.y - draft.startY) * this.view.scale);
                if (travelPx > 24 || (Date.now() - this.interaction.touchStrokeStartTime) > this.interaction.touchStrokeGraceMs) {
                    this.interaction.isTouchStrokeTentative = false;
                }
            }

            this.requestRender();
            return;
        }

        if (this.interaction.pendingLinkHit && this.interaction.pendingLinkDownClient && e.pointerId === this.interaction.activePrimaryPointerId) {
            const movedDist = Math.hypot(
                e.clientX - this.interaction.pendingLinkDownClient.x,
                e.clientY - this.interaction.pendingLinkDownClient.y
            );
            if (movedDist > 6) {
                this.interaction.pendingLinkHit = null;
                this.interaction.pendingLinkDownClient = null;
            }
        }

        // 2. PANNING
        if (this.interaction.isPanning && e.pointerId === this.interaction.activePrimaryPointerId) {
            this.view.offsetX += e.clientX - this.interaction.lastMouseX;
            this.view.offsetY += e.clientY - this.interaction.lastMouseY;
            this.interaction.lastMouseX = e.clientX;
            this.interaction.lastMouseY = e.clientY;
            this.invalidateStaticLayer();
            this.requestRender();
            return;
        }

        const pos = this.getPointerPos(e);
        const mouse = this.screenToWorld(pos.x, pos.y);

        // 3. RESIZING
        if (this.interaction.isDraggingHandle && e.pointerId === this.interaction.activePrimaryPointerId) {
            if (!this.interaction.hasMovedDuringDrag) {
                this.interaction.hasMovedDuringDrag = true;
            }
            this.resizeElement(this.interaction.draggedElement, this.interaction.draggedHandle, mouse);
            this.updateElementInBlocks(this.interaction.draggedElement);
            this.requestRender();
            return;
        }

        // 4. DRAGGING ELEMENTS
        if (this.interaction.isDraggingElements && e.pointerId === this.interaction.activePrimaryPointerId) {
            const totalDx = mouse.x - this.interaction.dragStartWorldPos.x;
            const totalDy = mouse.y - this.interaction.dragStartWorldPos.y;

            if (!this.interaction.hasMovedDuringDrag) {
                if (Math.abs(totalDx) <= 0.01 && Math.abs(totalDy) <= 0.01) {
                    this.interaction.dragLastWorldPos = mouse;
                    return;
                }
                const movable = this.interaction.selectedElements.filter(el => !el.locked);
                if (movable.length === 0) {
                    this.interaction.dragLastWorldPos = mouse;
                    return;
                }
                this.interaction.pendingModifyBefore = movable.map(el => this.cloneCleanElement(el));
                this.interaction.pendingModifyElements = movable;
                this.interaction.hasMovedDuringDrag = true;
            }

            this.interaction.dragOffset = { x: totalDx, y: totalDy };
            this.interaction.dragLastWorldPos = mouse;
            this.requestRender();
            return;
        }

        // 5. MARQUEE SELECTION
        if (this.interaction.isSelecting && e.pointerId === this.interaction.activePrimaryPointerId) {
            this.interaction.selectionBox.currentX = mouse.x;
            this.interaction.selectionBox.currentY = mouse.y;
            const box = this.interaction.selectionBox;
            const screenDist = Math.hypot((box.currentX - box.startX) * this.view.scale, (box.currentY - box.startY) * this.view.scale);
            if (screenDist > 8) {
                this.interaction.pendingTapElement = null;
                if (!this.interaction.isMultiSelectGesture && this.interaction.selectedElements.length > 0) {
                    this.interaction.selectedElements = [];
                    if (window.flux) window.flux.updateEditBar();
                }
            }
            this.requestRender();
            return;
        }

        // 6. HOVER CURSOR LOGIC (only when hovering directly over canvas)
        if (e.target === this.canvas) {
            const tool = window.flux ? window.flux.state.activeTool : 'select';
            let cursorSet = false;
            if (this.interaction.isMultiSelectMode) {
                this.canvas.style.cursor = 'crosshair';
                cursorSet = true;
            } else if (!this.interaction.isPanning && !this.interaction.isDraggingHandle && !this.interaction.isDrawingPath && (tool === 'select' || tool === 'pan' || !tool)) {
                const pdfEl = this.getPdfPreviewHit(mouse);
                if (pdfEl) {
                    this.canvas.style.cursor = 'pointer';
                    cursorSet = true;
                } else {
                    const linkHit = this.getLinkHit(mouse);
                    if (linkHit) {
                        this.canvas.style.cursor = 'pointer';
                        cursorSet = true;
                    } else if (this.config.longPressSelectEnabled && tool === 'pan' && this.interaction.selectedElements.length > 0) {
                        const hitSelected = this.interaction.selectedElements.some(el => !el.locked && this.isPointInElement(mouse, el));
                        if (hitSelected) {
                            this.canvas.style.cursor = 'move';
                            cursorSet = true;
                        }
                    }
                }
            }
            if (!cursorSet && !this.interaction.isPanning) {
                if (tool === 'pen' && pType === 'mouse' && this.config.palmRejectionMode === 'stylus') {
                    this.canvas.style.cursor = 'grab';
                } else if (tool === 'pen' && window.flux && window.flux.state && window.flux.state.penEraserActive) {
                    this.canvas.style.cursor = 'crosshair';
                } else if (tool === 'pen' && window.flux && window.flux.state && window.flux.state.penType === 'highlighter') {
                    if (window.flux.state.highlighterMode === 'text') {
                        this.canvas.style.cursor = this.findTextBoxAtForHighlight(mouse) ? 'text' : 'default';
                    } else {
                        this.canvas.style.cursor = 'crosshair';
                    }
                } else {
                    this.canvas.style.cursor = (tool === 'pan') ? 'grab' : 'default';
                }
            }
        }
    },

    handlePointerUp(e) {
        const pType = e.pointerType || 'mouse';
        this.interaction.activePointers.delete(e.pointerId);

        if (this.interaction.multiSelectHold && e.pointerId === this.interaction.multiSelectHold.pointerId) {
            this.clearMultiSelectHold();
        }

        if (e.pointerId === this.interaction.activePenId) {
            this.interaction.activePenId = null;
            this.interaction.lastPenActivityTime = Date.now();
        }

        if (this.interaction.pendingTouchPan && e.pointerId === this.interaction.pendingTouchPan.pointerId) {
            const wasActivated = this.interaction.pendingTouchPan.activated;
            this.clearLongPress();
            this.interaction.pendingTouchPan = null;
            this.canvas.classList.remove('panning');
            if (wasActivated && window.flux) {
                window.flux.scheduleAutoSave();
            } else if (!wasActivated && this.config.longPressSelectEnabled && this.interaction.selectedElements.length > 0) {
                this.interaction.selectedElements = [];
                this.render();
                if (window.flux) window.flux.updateEditBar();
            } else {
                this.render();
            }
            return;
        }

        if (pType === 'touch' && this.interaction.isPinching) {
            this.interaction.pendingLinkHit = null;
            this.interaction.pendingLinkDownClient = null;
            const remainingTouches = this.getTouchPointers();
            if (remainingTouches.length < 2) {
                this.interaction.isPinching = false;
                this.interaction.isZooming = true;
                this.interaction.pinchPrevDist = 0;
                this.interaction.ignoreTouchesUntilAllUp = remainingTouches.length > 0;
                this.scheduleZoomEndRefresh(150);
                this.render();
                if (window.flux && window.flux.scheduleRuntimeSnapshot) {
                    window.flux.scheduleRuntimeSnapshot();
                }
            }
            return;
        }

        if (pType === 'touch' && this.interaction.ignoreTouchesUntilAllUp) {
            if (this.getTouchPointers().length === 0) {
                this.interaction.ignoreTouchesUntilAllUp = false;
            }
            return;
        }

        // Finalize active pen/touch stroke eraser gesture
        if (this.interaction.isErasingPath && e.pointerId === this.interaction.activeDrawPointerId) {
            this.clearLongPress();
            const pos = this.getPointerPos(e);
            const worldPt = this.screenToWorld(pos.x, pos.y);
            const prevPt = this.interaction.prevEraserWorld || worldPt;
            if (this.erasePenStrokesAlongSegment(prevPt, worldPt)) {
                this.interaction.hasErasedDuringDrag = true;
                this.invalidateStaticLayer();
            }

            const didErase = this.interaction.hasErasedDuringDrag && this.interaction.pendingErasedItems.length > 0;
            if (didErase) {
                this.pushHistory({ type: 'delete', items: this.interaction.pendingErasedItems });
            }

            this.interaction.isErasingPath = false;
            this.interaction.hasErasedDuringDrag = false;
            this.interaction.prevEraserWorld = null;
            this.interaction.eraserCursorWorld = null;
            this.interaction.isTouchStrokeTentative = false;
            this.interaction.activeDrawPointerId = null;
            this.interaction.activeDrawPointerType = null;
            this.interaction.pendingErasedItems = [];
            document.body.classList.remove('is-drawing');

            this.render();
            if (didErase && window.flux) {
                window.flux.updateEditBar();
            }
            return;
        }

        // Finalize active pen/touch drawing stroke cleanly without cutting corners or tails
        if (this.interaction.isDrawingPath && e.pointerId === this.interaction.activeDrawPointerId) {
            this.clearLongPress();
            this.finalizePenStroke(e);
            return;
        }

        // Finalize active highlighter drag
        if (this.interaction.isDrawingHighlight && e.pointerId === this.interaction.activeDrawPointerId) {
            this.clearLongPress();
            this.finalizeHighlightDraft(e);
            return;
        }

        if (e.pointerId !== this.interaction.activePrimaryPointerId) {
            return;
        }

        if (this.interaction.longPress && e.pointerId === this.interaction.longPress.pointerId) {
            this.clearLongPress();
            this.interaction.pendingDeselectDraw = null;
            const linkToOpen = this.interaction.pendingLinkHit;
            const linkDownClient = this.interaction.pendingLinkDownClient;
            this.interaction.activePrimaryPointerId = null;
            this.interaction.pendingLinkHit = null;
            this.interaction.pendingLinkDownClient = null;
            this.canvas.classList.remove('panning');

            if (linkToOpen && linkDownClient && Math.hypot(e.clientX - linkDownClient.x, e.clientY - linkDownClient.y) <= 6) {
                this.interaction.lastClickTime = 0;
                this.render();
                this.openExternalLink(linkToOpen.url);
                return;
            }

            if (this.interaction.selectedElements.length > 0) {
                this.interaction.selectedElements = [];
                this.render();
                if (window.flux) window.flux.updateEditBar();
            } else {
                this.render();
            }
            return;
        }

        if (this.interaction.isDraggingElements) {
            this.commitPendingDragOffset();
        } else if (this.interaction.hasMovedDuringDrag && this.interaction.pendingModifyBefore && this.interaction.pendingModifyElements) {
            this.recordModify(
                this.interaction.pendingModifyBefore,
                this.interaction.pendingModifyElements.map(el => this.cloneCleanElement(el))
            );
        }

        const wasInteracting = this.interaction.isSelecting ||
                               this.interaction.isPanning ||
                               this.interaction.isDraggingHandle ||
                               this.interaction.isDraggingElements;

        if (this.interaction.isSelecting) {
            if (this.interaction.isMultiSelectGesture) {
                if (this.interaction.pendingTapElement) {
                    this.toggleElementInSelection(this.interaction.pendingTapElement);
                } else {
                    const box = this.interaction.selectionBox;
                    const screenDist = box
                        ? Math.hypot((box.currentX - box.startX) * this.view.scale, (box.currentY - box.startY) * this.view.scale)
                        : 0;
                    if (screenDist > 8) {
                        this.finalizeSelection(true);
                    }
                }
            } else if (this.interaction.pendingTapElement) {
                this.interaction.selectedElements = [this.interaction.pendingTapElement];
            } else {
                this.finalizeSelection(false);
            }
        }

        this.interaction.isSelecting = false;
        this.interaction.isMultiSelectGesture = false;
        this.interaction.isPanning = false;
        this.interaction.isDraggingHandle = false;
        this.interaction.isDraggingElements = false;
        this.interaction.activePrimaryPointerId = null;
        this.interaction.pendingTapElement = null;
        this.interaction.draggedElement = null;
        this.interaction.draggedHandle = null;
        this.interaction.pendingModifyBefore = null;
        this.interaction.pendingModifyElements = null;
        const linkToOpen = this.interaction.pendingLinkHit;
        const linkDownClient = this.interaction.pendingLinkDownClient;
        this.interaction.pendingLinkHit = null;
        this.interaction.pendingLinkDownClient = null;

        this.interaction.preSelectionBackup = null;
        this.interaction.hasMovedDuringDrag = false;
        this.interaction.snappedPoint = null;

        this.canvas.classList.remove('panning');
        if (wasInteracting) {
            this.render();
            if (window.flux) {
                window.flux.updateEditBar();
                window.flux.scheduleAutoSave();
            }
        }

        if (linkToOpen && linkDownClient && Math.hypot(e.clientX - linkDownClient.x, e.clientY - linkDownClient.y) <= 6) {
            this.interaction.lastClickTime = 0;
            this.openExternalLink(linkToOpen.url);
        }
    },

    handlePointerCancel(e) {
        const pType = e.pointerType || 'mouse';
        this.interaction.activePointers.delete(e.pointerId);

        if (this.interaction.multiSelectHold && e.pointerId === this.interaction.multiSelectHold.pointerId) {
            this.clearMultiSelectHold();
        }

        if (e.pointerId === this.interaction.activePenId) {
            this.interaction.activePenId = null;
        }

        if (this.interaction.pendingTouchPan && e.pointerId === this.interaction.pendingTouchPan.pointerId) {
            this.clearLongPress();
            this.interaction.pendingTouchPan = null;
            this.canvas.classList.remove('panning');
        }

        // If OS palm rejection cancelled a touch stroke or erase, abort and restore cleanly
        if ((this.interaction.isDrawingPath || this.interaction.isDrawingHighlight || this.interaction.isErasingPath) && e.pointerId === this.interaction.activeDrawPointerId) {
            this.clearLongPress();
            if (pType === 'touch') {
                this.abortTentativeTouchStroke();
            } else {
                if (this.interaction.isDrawingHighlight) {
                    this.finalizeHighlightDraft(e);
                } else if (this.interaction.isDrawingPath && this.interaction.draggedElement) {
                    this.finalizePenStroke(e);
                } else {
                    if (this.interaction.isErasingPath && this.interaction.hasErasedDuringDrag && this.interaction.pendingErasedItems.length > 0) {
                        this.pushHistory({ type: 'delete', items: this.interaction.pendingErasedItems });
                    }
                    this.interaction.isDrawingPath = false;
                    this.interaction.isDrawingHighlight = false;
                    this.interaction.highlightDraft = null;
                    this.interaction.isErasingPath = false;
                    this.interaction.hasErasedDuringDrag = false;
                    this.interaction.prevEraserWorld = null;
                    this.interaction.eraserCursorWorld = null;
                    this.interaction.activeDrawPointerId = null;
                    this.interaction.activeDrawPointerType = null;
                    this.interaction.draggedElement = null;
                    this.interaction.pendingErasedItems = [];
                    this.resetActiveStrokeBuffer();
                    this.invalidateStaticLayer();
                    document.body.classList.remove('is-drawing');
                    this.render();
                }
            }
        }

        if (e.pointerId === this.interaction.activePrimaryPointerId) {
            this.clearLongPress();
            this.interaction.pendingDeselectDraw = null;
            if (this.interaction.isDraggingElements) {
                this.commitPendingDragOffset();
            } else if (this.interaction.hasMovedDuringDrag && this.interaction.pendingModifyBefore && this.interaction.pendingModifyElements) {
                this.recordModify(
                    this.interaction.pendingModifyBefore,
                    this.interaction.pendingModifyElements.map(el => this.cloneCleanElement(el))
                );
            }
            if (this.interaction.isSelecting && this.interaction.preSelectionBackup) {
                this.interaction.selectedElements = this.interaction.preSelectionBackup;
                if (window.flux) window.flux.updateEditBar();
            }
            this.interaction.isSelecting = false;
            this.interaction.isMultiSelectGesture = false;
            this.interaction.selectionBox = null;
            this.interaction.pendingTapElement = null;
            this.interaction.isPanning = false;
            this.interaction.isDraggingHandle = false;
            this.interaction.isDraggingElements = false;
            this.interaction.activePrimaryPointerId = null;
            this.interaction.draggedElement = null;
            this.interaction.draggedHandle = null;
            this.interaction.pendingModifyBefore = null;
            this.interaction.pendingModifyElements = null;
            this.interaction.preSelectionBackup = null;
            this.interaction.hasMovedDuringDrag = false;
            this.interaction.pendingLinkHit = null;
            this.interaction.pendingLinkDownClient = null;
            this.interaction.snappedPoint = null;
            this.canvas.classList.remove('panning');
            this.render();
        }

        if (this.interaction.isPinching && this.getTouchPointers().length < 2) {
            this.interaction.isPinching = false;
            this.interaction.pinchPrevDist = 0;
        }

        if (this.getTouchPointers().length === 0) {
            this.interaction.ignoreTouchesUntilAllUp = false;
        }
    }
};