/**
 * @object FluxMarkdownParser
 * @description Pure Markdown, HTML/XHTML sanitization, syntax highlighting, heading indexing,
 * and LaTeX preprocessing helpers extracted from FluxApp and FluxWhiteboard.
 */
const FluxMarkdownParser = {
    escapeHtml(str) {
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    },

    escapeXml(str) {
        if (!str) return "";
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    sanitizeLinkUrl(rawHref) {
        if (!rawHref || typeof rawHref !== 'string') return null;
        const trimmed = rawHref.trim();
        if (!trimmed || trimmed.startsWith('#')) return null;
        if (/^(https?:|mailto:|tel:)/i.test(trimmed)) return trimmed;
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;
        if (trimmed.startsWith('//')) return `https:${trimmed}`;
        if (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) return null;
        return `https://${trimmed}`;
    },

    /**
     * @method sanitizeHtmlToXhtml
     * @description Converts HTML5 output (from Marked/KaTeX) into strict well-formed XHTML
     * so SVG foreignObject XML parsing never fails on void tags (<br>, <hr>, <img>, <input>)
     * or named HTML entities.
     */
    sanitizeHtmlToXhtml(html) {
        if (!html) return "";
        const xmlSafe = html.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(`<!DOCTYPE html><html><body>${xmlSafe}</body></html>`, 'text/html');
            const serializer = new XMLSerializer();
            return Array.from(doc.body.childNodes)
                .filter(node => node.nodeType !== Node.COMMENT_NODE)
                .map(node => serializer.serializeToString(node))
                .join('');
        } catch (e) {
            return xmlSafe
                .replace(/<br\s*>/gi, '<br />')
                .replace(/<hr\s*>/gi, '<hr />')
                .replace(/<(img|input|col|wbr)([^>]*?)(?<!\/)>/gi, '<$1$2 />');
        }
    },

    /**
     * @method normalizeLatex
     * @description Pre-processes LaTeX code by unescaping entities and converting
     * common document environments (align, equation, etc.) to KaTeX-compatible ones.
     */
    normalizeLatex(tex) {
        if (!tex) return "";
        let clean = tex;

        // Unescape HTML entities that might have been escaped previously
        clean = clean.replace(/&amp;/g, '&')
                     .replace(/&lt;/g, '<')
                     .replace(/&gt;/g, '>')
                     .replace(/&quot;/g, '"')
                     .replace(/&#39;/g, "'");

        // Convert standard AMS document environments to KaTeX-supported blocks
        clean = clean.replace(/\\begin\{align\*?\}/g, '\\begin{aligned}')
                     .replace(/\\end\{align\*?\}/g, '\\end{aligned}')
                     .replace(/\\begin\{equation\*?\}/g, '\\begin{aligned}')
                     .replace(/\\end\{equation\*?\}/g, '\\end{aligned}')
                     .replace(/\\begin\{eqnarray\*?\}/g, '\\begin{aligned}')
                     .replace(/\\end\{eqnarray\*?\}/g, '\\end{aligned}')
                     .replace(/\\begin\{split\*?\}/g, '\\begin{aligned}')
                     .replace(/\\end\{split\*?\}/g, '\\end{aligned}')
                     .replace(/\\begin\{gather\*?\}/g, '\\begin{gathered}')
                     .replace(/\\end\{gather\*?\}/g, '\\end{gathered}')
                     .replace(/\\begin\{multline\*?\}/g, '\\begin{gathered}')
                     .replace(/\\end\{multline\*?\}/g, '\\end{gathered}');

        // Strip unsupported non-rendering commands often present in copied LaTeX
        clean = clean.replace(/\\label\{[^}]*\}/g, '')
                     .replace(/\\nonumber/g, '')
                     .replace(/\\notag/g, '');

        return clean.trim();
    },

    contentHasMath(content) {
        if (!content) return false;
        const withoutCode = content.replace(/(```[\s\S]*?```|`[^`\n]+`)/g, '');
        return /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\$[^\$\n]+?\$|\\\([\s\S]*?\\\)/.test(withoutCode);
    },

    findUnescapedToken(str, token, start, limit) {
        let j = start;
        while (j <= limit - token.length) {
            if (str[j] === '\\') {
                j += 2;
                continue;
            }
            if (str.startsWith(token, j)) {
                return j;
            }
            j++;
        }
        return -1;
    },

    findClosingMarker(str, marker, start, limit, checkBoundary = false) {
        const mLen = marker.length;
        let j = start;
        while (j <= limit - mLen) {
            if (str[j] === '\\') {
                j += 2;
                continue;
            }
            if (str.startsWith(marker, j) && j > start && !/\s/.test(str[j - 1])) {
                if (!checkBoundary || j + mLen >= str.length || !/[a-zA-Z0-9]/.test(str[j + mLen])) {
                    return j;
                }
            }
            j++;
        }
        return -1;
    },

    findClosingSingleMarker(str, ch, start, limit, checkBoundary = false) {
        let j = start;
        while (j < limit) {
            if (str[j] === '\\') {
                j += 2;
                continue;
            }
            if (str[j] === ch && str[j + 1] === ch) {
                j += 2;
                continue;
            }
            if (str[j] === ch && j > start && !/\s/.test(str[j - 1])) {
                if (!checkBoundary || j + 1 >= str.length || !/[a-zA-Z0-9]/.test(str[j + 1])) {
                    return j;
                }
            }
            j++;
        }
        return -1;
    },

    highlightMarkdown(text, allowBlock = true) {
        if (!text) return '';
        const normalized = text.replace(/\r\n?/g, '\n');
        let out = '';
        let i = 0;
        const len = normalized.length;

        while (i < len) {
            const ch = normalized[i];

            // 1. Backslash sequences: \[...\], \(...\), or escaped characters
            if (ch === '\\' && i + 1 < len) {
                const next = normalized[i + 1];
                if (next === '[') {
                    const closeIdx = normalized.indexOf('\\]', i + 2);
                    if (closeIdx !== -1) {
                        out += `<span class="md-hl-formula">${FluxMarkdownParser.escapeHtml(normalized.slice(i, closeIdx + 2))}</span>`;
                        i = closeIdx + 2;
                        continue;
                    }
                } else if (next === '(') {
                    const closeIdx = normalized.indexOf('\\)', i + 2);
                    if (closeIdx !== -1) {
                        out += `<span class="md-hl-formula">${FluxMarkdownParser.escapeHtml(normalized.slice(i, closeIdx + 2))}</span>`;
                        i = closeIdx + 2;
                        continue;
                    }
                }
                out += FluxMarkdownParser.escapeHtml(normalized.slice(i, i + 2));
                i += 2;
                continue;
            }

            // 2. Fenced code block ```...```
            if (allowBlock && normalized.startsWith('```', i) && (i === 0 || normalized[i - 1] === '\n')) {
                const closeIdx = normalized.indexOf('```', i + 3);
                if (closeIdx !== -1) {
                    out += `<span class="md-hl-code">${FluxMarkdownParser.escapeHtml(normalized.slice(i, closeIdx + 3))}</span>`;
                    i = closeIdx + 3;
                    continue;
                }
            }

            // 3. Inline code `...`
            if (ch === '`') {
                const lineEnd = normalized.indexOf('\n', i + 1);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = normalized.indexOf('`', i + 1);
                if (closeIdx !== -1 && closeIdx < limit) {
                    out += `<span class="md-hl-code">${FluxMarkdownParser.escapeHtml(normalized.slice(i, closeIdx + 1))}</span>`;
                    i = closeIdx + 1;
                    continue;
                }
            }

            // 4. Headings (# ... up to ###### ...), Table Separators, Horizontal Rules & Blockquotes
            if (allowBlock && (i === 0 || normalized[i - 1] === '\n')) {
                const headingMatch = normalized.slice(i).match(/^[ \t]{0,3}#{1,6}(?=[ \t]|$)[^\n]*/);
                if (headingMatch) {
                    const line = headingMatch[0];
                    out += `<span class="md-hl-heading">${FluxMarkdownParser.highlightMarkdown(line, false)}</span>`;
                    i += line.length;
                    continue;
                }
                const tableSepMatch = normalized.slice(i).match(/^[ \t]{0,3}(?:\|[ \t]*:?-+:?[ \t]*\|(?:[ \t]*:?-+:?[ \t]*\|?)*|:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?)[ \t]*(?=\n|$)/);
                if (tableSepMatch) {
                    const line = tableSepMatch[0];
                    out += line.replace(/(\|)|([:\-]+)/g, (_, pipe, sep) =>
                        pipe ? '<span class="md-hl-table-pipe">|</span>' : `<span class="md-hl-table-sep">${sep}</span>`
                    );
                    i += line.length;
                    continue;
                }
                const hrMatch = normalized.slice(i).match(/^[ \t]{0,3}(?:---+|===+|\*\*\*+|___+)[ \t]*(?=\n|$)/);
                if (hrMatch) {
                    const line = hrMatch[0];
                    out += `<span class="md-hl-hr">${FluxMarkdownParser.escapeHtml(line)}</span>`;
                    i += line.length;
                    continue;
                }
                const quoteMatch = normalized.slice(i).match(/^[ \t]{0,3}>[^\n]*/);
                if (quoteMatch) {
                    const line = quoteMatch[0];
                    out += `<span class="md-hl-quote">${FluxMarkdownParser.highlightMarkdown(line, false)}</span>`;
                    i += line.length;
                    continue;
                }
            }

            // 5. Display math $$...$$
            if (ch === '$' && normalized[i + 1] === '$') {
                const closeIdx = FluxMarkdownParser.findUnescapedToken(normalized, '$$', i + 2, len);
                if (closeIdx !== -1) {
                    out += `<span class="md-hl-formula">${FluxMarkdownParser.escapeHtml(normalized.slice(i, closeIdx + 2))}</span>`;
                    i = closeIdx + 2;
                    continue;
                }
            }

            // 6. Inline math $...$
            if (ch === '$') {
                const lineEnd = normalized.indexOf('\n', i + 1);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = FluxMarkdownParser.findUnescapedToken(normalized, '$', i + 1, limit);
                if (closeIdx !== -1 && closeIdx > i + 1) {
                    out += `<span class="md-hl-formula">${FluxMarkdownParser.escapeHtml(normalized.slice(i, closeIdx + 1))}</span>`;
                    i = closeIdx + 1;
                    continue;
                }
            }

            // 7. HTML formatting tags (<u>, <ins>, <b>, <strong>, <i>, <em>, <del>, <s>)
            if (ch === '<') {
                const tagMatch = normalized.slice(i).match(/^(<(u|ins|b|strong|i|em|del|s)\b[^>]*>)([\s\S]*?)(<\/\2>)/i);
                if (tagMatch) {
                    const tagName = tagMatch[2].toLowerCase();
                    let cls = 'md-hl-underline';
                    if (tagName === 'b' || tagName === 'strong') cls = 'md-hl-bold';
                    else if (tagName === 'i' || tagName === 'em') cls = 'md-hl-italic';
                    else if (tagName === 'del' || tagName === 's') cls = 'md-hl-strike';
                    out += `<span class="${cls}">${FluxMarkdownParser.escapeHtml(tagMatch[1])}${FluxMarkdownParser.highlightMarkdown(tagMatch[3], false)}${FluxMarkdownParser.escapeHtml(tagMatch[4])}</span>`;
                    i += tagMatch[0].length;
                    continue;
                }
            }

            // 7b. Strikethrough ~~...~~
            if (normalized.startsWith('~~', i) && i + 2 < len && !/\s/.test(normalized[i + 2])) {
                const lineEnd = normalized.indexOf('\n', i + 2);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = FluxMarkdownParser.findClosingMarker(normalized, '~~', i + 2, limit);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 2, closeIdx);
                    out += `<span class="md-hl-strike">~~${FluxMarkdownParser.highlightMarkdown(inner, false)}~~</span>`;
                    i = closeIdx + 2;
                    continue;
                }
            }

            // 7c. Markdown Links [label](url)
            if (ch === '[') {
                const linkMatch = normalized.slice(i).match(/^\[([^\]\n]+)\]\(([^)\n]+)\)/);
                if (linkMatch) {
                    out += `<span class="md-hl-link">${FluxMarkdownParser.escapeHtml(linkMatch[0])}</span>`;
                    i += linkMatch[0].length;
                    continue;
                }
            }

            // 8. Bold + Italic (***...*** or ___...___)
            if (normalized.startsWith('***', i) && i + 3 < len && !/\s/.test(normalized[i + 3])) {
                const lineEnd = normalized.indexOf('\n', i + 3);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = FluxMarkdownParser.findClosingMarker(normalized, '***', i + 3, limit);
                if (closeIdx !== -1) {
                    out += `<span class="md-hl-bold-italic">${FluxMarkdownParser.escapeHtml(normalized.slice(i, closeIdx + 3))}</span>`;
                    i = closeIdx + 3;
                    continue;
                }
            }

            if (normalized.startsWith('___', i) && (i === 0 || !/[a-zA-Z0-9]/.test(normalized[i - 1])) && i + 3 < len && !/\s/.test(normalized[i + 3])) {
                const lineEnd = normalized.indexOf('\n', i + 3);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = FluxMarkdownParser.findClosingMarker(normalized, '___', i + 3, limit, true);
                if (closeIdx !== -1) {
                    out += `<span class="md-hl-bold-italic">${FluxMarkdownParser.escapeHtml(normalized.slice(i, closeIdx + 3))}</span>`;
                    i = closeIdx + 3;
                    continue;
                }
            }

            // 9. Bold (**...** or __...__)
            if (normalized.startsWith('**', i) && i + 2 < len && !/\s/.test(normalized[i + 2])) {
                const lineEnd = normalized.indexOf('\n', i + 2);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = FluxMarkdownParser.findClosingMarker(normalized, '**', i + 2, limit);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 2, closeIdx);
                    out += `<span class="md-hl-bold">**${FluxMarkdownParser.highlightMarkdown(inner, false)}**</span>`;
                    i = closeIdx + 2;
                    continue;
                }
            }

            if (normalized.startsWith('__', i) && (i === 0 || !/[a-zA-Z0-9]/.test(normalized[i - 1])) && i + 2 < len && !/\s/.test(normalized[i + 2])) {
                const lineEnd = normalized.indexOf('\n', i + 2);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = FluxMarkdownParser.findClosingMarker(normalized, '__', i + 2, limit, true);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 2, closeIdx);
                    out += `<span class="md-hl-bold">__${FluxMarkdownParser.highlightMarkdown(inner, false)}__</span>`;
                    i = closeIdx + 2;
                    continue;
                }
            }

            // 10. Italic (*...* or _..._)
            if (ch === '*' && normalized[i + 1] !== '*' && i + 1 < len && !/\s/.test(normalized[i + 1])) {
                const lineEnd = normalized.indexOf('\n', i + 1);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = FluxMarkdownParser.findClosingSingleMarker(normalized, '*', i + 1, limit, false);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 1, closeIdx);
                    out += `<span class="md-hl-italic">*${FluxMarkdownParser.highlightMarkdown(inner, false)}*</span>`;
                    i = closeIdx + 1;
                    continue;
                }
            }

            if (ch === '_' && normalized[i + 1] !== '_' && (i === 0 || !/[a-zA-Z0-9]/.test(normalized[i - 1])) && i + 1 < len && !/\s/.test(normalized[i + 1])) {
                const lineEnd = normalized.indexOf('\n', i + 1);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = FluxMarkdownParser.findClosingSingleMarker(normalized, '_', i + 1, limit, true);
                if (closeIdx !== -1) {
                    const inner = normalized.slice(i + 1, closeIdx);
                    out += `<span class="md-hl-italic">_${FluxMarkdownParser.highlightMarkdown(inner, false)}_</span>`;
                    i = closeIdx + 1;
                    continue;
                }
            }

            // 11. Table Pipe Delimiter or Plain Character
            if (allowBlock && ch === '|') {
                out += '<span class="md-hl-table-pipe">|</span>';
                i++;
                continue;
            }
            out += FluxMarkdownParser.escapeHtml(ch);
            i++;
        }

        if (allowBlock && normalized.endsWith('\n')) {
            out += '\u200b';
        }

        return out;
    },

    parseMarkdownHeadings(text) {
        if (!text) return [];
        const headings = [];
        let fenceChar = null;
        let fenceLen = 0;
        let pos = 0;

        while (pos <= text.length) {
            const nlIdx = text.indexOf('\n', pos);
            const lineEnd = nlIdx === -1 ? text.length : nlIdx;
            let line = text.slice(pos, lineEnd);
            if (line.endsWith('\r')) {
                line = line.slice(0, -1);
            }

            if (fenceChar) {
                const closeFenceRx = new RegExp(`^[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
                if (closeFenceRx.test(line)) {
                    fenceChar = null;
                    fenceLen = 0;
                }
            } else {
                const openFenceMatch = line.match(/^[ \t]{0,3}(`{3,}|~{3,})([^`]*)$/);
                if (openFenceMatch && !(openFenceMatch[1][0] === '`' && openFenceMatch[2].includes('`'))) {
                    fenceChar = openFenceMatch[1][0];
                    fenceLen = openFenceMatch[1].length;
                } else {
                    const headingMatch = line.match(/^([ \t]{0,3})(#{1,3})(?:[ \t]+(.*)|[ \t]*)$/);
                    if (headingMatch) {
                        const level = headingMatch[2].length;
                        const prefixMatch = line.match(/^[ \t]{0,3}#{1,3}[ \t]*/);
                        const textStart = pos + (prefixMatch ? prefixMatch[0].length : 0);
                        const rawTitle = (headingMatch[3] || '').replace(/[ \t]+#+[ \t]*$/, '').trim();
                        if (rawTitle.length > 0) {
                            headings.push({
                                level,
                                title: rawTitle,
                                lineStart: pos,
                                textStart,
                                lineEnd
                            });
                        }
                    }
                }
            }

            if (nlIdx === -1) break;
            pos = nlIdx + 1;
        }

        return headings;
    },

    parseMarkdownBlocks(content) {
        if (window.marked && typeof window.marked.setOptions === 'function') {
            window.marked.setOptions({ breaks: true, gfm: true });
        }
        const html = window.marked ? window.marked.parse(content) : `<p>${FluxMarkdownParser.escapeXml(content)}</p>`;
        const doc = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${html}</body></html>`, 'text/html');

        const collectInlineRuns = (node, style, outRuns) => {
            if (!node) return;
            if (node.nodeType === Node.TEXT_NODE) {
                const raw = node.nodeValue || '';
                if (raw.length > 0) {
                    const normalized = raw.replace(/\r\n?/g, '\n').replace(/[ \t\n]+/g, ' ');
                    outRuns.push({ type: 'text', text: normalized, style: { ...style } });
                }
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return;

            const tag = node.tagName.toLowerCase();
            if (tag === 'br') {
                outRuns.push({ type: 'br' });
                return;
            }
            if (tag === 'input' && node.type === 'checkbox') {
                return;
            }

            const nextStyle = { ...style };
            if (tag === 'strong' || tag === 'b') nextStyle.bold = true;
            else if (tag === 'em' || tag === 'i') nextStyle.italic = true;
            else if (tag === 'u' || tag === 'ins') nextStyle.underline = true;
            else if (tag === 'del' || tag === 's') nextStyle.strike = true;
            else if (tag === 'code') nextStyle.code = true;
            else if (tag === 'a') {
                const safeHref = FluxMarkdownParser.sanitizeLinkUrl(node.getAttribute('href') || '');
                if (safeHref) {
                    nextStyle.link = true;
                    nextStyle.href = safeHref;
                    nextStyle.underline = true;
                }
            }

            for (let i = 0; i < node.childNodes.length; i++) {
                collectInlineRuns(node.childNodes[i], nextStyle, outRuns);
            }
        };

        const extractListBlock = (listEl) => {
            const ordered = listEl.tagName.toLowerCase() === 'ol';
            const start = parseInt(listEl.getAttribute('start') || '1', 10) || 1;
            const items = [];
            const children = Array.from(listEl.children).filter(c => c.tagName && c.tagName.toLowerCase() === 'li');
            for (let i = 0; i < children.length; i++) {
                const li = children[i];
                const checkbox = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
                const isTask = !!checkbox;
                const isChecked = isTask && checkbox.checked;

                const runs = [];
                const nestedLists = [];
                for (let c = 0; c < li.childNodes.length; c++) {
                    const child = li.childNodes[c];
                    if (child.nodeType === Node.ELEMENT_NODE) {
                        const cTag = child.tagName.toLowerCase();
                        if (cTag === 'ul' || cTag === 'ol') {
                            nestedLists.push(extractListBlock(child));
                            continue;
                        }
                    }
                    collectInlineRuns(child, {}, runs);
                }
                items.push({ isTask, isChecked, runs, nestedLists });
            }
            return { type: 'list', ordered, start, items };
        };

        const extractBlocks = (container) => {
            const blocks = [];
            const children = Array.from(container.childNodes);
            for (let idx = 0; idx < children.length; idx++) {
                const node = children[idx];
                if (node.nodeType === Node.TEXT_NODE) {
                    const txt = (node.nodeValue || '').trim();
                    if (!txt) continue;
                    blocks.push({
                        type: 'paragraph',
                        runs: [{ type: 'text', text: txt.replace(/\r\n?/g, '\n').replace(/[ \t\n]+/g, ' '), style: {} }]
                    });
                    continue;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) continue;

                const tag = node.tagName.toLowerCase();
                if (tag === 'p') {
                    const runs = [];
                    collectInlineRuns(node, {}, runs);
                    blocks.push({ type: 'paragraph', runs });
                } else if (/^h[1-6]$/.test(tag)) {
                    const level = parseInt(tag[1], 10);
                    const runs = [];
                    collectInlineRuns(node, { bold: true }, runs);
                    blocks.push({ type: 'heading', level, runs });
                } else if (tag === 'ul' || tag === 'ol') {
                    blocks.push(extractListBlock(node));
                } else if (tag === 'blockquote') {
                    blocks.push({ type: 'blockquote', blocks: extractBlocks(node) });
                } else if (tag === 'pre') {
                    const codeText = (node.textContent || '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
                    blocks.push({ type: 'codeblock', rawLines: codeText.split('\n') });
                } else if (tag === 'table') {
                    const rows = [];
                    const extractTrs = (sectionEl, forceHeader) => {
                        const trs = Array.from(sectionEl.children).filter(c => c.tagName && c.tagName.toLowerCase() === 'tr');
                        for (let r = 0; r < trs.length; r++) {
                            const tr = trs[r];
                            const cellEls = Array.from(tr.children).filter(c => {
                                const ct = c.tagName && c.tagName.toLowerCase();
                                return ct === 'th' || ct === 'td';
                            });
                            if (cellEls.length === 0) continue;
                            const isHeader = forceHeader || cellEls.every(c => c.tagName.toLowerCase() === 'th');
                            const cells = cellEls.map(cellEl => {
                                const rawAlign = (cellEl.style && cellEl.style.textAlign) || cellEl.getAttribute('align') || 'left';
                                const align = (rawAlign === 'center' || rawAlign === 'right') ? rawAlign : 'left';
                                const runs = [];
                                collectInlineRuns(cellEl, isHeader ? { bold: true } : {}, runs);
                                return { align, runs };
                            });
                            rows.push({ isHeader, cells });
                        }
                    };
                    for (let c = 0; c < node.children.length; c++) {
                        const child = node.children[c];
                        const cTag = child.tagName ? child.tagName.toLowerCase() : '';
                        if (cTag === 'thead') extractTrs(child, true);
                        else if (cTag === 'tbody' || cTag === 'tfoot') extractTrs(child, false);
                        else if (cTag === 'tr') extractTrs({ children: [child] }, false);
                    }
                    if (rows.length > 0) {
                        blocks.push({ type: 'table', rows });
                    }
                } else if (tag === 'hr') {
                    blocks.push({ type: 'hr' });
                } else {
                    const runs = [];
                    collectInlineRuns(node, {}, runs);
                    if (runs.length > 0) {
                        blocks.push({ type: 'paragraph', runs });
                    }
                }
            }
            return blocks;
        };

        return extractBlocks(doc.body);
    }
};

window.FluxMarkdownParser = FluxMarkdownParser;