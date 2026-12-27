/**
 * @class FluxTimersUI
 * @description UI Presentation Adapter for FluxTimerManager.
 * Handles timer list DOM rendering, modal inputs, alarm banner, library badge,
 * and high-frequency countdown DOM ticks without owning timer/audio logic.
 */
class FluxTimersUI {
    constructor() {
        this.dom = {
            libBtn: document.getElementById('btn-library-toggle'),
            list: document.getElementById('library-timer-list'),
            bgToggle: document.getElementById('timer-bg-keepalive'),
            presetBtns: document.querySelectorAll('.timer-preset-chip'),
            btnNewTimer: document.getElementById('btn-lib-new-timer'),

            modal: document.getElementById('timer-create-modal'),
            btnCloseModal: document.getElementById('btn-close-timer-modal'),
            inputName: document.getElementById('input-timer-name'),
            inputHours: document.getElementById('input-timer-hours'),
            inputMinutes: document.getElementById('input-timer-minutes'),
            inputSeconds: document.getElementById('input-timer-seconds'),
            btnConfirmCreate: document.getElementById('btn-confirm-create-timer'),

            alarmBanner: document.getElementById('timer-alarm-banner'),
            alarmTitle: document.getElementById('timer-alarm-title'),
            alarmSub: document.getElementById('timer-alarm-sub'),
            btnAlarmStop: document.getElementById('btn-timer-alarm-stop'),
            btnAlarmPlus1: document.getElementById('btn-timer-alarm-plus1')
        };
    }

    setKeepAliveChecked(checked) {
        if (this.dom.bgToggle) {
            this.dom.bgToggle.checked = !!checked;
        }
    }

    isCreateModalOpen() {
        return !!(this.dom.modal && !this.dom.modal.classList.contains('hidden'));
    }

    openCreateModal() {
        if (!this.dom.modal) return;
        if (this.dom.inputName) this.dom.inputName.value = '';
        if (this.dom.inputHours) this.dom.inputHours.value = '0';
        if (this.dom.inputMinutes) this.dom.inputMinutes.value = '25';
        if (this.dom.inputSeconds) this.dom.inputSeconds.value = '0';
        this.dom.modal.classList.remove('hidden');
        setTimeout(() => {
            if (this.dom.inputName) this.dom.inputName.focus();
        }, 60);
    }

    closeCreateModal() {
        if (this.dom.modal) {
            this.dom.modal.classList.add('hidden');
        }
    }

    readCreateModalValues() {
        const hrs = Math.max(0, Math.min(23, parseInt(this.dom.inputHours && this.dom.inputHours.value, 10) || 0));
        const mins = Math.max(0, Math.min(59, parseInt(this.dom.inputMinutes && this.dom.inputMinutes.value, 10) || 0));
        const secs = Math.max(0, Math.min(59, parseInt(this.dom.inputSeconds && this.dom.inputSeconds.value, 10) || 0));
        const name = this.dom.inputName ? this.dom.inputName.value.trim() : '';
        return { hrs, mins, secs, name };
    }

    updateLibraryBadge(hasRunning, hasRinging) {
        if (!this.dom.libBtn) return;
        this.dom.libBtn.classList.toggle('has-running-timer', hasRunning && !hasRinging);
        this.dom.libBtn.classList.toggle('has-ringing-timer', hasRinging);
    }

    updateAlarmBanner(ringingTimers, formatDurationFn) {
        if (!this.dom.alarmBanner) return;
        if (!ringingTimers || ringingTimers.length === 0) {
            this.dom.alarmBanner.classList.add('hidden');
            return;
        }
        const tr = typeof window.t === 'function' ? window.t : null;
        if (this.dom.alarmTitle) {
            this.dom.alarmTitle.textContent = ringingTimers.length === 1
                ? ringingTimers[0].name
                : (tr ? tr('timers.manyCompleteTitle', { count: ringingTimers.length }) : `${ringingTimers.length} Timers Complete`);
        }
        if (this.dom.alarmSub) {
            const durStr = formatDurationFn(ringingTimers[0].durationMs);
            this.dom.alarmSub.textContent = ringingTimers.length === 1
                ? (tr ? tr('timers.durationFinished', { duration: durStr }) : `${durStr} finished`)
                : ringingTimers.map(t => t.name).join(', ');
        }
        this.dom.alarmBanner.classList.remove('hidden');
    }

    updateTickDOM(timers, formatDurationFn) {
        if (!this.dom.list) return;
        const rows = this.dom.list.querySelectorAll('.timer-item[data-timer-id]');
        rows.forEach(row => {
            const id = row.getAttribute('data-timer-id');
            const t = timers.find(item => item.id === id);
            if (!t) return;
            const timeEl = row.querySelector('.timer-countdown');
            const barEl = row.querySelector('.timer-progress-fill');
            if (timeEl) {
                timeEl.textContent = formatDurationFn(t.remainingMs);
            }
            if (barEl) {
                const pct = t.durationMs > 0 ? Math.max(0, Math.min(100, (t.remainingMs / t.durationMs) * 100)) : 0;
                barEl.style.width = `${pct}%`;
            }
        });
    }

    renderList(timers, formatDurationFn, handlers) {
        if (!this.dom.list) return;
        this.dom.list.innerHTML = '';

        if (!timers || timers.length === 0) {
            const emptyMsg = typeof window.t === 'function'
                ? window.t('timers.emptyList')
                : 'No timers yet. Tap a preset or + New Timer.';
            const emptyEl = window.fluxUI
                ? window.fluxUI.createTemplate('emptyState', { message: emptyMsg })
                : null;
            if (emptyEl) this.dom.list.appendChild(emptyEl);
            else {
                const div = document.createElement('div');
                div.className = 'empty-state';
                div.textContent = emptyMsg;
                this.dom.list.appendChild(div);
            }
            return;
        }

        timers.forEach(t => {
            const pct = t.durationMs > 0 ? Math.max(0, Math.min(100, (t.remainingMs / t.durationMs) * 100)) : 0;
            const formattedRemaining = formatDurationFn(t.remainingMs);
            const item = window.fluxUI.createTemplate('timerItem', {
                timer: t,
                formattedRemaining,
                pct
            });

            const toggleBtn = item.querySelector('[data-flux-action="toggle"], .timer-play-btn');
            if (toggleBtn && handlers.onToggle) {
                toggleBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    handlers.onToggle(t);
                });
            }

            const resetBtn = item.querySelector('[data-flux-action="reset"], .timer-reset-btn');
            if (resetBtn && handlers.onReset) {
                resetBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    handlers.onReset(t);
                });
            }

            const renameBtn = item.querySelector('[data-flux-action="rename"], .rename');
            if (renameBtn && handlers.onRename) {
                renameBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    handlers.onRename(t);
                });
            }

            const deleteBtn = item.querySelector('[data-flux-action="delete"], .delete');
            if (deleteBtn && handlers.onDelete) {
                deleteBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    handlers.onDelete(t);
                });
            }

            this.dom.list.appendChild(item);
        });
    }
}

window.FluxTimersUI = FluxTimersUI;