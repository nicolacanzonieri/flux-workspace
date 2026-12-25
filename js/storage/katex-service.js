/**
 * @object FluxKatexService
 * @description Loads KaTeX base styles and lazily embeds only the WOFF2 @font-face rules
 * actually referenced by a rendered formula inside SVG foreignObject elements.
 */
const FluxKatexService = {
    katexStyles: "",
    katexBaseCSS: "",
    katexFontFaces: [],
    katexClassRules: [],

    /**
     * @method loadExternalStyles
     * @description Fetches CSS content (like KaTeX) to inject into SVG rendering later.
     */
    async loadExternalStyles() {
        try {
            const response = await fetch('lib/katex/katex.min.css');
            if (!response.ok) return;
            const css = await response.text();

            // Extract @font-face metadata for lazy, per-formula font injection
            const fontFaces = [];
            const fontFaceRegex = /@font-face\s*\{[^}]*\}/g;
            let ffMatch;
            while ((ffMatch = fontFaceRegex.exec(css)) !== null) {
                const block = ffMatch[0];
                const famMatch = block.match(/font-family\s*:\s*([^;}]+)/i);
                const weightMatch = block.match(/font-weight\s*:\s*([^;}]+)/i);
                const styleMatch = block.match(/font-style\s*:\s*([^;}]+)/i);
                const w2Match = block.match(/url\((["']?)(fonts\/[^)"']+\.woff2)\1\)/);
                if (!famMatch || !w2Match) continue;

                const family = famMatch[1].replace(/['"]/g, '').trim();
                const rawWeight = weightMatch ? weightMatch[1].trim().toLowerCase() : 'normal';
                const weight = (rawWeight === 'bold' || rawWeight === '700' || parseInt(rawWeight, 10) >= 600) ? 'bold' : 'normal';
                const rawStyle = styleMatch ? styleMatch[1].trim().toLowerCase() : 'normal';
                const style = rawStyle === 'italic' ? 'italic' : 'normal';

                fontFaces.push({
                    family,
                    weight,
                    style,
                    woff2Path: w2Match[2],
                    rawBlock: block,
                    ruleCss: null,
                    pendingPromise: null
                });
            }

            // Strip @font-face rules from base layout CSS (~22 KB instead of ~450 KB)
            const baseCSS = css.replace(/@font-face\s*\{[^}]*\}/g, '');

            // Map KaTeX CSS selectors that specify KaTeX_* font-family
            const classRules = [];
            const ruleRegex = /([^{}]+)\{([^}]*)\}/g;
            let rMatch;
            while ((rMatch = ruleRegex.exec(baseCSS)) !== null) {
                const selectorText = rMatch[1];
                const bodyText = rMatch[2];
                const famMatch = bodyText.match(/font(?:-family)?\s*:[^;]*?(KaTeX_[A-Za-z0-9_]+)/i);
                if (!famMatch) continue;

                const family = famMatch[1];
                const branches = selectorText.split(',');
                for (const branch of branches) {
                    const cleaned = branch
                        .replace(/:not\([^)]*\)/g, '')
                        .replace(/::?[a-zA-Z0-9_-]+(?:\([^)]*\))?/g, '');
                    const classes = [];
                    const clsRegex = /\.([a-zA-Z0-9_-]+)/g;
                    let cMatch;
                    while ((cMatch = clsRegex.exec(cleaned)) !== null) {
                        if (cMatch[1] !== 'katex') {
                            classes.push(cMatch[1]);
                        }
                    }
                    classRules.push({ classes, family });
                }
            }

            this.katexFontFaces = fontFaces;
            this.katexClassRules = classRules;
            this.katexBaseCSS = baseCSS;
            this.katexStyles = baseCSS;
        } catch (e) {
            console.warn("Flux: Failed to load KaTeX styles.", e);
        }
    },

    async _loadKatexFontFace(face) {
        if (face.ruleCss) return face.ruleCss;
        if (face.pendingPromise) return face.pendingPromise;

        face.pendingPromise = (async () => {
            try {
                const fontRes = await fetch(`lib/katex/${face.woff2Path}`);
                if (!fontRes.ok) return '';
                const buf = await fontRes.arrayBuffer();
                const bytes = new Uint8Array(buf);
                let binary = '';
                const chunkSize = 0x8000;
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                }
                const dataUri = `data:font/woff2;base64,${btoa(binary)}`;
                face.ruleCss = face.rawBlock.replace(/src:[^;}]+(;|\})/, `src:url("${dataUri}") format("woff2")$1`);
                return face.ruleCss;
            } catch (_) {
                return '';
            } finally {
                face.pendingPromise = null;
            }
        })();

        return face.pendingPromise;
    },

    async getKatexStylesForHtml(html) {
        if (!this.katexBaseCSS) {
            await this.loadExternalStyles();
        }
        if (!this.katexBaseCSS) return '';
        if (!html || !html.includes('katex')) {
            return '';
        }

        // Collect all CSS classes present in the rendered HTML
        const classSet = new Set();
        const clsAttrRegex = /class\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let m;
        while ((m = clsAttrRegex.exec(html)) !== null) {
            const val = m[1] !== undefined ? m[1] : m[2];
            const parts = val.split(/\s+/);
            for (let i = 0; i < parts.length; i++) {
                if (parts[i]) classSet.add(parts[i]);
            }
        }

        // Match only font families actually referenced by classes/styles in this formula
        const usedFamilies = new Set(['KaTeX_Main']);
        for (let i = 0; i < this.katexClassRules.length; i++) {
            const rule = this.katexClassRules[i];
            if (rule.classes.length === 0) {
                usedFamilies.add(rule.family);
                continue;
            }
            let allMatch = true;
            for (let j = 0; j < rule.classes.length; j++) {
                if (!classSet.has(rule.classes[j])) {
                    allMatch = false;
                    break;
                }
            }
            if (allMatch) {
                usedFamilies.add(rule.family);
            }
        }

        const inlineFamRegex = /KaTeX_[A-Za-z0-9_]+/g;
        while ((m = inlineFamRegex.exec(html)) !== null) {
            usedFamilies.add(m[0]);
        }

        const hasBoldSymbol = classSet.has('boldsymbol') || classSet.has('bm');
        const needsBold = hasBoldSymbol || classSet.has('mathbf') || classSet.has('textbf') ||
            /<(?:b|strong|h[1-6])\b/i.test(html) || /font-weight\s*:\s*(?:bold|[6-9]00)/i.test(html);
        const needsItalic = hasBoldSymbol || classSet.has('mathit') || classSet.has('textit') ||
            /<(?:i|em)\b/i.test(html) || /font-style\s*:\s*italic/i.test(html);

        const neededFaces = this.katexFontFaces.filter(face => {
            if (!usedFamilies.has(face.family)) return false;

            if (face.family === 'KaTeX_Math') {
                if (face.weight === 'bold') return hasBoldSymbol || (needsBold && classSet.has('mathnormal'));
                return true;
            }

            if (face.weight === 'bold' && face.style === 'italic') {
                return needsBold && needsItalic;
            }
            if (face.weight === 'bold') {
                return needsBold;
            }
            if (face.style === 'italic') {
                return needsItalic;
            }
            return true;
        });

        const fontRules = await Promise.all(neededFaces.map(face => this._loadKatexFontFace(face)));
        return `${this.katexBaseCSS}\n${fontRules.filter(Boolean).join('\n')}`;
    }
};

window.FluxKatexService = FluxKatexService;