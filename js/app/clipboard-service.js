/**
 * @object FluxAppClipboard
 * @description Mixin managing copy/paste operations for Flux elements, images, PDFs, and text.
 */
window.FluxAppClipboard = {
    async readBlobAndAddImage(blob) {
        if (!blob || !this.whiteboard) return;
        try {
            const assetId = 'asset_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            const savedId = await FluxDB.saveAsset(assetId, blob);
            if (savedId) {
                this.whiteboard.addImage(null, assetId, blob);
                this.selectTool('select');
                this.scheduleAutoSave();
                return;
            }
        } catch (err) {
            console.warn("Error storing image asset, falling back to data URL:", err);
        }

        const reader = new FileReader();
        reader.onload = (event) => {
            if (this.whiteboard) {
                this.whiteboard.addImage(event.target.result);
                this.selectTool('select');
                this.scheduleAutoSave();
            }
        };
        reader.readAsDataURL(blob);
    },

    async addPastedPdfBlob(blob, fileName = null) {
        if (!blob || !this.whiteboard) return;
        const name = (fileName && fileName.trim()) ? fileName.trim() : (blob.name ? blob.name : t('app.pastedPdfName'));
        const c = this.getElementColorPreset('pdf');
        try {
            const assetId = 'asset_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            await FluxDB.saveAsset(assetId, blob);
            this.whiteboard.addPDF(name, null, assetId, c.color, c.isAuto);
            this.selectTool('select');
            this.scheduleAutoSave();
            this.showToast(t('app.toast.pdfPasted'));
        } catch (err) {
            console.error("Error storing pasted PDF asset:", err);
            const reader = new FileReader();
            reader.onload = (event) => {
                this.whiteboard.addPDF(name, event.target.result, null, c.color, c.isAuto);
                this.selectTool('select');
                this.scheduleAutoSave();
                this.showToast(t('app.toast.pdfPasted'));
            };
            reader.readAsDataURL(blob);
        }
    },

    addPastedText(text) {
        if (!this.whiteboard || !text || !text.trim()) return false;
        const c = this.getElementColorPreset('text');
        this.whiteboard.addTextWithContent(text, c.color, c.isAuto);
        this.selectTool('select');
        this.scheduleAutoSave();
        this.showToast(t('app.toast.textPasted'));
        return true;
    },

    async handlePastedTextPayload(text) {
        if (!text) return false;

        try {
            const parsed = JSON.parse(text);
            if (parsed && (parsed.type === 'flux_elements' || Array.isArray(parsed.elements)) && Array.isArray(parsed.elements) && parsed.elements.length > 0) {
                const isSameBoard = (parsed.sourceBoardId === this.state.activeBoardId);
                this.whiteboard.pasteElements(parsed.elements, isSameBoard);
                this.scheduleAutoSave();
                this.showToast(t('app.toast.pasted'));
                return true;
            }
        } catch (_) {}

        const trimmed = text.trim();
        if (trimmed.startsWith('data:application/pdf')) {
            try {
                const res = await fetch(trimmed);
                const blob = await res.blob();
                await this.addPastedPdfBlob(blob);
                return true;
            } catch (_) {}
        }

        if (trimmed.startsWith('data:image/')) {
            try {
                const res = await fetch(trimmed);
                const blob = await res.blob();
                this.readBlobAndAddImage(blob);
                this.showToast(t('app.toast.imagePasted'));
                return true;
            } catch (_) {}
        }

        if (trimmed.length > 0) {
            return this.addPastedText(text);
        }

        return false;
    },

    pasteFromInternalClipboard() {
        let payload = null;
        try {
            const local = localStorage.getItem('flux_clipboard_data');
            if (local) payload = JSON.parse(local);
        } catch (_) {}

        if (!payload && this.clipboardCache) {
            payload = this.clipboardCache;
        }

        if (payload && Array.isArray(payload.elements) && payload.elements.length > 0) {
            const isSameBoard = (payload.sourceBoardId === this.state.activeBoardId);
            this.whiteboard.pasteElements(payload.elements, isSameBoard);
            this.scheduleAutoSave();
            this.showToast(t('app.toast.pasted'));
            return true;
        }

        return false;
    },

    async pasteImageFromClipboard() {
        if (!navigator.clipboard || !navigator.clipboard.read) {
            alert(t('app.alert.clipboardImgUnsupported'));
            return;
        }

        try {
            const clipboardItems = await navigator.clipboard.read();
            let foundImage = false;

            for (const item of clipboardItems) {
                const imageType = item.types.find(type => type.startsWith('image/'));
                if (imageType) {
                    const blob = await item.getType(imageType);
                    this.readBlobAndAddImage(blob);
                    foundImage = true;
                    break;
                }
            }

            if (!foundImage) {
                alert(t('app.alert.noImgInClipboard'));
            }
        } catch (err) {
            console.warn("Clipboard access error:", err);
            alert(t('app.alert.clipboardImgError'));
        }
    },

    async handleWindowPaste(e) {
        if (e.defaultPrevented) return;
        const rawTarget = e.target;
        const target = (rawTarget && rawTarget.nodeType === 3) ? rawTarget.parentElement : rawTarget;
        const isTyping = !!(target && (
            target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable ||
            (target.closest && target.closest('[contenteditable="true"], .editor-overlay'))
        ));
        const isPdfFullOpen = this.pdfViewer && !this.pdfViewer.dom.overlay.classList.contains('hidden') && !this.pdfViewer.isSplit();
        const isEditorFullOpen = this.isEditorOpen && this.isEditorOpen() && !(this.isEditorSplit && this.isEditorSplit());
        if (isTyping || !this.state.boardActive || !this.whiteboard || isPdfFullOpen || isEditorFullOpen) return;

        this._handledNativePaste = true;
        const cbData = e.clipboardData || window.clipboardData;
        if (!cbData) {
            this.pasteFromInternalClipboard();
            return;
        }

        const files = cbData.files ? Array.from(cbData.files) : [];
        const items = cbData.items ? Array.from(cbData.items) : [];

        // 1. Check PDF files (from OS file copy or clipboard)
        const pdfFile = files.find(f => f.type === 'application/pdf' || (f.name && f.name.toLowerCase().endsWith('.pdf')));
        if (pdfFile) {
            e.preventDefault();
            await this.addPastedPdfBlob(pdfFile, pdfFile.name);
            return;
        }
        for (const item of items) {
            if (item.type === 'application/pdf') {
                const file = item.getAsFile();
                if (file) {
                    e.preventDefault();
                    await this.addPastedPdfBlob(file, file.name);
                    return;
                }
            }
        }

        // 2. Check Image files / items
        const imgFile = files.find(f => f.type && f.type.startsWith('image/'));
        if (imgFile) {
            e.preventDefault();
            this.readBlobAndAddImage(imgFile);
            this.showToast(t('app.toast.imagePasted'));
            return;
        }
        for (const item of items) {
            if (item.type && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                    e.preventDefault();
                    this.readBlobAndAddImage(file);
                    this.showToast(t('app.toast.imagePasted'));
                    return;
                }
            }
        }

        // 3. Check Text (Flux JSON elements, Data URLs, or plain text)
        const text = cbData.getData ? cbData.getData('text/plain') : '';
        if (text && text.trim().length > 0) {
            e.preventDefault();
            const handled = await this.handlePastedTextPayload(text);
            if (handled) return;
        }

        // 4. Fallback to internal Flux clipboard
        if (this.pasteFromInternalClipboard()) {
            e.preventDefault();
        }
    },

    writeTextToClipboardFallback(text) {
        const prevActive = document.activeElement;
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.cssText = 'position: fixed; left: -9999px; top: 0; opacity: 0; pointer-events: none;';
        document.body.appendChild(textarea);
        try {
            textarea.select();
            document.execCommand('copy');
        } catch (_) {
            // Ignore execCommand failures in restricted environments
        } finally {
            textarea.remove();
            if (prevActive && typeof prevActive.focus === 'function') {
                try {
                    prevActive.focus({ preventScroll: true });
                } catch (_) {
                    try { prevActive.focus(); } catch (__) {}
                }
            }
        }
    },

    handleWindowCopy(e) {
        const target = e.target;
        const isTyping = !!(target && (
            target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable ||
            (target.closest && target.closest('[contenteditable="true"]'))
        ));
        if (isTyping || !this.state.boardActive || !this.whiteboard) return;

        const isPdfFocused = this.pdfViewer &&
            !this.pdfViewer.dom.overlay.classList.contains('hidden') &&
            (!this.pdfViewer.isSplit() || this.pdfViewer.state.lastInteracted === 'pdf');
        if (isPdfFocused) return;

        if (window.getSelection && window.getSelection().toString().length > 0) return;
        if (this.whiteboard.interaction.selectedElements.length === 0) return;

        this.copySelectedElements(e);
    },

    copySelectedElements(nativeEvent = null) {
        if (!this.whiteboard || this.whiteboard.interaction.selectedElements.length === 0) {
            this.showToast(t('app.toast.selectToCopy'));
            return;
        }

        const selected = this.whiteboard.interaction.selectedElements;
        const cleaned = selected.map(el => this.whiteboard.cleanElementForHistory(el));

        const payload = {
            type: 'flux_elements',
            version: 1,
            sourceBoardId: this.state.activeBoardId,
            timestamp: Date.now(),
            elements: JSON.parse(JSON.stringify(cleaned))
        };

        const jsonStr = JSON.stringify(payload);
        this.clipboardCache = payload;

        // Primary cross-workspace storage (robust on all mobile devices and desktop)
        try {
            localStorage.setItem('flux_clipboard_data', jsonStr);
        } catch (e) {
            console.warn("Could not save to localStorage:", e);
        }

        this.showToast(selected.length === 1 ? t('app.toast.copiedOne') : t('app.toast.copiedMany', { count: selected.length }));

        // Non-blocking secondary write to system clipboard
        if (nativeEvent && nativeEvent.clipboardData && typeof nativeEvent.clipboardData.setData === 'function') {
            nativeEvent.clipboardData.setData('text/plain', jsonStr);
            nativeEvent.preventDefault();
        } else if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(jsonStr).catch(() => {});
        } else {
            this.writeTextToClipboardFallback(jsonStr);
        }
    },

    async pasteElements() {
        if (!this.whiteboard || !this.state.boardActive) return;

        let clipboardReadHandled = false;

        // 1. Try rich system clipboard (supports PDF, images, Flux JSON, and plain text)
        if (navigator.clipboard && navigator.clipboard.read) {
            try {
                const clipboardItems = await navigator.clipboard.read();

                // Priority A: PDF
                for (const item of clipboardItems) {
                    const pdfType = item.types.find(type => type === 'application/pdf' || type === 'web application/pdf');
                    if (pdfType) {
                        const blob = await item.getType(pdfType);
                        await this.addPastedPdfBlob(blob);
                        return;
                    }
                }

                // Priority B: Image
                for (const item of clipboardItems) {
                    const imageType = item.types.find(type => type.startsWith('image/'));
                    if (imageType) {
                        const blob = await item.getType(imageType);
                        this.readBlobAndAddImage(blob);
                        this.showToast(t('app.toast.imagePasted'));
                        return;
                    }
                }

                // Priority C: Text (Flux elements JSON or plain text)
                for (const item of clipboardItems) {
                    if (item.types.includes('text/plain')) {
                        const textBlob = await item.getType('text/plain');
                        const text = await textBlob.text();
                        if (await this.handlePastedTextPayload(text)) {
                            return;
                        }
                    }
                }
                clipboardReadHandled = true;
            } catch (_) {
                // Clipboard read() unavailable or permission denied; try readText() or internal fallback
            }
        }

        // 2. Fallback to navigator.clipboard.readText()
        if (!clipboardReadHandled && navigator.clipboard && navigator.clipboard.readText) {
            try {
                const text = await navigator.clipboard.readText();
                if (await this.handlePastedTextPayload(text)) {
                    return;
                }
            } catch (_) {
                // Clipboard read permissions denied -> fall back to internal storage
            }
        }

        // 3. Fallback to internal Flux clipboard (localStorage / memory)
        if (this.pasteFromInternalClipboard()) {
            return;
        }

        this.showToast(t('app.toast.clipboardEmpty'));
    }
};