/**
 * @object FluxPdfExporter
 * @description Standalone PDF highlight color palette and PDF-Lib annotation export engine.
 */
const FluxPdfExporter = {
    HIGHLIGHT_COLORS: {
        yellow: { hex: '#facc15', rgba: 'rgba(250, 204, 21, 0.45)', border: '#ca8a04', name: 'Giallo', pdfRgb: [0.98, 0.80, 0.08] },
        green: { hex: '#2ed573', rgba: 'rgba(46, 213, 115, 0.45)', border: '#26af5f', name: 'Verde', pdfRgb: [0.18, 0.84, 0.45] },
        fuchsia: { hex: '#fd79a8', rgba: 'rgba(253, 121, 168, 0.45)', border: '#e84393', name: 'Fucsia', pdfRgb: [0.99, 0.47, 0.66] },
        orange: { hex: '#ffa502', rgba: 'rgba(255, 165, 2, 0.45)', border: '#e67e22', name: 'Arancione', pdfRgb: [1.0, 0.65, 0.01] },
        blue: { hex: '#00d2ff', rgba: 'rgba(0, 210, 255, 0.45)', border: '#0097e6', name: 'Azzurro', pdfRgb: [0.0, 0.82, 1.0] }
    },

    createCommentAppearanceStream(pdfDoc, w, h) {
        const r = Math.min(w, h) / 2;
        const cx = w / 2;
        const cy = h / 2;
        const k = r * 0.55228475;

        const ops = [
            'q',
            '0.008 0.518 0.780 rg',
            '0.008 0.518 0.780 RG',
            '1 w',
            `${cx} ${cy + r} m`,
            `${(cx + k).toFixed(2)} ${cy + r} ${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${cx + r} ${cy} c`,
            `${cx + r} ${(cy - k).toFixed(2)} ${(cx + k).toFixed(2)} ${cy - r} ${cx} ${cy - r} c`,
            `${(cx - k).toFixed(2)} ${cy - r} ${cx - r} ${(cy - k).toFixed(2)} ${cx - r} ${cy} c`,
            `${cx - r} ${(cy + k).toFixed(2)} ${(cx - k).toFixed(2)} ${cy + r} ${cx} ${cy + r} c`,
            'B',
            '1 1 1 rg',
            '1 1 1 RG',
            `${Math.max(1, r * 0.14).toFixed(2)} w`,
            '1 J 1 j',
            `${(cx - r * 0.42).toFixed(2)} ${(cy - r * 0.22).toFixed(2)} m`,
            `${(cx - r * 0.48).toFixed(2)} ${(cy - r * 0.50).toFixed(2)} l`,
            `${(cx - r * 0.20).toFixed(2)} ${(cy - r * 0.38).toFixed(2)} l`,
            `${(cx + r * 0.44).toFixed(2)} ${(cy - r * 0.38).toFixed(2)} l`,
            `${(cx + r * 0.44).toFixed(2)} ${(cy + r * 0.38).toFixed(2)} l`,
            `${(cx - r * 0.42).toFixed(2)} ${(cy + r * 0.38).toFixed(2)} l`,
            'h',
            'B',
            '0.008 0.518 0.780 RG',
            `${Math.max(1, r * 0.12).toFixed(2)} w`,
            `${(cx - r * 0.22).toFixed(2)} ${(cy + r * 0.12).toFixed(2)} m ${(cx + r * 0.24).toFixed(2)} ${(cy + r * 0.12).toFixed(2)} l S`,
            `${(cx - r * 0.22).toFixed(2)} ${(cy - r * 0.12).toFixed(2)} m ${(cx + r * 0.10).toFixed(2)} ${(cy - r * 0.12).toFixed(2)} l S`,
            'Q'
        ].join('\n');

        const stream = pdfDoc.context.stream(ops, {
            Type: 'XObject',
            Subtype: 'Form',
            FormType: 1,
            BBox: [0, 0, w, h],
            Resources: {}
        });
        return pdfDoc.context.register(stream);
    },

    hexToRgb01(hex) {
        if (!hex || typeof hex !== 'string') return [0.07, 0.09, 0.15];
        let clean = hex.trim().replace(/^#/, '');
        if (clean.length === 3) {
            clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
        }
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [0.07, 0.09, 0.15];
        const r = parseInt(clean.slice(0, 2), 16) / 255;
        const g = parseInt(clean.slice(2, 4), 16) / 255;
        const b = parseInt(clean.slice(4, 6), 16) / 255;
        return [r, g, b];
    },

    sanitizeWinAnsiText(text, font) {
        if (!text) return '';
        const normalized = String(text).replace(/\t/g, '    ');
        let out = '';
        for (const ch of normalized) {
            if (ch === '\n') {
                out += ch;
                continue;
            }
            try {
                if (font && typeof font.encodeText === 'function') {
                    font.encodeText(ch);
                }
                out += ch;
            } catch (_) {
                out += '?';
            }
        }
        return out;
    },

    async applyAnnotationsToPdf(pdfBytes, annotations, fileName = "Document.pdf") {
        if (!window.PDFLib || !pdfBytes) return pdfBytes;
        if (!annotations || annotations.length === 0) return pdfBytes;

        let bytes = pdfBytes;
        if (bytes instanceof Blob) {
            bytes = await bytes.arrayBuffer();
        }

        const { PDFDocument, PDFName, PDFString, PDFHexString, StandardFonts, rgb } = window.PDFLib;
        const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const pages = pdfDoc.getPages();

        let helveticaFont = null;
        const hasTextAnnots = annotations.some(a => a && a.type === 'text' && typeof a.text === 'string' && a.text.length > 0);
        if (hasTextAnnots && StandardFonts) {
            helveticaFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
        }

        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const dateStr = `D:${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;

        const getOrCreateAnnotsArray = (pdfPage) => {
            const annotsRaw = pdfPage.node.get(PDFName.of('Annots'));
            let annotsArray = annotsRaw ? pdfDoc.context.lookup(annotsRaw) : null;
            if (!annotsArray || typeof annotsArray.push !== 'function') {
                annotsArray = pdfDoc.context.obj([]);
                pdfPage.node.set(PDFName.of('Annots'), annotsArray);
            }
            return annotsArray;
        };

        for (let p = 0; p < pages.length; p++) {
            const pageIndex = p + 1;
            const pdfPage = pages[p];
            const { width: pW, height: pH } = pdfPage.getSize();
            const pageAnnots = annotations.filter(a => a.page === pageIndex);

            for (const ann of pageAnnots) {
                if (ann.type === 'highlight') {
                    const rectX = ann.x * pW;
                    const rectY = pH - (ann.y + ann.height) * pH;
                    const rectW = ann.width * pW;
                    const rectH = ann.height * pH;

                    const colorConf = FluxPdfExporter.HIGHLIGHT_COLORS[ann.color] || FluxPdfExporter.HIGHLIGHT_COLORS.yellow;
                    const rgbColor = colorConf.pdfRgb || [0.98, 0.80, 0.08];

                    const annotDict = pdfDoc.context.obj({
                        Type: 'Annot',
                        Subtype: 'Highlight',
                        Rect: [rectX, rectY, rectX + rectW, rectY + rectH],
                        QuadPoints: [
                            rectX, rectY + rectH,
                            rectX + rectW, rectY + rectH,
                            rectX, rectY,
                            rectX + rectW, rectY
                        ],
                        C: rgbColor,
                        CA: 0.45,
                        F: 4,
                        LensAnnot: true
                    });
                    const annotRef = pdfDoc.context.register(annotDict);
                    const existingAnnots = getOrCreateAnnotsArray(pdfPage);
                    existingAnnots.push(annotRef);

                } else if (ann.type === 'comment') {
                    const ptX = ann.x * pW;
                    const ptY = pH - ann.y * pH;
                    const curSize = Math.max(1, ann.width ? ann.width * pW : (ann.height ? ann.height * pH : 24));
                    const halfSize = curSize / 2;
                    const rect = [ptX - halfSize, ptY - halfSize, ptX + halfSize, ptY + halfSize];

                    const apStreamRef = FluxPdfExporter.createCommentAppearanceStream(pdfDoc, curSize, curSize);
                    const commentText = ann.text || '';
                    const contentsString = PDFHexString.fromText(commentText);

                    const textAnnot = pdfDoc.context.obj({
                        Type: 'Annot',
                        Subtype: 'Text',
                        Rect: rect,
                        Contents: contentsString,
                        T: PDFString.of('Lens Comment'),
                        M: PDFString.of(dateStr),
                        Name: PDFName.of('Comment'),
                        C: [0.01, 0.52, 0.78],
                        F: 4,
                        AP: pdfDoc.context.obj({
                            N: apStreamRef
                        }),
                        LensAnnot: true
                    });
                    const textRef = pdfDoc.context.register(textAnnot);

                    const popupW = 180;
                    const popupH = 80;
                    const popupRect = [
                        Math.min(pW - popupW - 10, ptX + halfSize + 4),
                        Math.max(10, ptY - popupH / 2),
                        Math.min(pW - 10, ptX + halfSize + 4 + popupW),
                        Math.max(10, ptY - popupH / 2) + popupH
                    ];

                    const popupAnnot = pdfDoc.context.obj({
                        Type: 'Annot',
                        Subtype: 'Popup',
                        Rect: popupRect,
                        Parent: textRef,
                        Open: false,
                        LensAnnot: true
                    });
                    const popupRef = pdfDoc.context.register(popupAnnot);
                    textAnnot.set(PDFName.of('Popup'), popupRef);

                    const existingAnnots = getOrCreateAnnotsArray(pdfPage);
                    existingAnnots.push(textRef);
                    existingAnnots.push(popupRef);
                } else if (ann.type === 'text' && ann.text && helveticaFont) {
                    const fontSize = Math.max(6, Math.min(120, Number(ann.fontSize) || 16));
                    const lineHeight = fontSize * 1.25;
                    const padX = 6;
                    const padY = 4;
                    const maxW = Math.max(20, (ann.width * pW) - padX * 2);
                    const startX = ann.x * pW + padX;
                    const topY = pH - (ann.y * pH) - padY;
                    const [r, g, b] = FluxPdfExporter.hexToRgb01(ann.color || '#111827');
                    const textColor = rgb ? rgb(r, g, b) : undefined;

                    const rawLines = String(ann.text).split(/\r?\n/);
                    const wrappedLines = [];

                    for (let i = 0; i < rawLines.length; i++) {
                        const sanitizedLine = FluxPdfExporter.sanitizeWinAnsiText(rawLines[i], helveticaFont);
                        if (!sanitizedLine) {
                            wrappedLines.push('');
                            continue;
                        }
                        const words = sanitizedLine.split(' ');
                        let currentLine = '';

                        for (let w = 0; w < words.length; w++) {
                            const word = words[w];
                            const candidate = currentLine ? `${currentLine} ${word}` : word;
                            if (helveticaFont.widthOfTextAtSize(candidate, fontSize) <= maxW) {
                                currentLine = candidate;
                                continue;
                            }
                            if (currentLine) {
                                wrappedLines.push(currentLine);
                                currentLine = '';
                            }
                            if (helveticaFont.widthOfTextAtSize(word, fontSize) <= maxW) {
                                currentLine = word;
                            } else {
                                let chunk = '';
                                for (const ch of word) {
                                    const nextChunk = chunk + ch;
                                    if (chunk && helveticaFont.widthOfTextAtSize(nextChunk, fontSize) > maxW) {
                                        wrappedLines.push(chunk);
                                        chunk = ch;
                                    } else {
                                        chunk = nextChunk;
                                    }
                                }
                                currentLine = chunk;
                            }
                        }
                        wrappedLines.push(currentLine);
                    }

                    for (let idx = 0; idx < wrappedLines.length; idx++) {
                        const line = wrappedLines[idx];
                        if (!line) continue;
                        const lineY = topY - fontSize * 0.9 - idx * lineHeight;
                        if (lineY < 0) continue;
                        try {
                            pdfPage.drawText(line, {
                                x: startX,
                                y: lineY,
                                size: fontSize,
                                font: helveticaFont,
                                color: textColor
                            });
                        } catch (drawErr) {
                            console.warn('Failed to draw PDF text line:', drawErr);
                        }
                    }
                }
            }
        }

        pdfDoc.setSubject('LENS_DATA:' + JSON.stringify(annotations));
        return await pdfDoc.save();
    },

    async exportAnnotatedPDF(viewer) {
        if (!viewer) return;
        if (!window.PDFLib) {
            alert(typeof window.t === 'function'
                ? window.t('pdf.error.pdflibMissing')
                : 'PDF-Lib library is not available. Please verify your connection.');
            return;
        }

        try {
            let bytes = null;

            // Read fresh binary data directly from IndexedDB on demand at export time
            if (viewer.assetId) {
                const db = window.FluxDB || (typeof FluxDB !== 'undefined' ? FluxDB : null);
                if (db) {
                    const asset = await db.getAsset(viewer.assetId);
                    if (asset instanceof Blob) {
                        bytes = await asset.arrayBuffer();
                    } else if (asset instanceof ArrayBuffer) {
                        bytes = asset;
                    } else if (asset && asset.buffer instanceof ArrayBuffer) {
                        bytes = asset.buffer;
                    } else if (typeof asset === 'string') {
                        bytes = await viewer.dataUrlToArrayBuffer(asset);
                    }
                }
            }

            // Fallback for legacy embedded PDFs without an IndexedDB assetId
            if ((!bytes || bytes.byteLength === 0) && viewer.elementId && window.flux) {
                let targetEl = window.flux.whiteboard
                    ? window.flux.whiteboard.elements.find(el => el.id === viewer.elementId)
                    : null;
                if (!targetEl && window.flux.project && Array.isArray(window.flux.project.boards)) {
                    for (const board of window.flux.project.boards) {
                        const found = (board.elements || []).find(el => el.id === viewer.elementId);
                        if (found) { targetEl = found; break; }
                    }
                }
                if (targetEl && targetEl.src) {
                    bytes = await viewer.dataUrlToArrayBuffer(targetEl.src);
                }
            }

            if (bytes instanceof Blob) {
                bytes = await bytes.arrayBuffer();
            }

            if (!bytes || bytes.byteLength === 0) {
                throw new Error(typeof window.t === 'function' ? window.t('pdf.error.invalidBinary') : "Could not retrieve valid PDF binary data.");
            }

            const savedBytes = await FluxPdfExporter.applyAnnotationsToPdf(bytes, viewer.state.annotations, viewer.fileName);

            const blob = new Blob([savedBytes], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = (viewer.fileName || 'Document').replace(/\.pdf$/i, '') + '_annotated.pdf';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 2000);
        } catch (err) {
            console.error('Export error:', err);
            const msg = err && err.message ? err.message : String(err);
            alert(typeof window.t === 'function'
                ? window.t('pdf.error.exportFailed', { error: msg })
                : ('Failed to export annotated PDF: ' + msg));
        }
    }
};

window.FluxPdfExporter = FluxPdfExporter;