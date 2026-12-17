/**
 * @class FluxTimerManager
 * @description Background-capable Timer engine integrated into the Flux Library.
 * Designed to work across Desktop, Android, and iOS/iPadOS PWAs:
 * - Uses wall-clock targetEndTime timestamps (immune to JS interval throttling)
 * - Uses unlocked HTML5 <audio> elements + navigator.audioSession ('playback') + MediaSession API
 *   so timers keep ticking and ring reliably in background / lock screen on iOS & iPadOS
 * - Dispatches Service Worker / Web Notifications when permitted
 */
class FluxTimerManager {
    constructor() {
        this.STORAGE_KEY = 'flux_timers_v1';
        this.BG_AUDIO_KEY = 'flux_timer_bg_keepalive';

        this.timers = [];
        this.bgKeepAlive = localStorage.getItem(this.BG_AUDIO_KEY) !== 'false';
        this.tickInterval = null;
        this.audioCtx = null;
        this.isAudioUnlocked = false;
        this.silentWavUrl = null;
        this.alarmWavUrl = null;
        this.keepAliveAudio = null;
        this.alarmAudio = null;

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

        this.initAudioAssets();
        this.loadTimers();
        this.bindEvents();
        this.syncAllTimers(true);
        this.render();
    }

    initAudioAssets() {
        this.silentWavUrl = this.buildWavDataUrl(8000, 2.0, () => 0);
        this.alarmWavUrl = this.buildWavDataUrl(22050, 2.2, (t) => {
            // Warm 4-note harmonic chime arpeggio (C5, E5, G5, C6)
            const notes = [
                { start: 0.0, freq: 523.25 },
                { start: 0.18, freq: 659.25 },
                { start: 0.36, freq: 783.99 },
                { start: 0.54, freq: 1046.5 }
            ];
            let sample = 0;
            for (let i = 0; i < notes.length; i++) {
                const n = notes[i];
                const dt = t - n.start;
                if (dt >= 0 && dt < 1.35) {
                    const attack = Math.min(1, dt / 0.012);
                    const env = attack * Math.exp(-dt * 4.2);
                    const tone =
                        0.68 * Math.sin(2 * Math.PI * n.freq * dt) +
                        0.22 * Math.sin(2 * Math.PI * n.freq * 2 * dt) +
                        0.10 * Math.sin(2 * Math.PI * n.freq * 3 * dt);
                    sample += tone * env * 0.32;
                }
            }
            return Math.max(-0.95, Math.min(0.95, sample));
        });

        this.keepAliveAudio = new Audio(this.silentWavUrl);
        this.keepAliveAudio.loop = true;
        this.keepAliveAudio.preload = 'auto';
        this.keepAliveAudio.volume = 1.0;
        this.keepAliveAudio.setAttribute('playsinline', '');
        this.keepAliveAudio.setAttribute('webkit-playsinline', '');

        this.alarmAudio = new Audio(this.alarmWavUrl);
        this.alarmAudio.loop = true;
        this.alarmAudio.preload = 'auto';
        this.alarmAudio.volume = 1.0;
        this.alarmAudio.setAttribute('playsinline', '');
        this.alarmAudio.setAttribute('webkit-playsinline', '');
    }

    buildWavDataUrl(sampleRate, durationSec, sampleFn) {
        const numSamples = Math.floor(sampleRate * durationSec);
        const dataBytes = numSamples * 2;
        const buffer = new ArrayBuffer(44 + dataBytes);
        const view = new DataView(buffer);

        const writeStr = (offset, str) => {
            for (let i = 0; i < str.length; i++) {
                view.setUint8(offset + i, str.charCodeAt(i));
            }
        };

        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + dataBytes, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, dataBytes, true);

        for (let i = 0; i < numSamples; i++) {
            const val = sampleFn(i / sampleRate);
            const clamped = Math.max(-1, Math.min(1, val));
            view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
        }

        const blob = new Blob([buffer], { type: 'audio/wav' });
        return URL.createObjectURL(blob);
    }

    unlockAudioFromGesture() {
        try {
            if (!this.audioCtx) {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (AudioCtx) this.audioCtx = new AudioCtx();
            }
            if (this.audioCtx && this.audioCtx.state === 'suspended') {
                this.audioCtx.resume().catch(() => {});
            }
        } catch (_) {}

        if (this.alarmAudio && !this.isAudioUnlocked) {
            try {
                this.alarmAudio.muted = true;
                const p = this.alarmAudio.play();
                if (p && typeof p.then === 'function') {
                    p.then(() => {
                        if (!this.hasRingingTimers()) {
                            this.alarmAudio.pause();
                            this.alarmAudio.currentTime = 0;
                        }
                        this.alarmAudio.muted = false;
                        this.isAudioUnlocked = true;
                    }).catch(() => {
                        this.alarmAudio.muted = false;
                    });
                } else {
                    if (!this.hasRingingTimers()) {
                        this.alarmAudio.pause();
                        this.alarmAudio.currentTime = 0;
                    }
                    this.alarmAudio.muted = false;
                    this.isAudioUnlocked = true;
                }
            } catch (_) {
                this.alarmAudio.muted = false;
            }
        }
    }

    requestNotificationPermissionIfNeeded() {
        if (!('Notification' in window)) return;
        if (Notification.permission === 'default') {
            try {
                Notification.requestPermission().catch(() => {});
            } catch (_) {}
        }
    }

    bindEvents() {
        if (this.dom.bgToggle) {
            this.dom.bgToggle.checked = this.bgKeepAlive;
            this.dom.bgToggle.addEventListener('change', (e) => {
                this.bgKeepAlive = !!e.target.checked;
                localStorage.setItem(this.BG_AUDIO_KEY, this.bgKeepAlive ? 'true' : 'false');
                if (this.bgKeepAlive) {
                    this.unlockAudioFromGesture();
                }
                this.syncBackgroundAudioSession();
            });
        }

        if (this.dom.presetBtns) {
            this.dom.presetBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const mins = parseInt(btn.getAttribute('data-preset-min'), 10) || 5;
                    this.unlockAudioFromGesture();
                    this.requestNotificationPermissionIfNeeded();
                    this.createTimer(`${mins}m Timer`, mins * 60 * 1000, true);
                });
            });
        }

        if (this.dom.btnNewTimer) {
            this.dom.btnNewTimer.addEventListener('click', () => {
                this.openCreateModal();
            });
        }

        if (this.dom.btnCloseModal) {
            this.dom.btnCloseModal.addEventListener('click', () => this.closeCreateModal());
        }

        if (this.dom.modal) {
            this.dom.modal.addEventListener('click', (e) => {
                if (e.target === this.dom.modal) this.closeCreateModal();
            });
        }

        if (this.dom.btnConfirmCreate) {
            this.dom.btnConfirmCreate.addEventListener('click', () => this.submitCreateModal());
        }

        [this.dom.inputName, this.dom.inputHours, this.dom.inputMinutes, this.dom.inputSeconds].forEach(inp => {
            if (inp) {
                inp.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        this.submitCreateModal();
                    }
                });
            }
        });

        if (this.dom.btnAlarmStop) {
            this.dom.btnAlarmStop.addEventListener('click', () => this.stopAllAlarms());
        }

        if (this.dom.btnAlarmPlus1) {
            this.dom.btnAlarmPlus1.addEventListener('click', () => this.snoozeRingingTimers(60 * 1000));
        }

        // Re-sync wall-clock timers immediately when returning from iOS/iPadOS background or lock screen
        const onWake = () => {
            this.syncAllTimers(false);
            if (this.audioCtx && this.audioCtx.state === 'suspended' && this.hasRingingTimers()) {
                this.audioCtx.resume().catch(() => {});
            }
            this.syncBackgroundAudioSession();
        };
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') onWake();
        });
        window.addEventListener('focus', onWake);
        window.addEventListener('pageshow', onWake);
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

    submitCreateModal() {
        const hrs = Math.max(0, Math.min(23, parseInt(this.dom.inputHours && this.dom.inputHours.value, 10) || 0));
        const mins = Math.max(0, Math.min(59, parseInt(this.dom.inputMinutes && this.dom.inputMinutes.value, 10) || 0));
        const secs = Math.max(0, Math.min(59, parseInt(this.dom.inputSeconds && this.dom.inputSeconds.value, 10) || 0));
        const totalMs = ((hrs * 3600) + (mins * 60) + secs) * 1000;

        if (totalMs <= 0) {
            if (window.flux && window.flux.showToast) {
                window.flux.showToast('Set a duration greater than 0s');
            }
            return;
        }

        const rawName = this.dom.inputName ? this.dom.inputName.value.trim() : '';
        const name = rawName || `Timer ${this.timers.length + 1}`;

        this.unlockAudioFromGesture();
        this.requestNotificationPermissionIfNeeded();
        this.closeCreateModal();
        this.createTimer(name, totalMs, true);
    }

    loadTimers() {
        try {
            const raw = localStorage.getItem(this.STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            if (Array.isArray(parsed)) {
                this.timers = parsed.map(t => ({
                    id: t.id || ('tmr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
                    name: t.name || 'Timer',
                    durationMs: Math.max(1000, Number(t.durationMs) || 60000),
                    remainingMs: Math.max(0, Number(t.remainingMs) || 0),
                    targetEndTime: t.targetEndTime ? Number(t.targetEndTime) : null,
                    status: t.status || 'idle',
                    createdAt: t.createdAt || Date.now()
                }));
            }
        } catch (_) {
            this.timers = [];
        }
    }

    saveTimers() {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.timers));
        } catch (_) {}
    }

    createTimer(name, durationMs, autoStart = true) {
        const now = Date.now();
        const timer = {
            id: 'tmr_' + now + '_' + Math.random().toString(36).slice(2, 6),
            name: (name || 'Timer').trim(),
            durationMs,
            remainingMs: durationMs,
            targetEndTime: autoStart ? now + durationMs : null,
            status: autoStart ? 'running' : 'idle',
            createdAt: now
        };
        this.timers.unshift(timer);
        this.saveTimers();
        this.ensureTicker();
        this.syncBackgroundAudioSession();
        this.render();
    }

    startTimer(id) {
        const t = this.timers.find(item => item.id === id);
        if (!t) return;
        this.unlockAudioFromGesture();
        this.requestNotificationPermissionIfNeeded();

        if (t.status === 'ringing' || t.remainingMs <= 0) {
            t.remainingMs = t.durationMs;
        }
        t.targetEndTime = Date.now() + t.remainingMs;
        t.status = 'running';
        this.saveTimers();
        this.ensureTicker();
        this.syncBackgroundAudioSession();
        this.render();
        this.updateAlarmBanner();
    }

    pauseTimer(id) {
        const t = this.timers.find(item => item.id === id);
        if (!t || t.status !== 'running') return;
        t.remainingMs = Math.max(0, (t.targetEndTime || Date.now()) - Date.now());
        t.targetEndTime = null;
        t.status = 'paused';
        this.saveTimers();
        this.syncBackgroundAudioSession();
        this.render();
    }

    resetTimer(id) {
        const t = this.timers.find(item => item.id === id);
        if (!t) return;
        t.targetEndTime = null;
        t.remainingMs = t.durationMs;
        t.status = 'idle';
        this.saveTimers();
        this.syncBackgroundAudioSession();
        this.updateAlarmBanner();
        this.render();
    }

    renameTimer(id) {
        const t = this.timers.find(item => item.id === id);
        if (!t) return;
        const nextName = prompt('Rename Timer', t.name);
        if (nextName && nextName.trim() !== '') {
            t.name = nextName.trim().slice(0, 40);
            this.saveTimers();
            this.updateMediaSessionMetadata();
            this.updateAlarmBanner();
            this.render();
        }
    }

    deleteTimer(id) {
        const idx = this.timers.findIndex(item => item.id === id);
        if (idx === -1) return;
        this.timers.splice(idx, 1);
        this.saveTimers();
        this.syncBackgroundAudioSession();
        this.updateAlarmBanner();
        this.render();
    }

    stopAllAlarms() {
        let changed = false;
        this.timers.forEach(t => {
            if (t.status === 'ringing') {
                t.status = 'idle';
                t.remainingMs = t.durationMs;
                t.targetEndTime = null;
                changed = true;
            }
        });
        if (changed) {
            this.saveTimers();
        }
        if (this.alarmAudio) {
            this.alarmAudio.pause();
            this.alarmAudio.currentTime = 0;
        }
        this.syncBackgroundAudioSession();
        this.updateAlarmBanner();
        this.render();
    }

    snoozeRingingTimers(extraMs = 60000) {
        this.unlockAudioFromGesture();
        const now = Date.now();
        let changed = false;
        this.timers.forEach(t => {
            if (t.status === 'ringing') {
                t.remainingMs = extraMs;
                t.targetEndTime = now + extraMs;
                t.status = 'running';
                changed = true;
            }
        });
        if (changed) {
            this.saveTimers();
        }
        if (this.alarmAudio) {
            this.alarmAudio.pause();
            this.alarmAudio.currentTime = 0;
        }
        this.ensureTicker();
        this.syncBackgroundAudioSession();
        this.updateAlarmBanner();
        this.render();
    }

    hasRunningTimers() {
        return this.timers.some(t => t.status === 'running');
    }

    hasRingingTimers() {
        return this.timers.some(t => t.status === 'ringing');
    }

    ensureTicker() {
        if (this.tickInterval) return;
        if (!this.hasRunningTimers()) return;
        this.tickInterval = setInterval(() => {
            this.syncAllTimers(false);
        }, 250);
    }

    stopTickerIfIdle() {
        if (!this.hasRunningTimers() && this.tickInterval) {
            clearInterval(this.tickInterval);
            this.tickInterval = null;
        }
    }

    syncAllTimers(isColdStartup = false) {
        const now = Date.now();
        const newlyFinished = [];
        let structuralChange = false;

        for (let i = 0; i < this.timers.length; i++) {
            const t = this.timers[i];
            if (t.status === 'running' && t.targetEndTime) {
                const rem = t.targetEndTime - now;
                if (rem <= 0) {
                    t.remainingMs = 0;
                    t.targetEndTime = null;
                    t.status = 'ringing';
                    newlyFinished.push(t);
                    structuralChange = true;
                } else {
                    t.remainingMs = rem;
                }
            }
        }

        if (newlyFinished.length > 0) {
            this.saveTimers();
            this.triggerCompletionAlerts(newlyFinished, isColdStartup);
        }

        this.stopTickerIfIdle();
        if (this.hasRunningTimers()) {
            this.ensureTicker();
        }

        this.updateLibraryBadge();
        this.updateAlarmBanner();

        if (structuralChange) {
            this.syncBackgroundAudioSession();
            this.render();
        } else {
            this.updateTickDOM();
        }
    }

    triggerCompletionAlerts(finishedTimers, isColdStartup = false) {
        if (!isColdStartup) {
            this.playAlarmSound();
            this.showSystemNotifications(finishedTimers);
            if (navigator.vibrate) {
                try {
                    navigator.vibrate([250, 120, 250, 120, 400]);
                } catch (_) {}
            }
        }
    }

    playAlarmSound() {
        if (this.alarmAudio) {
            try {
                this.alarmAudio.muted = false;
                this.alarmAudio.volume = 1.0;
                this.alarmAudio.currentTime = 0;
                const p = this.alarmAudio.play();
                if (p && typeof p.catch === 'function') {
                    p.catch(() => {
                        this.playWebAudioFallbackChime();
                    });
                }
            } catch (_) {
                this.playWebAudioFallbackChime();
            }
        } else {
            this.playWebAudioFallbackChime();
        }
    }

    playWebAudioFallbackChime() {
        try {
            if (!this.audioCtx) {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (AudioCtx) this.audioCtx = new AudioCtx();
            }
            if (!this.audioCtx) return;
            if (this.audioCtx.state === 'suspended') {
                this.audioCtx.resume().catch(() => {});
            }
            const now = this.audioCtx.currentTime;
            const freqs = [523.25, 659.25, 783.99, 1046.5];
            freqs.forEach((f, idx) => {
                const osc = this.audioCtx.createOscillator();
                const gain = this.audioCtx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(f, now + idx * 0.16);
                gain.gain.setValueAtTime(0.001, now + idx * 0.16);
                gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.16 + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.9);
                osc.connect(gain);
                gain.connect(this.audioCtx.destination);
                osc.start(now + idx * 0.16);
                osc.stop(now + idx * 0.16 + 0.95);
            });
        } catch (_) {}
    }

    async showSystemNotifications(finishedTimers) {
        if (!('Notification' in window) || Notification.permission !== 'granted') return;
        const label = finishedTimers.length === 1
            ? finishedTimers[0].name
            : `${finishedTimers.length} timers finished`;
        const options = {
            body: `${label} — Time's up!`,
            icon: './icon.png',
            badge: './icon.png',
            tag: 'flux-timer-complete',
            renotify: true,
            requireInteraction: true
        };

        try {
            if ('serviceWorker' in navigator) {
                const reg = await navigator.serviceWorker.ready;
                if (reg && typeof reg.showNotification === 'function') {
                    await reg.showNotification('Flux Timer', options);
                    return;
                }
            }
            new Notification('Flux Timer', options);
        } catch (_) {}
    }

    syncBackgroundAudioSession() {
        const running = this.hasRunningTimers();
        const ringing = this.hasRingingTimers();
        const needsPlayback = (running && this.bgKeepAlive) || ringing;

        if ('audioSession' in navigator) {
            try {
                navigator.audioSession.type = needsPlayback ? 'playback' : 'ambient';
            } catch (_) {}
        }

        if (this.keepAliveAudio) {
            if (running && this.bgKeepAlive && !ringing) {
                if (this.keepAliveAudio.paused) {
                    this.keepAliveAudio.play().catch(() => {});
                }
            } else {
                if (!this.keepAliveAudio.paused) {
                    this.keepAliveAudio.pause();
                }
            }
        }

        if (!ringing && this.alarmAudio && !this.alarmAudio.paused) {
            this.alarmAudio.pause();
            this.alarmAudio.currentTime = 0;
        }

        this.updateMediaSessionMetadata();
        this.updateLibraryBadge();
    }

    updateMediaSessionMetadata() {
        if (!('mediaSession' in navigator)) return;
        const ringing = this.timers.find(t => t.status === 'ringing');
        const running = this.timers.find(t => t.status === 'running');
        const active = ringing || running;

        if (!active || (!this.bgKeepAlive && !ringing)) {
            try {
                navigator.mediaSession.playbackState = 'none';
            } catch (_) {}
            return;
        }

        try {
            if (typeof MediaMetadata !== 'undefined') {
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: ringing ? `${ringing.name} — Done!` : `${active.name} (${this.formatDuration(active.remainingMs)})`,
                    artist: 'Flux Workspace Timer',
                    artwork: [{ src: 'icon.png', sizes: '512x512', type: 'image/png' }]
                });
            }
            navigator.mediaSession.playbackState = 'playing';
            navigator.mediaSession.setActionHandler('pause', () => {
                if (ringing) this.stopAllAlarms();
                else if (running) this.pauseTimer(running.id);
            });
            navigator.mediaSession.setActionHandler('stop', () => {
                if (ringing) this.stopAllAlarms();
                else if (running) this.pauseTimer(running.id);
            });
            navigator.mediaSession.setActionHandler('play', () => {
                const paused = this.timers.find(t => t.status === 'paused');
                if (paused) this.startTimer(paused.id);
            });
        } catch (_) {}
    }

    updateLibraryBadge() {
        if (!this.dom.libBtn) return;
        const hasRunning = this.hasRunningTimers();
        const hasRinging = this.hasRingingTimers();
        this.dom.libBtn.classList.toggle('has-running-timer', hasRunning && !hasRinging);
        this.dom.libBtn.classList.toggle('has-ringing-timer', hasRinging);
    }

    updateAlarmBanner() {
        if (!this.dom.alarmBanner) return;
        const ringing = this.timers.filter(t => t.status === 'ringing');
        if (ringing.length === 0) {
            this.dom.alarmBanner.classList.add('hidden');
            return;
        }
        if (this.dom.alarmTitle) {
            this.dom.alarmTitle.textContent = ringing.length === 1
                ? ringing[0].name
                : `${ringing.length} Timers Complete`;
        }
        if (this.dom.alarmSub) {
            this.dom.alarmSub.textContent = ringing.length === 1
                ? `${this.formatDuration(ringing[0].durationMs)} finished`
                : ringing.map(t => t.name).join(', ');
        }
        this.dom.alarmBanner.classList.remove('hidden');
    }

    formatDuration(ms) {
        const totalSec = Math.max(0, Math.ceil(ms / 1000));
        const hrs = Math.floor(totalSec / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const secs = totalSec % 60;
        const pad = (n) => String(n).padStart(2, '0');
        if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
        return `${pad(mins)}:${pad(secs)}`;
    }

    escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    updateTickDOM() {
        if (!this.dom.list) return;
        const rows = this.dom.list.querySelectorAll('.timer-item[data-timer-id]');
        rows.forEach(row => {
            const id = row.getAttribute('data-timer-id');
            const t = this.timers.find(item => item.id === id);
            if (!t) return;
            const timeEl = row.querySelector('.timer-countdown');
            const barEl = row.querySelector('.timer-progress-fill');
            if (timeEl) {
                timeEl.textContent = this.formatDuration(t.remainingMs);
            }
            if (barEl) {
                const pct = t.durationMs > 0 ? Math.max(0, Math.min(100, (t.remainingMs / t.durationMs) * 100)) : 0;
                barEl.style.width = `${pct}%`;
            }
        });
    }

    render() {
        if (!this.dom.list) return;
        this.dom.list.innerHTML = '';

        if (this.timers.length === 0) {
            const emptyEl = window.fluxUI
                ? window.fluxUI.createTemplate('emptyState', { message: 'No timers yet. Tap a preset or + New Timer.' })
                : null;
            if (emptyEl) this.dom.list.appendChild(emptyEl);
            else this.dom.list.innerHTML = '<div class="empty-state">No timers yet. Tap a preset or + New Timer.</div>';
            this.updateLibraryBadge();
            return;
        }

        this.timers.forEach(t => {
            const pct = t.durationMs > 0 ? Math.max(0, Math.min(100, (t.remainingMs / t.durationMs) * 100)) : 0;
            const formattedRemaining = this.formatDuration(t.remainingMs);
            const item = window.fluxUI.createTemplate('timerItem', {
                timer: t,
                formattedRemaining,
                pct
            });

            const toggleBtn = item.querySelector('[data-flux-action="toggle"], .timer-play-btn');
            if (toggleBtn) {
                toggleBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (t.status === 'ringing') {
                        this.stopAllAlarms();
                    } else if (t.status === 'running') {
                        this.pauseTimer(t.id);
                    } else {
                        this.startTimer(t.id);
                    }
                });
            }

            const resetBtn = item.querySelector('[data-flux-action="reset"], .timer-reset-btn');
            if (resetBtn) {
                resetBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.resetTimer(t.id);
                });
            }

            const renameBtn = item.querySelector('[data-flux-action="rename"], .rename');
            if (renameBtn) {
                renameBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.renameTimer(t.id);
                });
            }

            const deleteBtn = item.querySelector('[data-flux-action="delete"], .delete');
            if (deleteBtn) {
                deleteBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.deleteTimer(t.id);
                });
            }

            this.dom.list.appendChild(item);
        });

        this.updateLibraryBadge();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.fluxTimers = new FluxTimerManager();
});
