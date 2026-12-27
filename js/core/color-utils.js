/**
 * @object FluxColorUtils
 * @description Pure color conversion utilities (HSV <-> HEX).
 */
const FluxColorUtils = {
    hsvToHex(h, s, v) {
        const c = v * s;
        const hh = (((h % 360) + 360) % 360) / 60;
        const x = c * (1 - Math.abs((hh % 2) - 1));
        const m = v - c;
        let r = 0, g = 0, b = 0;
        if (hh >= 0 && hh < 1) { r = c; g = x; b = 0; }
        else if (hh >= 1 && hh < 2) { r = x; g = c; b = 0; }
        else if (hh >= 2 && hh < 3) { r = 0; g = c; b = x; }
        else if (hh >= 3 && hh < 4) { r = 0; g = x; b = c; }
        else if (hh >= 4 && hh < 5) { r = x; g = 0; b = c; }
        else { r = c; g = 0; b = x; }
        const toHex = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    },

    hexToHsv(hex) {
        if (!hex || typeof hex !== 'string') return null;
        let clean = hex.trim().replace(/^#/, '');
        if (clean.length === 3) {
            clean = clean.split('').map(ch => ch + ch).join('');
        }
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
        const r = parseInt(clean.slice(0, 2), 16) / 255;
        const g = parseInt(clean.slice(2, 4), 16) / 255;
        const b = parseInt(clean.slice(4, 6), 16) / 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const d = max - min;
        let h = 0;
        if (d !== 0) {
            if (max === r) h = 60 * (((g - b) / d) % 6);
            else if (max === g) h = 60 * (((b - r) / d) + 2);
            else h = 60 * (((r - g) / d) + 4);
        }
        if (h < 0) h += 360;
        const s = max === 0 ? 0 : d / max;
        const v = max;
        return { h, s, v, hex: `#${clean.toLowerCase()}` };
    }
};

window.FluxColorUtils = FluxColorUtils;