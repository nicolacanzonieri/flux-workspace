/**
 * @class FluxUILoader
 * @description Pluggable UI Preset & Layout Loader.
 * Allows external UI skins/presets to bundle CSS stylesheets, icon overrides,
 * template overrides, and optional lifecycle hooks, and switch cleanly at runtime
 * without modifying application logic.
 */
class FluxUILoader {
    constructor() {
        this.presets = new Map();
        this.activePresetId = 'default';
        this._defaultIcons = null;
        this._defaultTemplates = null;
        this._hooked = false;

        this.captureDefaults();
        this.registerBuiltInPresets();
        this.attachToThemeManager();
    }

    captureDefaults() {
        if (window.FluxIcons && window.FluxIcons._registry && !this._defaultIcons) {
            this._defaultIcons = { ...window.FluxIcons._registry };
        }
        if (window.fluxUI && window.fluxUI._templates && !this._defaultTemplates) {
            this._defaultTemplates = { ...window.fluxUI._templates };
        }
    }

    registerPreset(presetDef) {
        if (!presetDef || !presetDef.id) return;
        const normalized = {
            id: presetDef.id,
            label: presetDef.label || presetDef.id,
            description: presetDef.description || '',
            labelKey: presetDef.labelKey || null,
            descriptionKey: presetDef.descriptionKey || null,
            cssHref: presetDef.cssHref || null,
            className: presetDef.className || null,
            icons: presetDef.icons || null,
            templates: presetDef.templates || null,
            onApply: typeof presetDef.onApply === 'function' ? presetDef.onApply : null,
            onCleanup: typeof presetDef.onCleanup === 'function' ? presetDef.onCleanup : null
        };
        this.presets.set(normalized.id, normalized);

        if (window.fluxTheme && normalized.id !== 'default') {
            window.fluxTheme.registerStyle({
                id: normalized.id,
                label: normalized.label,
                description: normalized.description,
                cssHref: normalized.cssHref,
                className: normalized.className,
                preview: presetDef.preview || null
            });
        }

        if (window.flux && window.flux.renderUIStyleSelector) {
            window.flux.renderUIStyleSelector();
        }
    }

    getPreset(id) {
        return this.presets.get(id) || this.presets.get('default') || null;
    }

    getRegisteredPresets() {
        return Array.from(this.presets.values());
    }

    applyPresetOverrides(presetId, { refreshViews = true } = {}) {
        const targetId = this.presets.has(presetId) ? presetId : 'default';
        const prevPreset = this.getPreset(this.activePresetId);
        const nextPreset = this.getPreset(targetId);

        if (prevPreset && prevPreset.id !== targetId && prevPreset.onCleanup) {
            try {
                prevPreset.onCleanup({ app: window.flux, theme: window.fluxTheme, ui: window.fluxUI });
            } catch (err) {
                console.warn('UI preset cleanup warning:', err);
            }
        }

        // Restore base icons & templates before applying new preset overrides
        if (window.FluxIcons && this._defaultIcons) {
            window.FluxIcons._registry = { ...this._defaultIcons };
        }
        if (window.fluxUI && this._defaultTemplates) {
            window.fluxUI._templates = { ...this._defaultTemplates };
        }

        if (nextPreset) {
            if (nextPreset.icons && window.FluxIcons) {
                window.FluxIcons.registerSet(nextPreset.icons);
            }
            if (nextPreset.templates && window.fluxUI) {
                window.fluxUI.registerTemplates(nextPreset.templates);
            }
            if (nextPreset.onApply) {
                try {
                    nextPreset.onApply({ app: window.flux, theme: window.fluxTheme, ui: window.fluxUI });
                } catch (err) {
                    console.warn('UI preset apply warning:', err);
                }
            }
        }

        this.activePresetId = targetId;

        if (refreshViews) {
            this.refreshActiveViews();
        }
    }

    refreshActiveViews() {
        if (window.flux) {
            if (window.flux.state && window.flux.state.boardActive) {
                window.flux.renderLibrary();
                if (window.flux.state.libraryMode === 'scenes') window.flux.renderScenesLibrary();
                else if (window.flux.state.libraryMode === 'pdfs') window.flux.renderPDFLibrary();
                window.flux.updateEditBar();
                window.flux.updateEditorSplitIcon();
            }
            if (window.flux.pdfViewer && window.flux.pdfViewer.isOpen && window.flux.pdfViewer.isOpen()) {
                window.flux.pdfViewer.updateSplitIcon();
                window.flux.pdfViewer.renderAnnotations();
            }
        }
        if (window.fluxTimers && window.fluxTimers.render) {
            window.fluxTimers.render();
        }
    }

    attachToThemeManager() {
        if (this._hooked || !window.fluxTheme) return;
        this._hooked = true;

        window.fluxTheme.onChange(({ styleId, reason, isInitial }) => {
            if (reason === 'style' && styleId) {
                this.applyPresetOverrides(styleId, { refreshViews: !isInitial });
            }
        });
    }

    registerBuiltInPresets() {
        this.registerPreset({
            id: 'default',
            label: 'Flux Glass',
            description: 'Default translucent glassmorphic interface',
            labelKey: 'preset.default.label',
            descriptionKey: 'preset.default.desc',
            preview: {
                dark: { bg: '#0f0f11', surface: '#1a1a1d', accent: '#00d2ff', text: '#ffffff', border: 'rgba(255,255,255,0.14)', grid: 'rgba(255,255,255,0.22)', radius: '12px', pillRadius: '99px' },
                light: { bg: '#f0f2f5', surface: '#ffffff', accent: '#007aff', text: '#1a1a1d', border: 'rgba(0,0,0,0.12)', grid: 'rgba(0,0,0,0.18)', radius: '12px', pillRadius: '99px' }
            }
        });

        this.registerPreset({
            id: 'sharp',
            label: 'Minimal Crisp',
            description: 'Clean flat surfaces with sharp corners and crisp hairlines',
            labelKey: 'preset.sharp.label',
            descriptionKey: 'preset.sharp.desc',
            cssHref: 'css/themes/minimal-crisp.css',
            preview: {
                dark: { bg: '#0b0d10', surface: '#13161b', accent: '#38bdf8', text: '#f4f6f8', border: 'rgba(255,255,255,0.16)', grid: 'rgba(255,255,255,0.18)', radius: '4px', pillRadius: '4px' },
                light: { bg: '#f6f7f9', surface: '#ffffff', accent: '#2563eb', text: '#111827', border: 'rgba(15,23,42,0.16)', grid: 'rgba(15,23,42,0.16)', radius: '4px', pillRadius: '4px' }
            }
        });

        this.registerPreset({
            id: 'compact',
            label: 'Compact Pro',
            description: 'High-density compact toolbars and controls',
            labelKey: 'preset.compact.label',
            descriptionKey: 'preset.compact.desc',
            cssHref: 'css/themes/compact-pro.css',
            preview: {
                dark: { bg: '#0d1012', surface: '#151a1e', accent: '#2ed573', text: '#edf2f4', border: 'rgba(255,255,255,0.12)', grid: 'rgba(255,255,255,0.20)', radius: '8px', pillRadius: '10px' },
                light: { bg: '#eef2f3', surface: '#ffffff', accent: '#16a34a', text: '#141a1f', border: 'rgba(15,23,42,0.12)', grid: 'rgba(15,23,42,0.16)', radius: '8px', pillRadius: '10px' }
            }
        });

        this.registerPreset({
            id: 'orange',
            label: 'Flux Orange',
            description: 'White or dark workspace with warm orange accents',
            labelKey: 'preset.orange.label',
            descriptionKey: 'preset.orange.desc',
            cssHref: 'css/themes/flux-orange.css',
            preview: {
                dark: { bg: '#111010', surface: '#1b1918', accent: '#ff7a18', text: '#ffffff', border: 'rgba(255,255,255,0.14)', grid: 'rgba(255,255,255,0.22)', radius: '12px', pillRadius: '99px' },
                light: { bg: '#f7f6f4', surface: '#ffffff', accent: '#ea580c', text: '#1a1817', border: 'rgba(26,24,23,0.12)', grid: 'rgba(26,24,23,0.18)', radius: '12px', pillRadius: '99px' }
            }
        });
    }
}

window.fluxUILoader = new FluxUILoader();
window.fluxPresets = window.fluxUILoader;