/**
 * @file shortcuts.js
 * @description Handles global keyboard shortcuts for the Flux application.
 * This module listens to 'keydown' events and maps specific key combinations
 * to FluxApp controller methods.
 * 
 * SHORTCUT MAP:
 * - Cmd/Ctrl + Enter: Save & Close Editor (Markdown/Formula)
 * - Cmd/Ctrl + S: Save Project
 * - Cmd/Ctrl + L: Toggle Library
 * - Cmd/Ctrl + K: Lock / Unlock Selected
 * - Cmd/Ctrl + D: Duplicate Selected
 * - Arrow Keys: PDF Navigation (if open)
 * - Escape: Close PDF Viewer
 * - Backspace/Delete: Delete Selected Elements
 * - 1, 2, 3: Tool selection (Select, Pan, Pen)
 * - L, S, T, E, I: Quick tool selection (Line, Shape, Text, Equation, Image)
 */

document.addEventListener('keydown', (e) => {
    // Ensure the app is initialized and attached to the window
    const app = window.flux;
    if (!app || !app.state.isReady) return;

    // --- CONTEXT CHECK ---
    // Detect if the user is interacting with a text input field to avoid
    // triggering shortcuts while typing (e.g. pressing 'L' in a text box).
    const rawTarget = e.target;
    const target = (rawTarget && rawTarget.nodeType === 3) ? rawTarget.parentElement : rawTarget;
    const isTyping = !!(target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable ||
        (target.closest && target.closest('[contenteditable="true"]'))
    ));

    // Detect platform-agnostic modifier key (Command on Mac, Control on Win/Linux)
    const isCmdOrCtrl = e.metaKey || e.ctrlKey;

    // --- 1. EDITOR SHORTCUTS (Cmd/Ctrl + Enter, B, I, U, K, Z, Shift+Z, Y, Escape) ---
    const isEditorOpen = app.isEditorOpen ? app.isEditorOpen() : (app.dom.editorOverlay && !app.dom.editorOverlay.classList.contains('hidden'));
    const isInRichEditor = isEditorOpen && app.dom.richEditor && (document.activeElement === app.dom.richEditor || app.dom.richEditor.contains(document.activeElement));
    const isEditorOverlayFocused = isEditorOpen && app.dom.editorOverlay && (
        document.activeElement === app.dom.editorOverlay ||
        app.dom.editorOverlay.contains(document.activeElement)
    );
    const isEditorFullscreen = isEditorOpen && !(app.isEditorSplit && app.isEditorSplit());
    const isInPopoverField = !!(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'));
    const isModalAboveEditor = (app.isSettingsOpen && app.isSettingsOpen()) ||
        (app.isEditorOptionsOpen && app.isEditorOptionsOpen()) ||
        (app.isLinkConfirmOpen && app.isLinkConfirmOpen());
    const shouldRouteShortcutsToEditor = isEditorOpen && !isInPopoverField && !isModalAboveEditor && (
        isInRichEditor || isEditorFullscreen || isEditorOverlayFocused
    );

    if (e.key === 'Escape' && isEditorOpen && app.editorUI) {
        if (app.editorUI.isZoomPopoverOpen && app.editorUI.isZoomPopoverOpen()) {
            e.preventDefault();
            app.editorUI.closeZoomPopover();
            return;
        }
        if (app.editorUI.isMathPopoverOpen && app.editorUI.isMathPopoverOpen()) {
            e.preventDefault();
            app.closeMathPopover();
            return;
        }
        if (app.editorUI.isLinkPopoverOpen && app.editorUI.isLinkPopoverOpen()) {
            e.preventDefault();
            app.closeLinkPopover();
            return;
        }
        if (app.editorUI.isHeadingsOpen && app.editorUI.isHeadingsOpen()) {
            e.preventDefault();
            app.closeEditorHeadingsPopover();
            return;
        }
    }

    if (isCmdOrCtrl && shouldRouteShortcutsToEditor) {
        const k = e.key.toLowerCase();
        if (!e.shiftKey && k === 'b') {
            e.preventDefault();
            app.handleMarkdownButton('bold');
            return;
        }
        if (!e.shiftKey && k === 'i') {
            e.preventDefault();
            app.handleMarkdownButton('italic');
            return;
        }
        if (!e.shiftKey && k === 'u') {
            e.preventDefault();
            app.handleMarkdownButton('underline');
            return;
        }
        if (!e.shiftKey && k === 'k') {
            e.preventDefault();
            app.handleMarkdownButton('link');
            return;
        }
        if (!e.shiftKey && k === 'z') {
            e.preventDefault();
            app.undoInEditor();
            return;
        }
        if ((e.shiftKey && k === 'z') || (!e.shiftKey && k === 'y')) {
            e.preventDefault();
            app.redoInEditor();
            return;
        }
    }

    if (isCmdOrCtrl && e.key === 'Enter') {
        // Case A: PDF Comment Modal is open (highest modal layer)
        if (app.pdfViewer && app.pdfViewer.isCommentModalOpen && app.pdfViewer.isCommentModalOpen()) {
            e.preventDefault();
            app.pdfViewer.saveCommentModal();
            return;
        }
        if (app.pdfViewer && app.pdfViewer.isTextModalOpen && app.pdfViewer.isTextModalOpen()) {
            e.preventDefault();
            app.pdfViewer.saveTextModal();
            return;
        }
        // Case B: Formula or Link popover is open -> let popover handler apply it
        if (isEditorOpen && app.editorUI && (
            (app.editorUI.isMathPopoverOpen && app.editorUI.isMathPopoverOpen()) ||
            (app.editorUI.isLinkPopoverOpen && app.editorUI.isLinkPopoverOpen())
        )) {
            return;
        }
        // Case C: Text Editor is open
        if (isEditorOpen) {
            e.preventDefault();
            app.saveAndCloseEditor();
            return;
        }
    }

    // --- 2. GLOBAL SYSTEM SHORTCUTS ---

    const isPdfOpen = !!(app.pdfViewer && (app.pdfViewer.isOpen ? app.pdfViewer.isOpen() : !app.pdfViewer.dom.overlay.classList.contains('hidden')));
    const isPdfFocused = isPdfOpen && (!app.pdfViewer.isSplit() || app.pdfViewer.state.lastInteracted === 'pdf');

    // Undo (Cmd/Ctrl + Z)
    if (isCmdOrCtrl && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
        if (isPdfOpen && !isTyping && (!app.pdfViewer.isSplit() || app.pdfViewer.state.lastInteracted === 'pdf')) {
            e.preventDefault();
            app.pdfViewer.undo();
            return;
        } else if (app.state.boardActive && !isTyping && app.whiteboard) {
            e.preventDefault();
            app.whiteboard.undo();
            return;
        }
    }

    // Redo (Cmd/Ctrl + Shift + Z or Cmd/Ctrl + Y)
    if (((isCmdOrCtrl && e.shiftKey && (e.key === 'z' || e.key === 'Z')) || 
         (isCmdOrCtrl && (e.key === 'y' || e.key === 'Y')))) {
        if (isPdfOpen && !isTyping && (!app.pdfViewer.isSplit() || app.pdfViewer.state.lastInteracted === 'pdf')) {
            e.preventDefault();
            app.pdfViewer.redo();
            return;
        } else if (app.state.boardActive && !isTyping && app.whiteboard) {
            e.preventDefault();
            app.whiteboard.redo();
            return;
        }
    }
    
    // Copy (Cmd/Ctrl + C)
    if (isCmdOrCtrl && !e.shiftKey && !e.altKey && (e.key === 'c' || e.key === 'C')) {
        if (app.state.boardActive && !isTyping && !isPdfFocused) {
            e.preventDefault();
            app.copySelectedElements();
            return;
        }
    }

    // Paste (Cmd/Ctrl + V)
    if (isCmdOrCtrl && !e.shiftKey && (e.key === 'v' || e.key === 'V')) {
        const isPdfFullOpen = isPdfOpen && !app.pdfViewer.isSplit();
        const isEditorFullOpen = isEditorOpen && !(app.isEditorSplit && app.isEditorSplit());
        if (app.state.boardActive && !isTyping && !isPdfFullOpen && !isEditorFullOpen) {
            app._handledNativePaste = false;
            setTimeout(() => {
                if (!app._handledNativePaste) {
                    app.pasteElements();
                }
            }, 30);
            return;
        }
    }

    // Export Workspace as .flux (Cmd/Ctrl + S)
    if (isCmdOrCtrl && (e.key === 's' || e.key === 'S')) {
        e.preventDefault(); // Prevent browser "Save Page" dialog
        if (app.state.boardActive) {
            if (typeof app.exportWorkspaceAsFlux === 'function') {
                app.exportWorkspaceAsFlux();
            } else {
                app.downloadProjectZip();
            }
        }
        return;
    }

    // Lock / Unlock Selected Elements (Cmd/Ctrl + K)
    if (isCmdOrCtrl && (e.key === 'k' || e.key === 'K')) {
        if (isInRichEditor) return;
        e.preventDefault(); // Prevent browser search bar focus
        if (app.state.boardActive && !isTyping) {
            if (app.whiteboard && app.whiteboard.interaction.selectedElements.length > 0) {
                app.toggleLockSelected();
            }
        }
        return;
    }

    // Toggle Library (Cmd/Ctrl + L)
    if (isCmdOrCtrl && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault(); // Prevent browser location bar focus
        if (app.state.boardActive && !isTyping) {
            if (app.toggleLibrary) app.toggleLibrary();
        }
        return;
    }

    // Duplicate Selected Element (Cmd/Ctrl + D)
    if (isCmdOrCtrl && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault(); // Prevent browser bookmark dialog
        if (app.state.boardActive && !isTyping) {
            app.whiteboard.duplicateSelected();
        }
        return;
    }

    // Minimize/Restore PDF Viewer (Cmd/Ctrl + M)
    if (isCmdOrCtrl && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        
        if (app.pdfViewer && (app.pdfViewer.pdfDoc || app.pdfViewer.elementId)) {
            const isFullOpen = app.pdfViewer.isOpen ? app.pdfViewer.isOpen() : !app.pdfViewer.dom.overlay.classList.contains('hidden');
            const isMinimized = app.pdfViewer.isMinimized ? app.pdfViewer.isMinimized() : !app.pdfViewer.dom.pill.classList.contains('hidden');
            
            if (isFullOpen) {
                app.pdfViewer.minimize();
            } else if (isMinimized) {
                app.pdfViewer.restore();
            }
        }
        return;
    }
    
    // --- 3. PDF VIEWER CONTEXT SHORTCUTS ---
    const isPdfModalOpen = !!(app.pdfViewer && (app.pdfViewer.isAnyModalOpen ? app.pdfViewer.isAnyModalOpen() : false));

    // Find in PDF (Cmd/Ctrl + F)
    if (isCmdOrCtrl && !e.shiftKey && (e.key === 'f' || e.key === 'F')) {
        if (isPdfFocused && !isPdfModalOpen) {
            e.preventDefault();
            app.pdfViewer.openSearch();
            return;
        }
    }

    if (isPdfFocused && !isPdfModalOpen && !isTyping) {
        if (e.key === 'ArrowRight') {
            e.preventDefault();
            app.pdfViewer.onNextPage();
            return;
        }
        if (e.key === 'ArrowLeft') {
            e.preventDefault();
            app.pdfViewer.onPrevPage();
            return;
        }
        if (e.key === 'Backspace' || e.key === 'Delete') {
            if (app.pdfViewer.state.selectedAnnotId) {
                e.preventDefault();
                app.pdfViewer.deleteSelectedAnnotation();
            }
            return;
        }
    }

    // Escape key: Navigate back / close settings, deselect tool, close modals, or close viewer
    if (e.key === 'Escape') {
        if (app.isSettingsOpen && app.isSettingsOpen()) {
            e.preventDefault();
            if (app.goBackSettings && app.goBackSettings()) {
                return;
            }
            if (app.closeSettingsModal) {
                app.closeSettingsModal();
            } else if (app.dom.settingsModal) {
                app.dom.settingsModal.classList.add('hidden');
            }
            return;
        }
        if (app.isLinkConfirmOpen && app.isLinkConfirmOpen()) {
            e.preventDefault();
            app.closeLinkConfirmModal();
            return;
        }
        if (app.fsUI) {
            if (app.fsUI.isNameModalOpen && app.fsUI.isNameModalOpen()) {
                e.preventDefault();
                app.fsUI.closeNameModal();
                return;
            }
            if (app.fsUI.isPickerModalOpen && app.fsUI.isPickerModalOpen()) {
                e.preventDefault();
                app.fsUI.closePickerModal();
                return;
            }
            if (app.fsUI.isItemMenuOpen && app.fsUI.isItemMenuOpen()) {
                e.preventDefault();
                app.fsUI.closeItemMenu();
                return;
            }
            if (app.fsUI.isModalOpen && app.fsUI.isModalOpen()) {
                e.preventDefault();
                app.fsUI.closeModal();
                return;
            }
        }
        if (window.fluxTimers && window.fluxTimers.isCreateModalOpen && window.fluxTimers.isCreateModalOpen()) {
            e.preventDefault();
            window.fluxTimers.closeCreateModal();
            return;
        }
        if (app.pdfViewer && app.pdfViewer.isCommentModalOpen && app.pdfViewer.isCommentModalOpen()) {
            e.preventDefault();
            app.pdfViewer.closeCommentModal();
            return;
        }
        if (app.pdfViewer && app.pdfViewer.isTextModalOpen && app.pdfViewer.isTextModalOpen()) {
            e.preventDefault();
            app.pdfViewer.closeTextModal();
            return;
        }
        if (app.isEditorOptionsOpen && app.isEditorOptionsOpen()) {
            e.preventDefault();
            app.closeEditorOptionsModal();
            return;
        }
        if (app.isEditorHeadingsOpen && app.isEditorHeadingsOpen()) {
            e.preventDefault();
            app.closeEditorHeadingsPopover();
            return;
        }
        if (app.pdfViewer && app.pdfViewer.isOptionsModalOpen && app.pdfViewer.isOptionsModalOpen()) {
            e.preventDefault();
            app.pdfViewer.closePdfOptionsModal();
            return;
        }
        if (app.pdfViewer && app.pdfViewer.isGotoModalOpen && app.pdfViewer.isGotoModalOpen()) {
            e.preventDefault();
            app.pdfViewer.ui.closeGotoModal();
            return;
        }
        if (app.isBoardOptionsOpen && app.isBoardOptionsOpen()) {
            e.preventDefault();
            app.closeBoardOptionsModal();
            return;
        }
        if (app.dom.colorModal && !app.dom.colorModal.classList.contains('hidden')) {
            e.preventDefault();
            app.closeColorModal();
            return;
        }
        if (app.dom.strokeModal && !app.dom.strokeModal.classList.contains('hidden')) {
            e.preventDefault();
            app.dom.strokeModal.classList.add('hidden');
            return;
        }
        if (app.dom.shapesModal && !app.dom.shapesModal.classList.contains('hidden')) {
            e.preventDefault();
            app.dom.shapesModal.classList.add('hidden');
            return;
        }
        if (app.dom.imageModal && !app.dom.imageModal.classList.contains('hidden')) {
            e.preventDefault();
            app.dom.imageModal.classList.add('hidden');
            return;
        }
        if (app.dom.penTypeModal && !app.dom.penTypeModal.classList.contains('hidden')) {
            e.preventDefault();
            app.dom.penTypeModal.classList.add('hidden');
            return;
        }
        if (app.dom.penPositionModal && !app.dom.penPositionModal.classList.contains('hidden')) {
            e.preventDefault();
            app.dom.penPositionModal.classList.add('hidden');
            return;
        }
        if (isPdfFocused) {
            if (app.pdfViewer.isZoomPopoverOpen && app.pdfViewer.isZoomPopoverOpen()) {
                e.preventDefault();
                app.pdfViewer.closeZoomPopover();
                return;
            }
            if (app.pdfViewer.isSearchOpen && app.pdfViewer.isSearchOpen()) {
                e.preventDefault();
                app.pdfViewer.closeSearch();
                return;
            }
            if (app.pdfViewer.isEdgeWidthControlOpen && app.pdfViewer.isEdgeWidthControlOpen()) {
                e.preventDefault();
                app.pdfViewer.closeEdgeWidthControl();
                return;
            }
            if (app.pdfViewer.state.activeTool) {
                e.preventDefault();
                app.pdfViewer.selectTool(null);
                return;
            }
            e.preventDefault();
            app.pdfViewer.close();
            return;
        } else if (app.state.boardActive && !isTyping) {
            if (app.whiteboard && app.whiteboard.interaction.isMultiSelectMode) {
                e.preventDefault();
                app.whiteboard.exitMultiSelectMode();
                return;
            }
            if (app.hasSelection && app.hasSelection()) {
                e.preventDefault();
                app.clearSelection();
                return;
            }
            const defaultTool = app.state.longPressSelectEnabled ? 'pan' : 'select';
            if (app.state.activeTool !== defaultTool) {
                e.preventDefault();
                app.selectTool('select');
                return;
            }
        }
    }

    // --- 4. SINGLE KEY TOOL SHORTCUTS ---
    // If the user is typing in a text field, we stop here to allow normal input.
    if (isTyping) return;

    // Delete Selected (Backspace or Delete)
    if (e.key === 'Backspace' || e.key === 'Delete') {
        if (isEditorFullscreen) return;
        if (app.state.boardActive) {
            app.whiteboard.deleteSelected();
        }
        return;
    }

    // Tool Shortcuts (only active if no modifiers are pressed)
    // Prevents conflict with browser shortcuts like Ctrl+T (New Tab).
    if (!app.state.boardActive || isCmdOrCtrl || e.altKey || e.shiftKey) return;
    if (isEditorFullscreen) return;
    if (isPdfFocused) return;
    if ((app.isSettingsOpen && app.isSettingsOpen()) ||
        (app.fsUI && app.fsUI.isModalOpen && app.fsUI.isModalOpen()) ||
        (app.isAnyToolbarModalOpen && app.isAnyToolbarModalOpen())) {
        return;
    }

    switch (e.key.toLowerCase()) {
        case '1':
            app.selectTool('select');
            break;
        case '2':
            app.selectTool('pan');
            break;
        case '3':
            app.selectTool('pen');
            break;
        case 'c': {
            const sel = app.whiteboard ? app.whiteboard.interaction.selectedElements : [];
            if (sel.length > 0 && sel.some(el => el.type !== 'image')) {
                e.preventDefault();
                app.openColorModalForSelection();
            }
            break;
        }
        case 'l':
            // L = Line Tool
            app.createLineAction();
            break;
        case 's': {
            const sel = app.whiteboard ? app.whiteboard.interaction.selectedElements : [];
            if (sel.length > 0) {
                const isSelText = sel.every(el => el.type === 'text');
                const isSelLineHl = sel.every(el => el.type === 'highlight' && el.highlightMode === 'line');
                const hasStroke = sel.some(el => el.type === 'line' || el.type === 'pen' || el.type === 'shape');
                if (isSelText || isSelLineHl || hasStroke) {
                    e.preventDefault();
                    app.openStrokeModalForSelection();
                }
            } else {
                // S = Shape Tool (Opens selection modal)
                e.preventDefault();
                app.dom.shapesModal.classList.remove('hidden');
            }
            break;
        }
        case 't':
            // T = Text Tool
            app.createTextAction();
            break;
        case 'i':
            // I = Image Tool (Opens image source modal)
            app.createImageAction();
            break;
    }
});