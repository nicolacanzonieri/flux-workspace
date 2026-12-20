/**
 * @class FluxFileSystemUI
 * @description View controller for the internal File System Explorer on the Home screen.
 * Renders breadcrumbs, search, sort, folder/workspace cards, context action menu,
 * custom name modal, and cycle-safe folder picker modal.
 */
class FluxFileSystemUI {
    constructor(app, fs) {
        this.app = app;
        this.fs = fs;
        this.dom = {};
        this._bound = false;
        this._menuNodeId = null;
        this._nameModalState = null;
        this._pickerState = null;
    }

    init() {
        this.cacheDOM();
        if (!this._bound) {
            this.bindEvents();
            this._bound = true;
        }
    }

    cacheDOM() {
        this.dom = {
            modal: document.getElementById('fs-modal'),
            btnCloseModal: document.getElementById('btn-close-fs-modal'),
            toolbar: document.getElementById('fs-toolbar'),
            btnNewWorkspace: document.getElementById('btn-fs-new-workspace'),
            btnNewFolder: document.getElementById('btn-fs-new-folder'),
            searchInput: document.getElementById('fs-search-input'),
            btnSearchClear: document.getElementById('btn-fs-search-clear'),
            btnSort: document.getElementById('btn-fs-sort'),
            btnUp: document.getElementById('btn-fs-up'),
            breadcrumbs: document.getElementById('fs-breadcrumbs'),
            scrollArea: document.getElementById('fs-scroll-area'),
            itemsGrid: document.getElementById('fs-items-grid'),

            // Context Menu Popover
            itemMenu: document.getElementById('fs-item-menu'),

            // Name Modal (Create / Rename)
            nameModal: document.getElementById('fs-name-modal'),
            nameModalTitle: document.getElementById('fs-name-modal-title'),
            btnCloseNameModal: document.getElementById('btn-close-fs-name-modal'),
            nameInput: document.getElementById('fs-name-input'),
            btnCancelName: document.getElementById('btn-cancel-fs-name'),
            btnConfirmName: document.getElementById('btn-confirm-fs-name'),

            // Folder Picker Modal (Move to / Copy to)
            pickerModal: document.getElementById('fs-folder-picker-modal'),
            pickerTitle: document.getElementById('fs-picker-title'),
            btnClosePicker: document.getElementById('btn-close-fs-picker'),
            pickerSubtitle: document.getElementById('fs-picker-subtitle'),
            pickerList: document.getElementById('fs-picker-list'),
            btnCancelPicker: document.getElementById('btn-cancel-fs-picker'),
            btnConfirmPicker: document.getElementById('btn-confirm-fs-picker')
        };
    }

    bindEvents() {
        if (this.dom.btnCloseModal) {
            this.dom.btnCloseModal.addEventListener('click', () => this.closeModal());
        }

        if (this.dom.modal) {
            let fsBackdropDown = false;
            this.dom.modal.addEventListener('pointerdown', (e) => {
                fsBackdropDown = (e.target === this.dom.modal);
            });
            this.dom.modal.addEventListener('click', (e) => {
                if (fsBackdropDown && e.target === this.dom.modal) {
                    this.closeModal();
                }
                fsBackdropDown = false;
            });
        }

        if (this.dom.btnNewWorkspace) {
            this.dom.btnNewWorkspace.addEventListener('click', () => {
                this.promptCreateWorkspace(this.fs.currentFolderId);
            });
        }

        if (this.dom.btnNewFolder) {
            this.dom.btnNewFolder.addEventListener('click', () => this.promptCreateFolder());
        }

        if (this.dom.searchInput) {
            this.dom.searchInput.addEventListener('input', (e) => {
                this.fs.setSearchQuery(e.target.value);
                if (this.dom.btnSearchClear) {
                    this.dom.btnSearchClear.classList.toggle('hidden', !e.target.value);
                }
                this.renderItems();
            });
        }

        if (this.dom.btnSearchClear) {
            this.dom.btnSearchClear.addEventListener('click', () => {
                if (this.dom.searchInput) this.dom.searchInput.value = '';
                this.fs.setSearchQuery('');
                this.dom.btnSearchClear.classList.add('hidden');
                this.renderItems();
                if (this.dom.searchInput) this.dom.searchInput.focus();
            });
        }

        if (this.dom.btnSort) {
            this.dom.btnSort.addEventListener('click', async () => {
                const nextSort = this.fs.sortBy === 'updatedDesc' ? 'nameAsc' : 'updatedDesc';
                await this.fs.setSortBy(nextSort);
                this.syncSortButton();
                this.renderItems();
            });
        }

        if (this.dom.btnUp) {
            this.dom.btnUp.addEventListener('click', async () => {
                if (!this.fs.currentFolderId) return;
                const current = this.fs.getFolderNode(this.fs.currentFolderId);
                await this.navigateToFolder(current ? (current.parentId ?? null) : null);
            });
        }

        if (this.dom.scrollArea) {
            this.dom.scrollArea.addEventListener('scroll', () => this.closeItemMenu(), { passive: true });
        }

        window.addEventListener('click', (e) => {
            if (this.isItemMenuOpen() && !e.target.closest('#fs-item-menu, [data-fs-action="menu"]')) {
                this.closeItemMenu();
            }
        });
        window.addEventListener('resize', () => this.closeItemMenu());

        // Name Modal events
        if (this.dom.btnCloseNameModal) {
            this.dom.btnCloseNameModal.addEventListener('click', () => this.closeNameModal());
        }
        if (this.dom.btnCancelName) {
            this.dom.btnCancelName.addEventListener('click', () => this.closeNameModal());
        }
        if (this.dom.btnConfirmName) {
            this.dom.btnConfirmName.addEventListener('click', () => this.submitNameModal());
        }
        if (this.dom.nameInput) {
            this.dom.nameInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    this.submitNameModal();
                }
            });
        }
        if (this.dom.nameModal) {
            this.dom.nameModal.addEventListener('click', (e) => {
                if (e.target === this.dom.nameModal) this.closeNameModal();
            });
        }

        // Folder Picker Modal events
        if (this.dom.btnClosePicker) {
            this.dom.btnClosePicker.addEventListener('click', () => this.closePickerModal());
        }
        if (this.dom.btnCancelPicker) {
            this.dom.btnCancelPicker.addEventListener('click', () => this.closePickerModal());
        }
        if (this.dom.btnConfirmPicker) {
            this.dom.btnConfirmPicker.addEventListener('click', () => this.submitPickerModal());
        }
        if (this.dom.pickerModal) {
            this.dom.pickerModal.addEventListener('click', (e) => {
                if (e.target === this.dom.pickerModal) this.closePickerModal();
            });
        }
    }

    isModalOpen() {
        return !!(this.dom.modal && !this.dom.modal.classList.contains('hidden'));
    }

    openModal() {
        if (!this.dom.modal) return;
        this.render();
        this.dom.modal.classList.remove('hidden');
    }

    closeModal() {
        this.closeItemMenu();
        if (this.dom.modal) {
            this.dom.modal.classList.add('hidden');
        }
    }

    isItemMenuOpen() {
        return !!(this.dom.itemMenu && !this.dom.itemMenu.classList.contains('hidden'));
    }

    isNameModalOpen() {
        return !!(this.dom.nameModal && !this.dom.nameModal.classList.contains('hidden'));
    }

    isPickerModalOpen() {
        return !!(this.dom.pickerModal && !this.dom.pickerModal.classList.contains('hidden'));
    }

    isAnyModalOpen() {
        return this.isModalOpen() || this.isItemMenuOpen() || this.isNameModalOpen() || this.isPickerModalOpen();
    }

    async navigateToFolder(folderId) {
        this.closeItemMenu();
        await this.fs.setCurrentFolder(folderId);
        this.render();
    }

    syncSortButton() {
        if (!this.dom.btnSort) return;
        const isAlpha = this.fs.sortBy === 'nameAsc';
        this.dom.btnSort.textContent = isAlpha ? 'Sort: A–Z' : 'Sort: Recent';
        this.dom.btnSort.title = isAlpha ? 'Sorted alphabetically (click for Recent)' : 'Sorted by most recent (click for A–Z)';
    }

    _formatDate(ts) {
        if (!ts) return '';
        const diffMs = Date.now() - ts;
        const min = Math.floor(diffMs / 60000);
        if (min < 1) return 'Just now';
        if (min < 60) return `${min}m ago`;
        const hrs = Math.floor(min / 60);
        if (hrs < 24) return `${hrs}h ago`;
        const days = Math.floor(hrs / 24);
        if (days < 7) return `${days}d ago`;
        const d = new Date(ts);
        const now = new Date();
        return d.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric'
        });
    }

    render() {
        if (!this.dom.itemsGrid) return;
        this.closeItemMenu();
        this.syncSortButton();
        this.renderBreadcrumbs();
        this.renderItems();
    }

    renderBreadcrumbs() {
        if (!this.dom.breadcrumbs) return;
        this.dom.breadcrumbs.innerHTML = '';
        const crumbs = this.fs.getBreadcrumbs(this.fs.currentFolderId);

        if (this.dom.btnUp) {
            this.dom.btnUp.disabled = !this.fs.currentFolderId;
        }

        crumbs.forEach((crumb, idx) => {
            const isLast = idx === crumbs.length - 1;
            const btn = window.fluxUI.createTemplate('fsBreadcrumbItem', { crumb, isLast });
            btn.addEventListener('click', () => {
                if (!isLast) this.navigateToFolder(crumb.id);
            });
            this.dom.breadcrumbs.appendChild(btn);

            if (!isLast) {
                const sep = document.createElement('span');
                sep.className = 'fs-breadcrumb-sep';
                sep.innerHTML = window.fluxUI.icon('chevronRight');
                this.dom.breadcrumbs.appendChild(sep);
            }
        });
    }

    renderItems() {
        if (!this.dom.itemsGrid) return;
        this.dom.itemsGrid.innerHTML = '';

        const items = this.fs.getVisibleChildren(this.fs.currentFolderId, this.fs.searchQuery, this.fs.sortBy);
        const isSearching = !!(this.fs.searchQuery && this.fs.searchQuery.trim().length > 0);

        if (items.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'fs-empty-state';
            empty.innerHTML = `
                <div class="fs-empty-icon">${window.fluxUI.icon(isSearching ? 'search' : 'folder')}</div>
                <div class="fs-empty-title">${isSearching ? 'No matching items' : 'This folder is empty'}</div>
                <div class="fs-empty-desc">${
                    isSearching
                        ? 'Try a different search query or clear the search filter.'
                        : 'Create a new workspace, organize with folders, or import a .flux archive.'
                }</div>
            `;
            this.dom.itemsGrid.appendChild(empty);
            return;
        }

        items.forEach((node) => {
            const pathHint = isSearching ? this.fs.getNodePathString(node.id) : '';
            let card;

            if (node.type === 'folder') {
                const stats = this.fs.getFolderStats(node.id);
                const parts = [];
                if (stats.folderCount > 0) parts.push(`${stats.folderCount} ${stats.folderCount === 1 ? 'folder' : 'folders'}`);
                parts.push(`${stats.workspaceCount} ${stats.workspaceCount === 1 ? 'workspace' : 'workspaces'}`);
                const subtitle = parts.join(' · ');

                card = window.fluxUI.createTemplate('fsFolderItem', {
                    node,
                    stats,
                    subtitle,
                    pathHint
                });
            } else {
                const count = typeof node.boardCount === 'number'
                    ? node.boardCount
                    : (Array.isArray(node.boardIds) ? node.boardIds.length : 1);
                const boardLabel = `${count} ${count === 1 ? 'board' : 'boards'}`;
                const dateLabel = this._formatDate(node.updatedAt || node.createdAt);
                const subtitle = dateLabel ? `${boardLabel} · ${dateLabel}` : boardLabel;
                const isLastActive = node.id === this.fs.lastActiveWorkspaceId;

                card = window.fluxUI.createTemplate('fsWorkspaceItem', {
                    node,
                    subtitle,
                    pathHint,
                    isLastActive
                });
            }

            const openBtn = card.querySelector('[data-fs-action="open"]');
            if (openBtn) {
                openBtn.addEventListener('click', () => {
                    if (node.type === 'folder') {
                        this.navigateToFolder(node.id);
                    } else if (typeof this.app.openWorkspace === 'function') {
                        this.app.openWorkspace(node.id, true);
                    }
                });
            }

            const exportBtn = card.querySelector('[data-fs-action="export"]');
            if (exportBtn) {
                exportBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (typeof this.app.exportWorkspaceAsFlux === 'function') {
                        this.app.exportWorkspaceAsFlux(node.id);
                    }
                });
            }

            const menuBtn = card.querySelector('[data-fs-action="menu"]');
            if (menuBtn) {
                menuBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.toggleItemMenu(node.id, menuBtn);
                });
            }

            this.dom.itemsGrid.appendChild(card);
        });
    }

    // --- CONTEXT MENU POPOVER ---

    toggleItemMenu(nodeId, anchorEl) {
        if (this.isItemMenuOpen() && this._menuNodeId === nodeId) {
            this.closeItemMenu();
            return;
        }
        this.openItemMenu(nodeId, anchorEl);
    }

    openItemMenu(nodeId, anchorEl) {
        const node = this.fs.getNode(nodeId);
        const menu = this.dom.itemMenu;
        if (!node || !menu) return;

        this._menuNodeId = nodeId;
        menu.innerHTML = '';

        const addOption = (label, iconName, handler, isDanger = false) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `fs-menu-item${isDanger ? ' danger' : ''}`;
            btn.innerHTML = `${window.fluxUI.icon(iconName)}<span>${window.fluxUI.escapeHtml(label)}</span>`;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closeItemMenu();
                handler();
            });
            menu.appendChild(btn);
        };

        const addDivider = () => {
            const div = document.createElement('div');
            div.className = 'fs-menu-divider';
            menu.appendChild(div);
        };

        if (node.type === 'folder') {
            addOption('Open', 'folder', () => this.navigateToFolder(node.id));
            addOption('Rename', 'rename', () => this.promptRenameNode(node.id));
            addOption('Move to...', 'move', () => this.openMovePicker(node.id));
            addOption('Copy to...', 'duplicate', () => this.openCopyPicker(node.id));
            addDivider();
            addOption('Delete', 'trash', () => this.confirmDeleteNode(node.id), true);
        } else {
            addOption('Open', 'workspace', () => this.app.openWorkspace(node.id, true));
            addOption('Export .flux', 'exportFlux', () => this.app.exportWorkspaceAsFlux(node.id));
            addDivider();
            addOption('Rename', 'rename', () => this.promptRenameNode(node.id));
            addOption('Duplicate', 'duplicate', async () => {
                const duplicated = await this.fs.duplicateWorkspace(node.id, node.parentId ?? null);
                if (duplicated) {
                    this.render();
                    await this.app.checkSavedProject();
                    this.app.showToast(`Duplicated "${duplicated.name}"`);
                }
            });
            addOption('Copy to...', 'duplicate', () => this.openCopyPicker(node.id));
            addOption('Move to...', 'move', () => this.openMovePicker(node.id));
            addDivider();
            addOption('Delete', 'trash', () => this.confirmDeleteNode(node.id), true);
        }

        menu.style.visibility = 'hidden';
        menu.classList.remove('hidden');

        if (anchorEl) {
            const rect = anchorEl.getBoundingClientRect();
            const mw = menu.offsetWidth || 196;
            const mh = menu.offsetHeight || 220;
            const margin = 8;

            let left = rect.right - mw;
            if (left < margin) left = margin;
            if (left + mw > window.innerWidth - margin) {
                left = window.innerWidth - mw - margin;
            }

            let top = rect.bottom + 6;
            if (top + mh > window.innerHeight - margin) {
                top = Math.max(margin, rect.top - mh - 6);
            }

            menu.style.left = `${Math.round(left)}px`;
            menu.style.top = `${Math.round(top)}px`;
        }
        menu.style.visibility = '';
    }

    closeItemMenu() {
        this._menuNodeId = null;
        if (this.dom.itemMenu) {
            this.dom.itemMenu.classList.add('hidden');
        }
    }

    // --- NAME MODAL (Create Folder / Create Workspace / Rename) ---

    promptCreateFolder() {
        this.openNameModal({
            title: 'New Folder',
            placeholder: 'Folder name...',
            initialValue: this.fs.getUniqueName('New Folder', this.fs.currentFolderId, 'folder'),
            confirmLabel: 'Create',
            onConfirm: async (value) => {
                await this.fs.createFolder(value, this.fs.currentFolderId);
                this.render();
            }
        });
    }

    promptCreateWorkspace(targetFolderId = undefined) {
        const folderId = targetFolderId !== undefined ? targetFolderId : this.fs.currentFolderId;
        this.openNameModal({
            title: 'New Workspace',
            placeholder: 'Workspace name...',
            initialValue: this.fs.getUniqueName('Untitled Project', folderId, 'workspace'),
            confirmLabel: 'Create',
            onConfirm: async (value) => {
                await this.app.startNewBoard(value, folderId);
            }
        });
    }

    promptRenameNode(nodeId) {
        const node = this.fs.getNode(nodeId);
        if (!node) return;
        this.openNameModal({
            title: node.type === 'folder' ? 'Rename Folder' : 'Rename Workspace',
            placeholder: 'Enter name...',
            initialValue: node.name || '',
            confirmLabel: 'Save',
            onConfirm: async (value) => {
                await this.fs.renameNode(node.id, value);
                this.render();
                await this.app.checkSavedProject();
            }
        });
    }

    openNameModal({ title, placeholder, initialValue, confirmLabel, onConfirm }) {
        if (!this.dom.nameModal || !this.dom.nameInput) return;
        this.closeItemMenu();
        this._nameModalState = { onConfirm };

        if (this.dom.nameModalTitle) this.dom.nameModalTitle.textContent = title || 'Name';
        if (this.dom.btnConfirmName) this.dom.btnConfirmName.textContent = confirmLabel || 'Save';
        this.dom.nameInput.placeholder = placeholder || '';
        this.dom.nameInput.value = initialValue || '';

        this.dom.nameModal.classList.remove('hidden');
        setTimeout(() => {
            if (this.dom.nameInput) {
                this.dom.nameInput.focus();
                this.dom.nameInput.select();
            }
        }, 40);
    }

    closeNameModal() {
        this._nameModalState = null;
        if (this.dom.nameModal) {
            this.dom.nameModal.classList.add('hidden');
        }
    }

    async submitNameModal() {
        if (!this._nameModalState || !this.dom.nameInput) return;
        const val = this.dom.nameInput.value.trim();
        if (!val) {
            this.dom.nameInput.focus();
            return;
        }
        const handler = this._nameModalState.onConfirm;
        this.closeNameModal();
        if (typeof handler === 'function') {
            await handler(val);
        }
    }

    // --- FOLDER PICKER MODAL (Move to / Copy to) ---

    openMovePicker(nodeId) {
        const node = this.fs.getNode(nodeId);
        if (!node) return;
        this._openFolderPicker({
            mode: 'move',
            node,
            title: `Move "${node.name}"`,
            subtitle: 'Select destination folder:',
            confirmLabel: 'Move Here'
        });
    }

    openCopyPicker(nodeId) {
        const node = this.fs.getNode(nodeId);
        if (!node) return;
        this._openFolderPicker({
            mode: 'copy',
            node,
            title: `Copy "${node.name}"`,
            subtitle: 'Select destination folder:',
            confirmLabel: 'Copy Here'
        });
    }

    _openFolderPicker({ mode, node, title, subtitle, confirmLabel }) {
        if (!this.dom.pickerModal || !this.dom.pickerList) return;
        this.closeItemMenu();

        const excludeFolderId = node.type === 'folder' ? node.id : null;
        const initialSelection = (node.parentId ?? null);

        this._pickerState = {
            mode,
            nodeId: node.id,
            nodeType: node.type,
            excludeFolderId,
            selectedFolderId: (excludeFolderId && this.fs.isDescendantOrSelf(initialSelection, excludeFolderId))
                ? null
                : initialSelection
        };

        if (this.dom.pickerTitle) this.dom.pickerTitle.textContent = title;
        if (this.dom.pickerSubtitle) this.dom.pickerSubtitle.textContent = subtitle;
        if (this.dom.btnConfirmPicker) this.dom.btnConfirmPicker.textContent = confirmLabel;

        this.renderPickerList();
        this.dom.pickerModal.classList.remove('hidden');
    }

    renderPickerList() {
        if (!this.dom.pickerList || !this._pickerState) return;
        this.dom.pickerList.innerHTML = '';

        const { excludeFolderId, selectedFolderId } = this._pickerState;

        // Root ("Home") entry
        const rootItem = window.fluxUI.createTemplate('fsPickerFolderItem', {
            id: null,
            name: 'Home (Root)',
            depth: 0,
            isSelected: selectedFolderId === null,
            isDisabled: false
        });
        rootItem.addEventListener('click', () => {
            this._pickerState.selectedFolderId = null;
            this.renderPickerList();
        });
        this.dom.pickerList.appendChild(rootItem);

        // Nested folders
        const tree = this.fs.getFolderTreeList(excludeFolderId);
        tree.forEach(({ folder, depth, disabled }) => {
            const item = window.fluxUI.createTemplate('fsPickerFolderItem', {
                id: folder.id,
                name: folder.name,
                depth: depth + 1,
                isSelected: selectedFolderId === folder.id,
                isDisabled: disabled
            });
            if (!disabled) {
                item.addEventListener('click', () => {
                    this._pickerState.selectedFolderId = folder.id;
                    this.renderPickerList();
                });
            }
            this.dom.pickerList.appendChild(item);
        });
    }

    closePickerModal() {
        this._pickerState = null;
        if (this.dom.pickerModal) {
            this.dom.pickerModal.classList.add('hidden');
        }
    }

    async submitPickerModal() {
        if (!this._pickerState) return;
        const { mode, nodeId, nodeType, selectedFolderId } = this._pickerState;
        this.closePickerModal();

        if (mode === 'move') {
            const moved = await this.fs.moveNode(nodeId, selectedFolderId);
            if (moved) {
                this.render();
                await this.app.checkSavedProject();
                this.app.showToast(`Moved "${moved.name}"`);
            }
        } else if (mode === 'copy') {
            let copied = null;
            if (nodeType === 'workspace') {
                copied = await this.fs.copyWorkspaceTo(nodeId, selectedFolderId);
            } else if (nodeType === 'folder') {
                copied = await this.fs.copyFolder(nodeId, selectedFolderId);
            }
            if (copied) {
                this.render();
                await this.app.checkSavedProject();
                this.app.showToast(`Copied "${copied.name}"`);
            }
        }
    }

    // --- DELETE CONFIRMATION ---

    async confirmDeleteNode(nodeId) {
        const node = this.fs.getNode(nodeId);
        if (!node) return;

        let msg;
        if (node.type === 'folder') {
            const stats = this.fs.getFolderStats(node.id);
            msg = stats.total > 0
                ? `Delete folder "${node.name}" and all contents inside it? This cannot be undone.`
                : `Delete empty folder "${node.name}"?`;
        } else {
            msg = `Delete workspace "${node.name}"? This cannot be undone.`;
        }

        if (!confirm(msg)) return;

        await this.fs.deleteNode(node.id);
        this.render();
        await this.app.checkSavedProject();
        this.app.showToast(`Deleted "${node.name}"`);
    }
}

window.FluxFileSystemUI = FluxFileSystemUI;