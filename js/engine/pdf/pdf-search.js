/**
 * @object FluxPdfSearch
 * @description Mixin providing text layer rendering and full-document PDF search for FluxPdfViewer.
 */
window.FluxPdfSearch = {
    async getPageTextContent(pageNum, pageObj = null) {
        if (this.pageTextCache.has(pageNum)) {
            return this.pageTextCache.get(pageNum);
        }
        if (!this.pdfDoc) return { items: [], styles: {} };
        const page = pageObj || await this.pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        this.pageTextCache.set(pageNum, textContent);
        return textContent;
    },

    async renderTextLayer(page, scale, displayW, displayH) {
        const container = this.dom.textLayer;
        if (!container || typeof pdfjsLib === 'undefined') return;
        if (this.textRenderTask) {
            try { this.textRenderTask.cancel(); } catch (_) { }
            this.textRenderTask = null;
        }

        container.innerHTML = '';
        container.style.width = `${displayW}px`;
        container.style.height = `${displayH}px`;
        container.style.setProperty('--scale-factor', String(scale));

        try {
            const pageNum = page.pageNumber;
            const textContent = await this.getPageTextContent(pageNum, page);
            if (!this.pdfDoc || this.state.currentPage !== pageNum) return;

            const textViewport = page.getViewport({ scale });
            if (typeof pdfjsLib.renderTextLayer === 'function') {
                const textDivs = [];
                const task = pdfjsLib.renderTextLayer({
                    textContentSource: textContent,
                    container,
                    viewport: textViewport,
                    textDivs
                });
                this.textRenderTask = task;
                if (task && task.promise) {
                    await task.promise;
                }
                if (this.textRenderTask === task) {
                    this.textRenderTask = null;
                }
            } else if (typeof pdfjsLib.TextLayer === 'function') {
                const textLayerObj = new pdfjsLib.TextLayer({
                    textContentSource: textContent,
                    container,
                    viewport: textViewport
                });
                this.textRenderTask = textLayerObj;
                await textLayerObj.render();
                if (this.textRenderTask === textLayerObj) {
                    this.textRenderTask = null;
                }
            }
        } catch (err) {
            if (err && (err.name === 'RenderingCancelledException' || (err.message && err.message.includes('cancel')))) {
                return;
            }
            console.warn('PDF text layer render warning:', err);
        }
    },

    isSearchOpen() {
        return this.ui.isSearchOpen();
    },

    toggleSearch() {
        if (this.isSearchOpen()) this.closeSearch();
        else this.openSearch();
    },

    openSearch() {
        if (this.isEdgeWidthControlOpen()) this.closeEdgeWidthControl();
        this.ui.openSearchUI();
    },

    closeSearch() {
        clearTimeout(this.searchDebounceTimer);
        this.searchState.searchToken++;
        this.searchState.query = '';
        this.searchState.matches = [];
        this.searchState.currentIndex = -1;
        this.ui.closeSearchUI();
    },

    async getPageSearchIndex(pageNum) {
        if (this.pageSearchCache.has(pageNum)) {
            return this.pageSearchCache.get(pageNum);
        }
        if (!this.pdfDoc) return { fullText: '', segments: [] };

        const page = (this._activePage && this._activePage.pageNumber === pageNum)
            ? this._activePage
            : await this.pdfDoc.getPage(pageNum);
        const textContent = await this.getPageTextContent(pageNum, page);
        const unscaledViewport = page.getViewport({ scale: 1 });
        const pW = unscaledViewport.width || 1;
        const pH = unscaledViewport.height || 1;

        let fullText = '';
        const segments = [];
        const items = textContent.items || [];
        let prevEndX = null;
        let prevBaselineY = null;

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const str = item.str || '';
            if (str.length === 0) {
                if (item.hasEOL && fullText.length > 0 && !/\s$/.test(fullText)) {
                    fullText += ' ';
                }
                continue;
            }

            const tx = pdfjsLib.Util.transform(unscaledViewport.transform, item.transform);
            const baselineX = tx[4];
            const baselineY = tx[5];
            const fontHeight = Math.hypot(tx[2], tx[3]) || item.height || 10;

            if (fullText.length > 0 && !/\s$/.test(fullText) && !/^\s/.test(str)) {
                if (prevBaselineY !== null) {
                    const dy = Math.abs(baselineY - prevBaselineY);
                    const dx = baselineX - prevEndX;
                    if (dy > fontHeight * 0.45 || dx > fontHeight * 0.22) {
                        fullText += ' ';
                    }
                }
            }

            const start = fullText.length;
            fullText += str;
            const end = fullText.length;

            segments.push({
                start,
                end,
                str,
                tx,
                fontHeight,
                itemWidth: item.width || 0,
                pW,
                pH
            });

            const approxWidth = item.width > 0 ? item.width : (str.length * fontHeight * 0.52);
            prevEndX = baselineX + approxWidth;
            prevBaselineY = baselineY;

            if (item.hasEOL && !/\s$/.test(fullText)) {
                fullText += ' ';
            }
        }

        const result = { fullText, segments };
        this.pageSearchCache.set(pageNum, result);
        return result;
    },

    buildMatchBoxes(pageIndex, mStart, mEnd) {
        const boxes = [];
        const segs = pageIndex.segments;
        for (let i = 0; i < segs.length; i++) {
            const seg = segs[i];
            if (seg.end <= mStart) continue;
            if (seg.start >= mEnd) break;

            const subStart = Math.max(0, mStart - seg.start);
            const subEnd = Math.min(seg.str.length, mEnd - seg.start);
            if (subEnd <= subStart) continue;

            const strLen = Math.max(1, seg.str.length);
            const segW = seg.itemWidth > 0 ? seg.itemWidth : (strLen * seg.fontHeight * 0.52);
            const angle = Math.atan2(seg.tx[1], seg.tx[0]);

            if (Math.abs(angle) < 0.05) {
                const left = seg.tx[4] + segW * (subStart / strLen);
                const top = seg.tx[5] - seg.fontHeight * 0.85;
                const width = Math.max(2, segW * ((subEnd - subStart) / strLen));
                const height = Math.max(4, seg.fontHeight * 1.1);
                boxes.push({
                    x: left / seg.pW,
                    y: top / seg.pH,
                    width: width / seg.pW,
                    height: height / seg.pH,
                    angle: 0
                });
            } else {
                const offsetAlong = segW * (subStart / strLen);
                const cos = Math.cos(angle);
                const sin = Math.sin(angle);
                const rx = seg.tx[4] + offsetAlong * cos + (seg.fontHeight * 0.85) * sin;
                const ry = seg.tx[5] + offsetAlong * sin - (seg.fontHeight * 0.85) * cos;
                const rw = Math.max(2, segW * ((subEnd - subStart) / strLen));
                const rh = Math.max(4, seg.fontHeight * 1.1);
                boxes.push({
                    x: rx / seg.pW,
                    y: ry / seg.pH,
                    width: rw / seg.pW,
                    height: rh / seg.pH,
                    angle
                });
            }
        }
        return boxes;
    },

    async performSearch(rawQuery) {
        const query = (rawQuery || '').trim();
        const token = ++this.searchState.searchToken;
        this.searchState.query = rawQuery || '';
        this.searchState.matches = [];
        this.searchState.currentIndex = -1;

        if (!query || !this.pdfDoc) {
            this.updateSearchUI();
            this.renderSearchHighlights();
            return;
        }

        const qLower = query.toLowerCase();
        const qLen = qLower.length;
        const allMatches = [];

        for (let p = 1; p <= this.state.totalPages; p++) {
            if (token !== this.searchState.searchToken || !this.pdfDoc) return;
            const pageIndex = await this.getPageSearchIndex(p);
            if (token !== this.searchState.searchToken || !this.pdfDoc) return;

            const textLower = pageIndex.fullText.toLowerCase();
            let pos = 0;
            while (pos <= textLower.length - qLen) {
                const foundIdx = textLower.indexOf(qLower, pos);
                if (foundIdx === -1) break;
                const boxes = this.buildMatchBoxes(pageIndex, foundIdx, foundIdx + qLen);
                if (boxes.length > 0) {
                    allMatches.push({ page: p, boxes });
                }
                pos = foundIdx + Math.max(1, qLen);
            }
        }

        if (token !== this.searchState.searchToken) return;
        this.searchState.matches = allMatches;

        if (allMatches.length > 0) {
            let startIdx = allMatches.findIndex(m => m.page >= this.state.currentPage);
            if (startIdx === -1) startIdx = 0;
            await this.goToSearchMatch(startIdx);
        } else {
            this.updateSearchUI();
            this.renderSearchHighlights();
        }
    },

    updateSearchUI() {
        this.ui.updateSearchUI(
            this.searchState.query,
            this.searchState.matches.length,
            this.searchState.currentIndex
        );
    },

    async nextSearchMatch() {
        const total = this.searchState.matches.length;
        if (total === 0) return;
        const nextIdx = (this.searchState.currentIndex + 1) % total;
        await this.goToSearchMatch(nextIdx);
    },

    async prevSearchMatch() {
        const total = this.searchState.matches.length;
        if (total === 0) return;
        const prevIdx = (this.searchState.currentIndex - 1 + total) % total;
        await this.goToSearchMatch(prevIdx);
    },

    async goToSearchMatch(idx) {
        const matches = this.searchState.matches;
        if (idx < 0 || idx >= matches.length) return;
        this.searchState.currentIndex = idx;
        const match = matches[idx];

        this.updateSearchUI();

        if (match.page !== this.state.currentPage) {
            this.state.currentPage = match.page;
            this.state.selectedAnnotId = null;
            this.updateResizeBox();
            await this.renderPage(match.page);
        } else {
            this.renderSearchHighlights();
        }

        this.scrollToSearchMatch(match);
    },

    scrollToSearchMatch(match) {
        if (!match || !match.boxes || match.boxes.length === 0) return;
        const box = match.boxes[0];
        const { width: cW, height: cH, topOffset } = this.getAvailableViewportSize();
        const matchCenterX = (box.x + box.width / 2) * this.state.pageWidth * this.state.zoom;
        const matchCenterY = (box.y + box.height / 2) * this.state.pageHeight * this.state.zoom;

        this.state.panX = cW / 2 - matchCenterX;
        this.state.panY = topOffset + cH / 2 - matchCenterY;
        this.clampPan();
        this.updateTransform();
    },

    renderSearchHighlights() {
        const currentW = this.state.pageWidth * (this.state.renderedZoom || this.state.zoom || 1);
        const currentH = this.state.pageHeight * (this.state.renderedZoom || this.state.zoom || 1);
        this.ui.renderSearchHighlights(
            this.searchState.matches,
            this.state.currentPage,
            this.searchState.currentIndex,
            currentW,
            currentH
        );
    }
};