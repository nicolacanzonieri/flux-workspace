/**
 * @class FluxOnboarding
 * @description Interactive 10-step initial setup wizard for Flux Workspace.
 * Delegates all configuration changes directly to FluxApp / FluxTheme / FluxI18n setters
 * as the single source of truth, and provides live dynamic previews for every step.
 */
class FluxOnboarding {
    constructor(app) {
        this.app = app;
        this.STORAGE_KEY = 'flux-onboarding-completed';
        this.isOpen = false;
        this.currentStep = 0;
        this._lastAnimatedStep = -1;
        this._onComplete = null;
        this._closeTimer = null;
        this._i18nUnsub = null;
        this._themeUnsub = null;
        this._keyHandler = null;
        this._marginSubpanelOpen = false;
        this._themeRenderTick = 0;

        this.steps = [
            'language',
            'deviceType',
            'topMargin',
            'appearance',
            'topBarLayout',
            'gemini',
            'grid',
            'selectionMethod',
            'drawing',
            'toolBarPos',
            'editor',
            'pdfToolbar'
        ];

        if (!this.steps.includes('welcome')) {
            this.steps.unshift('welcome');
        }
        if (!this.steps.includes('complete')) {
            this.steps.push('complete');
        }

        this.dom = this.cacheDOM();
        this.bindStaticEvents();
    }

    cacheDOM() {
        return {
            overlay: document.getElementById('onboarding-overlay'),
            topRefBar: document.getElementById('onboarding-top-ref-bar'),
            badge: document.getElementById('onboarding-badge'),
            stepCounter: document.getElementById('onboarding-step-counter'),
            progressFill: document.getElementById('onboarding-progress-fill'),
            body: document.getElementById('onboarding-body'),
            title: document.getElementById('onboarding-title'),
            subtitle: document.getElementById('onboarding-subtitle'),
            controls: document.getElementById('onboarding-controls'),
            preview: document.getElementById('onboarding-preview'),
            btnBack: document.getElementById('btn-onboarding-back'),
            dots: document.getElementById('onboarding-dots'),
            btnNext: document.getElementById('btn-onboarding-next'),
            nextLabel: document.getElementById('onboarding-next-label'),
            nextIcon: document.getElementById('onboarding-next-icon')
        };
    }

    bindStaticEvents() {
        if (this.dom.btnBack) {
            this.dom.btnBack.addEventListener('click', () => this.prevStep());
        }
        if (this.dom.btnNext) {
            this.dom.btnNext.addEventListener('click', () => this.nextStep());
        }
    }

    shouldAutoLaunch() {
        try {
            return localStorage.getItem(this.STORAGE_KEY) !== 'true';
        } catch (_) {
            return true;
        }
    }

    tr(key, vars = null) {
        if (typeof window.t === 'function') {
            return window.t(key, vars);
        }
        return key;
    }

    escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    open(startStepOrCb = 0, maybeCallback = null) {
        this.dom = this.cacheDOM();
        if (!this.dom.overlay) return;

        let startStep = 0;
        let onComplete = null;
        if (typeof startStepOrCb === 'function') {
            onComplete = startStepOrCb;
        } else {
            startStep = Number.isFinite(startStepOrCb) ? startStepOrCb : 0;
            if (typeof maybeCallback === 'function') onComplete = maybeCallback;
        }

        if (this._closeTimer) {
            clearTimeout(this._closeTimer);
            this._closeTimer = null;
        }

        this._onComplete = onComplete;
        this.currentStep = Math.max(0, Math.min(this.steps.length - 1, startStep));
        this._lastAnimatedStep = -1;
        this.isOpen = true;

        const marginEnabled = localStorage.getItem('flux-top-margin-enabled') === 'true';
        const marginVal = parseInt(localStorage.getItem('flux-top-margin-value') || '0', 10) || 0;
        this._marginSubpanelOpen = marginEnabled && marginVal > 0;

        document.body.classList.add('onboarding-active');
        this.dom.overlay.classList.remove('ob-closing');
        this.dom.overlay.classList.remove('hidden');

        if (!this._i18nUnsub && window.fluxI18n && typeof window.fluxI18n.onChange === 'function') {
            this._i18nUnsub = window.fluxI18n.onChange(() => {
                if (this.isOpen) {
                    this.render();
                }
            });
        }

        if (!this._themeUnsub && window.fluxTheme && typeof window.fluxTheme.onChange === 'function') {
            this._themeUnsub = window.fluxTheme.onChange(() => {
                if (this.isOpen && this.steps[this.currentStep] === 'appearance') {
                    this._themeRenderTick++;
                    this.renderStepControlsAndPreview();
                }
            });
        }

        if (!this._keyHandler) {
            this._keyHandler = (e) => {
                if (!this.isOpen) return;
                if (e.key === 'ArrowRight' || (e.key === 'Enter' && document.activeElement === this.dom.btnNext)) {
                    if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) return;
                    e.preventDefault();
                    this.nextStep();
                } else if (e.key === 'ArrowLeft') {
                    if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) return;
                    e.preventDefault();
                    this.prevStep();
                }
            };
            window.addEventListener('keydown', this._keyHandler);
        }

        this.render();
    }

    close(markCompleted = true) {
        if (!this.isOpen) return;
        this.isOpen = false;

        if (markCompleted) {
            try {
                localStorage.setItem(this.STORAGE_KEY, 'true');
            } catch (_) {}
        }

        if (this.dom.topRefBar) {
            this.dom.topRefBar.classList.add('hidden');
        }

        if (this._i18nUnsub) {
            this._i18nUnsub();
            this._i18nUnsub = null;
        }
        if (this._themeUnsub) {
            this._themeUnsub();
            this._themeUnsub = null;
        }
        if (this._keyHandler) {
            window.removeEventListener('keydown', this._keyHandler);
            this._keyHandler = null;
        }

        const finishClose = () => {
            this._closeTimer = null;
            if (this.dom.overlay) {
                this.dom.overlay.classList.add('hidden');
                this.dom.overlay.classList.remove('ob-closing');
            }
            document.body.classList.remove('onboarding-active');
            if (typeof this._onComplete === 'function') {
                const cb = this._onComplete;
                this._onComplete = null;
                cb();
            }
        };

        if (this.dom.overlay) {
            this.dom.overlay.classList.add('ob-closing');
            this._closeTimer = setTimeout(finishClose, 280);
        } else {
            finishClose();
        }
    }

    prevStep() {
        if (this.currentStep <= 0) return;
        this.currentStep--;
        this.render();
    }

    nextStep() {
        if (this.steps[this.currentStep] === 'deviceType' && this.app.setDeviceType) {
            this.app.setDeviceType(this.app.state.deviceType || (this.app.detectDeviceType ? this.app.detectDeviceType() : 'computer'), true);
        }
        if (this.currentStep >= this.steps.length - 1) {
            this.close(true);
            return;
        }
        this.currentStep++;
        this.render();
    }

    triggerEntranceAnimations() {
        const heroSlot = this.dom.title && this.dom.title.parentElement
            ? this.dom.title.parentElement.querySelector('.ob-hero-badge-slot')
            : null;
        const animTargets = [
            heroSlot,
            this.dom.title,
            this.dom.subtitle,
            this.dom.controls,
            this.dom.preview ? this.dom.preview.parentElement : null
        ];
        animTargets.forEach(el => {
            if (!el) return;
            el.classList.remove('ob-anim-text');
            void el.offsetWidth;
            el.classList.add('ob-anim-text');
        });
    }

    render() {
        if (!this.dom.overlay) return;
        const stepKey = this.steps[this.currentStep];
        const total = this.steps.length;
        const configTotal = Math.max(1, total - 2);
        const isWelcome = stepKey === 'welcome';
        const isComplete = stepKey === 'complete';
        const isHero = isWelcome || isComplete;
        const stepChanged = this._lastAnimatedStep !== this.currentStep;

        if (this.dom.body) {
            this.dom.body.classList.toggle('ob-hero-mode', isHero);
        }

        if (this.dom.title && this.dom.title.parentElement) {
            const leftCol = this.dom.title.parentElement;
            const existingSlot = leftCol.querySelector('.ob-hero-badge-slot');
            if (isComplete) {
                if (!existingSlot) {
                    const slot = document.createElement('div');
                    slot.className = 'ob-hero-badge-slot';
                    leftCol.insertBefore(slot, this.dom.title);
                }
            } else if (existingSlot) {
                existingSlot.remove();
            }
        }

        if (this.dom.badge) {
            this.dom.badge.textContent = this.tr('onboarding.badge');
        }
        if (this.dom.stepCounter) {
            if (isWelcome) {
                this.dom.stepCounter.textContent = this.tr('onboarding.welcome.counter');
            } else if (isComplete) {
                this.dom.stepCounter.textContent = this.tr('onboarding.complete.counter');
            } else {
                this.dom.stepCounter.textContent = this.tr('onboarding.stepOf', {
                    current: this.currentStep,
                    total: configTotal
                });
            }
        }
        if (this.dom.progressFill) {
            if (isWelcome) {
                this.dom.progressFill.style.width = '4%';
            } else if (isComplete) {
                this.dom.progressFill.style.width = '100%';
            } else {
                this.dom.progressFill.style.width = `${(this.currentStep / configTotal) * 100}%`;
            }
        }

        if (this.dom.btnBack) {
            this.dom.btnBack.disabled = this.currentStep === 0;
            const backSpan = this.dom.btnBack.querySelector('span');
            if (backSpan) backSpan.textContent = this.tr('onboarding.back');
        }

        const isLast = isComplete || this.currentStep === total - 1;
        if (this.dom.nextLabel) {
            if (isWelcome) {
                this.dom.nextLabel.textContent = this.tr('onboarding.welcome.cta');
            } else if (isLast) {
                this.dom.nextLabel.textContent = this.tr('onboarding.finish');
            } else {
                this.dom.nextLabel.textContent = this.tr('onboarding.next');
            }
        }
        if (this.dom.nextIcon) {
            this.dom.nextIcon.style.display = isLast ? 'none' : '';
        }

        if (this.dom.dots) {
            this.dom.dots.innerHTML = '';
            for (let i = 0; i < total; i++) {
                const dot = document.createElement('span');
                dot.className = `ob-dot${i === this.currentStep ? ' active' : (i < this.currentStep ? ' done' : '')}`;
                this.dom.dots.appendChild(dot);
            }
        }

        if (this.dom.topRefBar) {
            const showRefBar = stepKey === 'topMargin';
            this.dom.topRefBar.classList.toggle('hidden', !showRefBar);
            const refText = this.dom.topRefBar.querySelector('.ob-top-ref-text');
            if (refText) refText.textContent = this.tr('onboarding.margin.realBarLabel');
        }

        const copyKeys = this.getStepCopyKeys(stepKey);
        if (this.dom.title) this.dom.title.textContent = this.tr(copyKeys.title);
        if (this.dom.subtitle) this.dom.subtitle.textContent = this.tr(copyKeys.subtitle);

        const previewLabel = this.dom.overlay.querySelector('.ob-preview-caption');
        if (previewLabel) previewLabel.textContent = this.tr('onboarding.previewLabel');

        this.renderStepControlsAndPreview();

        if (stepChanged) {
            this._lastAnimatedStep = this.currentStep;
            if (this.dom.body) this.dom.body.scrollTop = 0;
            this.triggerEntranceAnimations();
        }
    }

    getStepCopyKeys(stepKey) {
        const map = {
            welcome: { title: 'onboarding.welcome.title', subtitle: 'onboarding.welcome.subtitle' },
            complete: { title: 'onboarding.complete.title', subtitle: 'onboarding.complete.subtitle' },
            language: { title: 'onboarding.lang.title', subtitle: 'onboarding.lang.subtitle' },
            deviceType: { title: 'onboarding.device.title', subtitle: 'onboarding.device.subtitle' },
            topMargin: { title: 'onboarding.margin.title', subtitle: 'onboarding.margin.subtitle' },
            appearance: { title: 'onboarding.appearance.title', subtitle: 'onboarding.appearance.subtitle' },
            topBarLayout: { title: 'onboarding.layout.title', subtitle: 'onboarding.layout.subtitle' },
            gemini: { title: 'onboarding.gemini.title', subtitle: 'onboarding.gemini.subtitle' },
            grid: { title: 'onboarding.grid.title', subtitle: 'onboarding.grid.subtitle' },
            selectionMethod: { title: 'onboarding.selection.title', subtitle: 'onboarding.selection.subtitle' },
            drawing: { title: 'onboarding.drawing.title', subtitle: 'onboarding.drawing.subtitle' },
            toolBarPos: { title: 'onboarding.toolBarPos.title', subtitle: 'onboarding.toolBarPos.subtitle' },
            editor: { title: 'onboarding.editor.title', subtitle: 'onboarding.editor.subtitle' },
            pdfToolbar: { title: 'onboarding.pdf.title', subtitle: 'onboarding.pdf.subtitle' }
        };
        return map[stepKey] || { title: '', subtitle: '' };
    }

    createOptionCard({ title, desc, active, onClick }) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ob-option-card${active ? ' active' : ''}`;
        btn.innerHTML = `
            <span class="ob-option-main">
                <span class="ob-option-title">${this.escapeHtml(title)}</span>
                ${desc ? `<span class="ob-option-desc">${this.escapeHtml(desc)}</span>` : ''}
            </span>
            <span class="ob-option-check" aria-hidden="true">
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </span>
        `;
        btn.addEventListener('click', onClick);
        return btn;
    }

    renderStepControlsAndPreview() {
        const stepKey = this.steps[this.currentStep];
        if (!this.dom.controls || !this.dom.preview) return;
        this.dom.controls.innerHTML = '';
        this.dom.preview.innerHTML = '';

        switch (stepKey) {
            case 'welcome': this.renderWelcomeStep(); break;
            case 'complete': this.renderCompleteStep(); break;
            case 'language': this.renderLanguageStep(); break;
            case 'deviceType': this.renderDeviceTypeStep(); break;
            case 'topMargin': this.renderTopMarginStep(); break;
            case 'appearance': this.renderAppearanceStep(); break;
            case 'topBarLayout': this.renderTopBarLayoutStep(); break;
            case 'gemini': this.renderGeminiStep(); break;
            case 'grid': this.renderGridStep(); break;
            case 'selectionMethod': this.renderSelectionMethodStep(); break;
            case 'drawing': this.renderDrawingStep(); break;
            case 'toolBarPos': this.renderToolBarPosStep(); break;
            case 'editor': this.renderEditorStep(); break;
            case 'pdfToolbar': this.renderPdfToolbarStep(); break;
        }
    }

    // ---------------------------------------------------------
    // STEP 1: LANGUAGE
    // ---------------------------------------------------------
    renderLanguageStep() {
        const currentLang = window.fluxI18n ? window.fluxI18n.getMode() : (this.app.state.languageMode || 'auto');
        const list = document.createElement('div');
        list.className = 'ob-option-list';

        const choices = [
            { mode: 'auto', title: this.tr('onboarding.lang.auto'), desc: this.tr('onboarding.lang.autoDesc') },
            { mode: 'en', title: this.tr('onboarding.lang.en'), desc: this.tr('onboarding.lang.enDesc') },
            { mode: 'it', title: this.tr('onboarding.lang.it'), desc: this.tr('onboarding.lang.itDesc') }
        ];

        choices.forEach(c => {
            list.appendChild(this.createOptionCard({
                title: c.title,
                desc: c.desc,
                active: currentLang === c.mode,
                onClick: () => {
                    if (window.fluxI18n) {
                        window.fluxI18n.setLanguage(c.mode);
                    }
                    this.renderStepControlsAndPreview();
                }
            }));
        });

        this.dom.controls.appendChild(list);

        // Live Preview
        this.dom.preview.innerHTML = `
            <div class="ob-pv-lang-card">
                <span class="ob-pv-lang-greeting">${this.escapeHtml(this.tr('onboarding.lang.previewGreeting'))}</span>
                <span class="ob-pv-lang-note">${this.escapeHtml(this.tr('onboarding.lang.previewNote'))}</span>
                <span class="ob-pv-lang-btn">${this.escapeHtml(this.tr('onboarding.lang.previewBtn'))}</span>
            </div>
        `;
    }

    // ---------------------------------------------------------
    // STEP 2: DEVICE TYPE
    // ---------------------------------------------------------
    renderDeviceTypeStep() {
        const currentDevice = this.app.state.deviceType || (this.app.detectDeviceType ? this.app.detectDeviceType() : 'computer');
        const list = document.createElement('div');
        list.className = 'ob-option-list';

        const choices = [
            { type: 'smartphone', title: this.tr('onboarding.device.smartphone'), desc: this.tr('onboarding.device.smartphoneDesc') },
            { type: 'tablet', title: this.tr('onboarding.device.tablet'), desc: this.tr('onboarding.device.tabletDesc') },
            { type: 'computer', title: this.tr('onboarding.device.computer'), desc: this.tr('onboarding.device.computerDesc') }
        ];

        choices.forEach(opt => {
            list.appendChild(this.createOptionCard({
                title: opt.title,
                desc: opt.desc,
                active: currentDevice === opt.type,
                onClick: () => {
                    if (this.app.setDeviceType) {
                        this.app.setDeviceType(opt.type, true);
                    }
                    this.renderStepControlsAndPreview();
                }
            }));
        });

        this.dom.controls.appendChild(list);

        const iconMap = {
            smartphone: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/></svg>',
            tablet: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><line x1="12" x2="12.01" y1="18" y2="18"/></svg>',
            computer: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>'
        };

        const deviceLabel = this.tr(`onboarding.device.${currentDevice}`);
        const hintKey = (currentDevice === 'smartphone' || currentDevice === 'tablet')
            ? 'onboarding.device.hintTouch'
            : 'onboarding.device.hintComputer';

        this.dom.preview.innerHTML = `
            <div class="ob-pv-device-type">
                <div class="ob-pv-device-icon">${iconMap[currentDevice] || iconMap.computer}</div>
                <span class="ob-pv-device-name">${this.escapeHtml(deviceLabel)}</span>
                <span class="ob-pv-device-hint">${this.escapeHtml(this.tr(hintKey))}</span>
            </div>
        `;
    }

    // ---------------------------------------------------------
    // STEP 3: TOP MARGIN
    // ---------------------------------------------------------
    renderTopMarginStep() {
        const isEnabled = localStorage.getItem('flux-top-margin-enabled') === 'true' || document.body.classList.contains('top-margin-active');
        const rawVal = localStorage.getItem('flux-top-margin-value');
        const marginVal = rawVal !== null ? (parseInt(rawVal, 10) || 0) : 0;
        const marginMode = this.app.state.topMarginMode || 'portrait';
        const showSpaceControls = this._marginSubpanelOpen || (isEnabled && marginVal > 0);

        const q = document.createElement('p');
        q.className = 'ob-subtitle';
        q.style.fontSize = '0.86rem';
        q.textContent = this.tr('onboarding.margin.question');
        this.dom.controls.appendChild(q);

        const list = document.createElement('div');
        list.className = 'ob-option-list';

        list.appendChild(this.createOptionCard({
            title: this.tr('onboarding.margin.ok'),
            desc: this.tr('onboarding.margin.okDesc'),
            active: !showSpaceControls,
            onClick: () => {
                this._marginSubpanelOpen = false;
                this.app.setTopMarginEnabled(false);
                this.app.setTopMarginValue(0);
                this.renderStepControlsAndPreview();
            }
        }));

        list.appendChild(this.createOptionCard({
            title: this.tr('onboarding.margin.addSpace'),
            desc: this.tr('onboarding.margin.addSpaceDesc'),
            active: showSpaceControls,
            onClick: () => {
                this._marginSubpanelOpen = true;
                this.app.setTopMarginEnabled(true);
                this.app.setTopMarginMode('both');
                if (marginVal === 0) {
                    this.app.setTopMarginValue(25);
                }
                this.renderStepControlsAndPreview();
            }
        }));

        this.dom.controls.appendChild(list);

        if (showSpaceControls) {
            const sub = document.createElement('div');
            sub.className = 'ob-subpanel';

            const stepRow = document.createElement('div');
            stepRow.className = 'ob-stepper-row';
            stepRow.innerHTML = `<span class="ob-section-label">${this.escapeHtml(this.tr('onboarding.margin.heightLabel'))}</span>`;

            const ctrlGroup = document.createElement('div');
            ctrlGroup.className = 'ob-stepper-controls';

            const btnMinus = document.createElement('button');
            btnMinus.type = 'button';
            btnMinus.className = 'ob-step-pill-btn';
            btnMinus.textContent = this.tr('onboarding.margin.minus5');
            btnMinus.addEventListener('click', () => {
                const cur = parseInt(localStorage.getItem('flux-top-margin-value') || '0', 10) || 0;
                const next = Math.max(0, cur - 5);
                this.app.setTopMarginValue(next);
                this.app.setTopMarginEnabled(next > 0);
                if (next > 0) this.app.setTopMarginMode(this.app.state.topMarginMode || 'both');
                this.renderStepControlsAndPreview();
            });

            const valBadge = document.createElement('span');
            valBadge.className = 'ob-value-badge';
            valBadge.textContent = `${marginVal}px`;

            const btnPlus = document.createElement('button');
            btnPlus.type = 'button';
            btnPlus.className = 'ob-step-pill-btn';
            btnPlus.textContent = this.tr('onboarding.margin.plus5');
            btnPlus.addEventListener('click', () => {
                const cur = parseInt(localStorage.getItem('flux-top-margin-value') || '0', 10) || 0;
                const next = Math.min(250, cur + 5);
                this._marginSubpanelOpen = true;
                this.app.setTopMarginEnabled(true);
                if (!this.app.state.topMarginMode || cur === 0) {
                    this.app.setTopMarginMode('both');
                }
                this.app.setTopMarginValue(next);
                this.renderStepControlsAndPreview();
            });

            ctrlGroup.appendChild(btnMinus);
            ctrlGroup.appendChild(valBadge);
            ctrlGroup.appendChild(btnPlus);
            stepRow.appendChild(ctrlGroup);
            sub.appendChild(stepRow);

            const modeLabel = document.createElement('span');
            modeLabel.className = 'ob-section-label';
            modeLabel.textContent = this.tr('onboarding.margin.applyWhen');
            sub.appendChild(modeLabel);

            const modeRow = document.createElement('div');
            modeRow.className = 'ob-segmented-row';
            ['portrait', 'landscape', 'both'].forEach(m => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = `ob-seg-btn${marginMode === m ? ' active' : ''}`;
                b.textContent = this.tr(`onboarding.margin.${m}`);
                b.addEventListener('click', () => {
                    this.app.setTopMarginEnabled(true);
                    this.app.setTopMarginMode(m);
                    this.renderStepControlsAndPreview();
                });
                modeRow.appendChild(b);
            });
            sub.appendChild(modeRow);
            this.dom.controls.appendChild(sub);
        }

        // Live Preview: Mini Device with notch + sliding bar
        const effectivePx = (isEnabled ? marginVal : 0);
        const visualShift = Math.min(54, Math.round(effectivePx * 0.45));
        this.dom.preview.innerHTML = `
            <div class="ob-pv-device">
                <div class="ob-pv-notch"></div>
                <div class="ob-pv-device-bar" style="transform: translateY(${8 + visualShift}px);">
                    <span>${this.escapeHtml(this.tr('onboarding.margin.previewTopBar'))}</span>
                    <span class="ob-pv-device-dots"><span></span><span></span><span></span></span>
                </div>
            </div>
            <span class="ob-pv-status-caption">${this.escapeHtml(this.tr('onboarding.margin.previewStatusSafe', { px: effectivePx }))}</span>
        `;
    }

    // ---------------------------------------------------------
    // STEP 3: APPEARANCE (THEME & UI STYLE)
    // ---------------------------------------------------------
    renderAppearanceStep() {
        const currentMode = this.app.state.themeMode || 'dark';
        const activeStyleId = window.fluxTheme ? window.fluxTheme.activeStyleId : 'default';
        const isLight = window.fluxTheme ? !!window.fluxTheme.isLight : document.body.classList.contains('light-mode');

        const themeGroup = document.createElement('div');
        themeGroup.className = 'ob-section-group';
        themeGroup.innerHTML = `<span class="ob-section-label">${this.escapeHtml(this.tr('onboarding.appearance.themeLabel'))}</span>`;

        const themeRow = document.createElement('div');
        themeRow.className = 'ob-segmented-row';
        [
            { mode: 'dark', labelKey: 'settings.appearance.themeDark' },
            { mode: 'light', labelKey: 'settings.appearance.themeLight' },
            { mode: 'system', labelKey: 'settings.appearance.themeSystem' }
        ].forEach(item => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `ob-seg-btn${currentMode === item.mode ? ' active' : ''}`;
            btn.textContent = this.tr(item.labelKey);
            btn.addEventListener('click', () => {
                const tickBefore = this._themeRenderTick;
                this.app.setThemeMode(item.mode);
                if (this._themeRenderTick === tickBefore) {
                    this.renderStepControlsAndPreview();
                }
            });
            themeRow.appendChild(btn);
        });
        themeGroup.appendChild(themeRow);
        this.dom.controls.appendChild(themeGroup);

        const styles = window.fluxTheme ? window.fluxTheme.getRegisteredStyles() : [];
        if (styles.length > 0) {
            const styleGroup = document.createElement('div');
            styleGroup.className = 'ob-section-group';
            styleGroup.innerHTML = `<span class="ob-section-label">${this.escapeHtml(this.tr('onboarding.appearance.styleLabel'))}</span>`;

            const grid = document.createElement('div');
            grid.className = 'ob-style-grid';

            styles.forEach(st => {
                const preset = window.fluxUILoader ? window.fluxUILoader.getPreset(st.id) : null;
                const labelText = (preset && preset.labelKey) ? this.tr(preset.labelKey) : st.label;
                const polarityKey = isLight ? 'light' : 'dark';
                const pv = (st.preview && st.preview[polarityKey])
                    ? st.preview[polarityKey]
                    : { bg: '#0f0f11', accent: '#00d2ff' };

                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = `ob-style-chip${activeStyleId === st.id ? ' active' : ''}`;
                chip.innerHTML = `
                    <span class="ob-style-swatch" style="background:${this.escapeHtml(pv.bg)};">
                        <span class="ob-style-swatch-dot" style="background:${this.escapeHtml(pv.accent)};"></span>
                    </span>
                    <span class="ob-style-name">${this.escapeHtml(labelText)}</span>
                `;
                chip.addEventListener('click', () => {
                    grid.querySelectorAll('.ob-style-chip').forEach(el => {
                        el.classList.toggle('active', el === chip);
                    });
                    if (window.fluxTheme) {
                        window.fluxTheme.setStyle(st.id, true);
                    }
                });
                grid.appendChild(chip);
            });

            styleGroup.appendChild(grid);
            this.dom.controls.appendChild(styleGroup);
        }

        // Live Preview: Mini Flux Board
        this.dom.preview.innerHTML = `
            <div class="ob-pv-board">
                <div class="ob-pv-board-top">
                    <span class="ob-pv-mini-pill">${this.escapeHtml(this.tr('nav.library'))}</span>
                    <span class="ob-pv-mini-pill accent">${this.escapeHtml(this.tr('nav.settings'))}</span>
                </div>
                <div class="ob-pv-board-note">
                    <strong>${this.escapeHtml(this.tr('onboarding.appearance.previewTitle'))}</strong>
                    <span>${this.escapeHtml(this.tr('onboarding.appearance.previewSubtitle'))}</span>
                </div>
                <div class="ob-pv-board-dock">
                    <span></span>
                    <span class="active"></span>
                    <span></span>
                    <span></span>
                </div>
            </div>
        `;
    }

    // ---------------------------------------------------------
    // STEP 4: TOP BAR LAYOUT
    // ---------------------------------------------------------
    renderTopBarLayoutStep() {
        const currentLayout = this.app.state.topBarLayout || 'default';
        const list = document.createElement('div');
        list.className = 'ob-option-list';

        [
            { layout: 'default', title: this.tr('onboarding.layout.left'), desc: this.tr('onboarding.layout.leftDesc') },
            { layout: 'swapped', title: this.tr('onboarding.layout.right'), desc: this.tr('onboarding.layout.rightDesc') }
        ].forEach(opt => {
            list.appendChild(this.createOptionCard({
                title: opt.title,
                desc: opt.desc,
                active: currentLayout === opt.layout,
                onClick: () => {
                    this.app.setTopBarLayout(opt.layout);
                    this.renderStepControlsAndPreview();
                }
            }));
        });

        this.dom.controls.appendChild(list);

        const isSwapped = currentLayout === 'swapped';
        this.dom.preview.innerHTML = `
            <div class="ob-pv-layout-frame">
                <div class="ob-pv-layout-bar${isSwapped ? ' swapped' : ''}">
                    <span class="ob-pv-cluster library">${this.escapeHtml(this.tr('onboarding.layout.previewLibrary'))}</span>
                    <span class="ob-pv-cluster">${this.escapeHtml(this.tr('onboarding.layout.previewActions'))}</span>
                </div>
                <div class="ob-pv-board-note" style="width: 85%;">
                    <strong>${this.escapeHtml(this.tr('onboarding.appearance.previewTitle'))}</strong>
                    <span>${this.escapeHtml(isSwapped ? this.tr('onboarding.layout.right') : this.tr('onboarding.layout.left'))}</span>
                </div>
            </div>
        `;
    }

    // ---------------------------------------------------------
    // STEP 5: GEMINI BUTTON
    // ---------------------------------------------------------
    renderGeminiStep() {
        const enabled = !!this.app.state.geminiButtonEnabled;
        const list = document.createElement('div');
        list.className = 'ob-option-list';

        [
            { val: true, title: this.tr('onboarding.gemini.show'), desc: this.tr('onboarding.gemini.showDesc') },
            { val: false, title: this.tr('onboarding.gemini.hide'), desc: this.tr('onboarding.gemini.hideDesc') }
        ].forEach(opt => {
            list.appendChild(this.createOptionCard({
                title: opt.title,
                desc: opt.desc,
                active: enabled === opt.val,
                onClick: () => {
                    this.app.setGeminiButtonEnabled(opt.val);
                    this.renderStepControlsAndPreview();
                }
            }));
        });

        this.dom.controls.appendChild(list);

        this.dom.preview.innerHTML = `
            <div class="ob-pv-gemini-wrap">
                <div class="ob-pv-gemini-bar">
                    <span class="ob-pv-gemini-icon" title="Home">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
                    </span>
                    <span class="ob-pv-gemini-icon star${enabled ? '' : ' is-hidden'}" title="${this.escapeHtml(this.tr('onboarding.gemini.previewTooltip'))}">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 24C12 17.373 6.627 12 0 12C6.627 12 12 6.627 12 0C12 6.627 17.373 12 24 12C17.373 12 12 17.373 12 24Z"/></svg>
                    </span>
                    <span class="ob-pv-gemini-icon" title="Save">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/></svg>
                    </span>
                    <span class="ob-pv-gemini-icon" title="Settings">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/></svg>
                    </span>
                </div>
                <div class="ob-pv-gemini-companion${enabled ? '' : ' is-hidden'}">
                    <strong>${this.escapeHtml(this.tr('onboarding.gemini.previewWindowTitle'))}</strong>
                    <span>${this.escapeHtml(this.tr('onboarding.gemini.previewWindowBody'))}</span>
                </div>
            </div>
        `;
    }

    // ---------------------------------------------------------
    // STEP 6: GRID & MEASUREMENT UNIT
    // ---------------------------------------------------------
    renderGridStep() {
        const gridEnabled = this.app.whiteboard ? !!this.app.whiteboard.config.gridEnabled : (localStorage.getItem('flux-grid') !== 'false');
        const gridStyle = this.app.state.gridStyle || 'dots';
        const spacing = (this.app.state.gridSpacings && this.app.state.gridSpacings[gridStyle]) || (gridStyle === 'lines' ? 36 : 40);
        const opacity = (this.app.state.gridOpacities && this.app.state.gridOpacities[gridStyle] !== undefined)
            ? this.app.state.gridOpacities[gridStyle]
            : 10;
        const activeUnit = this.app.state.measurementUnit || 'px';

        // 1. Grid style selector (None / Dots / Squares / Lines)
        const styleGroup = document.createElement('div');
        styleGroup.className = 'ob-section-group';
        styleGroup.innerHTML = `<span class="ob-section-label">${this.escapeHtml(this.tr('onboarding.grid.styleLabel'))}</span>`;

        const styleRow = document.createElement('div');
        styleRow.className = 'ob-segmented-row';
        const activeGridChoice = gridEnabled ? gridStyle : 'none';
        [
            { key: 'none', label: this.tr('onboarding.grid.none') },
            { key: 'dots', label: this.tr('onboarding.grid.dots') },
            { key: 'squares', label: this.tr('onboarding.grid.squares') },
            { key: 'lines', label: this.tr('onboarding.grid.lines') }
        ].forEach(opt => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `ob-seg-btn${activeGridChoice === opt.key ? ' active' : ''}`;
            btn.textContent = opt.label;
            btn.addEventListener('click', () => {
                if (opt.key === 'none') {
                    this.app.setGridEnabled(false);
                } else {
                    this.app.setGridEnabled(true);
                    this.app.setGridStyle(opt.key);
                }
                this.renderStepControlsAndPreview();
            });
            styleRow.appendChild(btn);
        });
        styleGroup.appendChild(styleRow);
        this.dom.controls.appendChild(styleGroup);

        // 2. Spacing & Opacity Sliders (when grid is enabled)
        if (gridEnabled) {
            const sub = document.createElement('div');
            sub.className = 'ob-subpanel';

            const spacingRow = document.createElement('div');
            spacingRow.className = 'ob-slider-row';
            spacingRow.innerHTML = `
                <div class="ob-slider-head">
                    <span>${this.escapeHtml(this.tr('onboarding.grid.spacing'))}</span>
                    <strong id="ob-grid-spacing-val">${spacing}px</strong>
                </div>
                <input type="range" id="ob-grid-spacing-slider" min="15" max="150" step="1" value="${spacing}">
            `;
            const spacingInput = spacingRow.querySelector('#ob-grid-spacing-slider');
            spacingInput.addEventListener('input', (e) => {
                const v = parseInt(e.target.value, 10) || 40;
                this.app.setGridSpacing(v);
                const valEl = spacingRow.querySelector('#ob-grid-spacing-val');
                if (valEl) valEl.textContent = `${v}px`;
                this.updateGridPreview();
            });
            sub.appendChild(spacingRow);

            const opacityRow = document.createElement('div');
            opacityRow.className = 'ob-slider-row';
            opacityRow.innerHTML = `
                <div class="ob-slider-head">
                    <span>${this.escapeHtml(this.tr('onboarding.grid.opacity'))}</span>
                    <strong id="ob-grid-opacity-val">${opacity}%</strong>
                </div>
                <input type="range" id="ob-grid-opacity-slider" min="5" max="100" step="1" value="${opacity}">
            `;
            const opacityInput = opacityRow.querySelector('#ob-grid-opacity-slider');
            opacityInput.addEventListener('input', (e) => {
                const v = parseInt(e.target.value, 10) || 10;
                this.app.setGridOpacity(v);
                const valEl = opacityRow.querySelector('#ob-grid-opacity-val');
                if (valEl) valEl.textContent = `${v}%`;
                this.updateGridPreview();
            });
            sub.appendChild(opacityRow);

            this.dom.controls.appendChild(sub);
        }

        // 3. Measurement Unit Selector
        const unitGroup = document.createElement('div');
        unitGroup.className = 'ob-section-group';
        unitGroup.innerHTML = `<span class="ob-section-label">${this.escapeHtml(this.tr('onboarding.grid.unit'))}</span>`;

        const unitGrid = document.createElement('div');
        unitGrid.className = 'ob-unit-grid';
        ['px', 'mm', 'cm', 'm', 'in', 'ft', 'yd', 'pt'].forEach(u => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `ob-seg-btn${activeUnit === u ? ' active' : ''}`;
            btn.textContent = u;
            btn.addEventListener('click', () => {
                this.app.setMeasurementUnit(u);
                this.renderStepControlsAndPreview();
            });
            unitGrid.appendChild(btn);
        });
        unitGroup.appendChild(unitGrid);
        this.dom.controls.appendChild(unitGroup);

        this.updateGridPreview();
    }

    updateGridPreview() {
        if (!this.dom.preview) return;
        const gridEnabled = this.app.whiteboard ? !!this.app.whiteboard.config.gridEnabled : (localStorage.getItem('flux-grid') !== 'false');
        const gridStyle = this.app.state.gridStyle || 'dots';
        const spacing = (this.app.state.gridSpacings && this.app.state.gridSpacings[gridStyle]) || (gridStyle === 'lines' ? 36 : 40);
        const opacity = (this.app.state.gridOpacities && this.app.state.gridOpacities[gridStyle] !== undefined)
            ? this.app.state.gridOpacities[gridStyle]
            : 10;
        const activeUnit = this.app.state.measurementUnit || 'px';

        const isLight = window.fluxTheme ? !!window.fluxTheme.isLight : document.body.classList.contains('light-mode');
        const gridRgb = isLight ? '0, 0, 0' : '255, 255, 255';
        const alpha = Math.min(1, Math.max(0.05, opacity / 100));
        const gridColor = `rgba(${gridRgb}, ${alpha})`;
        const scaledSpacing = Math.max(10, Math.round(spacing * 0.6));

        let bgImage = 'none';
        let bgSize = `${scaledSpacing}px ${scaledSpacing}px`;
        if (gridEnabled) {
            if (gridStyle === 'dots') {
                bgImage = `radial-gradient(${gridColor} 1.4px, transparent 1.4px)`;
            } else if (gridStyle === 'squares') {
                bgImage = `linear-gradient(to right, ${gridColor} 1px, transparent 1px), linear-gradient(to bottom, ${gridColor} 1px, transparent 1px)`;
            } else {
                bgImage = `linear-gradient(to bottom, ${gridColor} 1px, transparent 1px)`;
            }
        }

        let dimLabel = '120 × 80 px';
        if (typeof FluxWhiteboard !== 'undefined' && FluxWhiteboard.MEASUREMENT_UNITS && FluxWhiteboard.MEASUREMENT_UNITS[activeUnit]) {
            const unit = FluxWhiteboard.MEASUREMENT_UNITS[activeUnit];
            const wVal = 120 / unit.pxPerUnit;
            const hVal = 80 / unit.pxPerUnit;
            const wStr = unit.decimals === 0 ? String(Math.round(wVal)) : wVal.toFixed(unit.decimals);
            const hStr = unit.decimals === 0 ? String(Math.round(hVal)) : hVal.toFixed(unit.decimals);
            dimLabel = `${wStr} × ${hStr} ${unit.label}`;
        }

        this.dom.preview.innerHTML = `
            <div class="ob-pv-grid-stage">
                <div class="ob-pv-grid-layer" style="background-image:${bgImage};background-size:${bgSize};background-position:center center;"></div>
                ${!gridEnabled ? `<span class="ob-pv-grid-off-label">${this.escapeHtml(this.tr('onboarding.grid.previewHidden'))}</span>` : ''}
                <div class="ob-pv-marquee">
                    <span class="ob-pv-dim-badge">${this.escapeHtml(dimLabel)}</span>
                </div>
            </div>
        `;
    }

    // ---------------------------------------------------------
    // STEP 7: SELECTION METHOD
    // ---------------------------------------------------------
    renderSelectionMethodStep() {
        const isHold = !!this.app.state.longPressSelectEnabled;
        const holdDelay = this.app.state.longPressDelay || 450;
        const indicatorMode = this.app.state.longPressIndicatorMode || 'fade';

        const list = document.createElement('div');
        list.className = 'ob-option-list';

        list.appendChild(this.createOptionCard({
            title: this.tr('onboarding.selection.toolTitle'),
            desc: this.tr('onboarding.selection.toolDesc'),
            active: !isHold,
            onClick: () => {
                this.app.setLongPressSelectEnabled(false);
                this.renderStepControlsAndPreview();
            }
        }));

        list.appendChild(this.createOptionCard({
            title: this.tr('onboarding.selection.holdTitle'),
            desc: this.tr('onboarding.selection.holdDesc'),
            active: isHold,
            onClick: () => {
                this.app.setLongPressSelectEnabled(true);
                this.renderStepControlsAndPreview();
            }
        }));

        this.dom.controls.appendChild(list);

        if (isHold) {
            const sub = document.createElement('div');
            sub.className = 'ob-subpanel';
            sub.innerHTML = `
                <div class="ob-slider-row">
                    <div class="ob-slider-head">
                        <span>${this.escapeHtml(this.tr('onboarding.selection.holdDelay'))}</span>
                        <strong id="ob-lp-delay-val">${holdDelay}ms</strong>
                    </div>
                    <input type="range" id="ob-lp-delay-slider" min="150" max="1200" step="50" value="${holdDelay}">
                </div>
            `;
            const slider = sub.querySelector('#ob-lp-delay-slider');
            slider.addEventListener('input', (e) => {
                const ms = parseInt(e.target.value, 10) || 450;
                this.app.setLongPressDelay(ms);
                const valEl = sub.querySelector('#ob-lp-delay-val');
                if (valEl) valEl.textContent = `${ms}ms`;
                const hintEl = this.dom.preview.querySelector('.ob-pv-status-caption');
                if (hintEl) hintEl.textContent = this.tr('onboarding.selection.previewHintHold', { ms });
            });
            this.dom.controls.appendChild(sub);
        }

        const hintText = isHold
            ? this.tr('onboarding.selection.previewHintHold', { ms: holdDelay })
            : this.tr('onboarding.selection.previewHintTool');

        this.dom.preview.innerHTML = `
            <div class="ob-pv-select-stage ${isHold ? 'mode-hold' : 'mode-tool'}${indicatorMode === 'none' ? ' ring-off' : ''}">
                <div class="ob-pv-select-canvas">
                    <div class="ob-pv-target-item"></div>
                    <div class="ob-pv-drag-rect"></div>
                    <div class="ob-pv-hold-ring"></div>
                </div>
                <div class="ob-pv-mini-toolbar">
                    <span class="ob-pv-mini-tool select-arrow${isHold ? ' is-hidden' : ''}">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"/></svg>
                    </span>
                    <span class="ob-pv-mini-tool">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2"/><path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v6"/><path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"/></svg>
                    </span>
                    <span class="ob-pv-mini-tool">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M13 21h8"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/></svg>
                    </span>
                </div>
            </div>
            <span class="ob-pv-status-caption">${this.escapeHtml(hintText)}</span>
        `;
    }

    // ---------------------------------------------------------
    // STEP 8: DRAWING INPUT & HOLD TO STRAIGHTEN
    // ---------------------------------------------------------
    renderDrawingStep() {
        const palmMode = this.app.state.palmRejectionMode || 'auto';
        const straightenOn = !!this.app.state.holdStraightenEnabled;

        const palmGroup = document.createElement('div');
        palmGroup.className = 'ob-section-group';
        palmGroup.innerHTML = `<span class="ob-section-label">${this.escapeHtml(this.tr('onboarding.drawing.palmLabel'))}</span>`;

        const palmList = document.createElement('div');
        palmList.className = 'ob-option-list';
        [
            { mode: 'auto', title: this.tr('onboarding.drawing.palmAuto'), desc: this.tr('onboarding.drawing.palmAutoDesc') },
            { mode: 'stylus', title: this.tr('onboarding.drawing.palmStylus'), desc: this.tr('onboarding.drawing.palmStylusDesc') },
            { mode: 'off', title: this.tr('onboarding.drawing.palmOff'), desc: this.tr('onboarding.drawing.palmOffDesc') }
        ].forEach(opt => {
            palmList.appendChild(this.createOptionCard({
                title: opt.title,
                desc: opt.desc,
                active: palmMode === opt.mode,
                onClick: () => {
                    this.app.setPalmRejectionMode(opt.mode);
                    this.renderStepControlsAndPreview();
                }
            }));
        });
        palmGroup.appendChild(palmList);
        this.dom.controls.appendChild(palmGroup);

        const straightGroup = document.createElement('div');
        straightGroup.className = 'ob-section-group';
        straightGroup.innerHTML = `<span class="ob-section-label">${this.escapeHtml(this.tr('onboarding.drawing.straightenLabel'))}</span>`;

        const straightDesc = document.createElement('span');
        straightDesc.className = 'ob-option-desc';
        straightDesc.textContent = this.tr('onboarding.drawing.straightenDesc');
        straightGroup.appendChild(straightDesc);

        const straightRow = document.createElement('div');
        straightRow.className = 'ob-segmented-row';
        [
            { val: true, label: this.tr('onboarding.drawing.straightenOn') },
            { val: false, label: this.tr('onboarding.drawing.straightenOff') }
        ].forEach(opt => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `ob-seg-btn${straightenOn === opt.val ? ' active' : ''}`;
            btn.textContent = opt.label;
            btn.addEventListener('click', () => {
                this.app.setHoldStraightenEnabled(opt.val);
                this.renderStepControlsAndPreview();
            });
            straightRow.appendChild(btn);
        });
        straightGroup.appendChild(straightRow);
        this.dom.controls.appendChild(straightGroup);

        // Live Preview
        const fingerLabel = palmMode === 'off'
            ? this.tr('onboarding.drawing.previewFingerDraws')
            : (palmMode === 'stylus' ? this.tr('onboarding.drawing.previewFingerPans') : this.tr('onboarding.drawing.previewFingerPans'));

        const fingerDraws = palmMode !== 'stylus';
        const fingerActiveLabel = palmMode === 'auto'
            ? `${this.tr('onboarding.drawing.previewFingerDraws')} / ${this.tr('onboarding.drawing.previewFingerPans')}`
            : fingerLabel;

        this.dom.preview.innerHTML = `
            <div class="ob-pv-drawing-wrap">
                <div class="ob-pv-drawing-row">
                    <div class="ob-pv-input-badge active">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 21h8"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/></svg>
                        <span>${this.escapeHtml(this.tr('onboarding.drawing.previewStylusWrites'))}</span>
                    </div>
                    <div class="ob-pv-input-badge${fingerDraws ? ' active' : ''}">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2"/><path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v6"/><path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>
                        <span>${this.escapeHtml(fingerActiveLabel)}</span>
                    </div>
                </div>
                <div class="ob-pv-straighten-box${straightenOn ? ' snap-on' : ''}">
                    <svg class="ob-pv-stroke-svg" viewBox="0 0 220 44" preserveAspectRatio="none">
                        <path class="ob-pv-stroke-curved" d="M 14 28 Q 62 12, 110 26 T 206 18" />
                        <line class="ob-pv-stroke-straight" x1="14" y1="28" x2="206" y2="18" />
                    </svg>
                    <span class="ob-pv-status-caption" style="margin:0;">${this.escapeHtml(this.tr(straightenOn ? 'onboarding.drawing.previewSnapOn' : 'onboarding.drawing.previewSnapOff'))}</span>
                </div>
            </div>
        `;
    }

    // ---------------------------------------------------------
    // STEP 9: TOOL-SPECIFIC CONTEXTUAL BAR POSITION
    // ---------------------------------------------------------
    renderToolBarPosStep() {
        const rawPos = (this.app.state.toolbarPositions && this.app.state.toolbarPositions.drawing) || this.app.state.penToolbarPosition || 'bottom';
        const currentPos = (rawPos === 'top' || rawPos === 'left' || rawPos === 'right') ? rawPos : 'bottom';

        const icons = {
            top: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3"/><line x1="7" y1="7" x2="17" y2="7" stroke-width="3"/></svg>',
            bottom: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3"/><line x1="7" y1="17" x2="17" y2="17" stroke-width="3"/></svg>',
            left: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3"/><line x1="7" y1="7" x2="7" y2="17" stroke-width="3"/></svg>',
            right: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3"/><line x1="17" y1="7" x2="17" y2="17" stroke-width="3"/></svg>'
        };

        const grid = document.createElement('div');
        grid.className = 'ob-toolpos-grid';

        ['top', 'bottom', 'left', 'right'].forEach(pos => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `ob-toolpos-btn${currentPos === pos ? ' active' : ''}`;
            btn.innerHTML = `${icons[pos]}<span>${this.escapeHtml(this.tr('modal.toolbarPos.' + pos))}</span>`;
            btn.addEventListener('click', () => {
                this.app.setAllToolbarPositions(pos);
                this.renderStepControlsAndPreview();
            });
            grid.appendChild(btn);
        });

        this.dom.controls.appendChild(grid);

        const note = document.createElement('p');
        note.className = 'ob-option-desc';
        note.style.margin = '2px 0 0 0';
        note.textContent = this.tr('onboarding.toolBarPos.note');
        this.dom.controls.appendChild(note);

        this.dom.preview.innerHTML = `
            <div class="ob-pv-toolpos-stage pos-${currentPos}">
                <div class="ob-pv-toolpos-top">
                    <span></span>
                    <span></span>
                </div>
                <div class="ob-pv-toolpos-bar" title="${this.escapeHtml(this.tr('onboarding.toolBarPos.previewBadge'))}">
                    <span></span>
                    <span class="muted"></span>
                    <span class="muted"></span>
                    <span class="muted"></span>
                </div>
                <div class="ob-pv-toolpos-main">
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                </div>
            </div>
            <span class="ob-pv-status-caption">${this.escapeHtml(this.tr('onboarding.toolBarPos.previewStatus', { pos: this.tr('modal.toolbarPos.' + currentPos) }))}</span>
        `;
    }

    // ---------------------------------------------------------
    // STEP 10: TEXT EDITOR & SYNTAX HIGHLIGHTING
    // ---------------------------------------------------------
    renderEditorStep() {
        const mdEnabled = !!this.app.state.markdownEditorEnabled;
        const syntaxOn = !!this.app.state.syntaxHighlightEnabled;

        const list = document.createElement('div');
        list.className = 'ob-option-list';

        list.appendChild(this.createOptionCard({
            title: this.tr('onboarding.editor.plainTitle'),
            desc: this.tr('onboarding.editor.plainDesc'),
            active: !mdEnabled,
            onClick: () => {
                this.app.setMarkdownEditorEnabled(false);
                this.renderStepControlsAndPreview();
            }
        }));

        list.appendChild(this.createOptionCard({
            title: this.tr('onboarding.editor.markdownTitle'),
            desc: this.tr('onboarding.editor.markdownDesc'),
            active: mdEnabled,
            onClick: () => {
                this.app.setMarkdownEditorEnabled(true);
                this.renderStepControlsAndPreview();
            }
        }));

        this.dom.controls.appendChild(list);

        if (mdEnabled) {
            const sub = document.createElement('div');
            sub.className = 'ob-subpanel';
            const label = document.createElement('span');
            label.className = 'ob-section-label';
            label.textContent = this.tr('onboarding.editor.syntaxLabel');
            sub.appendChild(label);

            const desc = document.createElement('span');
            desc.className = 'ob-option-desc';
            desc.textContent = this.tr('onboarding.editor.syntaxDesc');
            sub.appendChild(desc);

            const row = document.createElement('div');
            row.className = 'ob-segmented-row';
            [
                { val: true, label: this.tr('common.on') },
                { val: false, label: this.tr('common.off') }
            ].forEach(opt => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `ob-seg-btn${syntaxOn === opt.val ? ' active' : ''}`;
                btn.textContent = opt.label;
                btn.addEventListener('click', () => {
                    this.app.setSyntaxHighlightEnabled(opt.val);
                    this.renderStepControlsAndPreview();
                });
                row.appendChild(btn);
            });
            sub.appendChild(row);
            this.dom.controls.appendChild(sub);
        }

        // Live Preview
        if (!mdEnabled) {
            const plainSample = this.tr('onboarding.editor.previewSamplePlain');
            this.dom.preview.innerHTML = `
                <div class="ob-pv-editor-wrap">
                    <div class="ob-pv-editor-pane">
                        <span class="ob-pv-pane-tag">${this.escapeHtml(this.tr('onboarding.editor.previewCodeLabel'))}</span>
                        <div class="ob-pv-code-sample">${this.escapeHtml(plainSample)}</div>
                    </div>
                    <div class="ob-pv-editor-pane">
                        <span class="ob-pv-pane-tag">${this.escapeHtml(this.tr('onboarding.editor.previewResultLabel'))}</span>
                        <div class="ob-pv-rendered-sample">${this.escapeHtml(plainSample).replace(/\n/g, '<br>')}</div>
                    </div>
                </div>
            `;
        } else {
            const mdRaw = this.tr('onboarding.editor.previewSampleMarkdown');
            const lines = mdRaw.split('\n');
            const headingLine = lines[0] || '# Study Notes';
            const bodyLine = lines[1] || 'Key **formula**: $E = mc^2$';
            const headingClean = headingLine.replace(/^#+\s*/, '');
            const renderedBodyHtml = this.escapeHtml(bodyLine)
                .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
                .replace(/\$(.+?)\$/g, '<span class="r-math">$1</span>');
            const highlightedCodeHtml = this.escapeHtml(mdRaw)
                .replace(/^(#[^\n]*)/m, '<span class="hl-h">$1</span>')
                .replace(/(\*\*[^*]+\*\*)/g, '<span class="hl-b">$1</span>')
                .replace(/(\$[^$]+\$)/g, '<span class="hl-m">$1</span>');

            this.dom.preview.innerHTML = `
                <div class="ob-pv-editor-wrap">
                    <div class="ob-pv-editor-pane">
                        <span class="ob-pv-pane-tag">${this.escapeHtml(this.tr('onboarding.editor.previewCodeLabel'))}</span>
                        <div class="ob-pv-code-sample${syntaxOn ? ' hl-on' : ''}">${highlightedCodeHtml}</div>
                    </div>
                    <div class="ob-pv-editor-pane">
                        <span class="ob-pv-pane-tag">${this.escapeHtml(this.tr('onboarding.editor.previewResultLabel'))}</span>
                        <div class="ob-pv-rendered-sample">
                            <span class="r-h">${this.escapeHtml(headingClean)}</span>
                            <span>${renderedBodyHtml}</span>
                        </div>
                    </div>
                </div>
            `;
        }
    }

    // ---------------------------------------------------------
    // STEP 10: PDF VIEWER TOOLBAR POSITION
    // ---------------------------------------------------------
    renderPdfToolbarStep() {
        const currentPos = this.app.state.pdfToolbarPosition || 'bottom';
        const list = document.createElement('div');
        list.className = 'ob-option-list';

        [
            { pos: 'bottom', title: this.tr('onboarding.pdf.bottom'), desc: this.tr('onboarding.pdf.bottomDesc') },
            { pos: 'top', title: this.tr('onboarding.pdf.top'), desc: this.tr('onboarding.pdf.topDesc') }
        ].forEach(opt => {
            list.appendChild(this.createOptionCard({
                title: opt.title,
                desc: opt.desc,
                active: currentPos === opt.pos,
                onClick: () => {
                    this.app.setPdfToolbarPosition(opt.pos);
                    this.renderStepControlsAndPreview();
                }
            }));
        });

        this.dom.controls.appendChild(list);

        const isTop = currentPos === 'top';
        const badgeText = this.tr(isTop ? 'onboarding.pdf.previewBadgeTop' : 'onboarding.pdf.previewBadgeBottom');

        this.dom.preview.innerHTML = `
            <div class="ob-pv-pdf-stage ${isTop ? 'pos-top' : 'pos-bottom'}">
                <div class="ob-pv-pdf-header">
                    <span>${this.escapeHtml(this.tr('onboarding.pdf.previewDoc'))}</span>
                    <span>1 / 4</span>
                </div>
                <div class="ob-pv-pdf-page">
                    <div class="ob-pv-pdf-line" style="width: 90%;"></div>
                    <div class="ob-pv-pdf-line hl"></div>
                    <div class="ob-pv-pdf-line" style="width: 95%;"></div>
                    <div class="ob-pv-pdf-line" style="width: 70%;"></div>
                </div>
                <div class="ob-pv-pdf-toolbar">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/></svg>
                    <span>${this.escapeHtml(badgeText)}</span>
                </div>
            </div>
        `;
    }

    // ---------------------------------------------------------
    // WELCOME SCREEN
    // ---------------------------------------------------------
    renderWelcomeStep() {
        // Title and subtitle are rendered directly by render()
    }

    // ---------------------------------------------------------
    // COMPLETE SCREEN
    // ---------------------------------------------------------
    renderCompleteStep() {
        const heroSlot = this.dom.title && this.dom.title.parentElement
            ? this.dom.title.parentElement.querySelector('.ob-hero-badge-slot')
            : null;
        if (heroSlot) {
            heroSlot.innerHTML = `
                <div class="ob-hero-check" aria-hidden="true">
                    <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
            `;
        }
    }
}

window.FluxOnboarding = FluxOnboarding;