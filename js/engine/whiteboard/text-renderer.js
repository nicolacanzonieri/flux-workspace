/**
 * @object FluxWBTextRenderer
 * @description Mixin providing plain text, Markdown, and KaTeX SVG rendering plus
 * character layout measurement for text highlighting on FluxWhiteboard.
 */
window.FluxWBTextRenderer = {
    getMeasureCtx() {
        if (!this._measureCanvas) {
            this._measureCanvas = document.createElement('canvas');
            this._measureCanvas.width = 1;
            this._measureCanvas.height = 1;
            this._measureCtx = this._measureCanvas.getContext('2d');
        }
        return this._measureCtx;
    },

    /**
     * @method renderLatexSnippet
     * @description Renders a single LaTeX formula using KaTeX with rich macros and error tolerance.
     */
    renderLatexSnippet(rawTex, displayMode) {
        if (!window.katex) return rawTex;
        const cleanTex = FluxMarkdownParser.normalizeLatex(rawTex);
        try {
            return window.katex.renderToString(cleanTex, {
                displayMode: displayMode,
                throwOnError: false,
                errorColor: (this.themeColors && this.themeColors.danger) || '#ff4757',
                strict: false,
                trust: true,
                macros: FluxWhiteboard.KATEX_MACROS
            });
        } catch (e) {
            console.warn("KaTeX render error:", e);
            return `<span class="katex-error" style="color: #ff4757;">${rawTex}</span>`;
        }
    },

    /**
     * @method processMarkdownWithMath
     * @description Pre-extracts LaTeX formulas before Marked parses markdown.
     * Prevents markdown parser from stripping backslashes, matrices, underscores or asterisks.
     */
    processMarkdownWithMath(content) {
        if (!content) return "";

        // 1. Temporarily extract code blocks so math inside code blocks remains literal
        const codeBlocks = [];
        let text = content.replace(/(```[\s\S]*?```|`[^`\n]+`)/g, (match) => {
            const token = `FLUXCODEBLOCK${codeBlocks.length}END`;
            codeBlocks.push(match);
            return token;
        });

        // 2. Extract and pre-render Display Math: $$ ... $$ or \[ ... \]
        const displayMathBlocks = [];
        text = text.replace(/(?:\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\])/g, (match, tex1, tex2) => {
            const rawTex = tex1 !== undefined ? tex1 : tex2;
            const token = `FLUXMDISPLAY${displayMathBlocks.length}END`;
            displayMathBlocks.push(this.renderLatexSnippet(rawTex, true));
            return `\n\n${token}\n\n`;
        });

        // 3. Extract and pre-render Inline Math: $ ... $ or \( ... \)
        const inlineMathBlocks = [];
        text = text.replace(/(?:\$([^\$\n]+?)\$|\\\(([\s\S]*?)\\\))/g, (match, tex1, tex2) => {
            const rawTex = tex1 !== undefined ? tex1 : tex2;
            if (!rawTex || !rawTex.trim()) return match;
            const token = `FLUXMINLINE${inlineMathBlocks.length}END`;
            inlineMathBlocks.push(this.renderLatexSnippet(rawTex, false));
            return token;
        });

        // 4. Restore code blocks
        text = text.replace(/FLUXCODEBLOCK(\d+)END/g, (_, idx) => codeBlocks[Number(idx)]);

        // 5. Parse Markdown with marked
        if (window.marked && typeof window.marked.setOptions === 'function') {
            window.marked.setOptions({ breaks: true, gfm: true });
        }
        let html = window.marked ? window.marked.parse(text) : `<p>${text}</p>`;

        // 6. Restore pre-rendered math HTML
        html = html.replace(/<p>\s*FLUXMDISPLAY(\d+)END\s*<\/p>/g, (_, idx) => `<div class="katex-block-wrapper">${displayMathBlocks[Number(idx)]}</div>`);
        html = html.replace(/FLUXMDISPLAY(\d+)END/g, (_, idx) => `<div class="katex-block-wrapper">${displayMathBlocks[Number(idx)]}</div>`);
        html = html.replace(/FLUXMINLINE(\d+)END/g, (_, idx) => inlineMathBlocks[Number(idx)]);

        return html;
    },

    getTextRenderSpec(el) {
        const w = Math.max(1, Math.round(el.width || 1));
        const h = Math.max(1, Math.round(el.height || 1));
        const dpr = Math.min(2.5, window.devicePixelRatio || 1);
        const isMobile = this.isMobileOrLowMem();
        const maxCropScale = isMobile ? 16 : 24;
        const maxDim = isMobile ? 2400 : 3600;
        const maxArea = isMobile ? (2.2 * 1024 * 1024) : (4.2 * 1024 * 1024);

        const desiredScale = Math.min(maxCropScale, Math.max(0.75, dpr * Math.max(0.5, this.view.scale)));
        const fullPxW = w * desiredScale;
        const fullPxH = h * desiredScale;

        // If the entire element fits within texture bounds at crisp native resolution, render it whole
        if (fullPxW <= maxDim && fullPxH <= maxDim && (fullPxW * fullPxH) <= maxArea) {
            return {
                scale: desiredScale,
                crop: { x: 0, y: 0, width: w, height: h },
                isCropped: false
            };
        }

        // Otherwise, render only the visible viewport slice (+ pan margin) at full crisp resolution
        const screenDpr = window.devicePixelRatio || 1;
        const logicalW = (this.canvas.width / screenDpr) || this._lastWindowWidth || window.innerWidth;
        const logicalH = (this.canvas.height / screenDpr) || this._lastWindowHeight || window.innerHeight;
        const viewTL = this.screenToWorld(0, 0);
        const viewBR = this.screenToWorld(logicalW, logicalH);

        const viewW = Math.max(1, viewBR.x - viewTL.x);
        const viewH = Math.max(1, viewBR.y - viewTL.y);
        const padX = viewW * 0.18;
        const padY = viewH * 0.18;

        const cropX = Math.max(0, Math.floor(viewTL.x - padX - el.x));
        const cropY = Math.max(0, Math.floor(viewTL.y - padY - el.y));
        const cropMaxX = Math.min(w, Math.ceil(viewBR.x + padX - el.x));
        const cropMaxY = Math.min(h, Math.ceil(viewBR.y + padY - el.y));

        const cropW = cropMaxX - cropX;
        const cropH = cropMaxY - cropY;

        if (cropW <= 0 || cropH <= 0) {
            return null;
        }

        const maxDimScale = maxDim / Math.max(cropW, cropH);
        const maxAreaScale = Math.sqrt(maxArea / (cropW * cropH));
        const scale = Math.max(0.5, Math.min(desiredScale, maxDimScale, maxAreaScale));

        return {
            scale,
            crop: { x: cropX, y: cropY, width: cropW, height: cropH },
            isCropped: cropX > 0 || cropY > 0 || cropW < w || cropH < h
        };
    },

    isTextCropCoveringViewport(el) {
        if (!el || !el.renderedCrop) return false;
        const c = el.renderedCrop;
        if (c.x <= 0 && c.y <= 0 && c.x + c.width >= el.width && c.y + c.height >= el.height) {
            return true;
        }

        const screenDpr = window.devicePixelRatio || 1;
        const logicalW = (this.canvas.width / screenDpr) || this._lastWindowWidth || window.innerWidth;
        const logicalH = (this.canvas.height / screenDpr) || this._lastWindowHeight || window.innerHeight;
        const viewTL = this.screenToWorld(0, 0);
        const viewBR = this.screenToWorld(logicalW, logicalH);

        const needMinX = Math.max(0, viewTL.x - el.x);
        const needMinY = Math.max(0, viewTL.y - el.y);
        const needMaxX = Math.min(el.width, viewBR.x - el.x);
        const needMaxY = Math.min(el.height, viewBR.y - el.y);

        if (needMaxX <= needMinX || needMaxY <= needMinY) return true;

        return (
            needMinX >= c.x - 1 &&
            needMinY >= c.y - 1 &&
            needMaxX <= c.x + c.width + 1 &&
            needMaxY <= c.y + c.height + 1
        );
    },

    getTextRenderScale(el) {
        const spec = this.getTextRenderSpec(el);
        return spec ? spec.scale : 1;
    },

    /**
     * @method renderMarkdownToImage
     * @description Converts Markdown + LaTeX content into an SVG image.
     * Supports text alignment (left, center, right) and comprehensive math formulas.
     */
    renderMarkdownToImage(el, spec = null) {
        const renderSpec = spec || this.getTextRenderSpec(el);
        if (!renderSpec) return;

        const isMdEnabled = !!(window.flux && window.flux.state && window.flux.state.markdownEditorEnabled);
        const rawContent = (el._liveContent !== undefined && el._liveContent !== null)
            ? el._liveContent
            : ((el.content !== undefined && el.content !== null) ? el.content : "");
        const trimmed = rawContent.trim();
        const isPureDisplayMath = trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4 && trimmed.indexOf('$$', 2) === trimmed.length - 2;

        if (isPureDisplayMath) {
            this.renderMarkdownToSvgImage(el, rawContent, false, renderSpec);
            return;
        }

        const defaultMdPlaceholder = this.getDefaultTextPlaceholder();
        const defaultPlainPlaceholder = this.getDefaultPlainPlaceholder();
        const isPlaceholder = !trimmed || this.isDefaultPlaceholderContent(rawContent);
        const content = isPlaceholder
            ? (isMdEnabled ? defaultMdPlaceholder : defaultPlainPlaceholder)
            : rawContent;

        if (!isMdEnabled) {
            this.renderPlainTextToCanvas(el, content, isPlaceholder, renderSpec);
        } else if (FluxMarkdownParser.contentHasMath(content)) {
            this.renderMarkdownToSvgImage(el, content, isPlaceholder, renderSpec);
        } else {
            this.renderMarkdownToCanvas(el, content, isPlaceholder, renderSpec);
        }
    },

    renderPlainTextToCanvas(el, content, isPlaceholder, renderSpec = null) {
        const spec = renderSpec || this.getTextRenderSpec(el);
        if (!spec) return;

        el._renderTicket = (el._renderTicket || 0) + 1;
        el.isRendering = false;
        el._needsRerender = false;

        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const baseFontSize = el.fontSize || 16;
        const autoColor = this.themeColors.autoColor;
        const color = el.isAutoColor ? autoColor : (el.color || autoColor);

        const sansFont = this.themeColors.noteFont || '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const font = `${baseFontSize}px ${sansFont}`;

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const crop = spec.crop;
        const cropX = crop.x;
        const cropY = crop.y;
        const cropW = crop.width;
        const cropH = crop.height;
        const renderScale = spec.scale;
        const targetPxW = Math.max(1, Math.round(cropW * renderScale));
        const targetPxH = Math.max(1, Math.round(cropH * renderScale));
        const actualScaleX = targetPxW / cropW;
        const actualScaleY = targetPxH / cropH;

        let offCanvas = null;
        if (
            el.renderedImage instanceof HTMLCanvasElement &&
            el.renderedImage.width === targetPxW &&
            el.renderedImage.height === targetPxH
        ) {
            offCanvas = el.renderedImage;
        } else {
            offCanvas = document.createElement('canvas');
            offCanvas.width = targetPxW;
            offCanvas.height = targetPxH;
        }
        const ctx = offCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetPxW, targetPxH);
        ctx.save();
        ctx.setTransform(actualScaleX, 0, 0, actualScaleY, 0, 0);
        ctx.translate(-cropX, -cropY);
        ctx.beginPath();
        ctx.rect(cropX, cropY, cropW, cropH);
        ctx.clip();

        if (isPlaceholder) {
            ctx.globalAlpha = 0.6;
        }

        const mCtx = this.getMeasureCtx();
        mCtx.font = font;

        const padX = 8;
        const padY = 4;
        const maxWidth = Math.max(10, w - padX * 2);
        const lh = baseFontSize * 1.45;

        const normalized = (content || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
        const rawLines = normalized.split('\n');
        const wrappedLines = [];

        for (let i = 0; i < rawLines.length; i++) {
            const line = rawLines[i];
            if (line.length === 0) {
                wrappedLines.push({ text: '', width: 0 });
                continue;
            }

            const pieces = line.match(/\S+|\s+/g) || [line];
            let currentText = '';
            let currentW = 0;

            for (let p = 0; p < pieces.length; p++) {
                const piece = pieces[p];
                const isSpace = /^\s+$/.test(piece);
                const pw = mCtx.measureText(piece).width;

                if (isSpace) {
                    if (currentText.length === 0) {
                        if (pw <= maxWidth) {
                            currentText += piece;
                            currentW += pw;
                        }
                        continue;
                    }
                    if (currentW + pw <= maxWidth) {
                        currentText += piece;
                        currentW += pw;
                    } else {
                        wrappedLines.push({ text: currentText, width: currentW });
                        currentText = '';
                        currentW = 0;
                    }
                    continue;
                }

                if (currentText.length > 0 && currentW + pw > maxWidth) {
                    const trimmedLine = currentText.replace(/\s+$/, '');
                    wrappedLines.push({ text: trimmedLine, width: mCtx.measureText(trimmedLine).width });
                    currentText = '';
                    currentW = 0;
                }

                if (pw <= maxWidth) {
                    currentText += piece;
                    currentW += pw;
                } else {
                    const chars = Array.from(piece);
                    let chunk = '';
                    for (let c = 0; c < chars.length; c++) {
                        const testChunk = chunk + chars[c];
                        const testW = mCtx.measureText(testChunk).width;
                        if (chunk.length > 0 && currentW + testW > maxWidth) {
                            const fullLine = currentText + chunk;
                            wrappedLines.push({ text: fullLine, width: mCtx.measureText(fullLine).width });
                            currentText = '';
                            currentW = 0;
                            chunk = chars[c];
                        } else {
                            chunk = testChunk;
                        }
                    }
                    if (chunk.length > 0) {
                        currentText += chunk;
                        currentW = mCtx.measureText(currentText).width;
                    }
                }
            }

            if (currentText.length > 0) {
                wrappedLines.push({ text: currentText, width: currentW });
            }
        }

        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textBaseline = 'alphabetic';

        let y = padY;
        for (let i = 0; i < wrappedLines.length; i++) {
            const line = wrappedLines[i];
            if (y + lh < cropY || y > cropY + cropH) {
                y += lh;
                continue;
            }
            let x = padX;
            if (textAlign === 'center') {
                x = padX + (maxWidth - line.width) / 2;
            } else if (textAlign === 'right') {
                x = padX + (maxWidth - line.width);
            }
            const baselineY = y + lh / 2 + baseFontSize * 0.33;
            if (line.text.length > 0) {
                ctx.fillText(line.text, x, baselineY);
            }
            y += lh;
        }

        ctx.restore();
        el.renderedImage = offCanvas;
        el.renderedScale = renderScale;
        el.renderedCrop = { x: cropX, y: cropY, width: cropW, height: cropH };
        el.isRendering = false;
        el._linkRegions = null;
        this.registerBitmapCache(el, offCanvas);
    },

    /**
     * @method renderMarkdownToCanvas
     * @description Deterministic Canvas 2D Markdown renderer.
     * Eliminates cross-device layout shifts caused by WebKit TextAutosizer,
     * dynamic system fonts (-apple-system), and CSS <foreignObject> rounding differences.
     */
    renderMarkdownToCanvas(el, content, isPlaceholder, renderSpec = null) {
        const spec = renderSpec || this.getTextRenderSpec(el);
        if (!spec) return;

        el._renderTicket = (el._renderTicket || 0) + 1;
        el.isRendering = false;
        el._needsRerender = false;

        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const baseFontSize = el.fontSize || 16;
        const autoColor = this.themeColors.autoColor;
        const color = el.isAutoColor ? autoColor : (el.color || autoColor);
        const linkColor = el.isAutoColor ? this.themeColors.linkColor : color;

        const sansFont = this.themeColors.noteFont || '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const monoFont = this.themeColors.noteMonoFont || '"Courier New", Courier, monospace';

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const crop = spec.crop;
        const cropX = crop.x;
        const cropY = crop.y;
        const cropW = crop.width;
        const cropH = crop.height;
        const renderScale = spec.scale;
        const targetPxW = Math.max(1, Math.round(cropW * renderScale));
        const targetPxH = Math.max(1, Math.round(cropH * renderScale));
        const actualScaleX = targetPxW / cropW;
        const actualScaleY = targetPxH / cropH;

        let offCanvas = null;
        if (
            el.renderedImage instanceof HTMLCanvasElement &&
            el.renderedImage.width === targetPxW &&
            el.renderedImage.height === targetPxH
        ) {
            offCanvas = el.renderedImage;
        } else {
            offCanvas = document.createElement('canvas');
            offCanvas.width = targetPxW;
            offCanvas.height = targetPxH;
        }
        const ctx = offCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetPxW, targetPxH);
        ctx.save();
        ctx.setTransform(actualScaleX, 0, 0, actualScaleY, 0, 0);
        ctx.translate(-cropX, -cropY);
        ctx.beginPath();
        ctx.rect(cropX, cropY, cropW, cropH);
        ctx.clip();

        if (isPlaceholder) {
            ctx.globalAlpha = 0.6;
        }

        const mCtx = this.getMeasureCtx();

        // Reuse cached parsed Markdown AST blocks if content hasn't changed (avoids DOMParser on zoom/resize)
        if (!el._parsedBlocks || el._parsedContentKey !== content) {
            el._parsedBlocks = FluxMarkdownParser.parseMarkdownBlocks(content);
            el._parsedContentKey = content;
        }
        const parsedBlocks = el._parsedBlocks;

        const padX = 8;
        const padY = 4;
        const baseLh = baseFontSize * 1.45;
        const paraGap = baseFontSize * 0.5;
        const headingGap = baseFontSize * 0.45;
        const listItemGap = baseFontSize * 0.25;
        const nestedListGap = baseFontSize * 0.15;
        const linkRegions = [];
        const canCollectLinks = !isPlaceholder;

        const buildCanvasFont = (style, size) => {
            const weight = style.bold ? 'bold ' : '';
            const italic = style.italic ? 'italic ' : '';
            const fSize = style.code ? Math.max(8, size * 0.9) : size;
            const family = style.code ? monoFont : sansFont;
            return `${italic}${weight}${fSize}px ${family}`;
        };

        const measureTextWidth = (text, font) => {
            mCtx.font = font;
            return mCtx.measureText(text).width;
        };

        const wrapRuns = (runs, maxWidth, fontSize) => {
            const safeMaxW = Math.max(10, maxWidth);
            const lines = [];
            let currentLine = [];
            let currentW = 0;

            const flushLine = () => {
                while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
                    currentW -= currentLine.pop().width;
                }
                lines.push({ segments: currentLine, totalWidth: Math.max(0, currentW) });
                currentLine = [];
                currentW = 0;
            };

            for (let r = 0; r < runs.length; r++) {
                const run = runs[r];
                if (run.type === 'br') {
                    flushLine();
                    continue;
                }

                const font = buildCanvasFont(run.style, fontSize);
                const codePad = run.style.code ? 4 : 0;
                const pieces = run.text.match(/\S+|\s+/g) || [];

                for (let p = 0; p < pieces.length; p++) {
                    const piece = pieces[p];
                    const isSpace = /^\s+$/.test(piece);

                    if (isSpace) {
                        if (currentLine.length === 0) continue;
                        const sw = measureTextWidth(' ', font);
                        currentLine.push({ text: ' ', width: sw, style: run.style, font, fontSize, isSpace: true });
                        currentW += sw;
                        continue;
                    }

                    const pw = measureTextWidth(piece, font) + codePad;
                    if (currentLine.length > 0 && currentW + pw > safeMaxW) {
                        flushLine();
                    }

                    if (pw <= safeMaxW) {
                        currentLine.push({ text: piece, width: pw, style: run.style, font, fontSize, isSpace: false, codePad });
                        currentW += pw;
                    } else {
                        const chars = Array.from(piece);
                        let chunk = '';
                        for (let c = 0; c < chars.length; c++) {
                            const testChunk = chunk + chars[c];
                            const testW = measureTextWidth(testChunk, font) + codePad;
                            if (chunk.length > 0 && currentW + testW > safeMaxW) {
                                const cw = measureTextWidth(chunk, font) + codePad;
                                currentLine.push({ text: chunk, width: cw, style: run.style, font, fontSize, isSpace: false, codePad });
                                currentW += cw;
                                flushLine();
                                chunk = chars[c];
                            } else {
                                chunk = testChunk;
                            }
                        }
                        if (chunk.length > 0) {
                            const cw = measureTextWidth(chunk, font) + codePad;
                            currentLine.push({ text: chunk, width: cw, style: run.style, font, fontSize, isSpace: false, codePad });
                            currentW += cw;
                        }
                    }
                }
            }

            if (currentLine.length > 0 || lines.length === 0) {
                flushLine();
            }

            return lines;
        };

        const drawWrappedLines = (lines, leftX, maxWidth, startY, lh, fontSize, baseAlpha, alignOverride = textAlign) => {
            let y = startY;
            for (let i = 0; i < lines.length; i++) {
                if (y + lh < cropY || y > cropY + cropH) {
                    y += lh;
                    continue;
                }
                const line = lines[i];
                let x = leftX;
                if (alignOverride === 'center') {
                    x = leftX + (maxWidth - line.totalWidth) / 2;
                } else if (alignOverride === 'right') {
                    x = leftX + (maxWidth - line.totalWidth);
                }

                for (let s = 0; s < line.segments.length; s++) {
                    const seg = line.segments[s];
                    const activeSize = seg.style.code ? Math.max(8, seg.fontSize * 0.9) : seg.fontSize;
                    const baselineY = y + lh / 2 + activeSize * 0.33;

                    if (seg.style.code && !seg.isSpace) {
                        const prevAlpha = ctx.globalAlpha;
                        ctx.globalAlpha = baseAlpha * 0.2;
                        ctx.fillStyle = '#7f7f7f';
                        const bgH = activeSize * 1.25;
                        const bgY = y + (lh - bgH) / 2;
                        ctx.beginPath();
                        if (typeof ctx.roundRect === 'function') {
                            ctx.roundRect(x, bgY, seg.width, bgH, 3);
                        } else {
                            ctx.rect(x, bgY, seg.width, bgH);
                        }
                        ctx.fill();
                        ctx.globalAlpha = prevAlpha;
                    }

                    ctx.font = seg.font;
                    const segColor = seg.style.link ? linkColor : color;
                    ctx.fillStyle = segColor;
                    ctx.textBaseline = 'alphabetic';
                    const textDrawX = x + (seg.codePad ? seg.codePad / 2 : 0);
                    ctx.fillText(seg.text, textDrawX, baselineY);

                    if (seg.style.underline && (!seg.isSpace || seg.style.link)) {
                        ctx.strokeStyle = segColor;
                        ctx.lineWidth = Math.max(1, activeSize * 0.075);
                        const ulY = baselineY + Math.max(1.5, activeSize * 0.14);
                        ctx.beginPath();
                        ctx.moveTo(x, ulY);
                        ctx.lineTo(x + seg.width, ulY);
                        ctx.stroke();
                    }

                    if (seg.style.strike && !seg.isSpace) {
                        ctx.strokeStyle = segColor;
                        ctx.lineWidth = Math.max(1, activeSize * 0.075);
                        const stY = baselineY - activeSize * 0.3;
                        ctx.beginPath();
                        ctx.moveTo(x, stY);
                        ctx.lineTo(x + seg.width, stY);
                        ctx.stroke();
                    }

                    if (canCollectLinks && seg.style.link && seg.style.href && seg.width > 0) {
                        const rx = Math.max(0, x);
                        const ry = Math.max(0, y);
                        const rx2 = Math.min(w, x + seg.width);
                        const ry2 = Math.min(h, y + lh);
                        if (rx2 > rx && ry2 > ry) {
                            const last = linkRegions[linkRegions.length - 1];
                            if (
                                last &&
                                last.url === seg.style.href &&
                                Math.abs(last.y - ry) < 0.5 &&
                                Math.abs(last.height - (ry2 - ry)) < 0.5 &&
                                rx <= last.x + last.width + 1
                            ) {
                                last.width = Math.max(last.width, rx2 - last.x);
                            } else {
                                linkRegions.push({
                                    x: rx,
                                    y: ry,
                                    width: rx2 - rx,
                                    height: ry2 - ry,
                                    url: seg.style.href
                                });
                            }
                        }
                    }

                    x += seg.width;
                }
                y += lh;
            }
            return y;
        };

        const renderListBlock = (listBlock, depth, leftX, maxWidth, startY, baseAlpha) => {
            let y = startY;
            const indent = depth === 0 ? baseFontSize * 1.6 : baseFontSize * 1.25;
            const listLeft = textAlign === 'left' ? leftX + indent : leftX;
            const listW = textAlign === 'left' ? Math.max(10, maxWidth - indent) : maxWidth;
            let counter = listBlock.start || 1;

            for (let i = 0; i < listBlock.items.length; i++) {
                const item = listBlock.items[i];
                let runsToWrap = item.runs;

                if (textAlign !== 'left') {
                    let prefix = listBlock.ordered ? `${counter}. ` : '• ';
                    if (item.isTask) prefix = item.isChecked ? '☑ ' : '☐ ';
                    runsToWrap = [{ type: 'text', text: prefix, style: {} }, ...item.runs];
                } else {
                    const markerCenterY = y + baseLh / 2;
                    if (y + baseLh < cropY || y > cropY + cropH) {
                        // Marker is outside visible crop; skip marker drawing
                    } else if (item.isTask) {
                        const cbSize = baseFontSize * 0.82;
                        const cbX = listLeft - cbSize - baseFontSize * 0.45;
                        const cbY = markerCenterY - cbSize / 2;
                        ctx.strokeStyle = color;
                        ctx.lineWidth = Math.max(1.2, baseFontSize * 0.08);
                        ctx.beginPath();
                        if (typeof ctx.roundRect === 'function') {
                            ctx.roundRect(cbX, cbY, cbSize, cbSize, Math.max(2, cbSize * 0.2));
                        } else {
                            ctx.rect(cbX, cbY, cbSize, cbSize);
                        }
                        if (item.isChecked) {
                            const prevAlpha = ctx.globalAlpha;
                            ctx.globalAlpha = baseAlpha * 0.25;
                            ctx.fillStyle = color;
                            ctx.fill();
                            ctx.globalAlpha = prevAlpha;
                        }
                        ctx.stroke();

                        if (item.isChecked) {
                            ctx.beginPath();
                            ctx.moveTo(cbX + cbSize * 0.22, cbY + cbSize * 0.52);
                            ctx.lineTo(cbX + cbSize * 0.43, cbY + cbSize * 0.74);
                            ctx.lineTo(cbX + cbSize * 0.80, cbY + cbSize * 0.28);
                            ctx.stroke();
                        }
                    } else if (listBlock.ordered) {
                        const numStr = `${counter}.`;
                        const numFont = buildCanvasFont({}, baseFontSize);
                        const numW = measureTextWidth(numStr, numFont);
                        ctx.font = numFont;
                        ctx.fillStyle = color;
                        ctx.textBaseline = 'alphabetic';
                        ctx.fillText(numStr, listLeft - numW - baseFontSize * 0.4, markerCenterY + baseFontSize * 0.33);
                    } else {
                        const r = Math.max(1.8, baseFontSize * 0.16);
                        const bx = listLeft - baseFontSize * 0.6;
                        ctx.beginPath();
                        ctx.arc(bx, markerCenterY, r, 0, Math.PI * 2);
                        if (depth % 2 === 0) {
                            ctx.fillStyle = color;
                            ctx.fill();
                        } else {
                            ctx.strokeStyle = color;
                            ctx.lineWidth = Math.max(1, baseFontSize * 0.08);
                            ctx.stroke();
                        }
                    }
                }

                if (runsToWrap.length > 0) {
                    const lines = wrapRuns(runsToWrap, listW, baseFontSize);
                    y = drawWrappedLines(lines, listLeft, listW, y, baseLh, baseFontSize, baseAlpha);
                }

                for (let n = 0; n < item.nestedLists.length; n++) {
                    y += nestedListGap;
                    y = renderListBlock(item.nestedLists[n], depth + 1, listLeft, listW, y, baseAlpha);
                    y += nestedListGap;
                }

                y += listItemGap;
                counter++;
            }
            return y;
        };

        const renderBlocks = (blocks, leftX, maxWidth, startY, baseAlpha) => {
            let y = startY;
            for (let idx = 0; idx < blocks.length; idx++) {
                const blk = blocks[idx];

                if (blk.type === 'paragraph') {
                    const lines = wrapRuns(blk.runs, maxWidth, baseFontSize);
                    y = drawWrappedLines(lines, leftX, maxWidth, y, baseLh, baseFontSize, baseAlpha);
                    y += paraGap;
                } else if (blk.type === 'heading') {
                    let hSize = baseFontSize;
                    if (blk.level === 1) hSize = baseFontSize * 1.5;
                    else if (blk.level === 2) hSize = baseFontSize * 1.3;
                    else if (blk.level === 3) hSize = baseFontSize * 1.1;
                    const hLh = Math.max(baseFontSize * 1.25, hSize * 1.25);

                    const lines = wrapRuns(blk.runs, maxWidth, hSize);
                    y = drawWrappedLines(lines, leftX, maxWidth, y, hLh, hSize, baseAlpha);
                    y += headingGap;
                } else if (blk.type === 'list') {
                    y = renderListBlock(blk, 0, leftX, maxWidth, y, baseAlpha);
                    y += paraGap;
                } else if (blk.type === 'blockquote') {
                    const bPad = 10;
                    const bLeft = textAlign === 'right' ? leftX : leftX + bPad + 3;
                    const bWidth = textAlign === 'center'
                        ? Math.max(10, maxWidth - (bPad + 2) * 2)
                        : Math.max(10, maxWidth - bPad - 3);
                    const blockStartY = y;

                    const prevAlpha = ctx.globalAlpha;
                    const qAlpha = baseAlpha * 0.8;
                    ctx.globalAlpha = qAlpha;
                    const endY = renderBlocks(blk.blocks, bLeft, bWidth, y, qAlpha);
                    const barBottom = Math.max(blockStartY + baseLh, endY - paraGap);

                    ctx.strokeStyle = color;
                    ctx.lineWidth = textAlign === 'center' ? 2 : 3;
                    ctx.beginPath();
                    if (textAlign === 'right') {
                        const rx = leftX + maxWidth - 1.5;
                        ctx.moveTo(rx, blockStartY);
                        ctx.lineTo(rx, barBottom);
                    } else if (textAlign === 'center') {
                        const lx = leftX + 1;
                        const rx = leftX + maxWidth - 1;
                        ctx.moveTo(lx, blockStartY);
                        ctx.lineTo(lx, barBottom);
                        ctx.moveTo(rx, blockStartY);
                        ctx.lineTo(rx, barBottom);
                    } else {
                        const lx = leftX + 1.5;
                        ctx.moveTo(lx, blockStartY);
                        ctx.lineTo(lx, barBottom);
                    }
                    ctx.stroke();
                    ctx.globalAlpha = prevAlpha;

                    y = barBottom + paraGap;
                } else if (blk.type === 'codeblock') {
                    const codeSize = Math.max(8, baseFontSize * 0.9);
                    const codeLh = codeSize * 1.45;
                    const codeFont = buildCanvasFont({ code: true }, baseFontSize);
                    const boxPad = 8;
                    const innerW = Math.max(10, maxWidth - boxPad * 2);

                    const wrappedLines = [];
                    for (let rl = 0; rl < blk.rawLines.length; rl++) {
                        const lineStr = blk.rawLines[rl];
                        if (lineStr.length === 0) {
                            wrappedLines.push({ segments: [], totalWidth: 0 });
                            continue;
                        }
                        const chars = Array.from(lineStr);
                        let chunk = '';
                        for (let c = 0; c < chars.length; c++) {
                            const test = chunk + chars[c];
                            if (chunk.length > 0 && measureTextWidth(test, codeFont) > innerW) {
                                const cw = measureTextWidth(chunk, codeFont);
                                wrappedLines.push({
                                    segments: [{ text: chunk, width: cw, style: { code: false }, font: codeFont, fontSize: codeSize, isSpace: false }],
                                    totalWidth: cw
                                });
                                chunk = chars[c];
                            } else {
                                chunk = test;
                            }
                        }
                        if (chunk.length > 0) {
                            const cw = measureTextWidth(chunk, codeFont);
                            wrappedLines.push({
                                segments: [{ text: chunk, width: cw, style: { code: false }, font: codeFont, fontSize: codeSize, isSpace: false }],
                                totalWidth: cw
                            });
                        }
                    }

                    const boxH = wrappedLines.length * codeLh + boxPad * 2;
                    if (y + boxH >= cropY && y <= cropY + cropH) {
                        const prevAlpha = ctx.globalAlpha;
                        ctx.globalAlpha = baseAlpha * 0.14;
                        ctx.fillStyle = '#7f7f7f';
                        ctx.beginPath();
                        if (typeof ctx.roundRect === 'function') {
                            ctx.roundRect(leftX, y, maxWidth, boxH, 6);
                        } else {
                            ctx.rect(leftX, y, maxWidth, boxH);
                        }
                        ctx.fill();
                        ctx.globalAlpha = prevAlpha;

                        drawWrappedLines(wrappedLines, leftX + boxPad, innerW, y + boxPad, codeLh, codeSize, baseAlpha);
                    }
                    y += boxH + paraGap;
                } else if (blk.type === 'table') {
                    const numCols = Math.max(1, ...blk.rows.map(r => r.cells.length));
                    const cellPadX = Math.max(6, Math.round(baseFontSize * 0.55));
                    const cellPadY = Math.max(4, Math.round(baseFontSize * 0.35));
                    const cellLh = baseLh;

                    const measureRunsSingleLineWidth = (runs) => {
                        let maxW = 0;
                        let lineW = 0;
                        for (let r = 0; r < runs.length; r++) {
                            const run = runs[r];
                            if (run.type === 'br') {
                                if (lineW > maxW) maxW = lineW;
                                lineW = 0;
                                continue;
                            }
                            const f = buildCanvasFont(run.style, baseFontSize);
                            lineW += measureTextWidth(run.text, f) + (run.style.code ? 4 : 0);
                        }
                        return Math.max(maxW, lineW);
                    };

                    const colNatWidths = new Array(numCols).fill(baseFontSize * 2);
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            if (!cell) continue;
                            const cellNatW = measureRunsSingleLineWidth(cell.runs) + cellPadX * 2;
                            if (cellNatW > colNatWidths[c]) colNatWidths[c] = cellNatW;
                        }
                    }

                    const totalNatW = colNatWidths.reduce((sum, cw) => sum + cw, 0);
                    let colWidths;
                    let tableW;
                    if (totalNatW <= maxWidth) {
                        colWidths = colNatWidths;
                        tableW = totalNatW;
                    } else {
                        tableW = maxWidth;
                        const minColW = Math.min(maxWidth / numCols, Math.max(baseFontSize * 2.2, cellPadX * 2 + baseFontSize));
                        const remainingW = Math.max(0, maxWidth - minColW * numCols);
                        const excessList = colNatWidths.map(cw => Math.max(0, cw - minColW));
                        const totalExcess = excessList.reduce((sum, ex) => sum + ex, 0);
                        colWidths = colNatWidths.map((_, c) =>
                            minColW + (totalExcess > 0 ? remainingW * (excessList[c] / totalExcess) : remainingW / numCols)
                        );
                    }

                    let tableX = leftX;
                    if (textAlign === 'center') {
                        tableX = leftX + (maxWidth - tableW) / 2;
                    } else if (textAlign === 'right') {
                        tableX = leftX + (maxWidth - tableW);
                    }

                    const wrappedGrid = [];
                    const rowHeights = [];
                    let tableH = 0;
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        const rowCellsLines = [];
                        let maxLines = 1;
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            const innerCellW = Math.max(8, colWidths[c] - cellPadX * 2);
                            const lines = cell ? wrapRuns(cell.runs, innerCellW, baseFontSize) : [{ segments: [], totalWidth: 0 }];
                            rowCellsLines.push(lines);
                            if (lines.length > maxLines) maxLines = lines.length;
                        }
                        const rowH = maxLines * cellLh + cellPadY * 2;
                        wrappedGrid.push(rowCellsLines);
                        rowHeights.push(rowH);
                        tableH += rowH;
                    }

                    if (y + tableH < cropY || y > cropY + cropH) {
                        y += tableH + paraGap;
                        continue;
                    }

                    // 1. Background fills clipped to rounded table box
                    ctx.save();
                    ctx.beginPath();
                    if (typeof ctx.roundRect === 'function') {
                        ctx.roundRect(tableX, y, tableW, tableH, 6);
                    } else {
                        ctx.rect(tableX, y, tableW, tableH);
                    }
                    ctx.clip();

                    let curRowY = y;
                    let bodyRowIdx = 0;
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        const rowH = rowHeights[r];
                        if (row.isHeader) {
                            ctx.globalAlpha = baseAlpha * 0.16;
                            ctx.fillStyle = '#7f7f7f';
                            ctx.fillRect(tableX, curRowY, tableW, rowH);
                        } else {
                            if (bodyRowIdx % 2 === 1) {
                                ctx.globalAlpha = baseAlpha * 0.06;
                                ctx.fillStyle = '#7f7f7f';
                                ctx.fillRect(tableX, curRowY, tableW, rowH);
                            }
                            bodyRowIdx++;
                        }
                        curRowY += rowH;
                    }

                    // 2. Inner row & column grid lines
                    ctx.strokeStyle = color;
                    curRowY = y;
                    for (let r = 0; r < blk.rows.length - 1; r++) {
                        curRowY += rowHeights[r];
                        const isHeaderSep = blk.rows[r].isHeader && !blk.rows[r + 1].isHeader;
                        ctx.globalAlpha = baseAlpha * (isHeaderSep ? 0.35 : 0.22);
                        ctx.lineWidth = isHeaderSep ? 1.5 : 1;
                        ctx.beginPath();
                        ctx.moveTo(tableX, curRowY);
                        ctx.lineTo(tableX + tableW, curRowY);
                        ctx.stroke();
                    }

                    ctx.globalAlpha = baseAlpha * 0.22;
                    ctx.lineWidth = 1;
                    let curColX = tableX;
                    for (let c = 0; c < numCols - 1; c++) {
                        curColX += colWidths[c];
                        ctx.beginPath();
                        ctx.moveTo(curColX, y);
                        ctx.lineTo(curColX, y + tableH);
                        ctx.stroke();
                    }
                    ctx.restore();

                    // 3. Outer table border
                    const prevAlpha = ctx.globalAlpha;
                    ctx.globalAlpha = baseAlpha * 0.32;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    if (typeof ctx.roundRect === 'function') {
                        ctx.roundRect(tableX, y, tableW, tableH, 6);
                    } else {
                        ctx.rect(tableX, y, tableW, tableH);
                    }
                    ctx.stroke();
                    ctx.globalAlpha = prevAlpha;

                    // 4. Cell text
                    curRowY = y;
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        const rowH = rowHeights[r];
                        let cellX = tableX;
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            const cellW = colWidths[c];
                            const cellLines = wrappedGrid[r][c];
                            if (cell && cellLines.length > 0) {
                                const innerCellW = Math.max(8, cellW - cellPadX * 2);
                                const contentH = cellLines.length * cellLh;
                                const cellStartY = curRowY + (rowH - contentH) / 2;
                                drawWrappedLines(cellLines, cellX + cellPadX, innerCellW, cellStartY, cellLh, baseFontSize, baseAlpha, cell.align || 'left');
                            }
                            cellX += cellW;
                        }
                        curRowY += rowH;
                    }

                    y += tableH + paraGap;
                } else if (blk.type === 'hr') {
                    const prevAlpha = ctx.globalAlpha;
                    ctx.globalAlpha = baseAlpha * 0.3;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1;
                    const hrY = y + baseFontSize * 0.35;
                    ctx.beginPath();
                    ctx.moveTo(leftX, hrY);
                    ctx.lineTo(leftX + maxWidth, hrY);
                    ctx.stroke();
                    ctx.globalAlpha = prevAlpha;
                    y += baseFontSize * 0.7 + paraGap;
                }
            }
            return y;
        };

        renderBlocks(parsedBlocks, padX, Math.max(1, w - padX * 2), padY, isPlaceholder ? 0.6 : 1);

        ctx.restore();
        el.renderedImage = offCanvas;
        el.renderedScale = renderScale;
        el.renderedCrop = { x: cropX, y: cropY, width: cropW, height: cropH };
        el.isRendering = false;
        el._linkRegions = canCollectLinks ? linkRegions : [];
        this.registerBitmapCache(el, offCanvas);
    },

    measureSvgLinkRegions(htmlContent, w, h, fontSize, textAlign, fontFamily, lh, em05, em045, em025, em015, indent, indentNested) {
        if (!htmlContent || !htmlContent.includes('<a ')) return [];
        const regions = [];
        const host = document.createElement('div');
        host.style.cssText = `position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;width:${w}px;height:${h}px;overflow:hidden;`;

        const styleEl = document.createElement('style');
        styleEl.textContent = `
            .flux-measure-root {
                font-family: ${fontFamily};
                font-size: ${fontSize}px;
                line-height: ${lh}px;
                text-align: ${textAlign};
                width: ${w}px;
                height: ${h}px;
                overflow: hidden;
                word-wrap: break-word;
                overflow-wrap: break-word;
                word-break: break-word;
                box-sizing: border-box;
                padding: 4px 8px;
                letter-spacing: 0px;
                word-spacing: 0px;
                font-variant-ligatures: none;
            }
            .flux-measure-root p { margin: 0 0 ${em05}px 0; padding: 0; text-align: ${textAlign}; }
            .flux-measure-root h1, .flux-measure-root h2, .flux-measure-root h3,
            .flux-measure-root h4, .flux-measure-root h5, .flux-measure-root h6 {
                margin: 0 0 ${em045}px 0; padding: 0; font-weight: 600;
                line-height: ${fontSize * 1.25}px; text-align: ${textAlign};
            }
            .flux-measure-root h1 { font-size: ${fontSize * 1.5}px; }
            .flux-measure-root h2 { font-size: ${fontSize * 1.3}px; }
            .flux-measure-root h3 { font-size: ${fontSize * 1.1}px; }
            .flux-measure-root ul, .flux-measure-root ol {
                margin: 0 0 ${em05}px 0; padding: 0;
                padding-left: ${textAlign === 'left' ? indent + 'px' : '0'};
                text-align: ${textAlign};
                ${textAlign !== 'left' ? 'list-style-position: inside;' : 'list-style-position: outside;'}
            }
            .flux-measure-root ul ul, .flux-measure-root ol ol,
            .flux-measure-root ul ol, .flux-measure-root ol ul {
                margin: ${em015}px 0;
                padding-left: ${indentNested}px;
            }
            .flux-measure-root li { margin: 0 0 ${em025}px 0; padding: 0; line-height: ${lh}px; }
            .flux-measure-root blockquote {
                ${textAlign === 'right'
                    ? 'border-right: 3px solid currentColor; padding-right: 10px; padding-left: 0;'
                    : textAlign === 'center'
                    ? 'border-left: 2px solid currentColor; border-right: 2px solid currentColor; padding: 0 10px;'
                    : 'border-left: 3px solid currentColor; padding-left: 10px;'
                }
                margin: 0 0 ${em05}px 0; text-align: ${textAlign};
            }
            .flux-measure-root code { font-family: 'Courier New', Courier, monospace; font-size: ${fontSize * 0.9}px; padding: 2px 4px; }
            .flux-measure-root pre { padding: 8px; margin: 0 0 ${em05}px 0; white-space: pre-wrap; word-break: break-word; text-align: left; }
            .flux-measure-root hr { border: none; border-top: 1px solid currentColor; margin: ${em045}px 0; }
            .flux-measure-root table { border-collapse: collapse; width: auto; max-width: 100%; margin: 0 ${textAlign === 'right' ? '0' : 'auto'} ${em05}px ${textAlign === 'left' ? '0' : 'auto'}; font-size: ${fontSize}px; line-height: ${lh}px; }
            .flux-measure-root th, .flux-measure-root td { border: 1px solid currentColor; padding: ${Math.max(4, Math.round(fontSize * 0.35))}px ${Math.max(6, Math.round(fontSize * 0.55))}px; }
            .flux-measure-root .katex-block-wrapper { display: flex; width: 100%; margin: ${em045}px 0; }
            .flux-measure-root .katex-display { display: block; margin: ${em025}px 0; width: 100%; }
            .flux-measure-root .katex { font-size: ${fontSize * 1.05}px; line-height: ${fontSize * 1.2}px; }
            .flux-measure-root .katex .katex-html { line-height: ${fontSize * 1.2}px; }
            .flux-measure-root .katex-mathml { display: none; }
        `;

        const root = document.createElement('div');
        root.className = 'flux-measure-root';
        root.innerHTML = htmlContent;

        host.appendChild(styleEl);
        host.appendChild(root);
        document.body.appendChild(host);

        try {
            const rootRect = root.getBoundingClientRect();
            const links = root.querySelectorAll('a[href]');
            for (let i = 0; i < links.length; i++) {
                const aEl = links[i];
                const safeUrl = FluxMarkdownParser.sanitizeLinkUrl(aEl.getAttribute('href'));
                if (!safeUrl) continue;
                const rects = aEl.getClientRects();
                for (let j = 0; j < rects.length; j++) {
                    const rect = rects[j];
                    const rx = Math.max(0, rect.left - rootRect.left);
                    const ry = Math.max(0, rect.top - rootRect.top);
                    const rx2 = Math.min(w, rect.right - rootRect.left);
                    const ry2 = Math.min(h, rect.bottom - rootRect.top);
                    if (rx2 > rx && ry2 > ry) {
                        regions.push({
                            x: rx,
                            y: ry,
                            width: rx2 - rx,
                            height: ry2 - ry,
                            url: safeUrl
                        });
                    }
                }
            }
        } finally {
            host.remove();
        }
        return regions;
    },

    async renderMarkdownToSvgImage(el, content, isPlaceholder, renderSpec = null) {
        const spec = renderSpec || this.getTextRenderSpec(el);
        if (!spec) return;

        if (el.isRendering) {
            el._needsRerender = true;
            return;
        }
        el.isRendering = true;
        el._needsRerender = false;
        const ticket = (el._renderTicket = (el._renderTicket || 0) + 1);

        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const fontSize = el.fontSize || 16;
        const autoColor = this.themeColors.autoColor;
        const color = el.isAutoColor ? autoColor : (el.color || autoColor);
        const linkColor = el.isAutoColor ? this.themeColors.linkColor : color;
        const fontFamily = this.themeColors.noteFont || '"Helvetica Neue", Helvetica, Arial, sans-serif';

        let htmlContent = "";

        // Check if content is exclusively a single LaTeX block ($$ ... $$)
        const trimmed = content.trim();
        const isPureDisplayMath = trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4 && trimmed.indexOf('$$', 2) === trimmed.length - 2;

        if (isPureDisplayMath) {
            const rawLatex = trimmed.substring(2, trimmed.length - 2).trim();
            const rendered = this.renderLatexSnippet(rawLatex, true);
            htmlContent = `<div class="pure-formula-container">${rendered}</div>`;
        } else {
            htmlContent = this.processMarkdownWithMath(content);
        }

        htmlContent = FluxMarkdownParser.sanitizeHtmlToXhtml(htmlContent);

        let katexCSS = "";
        if (window.flux && typeof window.flux.getKatexStylesForHtml === 'function') {
            katexCSS = await window.flux.getKatexStylesForHtml(htmlContent);
        } else if (window.FluxKatexService && typeof window.FluxKatexService.getKatexStylesForHtml === 'function') {
            katexCSS = await window.FluxKatexService.getKatexStylesForHtml(htmlContent);
        } else if (window.flux) {
            katexCSS = window.flux.katexStyles || "";
        }

        if (!this.elements.includes(el) || el._renderTicket !== ticket) {
            el.isRendering = false;
            if (this.elements.includes(el) && el._needsRerender) {
                el._needsRerender = false;
                this.renderMarkdownToImage(el);
            }
            return;
        }

        const justifyVal = textAlign === 'center' ? 'center' : (textAlign === 'right' ? 'flex-end' : 'flex-start');

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const crop = spec.crop;
        const cropX = crop.x;
        const cropY = crop.y;
        const cropW = crop.width;
        const cropH = crop.height;
        const isCropped = cropX > 0 || cropY > 0 || cropW < w || cropH < h;
        const renderScale = spec.scale;

        const lh = fontSize * 1.45;
        const em05 = fontSize * 0.5;
        const em045 = fontSize * 0.45;
        const em025 = fontSize * 0.25;
        const em015 = fontSize * 0.15;
        const indent = fontSize * 1.6;
        const indentNested = fontSize * 1.25;

        el._linkRegions = (!isPlaceholder && !isPureDisplayMath && htmlContent.includes('<a '))
            ? this.measureSvgLinkRegions(htmlContent, w, h, fontSize, textAlign, fontFamily, lh, em05, em045, em025, em015, indent, indentNested)
            : [];

        const svgW = isCropped ? cropW : w;
        const svgH = isCropped ? cropH : h;
        const bodyContentHtml = isCropped
            ? `<div style="width:${w}px;height:${h}px;margin-left:${-cropX}px;margin-top:${-cropY}px;overflow:hidden;"><div class="text-root">${htmlContent}</div></div>`
            : `<div class="text-root">${htmlContent}</div>`;

        const svgString = `
        <svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
            <foreignObject x="0" y="0" width="${svgW}" height="${svgH}">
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
                            -webkit-text-size-adjust: none !important;
                            text-size-adjust: none !important;
                        }
                        ${katexCSS}
                        * {
                            box-sizing: border-box;
                            -webkit-text-size-adjust: none !important;
                            text-size-adjust: none !important;
                            letter-spacing: 0px !important;
                            word-spacing: 0px !important;
                            font-variant-ligatures: none !important;
                        }
                        .text-root {
                            font-family: ${fontFamily};
                            font-size: ${fontSize}px;
                            line-height: ${lh}px;
                            color: ${color};
                            text-align: ${textAlign};
                            width: ${w}px;
                            min-width: ${w}px;
                            max-width: ${w}px;
                            height: ${h}px;
                            overflow: hidden;
                            word-wrap: break-word;
                            overflow-wrap: break-word;
                            word-break: break-word;
                            box-sizing: border-box;
                            padding: 4px 8px;
                            ${isPlaceholder ? 'opacity: 0.6;' : ''}
                            -webkit-text-size-adjust: none !important;
                            text-size-adjust: none !important;
                            text-rendering: geometricPrecision;
                            -webkit-font-smoothing: antialiased;
                            -moz-osx-font-smoothing: grayscale;
                        }
                        div.text-root, div.text-root > p, div.text-root li, div.text-root blockquote {
                            line-height: ${lh}px !important;
                            font-size: ${fontSize}px !important;
                            text-rendering: geometricPrecision;
                            -webkit-font-smoothing: antialiased;
                            -moz-osx-font-smoothing: grayscale;
                        }
                        p {
                            margin: 0 0 ${em05}px 0 !important;
                            padding: 0;
                            text-align: ${textAlign};
                        }
                        h1, h2, h3, h4, h5, h6 {
                            margin: 0 0 ${em045}px 0 !important;
                            padding: 0;
                            font-weight: 600;
                            line-height: ${fontSize * 1.25}px !important;
                            text-align: ${textAlign};
                        }
                        h1 { font-size: ${fontSize * 1.5}px !important; }
                        h2 { font-size: ${fontSize * 1.3}px !important; }
                        h3 { font-size: ${fontSize * 1.1}px !important; }
                        ul, ol { 
                            margin: 0 0 ${em05}px 0 !important; 
                            padding: 0;
                            padding-left: ${textAlign === 'left' ? indent + 'px' : '0'} !important; 
                            text-align: ${textAlign}; 
                            ${textAlign !== 'left' ? 'list-style-position: inside;' : 'list-style-position: outside;'} 
                        }
                        ul ul, ol ol, ul ol, ol ul {
                            margin: ${em015}px 0 !important;
                            padding-left: ${indentNested}px !important;
                        }
                        li {
                            margin: 0 0 ${em025}px 0 !important;
                            padding: 0;
                            line-height: ${lh}px !important;
                        }
                        blockquote { 
                            ${textAlign === 'right' 
                                ? `border-right: 3px solid ${color}; padding-right: 10px; padding-left: 0;` 
                                : textAlign === 'center'
                                ? `border-left: 2px solid ${color}; border-right: 2px solid ${color}; padding: 0 10px;`
                                : `border-left: 3px solid ${color}; padding-left: 10px;`
                            }
                            opacity: 0.8;
                            margin: 0 0 ${em05}px 0 !important;
                            text-align: ${textAlign}; 
                        }
                        code {
                            background: rgba(127,127,127,0.2);
                            padding: 2px 4px;
                            border-radius: 3px;
                            font-family: 'Courier New', Courier, monospace;
                            font-size: ${fontSize * 0.9}px !important;
                        }
                        pre {
                            background: rgba(127,127,127,0.14);
                            padding: 8px;
                            border-radius: 6px;
                            margin: 0 0 ${em05}px 0 !important;
                            white-space: pre-wrap;
                            word-break: break-word;
                            text-align: left;
                        }
                        pre code {
                            background: transparent;
                            padding: 0;
                        }
                        hr {
                            border: none;
                            border-top: 1px solid ${color};
                            opacity: 0.3;
                            margin: ${em045}px 0 !important;
                        }
                        del, s {
                            text-decoration: line-through;
                        }
                        a {
                            color: ${linkColor};
                            text-decoration: underline;
                        }
                        table {
                            border-collapse: collapse;
                            width: auto;
                            max-width: 100%;
                            margin: 0 ${textAlign === 'right' ? '0' : 'auto'} ${em05}px ${textAlign === 'left' ? '0' : 'auto'} !important;
                            font-size: ${fontSize}px !important;
                            line-height: ${lh}px !important;
                        }
                        th, td {
                            border: 1px solid rgba(127, 127, 127, 0.35);
                            padding: ${Math.max(4, Math.round(fontSize * 0.35))}px ${Math.max(6, Math.round(fontSize * 0.55))}px;
                            text-align: left;
                            vertical-align: middle;
                            word-break: break-word;
                        }
                        th[align="center"], td[align="center"] { text-align: center; }
                        th[align="right"], td[align="right"] { text-align: right; }
                        th[align="left"], td[align="left"] { text-align: left; }
                        th {
                            font-weight: 700;
                            background: rgba(127, 127, 127, 0.16);
                        }
                        tbody tr:nth-child(even) td {
                            background: rgba(127, 127, 127, 0.06);
                        }
                        .pure-formula-container, .katex-block-wrapper {
                            display: flex;
                            justify-content: ${justifyVal};
                            align-items: center;
                            width: 100%;
                            margin: ${em045}px 0 !important;
                        }
                        .katex-display { 
                            display: block !important; 
                            margin: ${em025}px 0 !important; 
                            text-align: ${textAlign} !important; 
                            width: 100%;
                        }
                        .katex-display > .katex { text-align: initial; }
                        .katex {
                            font-size: ${fontSize * 1.05}px !important;
                            color: ${color};
                            line-height: ${fontSize * 1.2}px !important;
                            text-indent: 0;
                            text-rendering: auto;
                        }
                        .katex .katex-html {
                            line-height: ${fontSize * 1.2}px !important;
                        }
                        .katex-error { color: ${this.themeColors.danger || '#ff4757'} !important; }
                        .katex-mathml { display: none !important; }
                    </style>
                </head>
                <body style="margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;">
                    ${bodyContentHtml}
                </body>
                </html>
            </foreignObject>
        </svg>`;

        const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            if (!this.elements.includes(el) || el._renderTicket !== ticket) {
                this.disposeBitmapRef(img);
                el.isRendering = false;
                if (this.elements.includes(el) && el._needsRerender) {
                    el._needsRerender = false;
                    this.renderMarkdownToImage(el);
                }
                return;
            }

            // Rasterize SVG into a bounded Canvas (reusing matching canvas) and release SVG immediately
            const targetPxW = Math.max(1, Math.round(svgW * renderScale));
            const targetPxH = Math.max(1, Math.round(svgH * renderScale));
            const actualScaleX = targetPxW / svgW;
            const actualScaleY = targetPxH / svgH;
            let offCanvas = null;
            if (
                el.renderedImage instanceof HTMLCanvasElement &&
                el.renderedImage.width === targetPxW &&
                el.renderedImage.height === targetPxH
            ) {
                offCanvas = el.renderedImage;
            } else {
                offCanvas = document.createElement('canvas');
                offCanvas.width = targetPxW;
                offCanvas.height = targetPxH;
            }
            const oCtx = offCanvas.getContext('2d');
            if (oCtx) {
                oCtx.setTransform(1, 0, 0, 1, 0, 0);
                oCtx.clearRect(0, 0, targetPxW, targetPxH);
                oCtx.setTransform(actualScaleX, 0, 0, actualScaleY, 0, 0);
                oCtx.drawImage(img, 0, 0, svgW, svgH);
            }
            this.disposeBitmapRef(img);

            el.renderedImage = offCanvas;
            el.renderedScale = renderScale;
            el.renderedCrop = { x: cropX, y: cropY, width: svgW, height: svgH };
            el.isRendering = false;
            this.registerBitmapCache(el, offCanvas);
            if (el !== this.liveEditingElement) {
                this.invalidateStaticLayer();
            }
            if (this.interaction.selectedElements.includes(el)) {
                this.invalidateSelectionLayer();
            }
            this.render();

            if (el._needsRerender) {
                el._needsRerender = false;
                this.renderMarkdownToImage(el);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            this.disposeBitmapRef(img);
            el.isRendering = false;
            if (this.elements.includes(el) && el._needsRerender) {
                el._needsRerender = false;
                this.renderMarkdownToImage(el);
            }
        };
        img.src = url;
    },

    findTextBoxAtForHighlight(worldPt) {
        const pad = 10 / Math.max(0.2, this.view.scale);
        for (let i = this.elements.length - 1; i >= 0; i--) {
            const el = this.elements[i];
            if (el.type === 'text') {
                if (
                    worldPt.x >= el.x - pad && worldPt.x <= el.x + el.width + pad &&
                    worldPt.y >= el.y - pad && worldPt.y <= el.y + el.height + pad
                ) {
                    const raw = (el._liveContent !== undefined && el._liveContent !== null) ? el._liveContent : (el.content || '');
                    const trimmed = raw.trim();
                    if (trimmed && !this.isDefaultPlaceholderContent(raw)) {
                        return el;
                    }
                }
            } else if (
                el.type === 'image' ||
                el.type === 'pdf' ||
                (el.type === 'shape' && el.fillColor && el.fillColor !== 'transparent')
            ) {
                if (this.isPointInElement(worldPt, el)) {
                    return null;
                }
            }
        }
        return null;
    },

    getTextBoxCharLayout(el) {
        if (!el || el.type !== 'text') return [];
        const isMdEnabled = !!(window.flux && window.flux.state && window.flux.state.markdownEditorEnabled);
        const rawContent = (el._liveContent !== undefined && el._liveContent !== null)
            ? el._liveContent
            : (el.content || '');
        const trimmed = rawContent.trim();
        if (!trimmed || this.isDefaultPlaceholderContent(rawContent)) {
            return [];
        }

        const isPureDisplayMath = trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4 && trimmed.indexOf('$$', 2) === trimmed.length - 2;
        if (isPureDisplayMath || (isMdEnabled && FluxMarkdownParser.contentHasMath(rawContent))) {
            return this.measureSvgTextBoxCharLayout(el, rawContent, isPureDisplayMath);
        }
        if (isMdEnabled) {
            return this.measureMarkdownCanvasCharLayout(el, rawContent);
        }
        return this.measurePlainTextCharLayout(el, rawContent);
    },

    measurePlainTextCharLayout(el, content) {
        const chars = [];
        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const baseFontSize = el.fontSize || 16;
        const sansFont = '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const font = `${baseFontSize}px ${sansFont}`;
        const mCtx = this.getMeasureCtx();
        mCtx.font = font;

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const padX = 8;
        const padY = 4;
        const maxWidth = Math.max(10, w - padX * 2);
        const lh = baseFontSize * 1.45;

        const normalized = (content || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
        const rawLines = normalized.split('\n');
        const wrappedLines = [];

        for (let i = 0; i < rawLines.length; i++) {
            const line = rawLines[i];
            if (line.length === 0) {
                wrappedLines.push({ text: '', width: 0 });
                continue;
            }
            const pieces = line.match(/\S+|\s+/g) || [line];
            let currentText = '';
            let currentW = 0;

            for (let p = 0; p < pieces.length; p++) {
                const piece = pieces[p];
                const isSpace = /^\s+$/.test(piece);
                const pw = mCtx.measureText(piece).width;

                if (isSpace) {
                    if (currentText.length === 0) {
                        if (pw <= maxWidth) {
                            currentText += piece;
                            currentW += pw;
                        }
                        continue;
                    }
                    if (currentW + pw <= maxWidth) {
                        currentText += piece;
                        currentW += pw;
                    } else {
                        wrappedLines.push({ text: currentText, width: currentW });
                        currentText = '';
                        currentW = 0;
                    }
                    continue;
                }

                if (currentText.length > 0 && currentW + pw > maxWidth) {
                    const trimmedLine = currentText.replace(/\s+$/, '');
                    wrappedLines.push({ text: trimmedLine, width: mCtx.measureText(trimmedLine).width });
                    currentText = '';
                    currentW = 0;
                }

                if (pw <= maxWidth) {
                    currentText += piece;
                    currentW += pw;
                } else {
                    const glyphs = Array.from(piece);
                    let chunk = '';
                    for (let c = 0; c < glyphs.length; c++) {
                        const testChunk = chunk + glyphs[c];
                        const testW = mCtx.measureText(testChunk).width;
                        if (chunk.length > 0 && currentW + testW > maxWidth) {
                            const fullLine = currentText + chunk;
                            wrappedLines.push({ text: fullLine, width: mCtx.measureText(fullLine).width });
                            currentText = '';
                            currentW = 0;
                            chunk = glyphs[c];
                        } else {
                            chunk = testChunk;
                        }
                    }
                    if (chunk.length > 0) {
                        currentText += chunk;
                        currentW = mCtx.measureText(currentText).width;
                    }
                }
            }
            if (currentText.length > 0) {
                wrappedLines.push({ text: currentText, width: currentW });
            }
        }

        let y = padY;
        let lineIdx = 0;
        for (let i = 0; i < wrappedLines.length; i++) {
            const line = wrappedLines[i];
            if (y > h) break;
            let x = padX;
            if (textAlign === 'center') x = padX + (maxWidth - line.width) / 2;
            else if (textAlign === 'right') x = padX + (maxWidth - line.width);

            const glyphs = Array.from(line.text);
            let curX = x;
            for (let g = 0; g < glyphs.length; g++) {
                const gw = mCtx.measureText(glyphs[g]).width;
                chars.push({
                    x: el.x + curX,
                    y: el.y + y,
                    width: Math.max(0.5, gw),
                    height: lh,
                    lineIdx
                });
                curX += gw;
            }
            if (glyphs.length > 0) lineIdx++;
            y += lh;
        }
        return chars;
    },

    measureMarkdownCanvasCharLayout(el, content) {
        const chars = [];
        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const baseFontSize = el.fontSize || 16;
        const sansFont = '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const monoFont = '"Courier New", Courier, monospace';
        const mCtx = this.getMeasureCtx();

        if (!el._parsedBlocks || el._parsedContentKey !== content) {
            el._parsedBlocks = FluxMarkdownParser.parseMarkdownBlocks(content);
            el._parsedContentKey = content;
        }
        const parsedBlocks = el._parsedBlocks;

        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const padX = 8;
        const padY = 4;
        const baseLh = baseFontSize * 1.45;
        const paraGap = baseFontSize * 0.5;
        const headingGap = baseFontSize * 0.45;
        const listItemGap = baseFontSize * 0.25;
        const nestedListGap = baseFontSize * 0.15;
        let lineIdx = 0;

        const buildFont = (style, size) => {
            const weight = style.bold ? 'bold ' : '';
            const italic = style.italic ? 'italic ' : '';
            const fSize = style.code ? Math.max(8, size * 0.9) : size;
            const family = style.code ? monoFont : sansFont;
            return `${italic}${weight}${fSize}px ${family}`;
        };
        const measureW = (txt, font) => {
            mCtx.font = font;
            return mCtx.measureText(txt).width;
        };

        const wrapRuns = (runs, maxWidth, fontSize) => {
            const safeMaxW = Math.max(10, maxWidth);
            const lines = [];
            let currentLine = [];
            let currentW = 0;

            const flushLine = () => {
                while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
                    currentW -= currentLine.pop().width;
                }
                lines.push({ segments: currentLine, totalWidth: Math.max(0, currentW) });
                currentLine = [];
                currentW = 0;
            };

            for (let r = 0; r < runs.length; r++) {
                const run = runs[r];
                if (run.type === 'br') {
                    flushLine();
                    continue;
                }
                const font = buildFont(run.style, fontSize);
                const codePad = run.style.code ? 4 : 0;
                const pieces = run.text.match(/\S+|\s+/g) || [];
                for (let p = 0; p < pieces.length; p++) {
                    const piece = pieces[p];
                    const isSpace = /^\s+$/.test(piece);
                    if (isSpace) {
                        if (currentLine.length === 0) continue;
                        const sw = measureW(' ', font);
                        currentLine.push({ text: ' ', width: sw, style: run.style, font, isSpace: true });
                        currentW += sw;
                        continue;
                    }
                    const pw = measureW(piece, font) + codePad;
                    if (currentLine.length > 0 && currentW + pw > safeMaxW) flushLine();
                    if (pw <= safeMaxW) {
                        currentLine.push({ text: piece, width: pw, style: run.style, font, isSpace: false, codePad });
                        currentW += pw;
                    } else {
                        const glyphs = Array.from(piece);
                        let chunk = '';
                        for (let c = 0; c < glyphs.length; c++) {
                            const testChunk = chunk + glyphs[c];
                            const testW = measureW(testChunk, font) + codePad;
                            if (chunk.length > 0 && currentW + testW > safeMaxW) {
                                const cw = measureW(chunk, font) + codePad;
                                currentLine.push({ text: chunk, width: cw, style: run.style, font, isSpace: false, codePad });
                                currentW += cw;
                                flushLine();
                                chunk = glyphs[c];
                            } else {
                                chunk = testChunk;
                            }
                        }
                        if (chunk.length > 0) {
                            const cw = measureW(chunk, font) + codePad;
                            currentLine.push({ text: chunk, width: cw, style: run.style, font, isSpace: false, codePad });
                            currentW += cw;
                        }
                    }
                }
            }
            if (currentLine.length > 0 || lines.length === 0) flushLine();
            return lines;
        };

        const emitWrappedLines = (lines, leftX, maxWidth, startY, lh, alignOverride = textAlign) => {
            let y = startY;
            for (let i = 0; i < lines.length; i++) {
                if (y > h) { y += lh; continue; }
                const line = lines[i];
                let x = leftX;
                if (alignOverride === 'center') x = leftX + (maxWidth - line.totalWidth) / 2;
                else if (alignOverride === 'right') x = leftX + (maxWidth - line.totalWidth);

                let hadChars = false;
                for (let s = 0; s < line.segments.length; s++) {
                    const seg = line.segments[s];
                    const halfPad = seg.codePad ? seg.codePad / 2 : 0;
                    let cx = x + halfPad;
                    const glyphs = Array.from(seg.text);
                    for (let g = 0; g < glyphs.length; g++) {
                        const gw = measureW(glyphs[g], seg.font);
                        chars.push({
                            x: el.x + cx,
                            y: el.y + y,
                            width: Math.max(0.5, gw),
                            height: lh,
                            lineIdx
                        });
                        cx += gw;
                        hadChars = true;
                    }
                    x += seg.width;
                }
                if (hadChars) lineIdx++;
                y += lh;
            }
            return y;
        };

        const walkList = (listBlock, depth, leftX, maxWidth, startY) => {
            let y = startY;
            const indent = depth === 0 ? baseFontSize * 1.6 : baseFontSize * 1.25;
            const listLeft = textAlign === 'left' ? leftX + indent : leftX;
            const listW = textAlign === 'left' ? Math.max(10, maxWidth - indent) : maxWidth;
            let counter = listBlock.start || 1;
            for (let i = 0; i < listBlock.items.length; i++) {
                const item = listBlock.items[i];
                let runsToWrap = item.runs;
                if (textAlign !== 'left') {
                    let prefix = listBlock.ordered ? `${counter}. ` : '• ';
                    if (item.isTask) prefix = item.isChecked ? '☑ ' : '☐ ';
                    runsToWrap = [{ type: 'text', text: prefix, style: {} }, ...item.runs];
                }
                if (runsToWrap.length > 0) {
                    const lines = wrapRuns(runsToWrap, listW, baseFontSize);
                    y = emitWrappedLines(lines, listLeft, listW, y, baseLh);
                }
                for (let n = 0; n < item.nestedLists.length; n++) {
                    y += nestedListGap;
                    y = walkList(item.nestedLists[n], depth + 1, listLeft, listW, y);
                    y += nestedListGap;
                }
                y += listItemGap;
                counter++;
            }
            return y;
        };

        const walkBlocks = (blocks, leftX, maxWidth, startY) => {
            let y = startY;
            for (let idx = 0; idx < blocks.length; idx++) {
                const blk = blocks[idx];
                if (blk.type === 'paragraph') {
                    y = emitWrappedLines(wrapRuns(blk.runs, maxWidth, baseFontSize), leftX, maxWidth, y, baseLh);
                    y += paraGap;
                } else if (blk.type === 'heading') {
                    let hSize = baseFontSize;
                    if (blk.level === 1) hSize = baseFontSize * 1.5;
                    else if (blk.level === 2) hSize = baseFontSize * 1.3;
                    else if (blk.level === 3) hSize = baseFontSize * 1.1;
                    const hLh = Math.max(baseFontSize * 1.25, hSize * 1.25);
                    y = emitWrappedLines(wrapRuns(blk.runs, maxWidth, hSize), leftX, maxWidth, y, hLh);
                    y += headingGap;
                } else if (blk.type === 'list') {
                    y = walkList(blk, 0, leftX, maxWidth, y);
                    y += paraGap;
                } else if (blk.type === 'blockquote') {
                    const bPad = 10;
                    const bLeft = textAlign === 'right' ? leftX : leftX + bPad + 3;
                    const bWidth = textAlign === 'center'
                        ? Math.max(10, maxWidth - (bPad + 2) * 2)
                        : Math.max(10, maxWidth - bPad - 3);
                    const endY = walkBlocks(blk.blocks, bLeft, bWidth, y);
                    const barBottom = Math.max(y + baseLh, endY - paraGap);
                    y = barBottom + paraGap;
                } else if (blk.type === 'codeblock') {
                    const codeSize = Math.max(8, baseFontSize * 0.9);
                    const codeLh = codeSize * 1.45;
                    const codeFont = buildFont({ code: true }, baseFontSize);
                    const boxPad = 8;
                    const innerW = Math.max(10, maxWidth - boxPad * 2);
                    const wrappedLines = [];
                    for (let rl = 0; rl < blk.rawLines.length; rl++) {
                        const lineStr = blk.rawLines[rl];
                        if (lineStr.length === 0) {
                            wrappedLines.push({ segments: [], totalWidth: 0 });
                            continue;
                        }
                        const glyphs = Array.from(lineStr);
                        let chunk = '';
                        for (let c = 0; c < glyphs.length; c++) {
                            const test = chunk + glyphs[c];
                            if (chunk.length > 0 && measureW(test, codeFont) > innerW) {
                                const cw = measureW(chunk, codeFont);
                                wrappedLines.push({ segments: [{ text: chunk, width: cw, style: { code: false }, font: codeFont, isSpace: false }], totalWidth: cw });
                                chunk = glyphs[c];
                            } else {
                                chunk = test;
                            }
                        }
                        if (chunk.length > 0) {
                            const cw = measureW(chunk, codeFont);
                            wrappedLines.push({ segments: [{ text: chunk, width: cw, style: { code: false }, font: codeFont, isSpace: false }], totalWidth: cw });
                        }
                    }
                    const boxH = wrappedLines.length * codeLh + boxPad * 2;
                    emitWrappedLines(wrappedLines, leftX + boxPad, innerW, y + boxPad, codeLh);
                    y += boxH + paraGap;
                } else if (blk.type === 'table') {
                    const numCols = Math.max(1, ...blk.rows.map(r => r.cells.length));
                    const cellPadX = Math.max(6, Math.round(baseFontSize * 0.55));
                    const cellPadY = Math.max(4, Math.round(baseFontSize * 0.35));
                    const cellLh = baseLh;

                    const measureSingleLineW = (runs) => {
                        let maxW = 0, lw = 0;
                        for (let r = 0; r < runs.length; r++) {
                            const run = runs[r];
                            if (run.type === 'br') { if (lw > maxW) maxW = lw; lw = 0; continue; }
                            lw += measureW(run.text, buildFont(run.style, baseFontSize)) + (run.style.code ? 4 : 0);
                        }
                        return Math.max(maxW, lw);
                    };

                    const colNatWidths = new Array(numCols).fill(baseFontSize * 2);
                    for (let r = 0; r < blk.rows.length; r++) {
                        for (let c = 0; c < numCols; c++) {
                            const cell = blk.rows[r].cells[c];
                            if (!cell) continue;
                            const cw = measureSingleLineW(cell.runs) + cellPadX * 2;
                            if (cw > colNatWidths[c]) colNatWidths[c] = cw;
                        }
                    }

                    const totalNatW = colNatWidths.reduce((s, v) => s + v, 0);
                    let colWidths, tableW;
                    if (totalNatW <= maxWidth) {
                        colWidths = colNatWidths;
                        tableW = totalNatW;
                    } else {
                        tableW = maxWidth;
                        const minColW = Math.min(maxWidth / numCols, Math.max(baseFontSize * 2.2, cellPadX * 2 + baseFontSize));
                        const remW = Math.max(0, maxWidth - minColW * numCols);
                        const ex = colNatWidths.map(v => Math.max(0, v - minColW));
                        const totEx = ex.reduce((s, v) => s + v, 0);
                        colWidths = colNatWidths.map((_, c) => minColW + (totEx > 0 ? remW * (ex[c] / totEx) : remW / numCols));
                    }

                    let tableX = leftX;
                    if (textAlign === 'center') tableX = leftX + (maxWidth - tableW) / 2;
                    else if (textAlign === 'right') tableX = leftX + (maxWidth - tableW);

                    let curRowY = y;
                    for (let r = 0; r < blk.rows.length; r++) {
                        const row = blk.rows[r];
                        const rowCellsLines = [];
                        let maxLines = 1;
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            const innerCellW = Math.max(8, colWidths[c] - cellPadX * 2);
                            const lines = cell ? wrapRuns(cell.runs, innerCellW, baseFontSize) : [{ segments: [], totalWidth: 0 }];
                            rowCellsLines.push(lines);
                            if (lines.length > maxLines) maxLines = lines.length;
                        }
                        const rowH = maxLines * cellLh + cellPadY * 2;
                        let cellX = tableX;
                        for (let c = 0; c < numCols; c++) {
                            const cell = row.cells[c];
                            const cellLines = rowCellsLines[c];
                            if (cell && cellLines.length > 0) {
                                const innerCellW = Math.max(8, colWidths[c] - cellPadX * 2);
                                const cellStartY = curRowY + (rowH - cellLines.length * cellLh) / 2;
                                emitWrappedLines(cellLines, cellX + cellPadX, innerCellW, cellStartY, cellLh, cell.align || 'left');
                            }
                            cellX += colWidths[c];
                        }
                        curRowY += rowH;
                    }
                    y = curRowY + paraGap;
                } else if (blk.type === 'hr') {
                    y += baseFontSize * 0.7 + paraGap;
                }
            }
            return y;
        };

        walkBlocks(parsedBlocks, padX, Math.max(1, w - padX * 2), padY);
        return chars;
    },

    measureSvgTextBoxCharLayout(el, content, isPureDisplayMath) {
        const chars = [];
        const w = Math.max(1, Math.round(el.width));
        const h = Math.max(1, Math.round(el.height));
        const fontSize = el.fontSize || 16;
        const textAlign = el._liveTextAlign || el.textAlign || 'left';
        const fontFamily = '"Helvetica Neue", Helvetica, Arial, sans-serif';
        const lh = fontSize * 1.45;
        const em05 = fontSize * 0.5;
        const em045 = fontSize * 0.45;
        const em025 = fontSize * 0.25;
        const em015 = fontSize * 0.15;
        const indent = fontSize * 1.6;
        const indentNested = fontSize * 1.25;
        const justifyVal = textAlign === 'center' ? 'center' : (textAlign === 'right' ? 'flex-end' : 'flex-start');

        let htmlContent = '';
        if (isPureDisplayMath) {
            const rawLatex = content.trim().substring(2, content.trim().length - 2).trim();
            htmlContent = `<div class="pure-formula-container">${this.renderLatexSnippet(rawLatex, true)}</div>`;
        } else {
            htmlContent = this.processMarkdownWithMath(content);
        }

        const katexCSS = (window.flux && window.flux.katexBaseCSS)
            ? window.flux.katexBaseCSS
            : ((window.FluxKatexService && window.FluxKatexService.katexBaseCSS) ? window.FluxKatexService.katexBaseCSS : '');
        const host = document.createElement('div');
        host.style.cssText = `position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;width:${w}px;height:${h}px;overflow:hidden;`;

        const styleEl = document.createElement('style');
        styleEl.textContent = `
            ${katexCSS}
            .flux-measure-root {
                font-family: ${fontFamily};
                font-size: ${fontSize}px;
                line-height: ${lh}px;
                text-align: ${textAlign};
                width: ${w}px;
                height: ${h}px;
                overflow: hidden;
                word-wrap: break-word;
                overflow-wrap: break-word;
                word-break: break-word;
                box-sizing: border-box;
                padding: 4px 8px;
                letter-spacing: 0px;
                word-spacing: 0px;
                font-variant-ligatures: none;
            }
            .flux-measure-root p { margin: 0 0 ${em05}px 0; padding: 0; text-align: ${textAlign}; }
            .flux-measure-root h1, .flux-measure-root h2, .flux-measure-root h3,
            .flux-measure-root h4, .flux-measure-root h5, .flux-measure-root h6 {
                margin: 0 0 ${em045}px 0; padding: 0; font-weight: 600;
                line-height: ${fontSize * 1.25}px; text-align: ${textAlign};
            }
            .flux-measure-root h1 { font-size: ${fontSize * 1.5}px; }
            .flux-measure-root h2 { font-size: ${fontSize * 1.3}px; }
            .flux-measure-root h3 { font-size: ${fontSize * 1.1}px; }
            .flux-measure-root ul, .flux-measure-root ol {
                margin: 0 0 ${em05}px 0; padding: 0;
                padding-left: ${textAlign === 'left' ? indent + 'px' : '0'};
                text-align: ${textAlign};
                ${textAlign !== 'left' ? 'list-style-position: inside;' : 'list-style-position: outside;'}
            }
            .flux-measure-root ul ul, .flux-measure-root ol ol,
            .flux-measure-root ul ol, .flux-measure-root ol ul {
                margin: ${em015}px 0;
                padding-left: ${indentNested}px;
            }
            .flux-measure-root li { margin: 0 0 ${em025}px 0; padding: 0; line-height: ${lh}px; }
            .flux-measure-root blockquote {
                ${textAlign === 'right'
                    ? 'border-right: 3px solid currentColor; padding-right: 10px; padding-left: 0;'
                    : textAlign === 'center'
                    ? 'border-left: 2px solid currentColor; border-right: 2px solid currentColor; padding: 0 10px;'
                    : 'border-left: 3px solid currentColor; padding-left: 10px;'
                }
                margin: 0 0 ${em05}px 0; text-align: ${textAlign};
            }
            .flux-measure-root code { font-family: 'Courier New', Courier, monospace; font-size: ${fontSize * 0.9}px; padding: 2px 4px; }
            .flux-measure-root pre { padding: 8px; margin: 0 0 ${em05}px 0; white-space: pre-wrap; word-break: break-word; text-align: left; }
            .flux-measure-root hr { border: none; border-top: 1px solid currentColor; margin: ${em045}px 0; }
            .flux-measure-root table { border-collapse: collapse; width: auto; max-width: 100%; margin: 0 ${textAlign === 'right' ? '0' : 'auto'} ${em05}px ${textAlign === 'left' ? '0' : 'auto'}; font-size: ${fontSize}px; line-height: ${lh}px; }
            .flux-measure-root th, .flux-measure-root td { border: 1px solid currentColor; padding: ${Math.max(4, Math.round(fontSize * 0.35))}px ${Math.max(6, Math.round(fontSize * 0.55))}px; }
            .flux-measure-root .pure-formula-container,
            .flux-measure-root .katex-block-wrapper { display: flex; justify-content: ${justifyVal}; align-items: center; width: 100%; margin: ${em045}px 0; }
            .flux-measure-root .katex-display { display: block; margin: ${em025}px 0; width: 100%; text-align: ${textAlign}; }
            .flux-measure-root .katex { font-size: ${fontSize * 1.05}px; line-height: ${fontSize * 1.2}px; }
            .flux-measure-root .katex .katex-html { line-height: ${fontSize * 1.2}px; }
            .flux-measure-root .katex-mathml { display: none !important; }
        `;

        const root = document.createElement('div');
        root.className = 'flux-measure-root';
        root.innerHTML = htmlContent;
        host.appendChild(styleEl);
        host.appendChild(root);
        document.body.appendChild(host);

        try {
            const rootRect = root.getBoundingClientRect();
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
            const range = document.createRange();
            let node;
            let lineIdx = 0;
            let prevMidY = null;
            let prevLineH = lh;

            while ((node = walker.nextNode())) {
                if (!node.nodeValue || !node.parentElement) continue;
                if (node.parentElement.closest('.katex-mathml')) continue;
                const val = node.nodeValue;
                for (let i = 0; i < val.length; i++) {
                    range.setStart(node, i);
                    range.setEnd(node, i + 1);
                    const rects = range.getClientRects();
                    for (let r = 0; r < rects.length; r++) {
                        const rect = rects[r];
                        if (rect.width < 0.2 || rect.height < 0.2) continue;
                        const rx = rect.left - rootRect.left;
                        const ry = rect.top - rootRect.top;
                        if (rx > w || ry > h || rx + rect.width < 0 || ry + rect.height < 0) continue;

                        const midY = ry + rect.height / 2;
                        if (prevMidY !== null && Math.abs(midY - prevMidY) > Math.max(prevLineH, rect.height) * 0.65) {
                            lineIdx++;
                            prevMidY = midY;
                            prevLineH = rect.height;
                        } else if (prevMidY === null) {
                            prevMidY = midY;
                            prevLineH = rect.height;
                        }

                        chars.push({
                            x: el.x + Math.max(0, rx),
                            y: el.y + Math.max(0, ry),
                            width: rect.width,
                            height: rect.height,
                            lineIdx
                        });
                    }
                }
            }
        } finally {
            host.remove();
        }
        return chars;
    },

    findNearestCharIndex(chars, worldPt, maxDistWorld = Infinity) {
        if (!chars || chars.length === 0 || !worldPt) return -1;
        let bestIdx = -1;
        let bestOnLine = false;
        let bestDy = Infinity;
        let bestDist = Infinity;

        for (let i = 0; i < chars.length; i++) {
            const c = chars[i];
            const dx = worldPt.x < c.x ? (c.x - worldPt.x) : (worldPt.x > c.x + c.width ? (worldPt.x - (c.x + c.width)) : 0);
            const dy = worldPt.y < c.y ? (c.y - worldPt.y) : (worldPt.y > c.y + c.height ? (worldPt.y - (c.y + c.height)) : 0);
            const dist = Math.hypot(dx, dy);
            if (dist > maxDistWorld) continue;

            const onLine = dy <= 2;
            if (onLine && !bestOnLine) {
                bestOnLine = true;
                bestDy = dy;
                bestDist = dist;
                bestIdx = i;
            } else if (onLine === bestOnLine) {
                if (dy + 1 < bestDy || (Math.abs(dy - bestDy) <= 1 && dist < bestDist)) {
                    bestDy = dy;
                    bestDist = dist;
                    bestIdx = i;
                }
            }
        }
        return bestIdx;
    },

    computeTextHighlightRects(chars, startIdx, endIdx) {
        if (!chars || chars.length === 0 || startIdx < 0 || endIdx < 0) return [];
        const lo = Math.min(startIdx, endIdx);
        const hi = Math.max(startIdx, endIdx);
        const lines = new Map();

        for (let i = lo; i <= hi; i++) {
            const c = chars[i];
            let arr = lines.get(c.lineIdx);
            if (!arr) {
                arr = [];
                lines.set(c.lineIdx, arr);
            }
            arr.push(c);
        }

        const result = [];
        for (const arr of lines.values()) {
            arr.sort((a, b) => a.x - b.x);
            let acc = { x: arr[0].x, y: arr[0].y, width: arr[0].width, height: arr[0].height };
            for (let k = 1; k < arr.length; k++) {
                const next = arr[k];
                const gap = next.x - (acc.x + acc.width);
                const maxGap = Math.max(acc.height, next.height) * 2.5;
                if (gap <= maxGap) {
                    const minX = Math.min(acc.x, next.x);
                    const minY = Math.min(acc.y, next.y);
                    const maxX = Math.max(acc.x + acc.width, next.x + next.width);
                    const maxY = Math.max(acc.y + acc.height, next.y + next.height);
                    acc = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
                } else {
                    result.push(acc);
                    acc = { x: next.x, y: next.y, width: next.width, height: next.height };
                }
            }
            result.push(acc);
        }
        return result;
    }
};