/**
 * @object FluxRichEditorCodec
 * @description Bidirectional, error-proof, cached codec converting between canonical
 * Markdown + LaTeX (stored in element.content) and clean semantic HTML for the
 * unified WYSIWYG rich text editor. Also handles safe HTML paste sanitization.
 */
const FluxRichEditorCodec = {
    _katexCache: new Map(),
    _KATEX_CACHE_MAX: 250,

    _getMacros() {
        if (typeof FluxWhiteboard !== 'undefined' && FluxWhiteboard.KATEX_MACROS) {
            return FluxWhiteboard.KATEX_MACROS;
        }
        return {};
    },

    /**
     * Renders a LaTeX expression to HTML via KaTeX with bounded caching and zero throws.
     */
    renderKatex(rawTex, displayMode = false) {
        const cleanTex = (typeof FluxMarkdownParser !== 'undefined' && FluxMarkdownParser.normalizeLatex)
            ? FluxMarkdownParser.normalizeLatex(rawTex || '')
            : String(rawTex || '').trim();

        if (!cleanTex) {
            return '<span class="re-math-empty">∅</span>';
        }

        const cacheKey = `${displayMode ? 'D' : 'I'}:${cleanTex}`;
        const cached = this._katexCache.get(cacheKey);
        if (cached !== undefined) {
            return cached;
        }

        let html = '';
        if (window.katex && typeof window.katex.renderToString === 'function') {
            try {
                html = window.katex.renderToString(cleanTex, {
                    displayMode: !!displayMode,
                    throwOnError: false,
                    errorColor: '#ff4757',
                    strict: false,
                    trust: false,
                    macros: this._getMacros()
                });
            } catch (_) {
                html = `<span class="re-math-fallback">${this._escapeHtml(cleanTex)}</span>`;
            }
        } else {
            html = `<span class="re-math-fallback">${this._escapeHtml(cleanTex)}</span>`;
        }

        if (this._katexCache.size >= this._KATEX_CACHE_MAX) {
            const firstKey = this._katexCache.keys().next().value;
            this._katexCache.delete(firstKey);
        }
        this._katexCache.set(cacheKey, html);
        return html;
    },

    _escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    _sanitizeUrl(href) {
        if (typeof FluxMarkdownParser !== 'undefined' && FluxMarkdownParser.sanitizeLinkUrl) {
            return FluxMarkdownParser.sanitizeLinkUrl(href);
        }
        if (!href || typeof href !== 'string') return null;
        const trimmed = href.trim();
        if (!trimmed || trimmed.startsWith('#')) return null;
        if (/^(https?:|mailto:|tel:)/i.test(trimmed)) return trimmed;
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;
        if (trimmed.startsWith('//')) return `https:${trimmed}`;
        if (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) return null;
        return `https://${trimmed}`;
    },

    /**
     * Single-pass O(n) extractor for code spans/blocks and LaTeX math delimiters.
     * Avoids regex lookbehind (for older WebKit/Safari safety) and backtracking.
     */
    _extractProtectedRegions(source) {
        const codeTokens = [];
        const displayMath = [];
        const inlineMath = [];
        let out = '';
        const len = source.length;
        let i = 0;

        const sepRx = /^[ \t]*(?:>[ \t]?)*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+\|?[ \t]*$/;
        const isTableLine = (idx) => {
            const ls = source.lastIndexOf('\n', idx - 1) + 1;
            let le = source.indexOf('\n', idx);
            if (le === -1) le = len;
            const ln = source.slice(ls, le);
            if (!ln.includes('|')) return false;
            if (/^[ \t]*(?:>[ \t]?)*\|/.test(ln)) return true;
            if (sepRx.test(ln)) return true;
            if (le < len) {
                let nle = source.indexOf('\n', le + 1);
                if (nle === -1) nle = len;
                if (sepRx.test(source.slice(le + 1, nle))) return true;
            }
            let scanLs = ls;
            let steps = 0;
            while (scanLs > 0 && steps < 20) {
                const prevLs = source.lastIndexOf('\n', scanLs - 2) + 1;
                const prevLine = source.slice(prevLs, scanLs - 1);
                if (!prevLine.includes('|')) break;
                if (sepRx.test(prevLine) || /^[ \t]*(?:>[ \t]?)*\|/.test(prevLine)) return true;
                scanLs = prevLs;
                steps++;
            }
            return false;
        };

        const stripBqFromTex = (tex, depth) => {
            if (!depth) return tex;
            return tex.split('\n').map((ln, idx) => {
                if (idx === 0) return ln;
                let s = ln;
                for (let d = 0; d < depth; d++) {
                    const m = s.match(/^[ \t]*>[ \t]?/);
                    if (m) s = s.slice(m[0].length);
                    else break;
                }
                return s;
            }).join('\n');
        };

        const emitDisplayMath = (rawTex, startIdx, endIdx) => {
            const ls = source.lastIndexOf('\n', startIdx - 1) + 1;
            const prefixBefore = source.slice(ls, startIdx);
            const le = source.indexOf('\n', endIdx);
            const suffixAfter = source.slice(endIdx, le === -1 ? len : le);
            const inSameLine = source.slice(startIdx, endIdx).indexOf('\n') === -1;

            if (inSameLine && isTableLine(startIdx)) {
                const cleaned = rawTex.replace(/\r?\n+/g, ' ').trim();
                if (cleaned) {
                    const tok = `FLXIMATH${inlineMath.length}Z`;
                    inlineMath.push(cleaned);
                    out += tok;
                    return;
                }
            }

            const bqMatch = prefixBefore.match(/^((?:[ \t]*>[ \t]?)+)/);
            const bqDepth = bqMatch ? (bqMatch[1].match(/>/g) || []).length : 0;
            const bqPrefix = bqMatch ? bqMatch[1].replace(/[ \t]+$/, '') + ' ' : '';
            const afterBq = bqMatch ? prefixBefore.slice(bqMatch[1].length) : prefixBefore;
            const isListPrefix = /^(?:[ \t]*(?:[-*+]|\d+\.)[ \t]+)$/.test(afterBq);
            const isOnlyPrefix = afterBq.trim() === '';
            const isOnlySuffix = suffixAfter.trim() === '';

            const cleaned = stripBqFromTex(rawTex, bqDepth).trim();
            const tok = `FLXDMATH${displayMath.length}Z`;
            displayMath.push(cleaned);

            if (bqDepth > 0) {
                if ((isOnlyPrefix || isListPrefix) && isOnlySuffix) {
                    out += tok;
                } else {
                    const lead = isOnlyPrefix ? '' : `\n${bqPrefix}\n${bqPrefix}`;
                    const trail = isOnlySuffix ? '' : `\n${bqPrefix}\n${bqPrefix}`;
                    out += `${lead}${tok}${trail}`;
                }
            } else if (isListPrefix) {
                out += tok;
            } else {
                out += `\n\n${tok}\n\n`;
            }
        };

        while (i < len) {
            const ch = source[i];
            const atLineStart = i === 0 || source[i - 1] === '\n';

            // 1. Fenced code block (``` or ~~~) at line start (including 1–3 leading spaces)
            if (atLineStart && (ch === '`' || ch === '~' || ch === ' ' || ch === '\t')) {
                let indentEnd = i;
                while (indentEnd < len && (source[indentEnd] === ' ' || source[indentEnd] === '\t') && indentEnd - i < 3) {
                    indentEnd++;
                }
                const fc = source[indentEnd];
                if (fc === '`' || fc === '~') {
                    let run = 0;
                    while (indentEnd + run < len && source[indentEnd + run] === fc) run++;
                    if (run >= 3) {
                        const nl = source.indexOf('\n', indentEnd + run);
                        const fenceInfo = nl === -1 ? source.slice(indentEnd + run) : source.slice(indentEnd + run, nl);
                        if (!(fc === '`' && fenceInfo.includes('`'))) {
                            const closeRx = new RegExp(`\\n[ \\t]{0,3}${fc}{${run},}[ \\t]*(?=\\n|$)`);
                            const searchStart = nl === -1 ? len : nl;
                            const rest = source.slice(searchStart);
                            const cm = rest.match(closeRx);
                            const endIdx = cm ? (searchStart + cm.index + cm[0].length) : len;
                            const token = `FLXCODE${codeTokens.length}Z`;
                            codeTokens.push(source.slice(i, endIdx));
                            out += token;
                            i = endIdx;
                            continue;
                        }
                    }
                }
            }

            // 2. Markdown link destination `](...)` — protect URLs containing `$`
            if (ch === ']' && source[i + 1] === '(') {
                let j = i + 2;
                let depth = 1;
                let inAngle = false;
                while (j < len) {
                    const cj = source[j];
                    if (cj === '\\' && j + 1 < len) {
                        j += 2;
                        continue;
                    }
                    if (cj === '\n' && source[j + 1] === '\n') break;
                    if (j === i + 2 && cj === '<') {
                        inAngle = true;
                        j++;
                        continue;
                    }
                    if (inAngle) {
                        if (cj === '>') inAngle = false;
                        j++;
                        continue;
                    }
                    if (cj === '(') depth++;
                    else if (cj === ')') {
                        depth--;
                        if (depth === 0) break;
                    }
                    j++;
                }
                if (depth === 0 && j < len && source[j] === ')') {
                    out += source.slice(i, j + 1);
                    i = j + 1;
                    continue;
                }
            }

            // 3. Inline code span (`...`)
            if (ch === '`') {
                let ticks = 0;
                while (i + ticks < len && source[i + ticks] === '`') ticks++;
                const opener = '`'.repeat(ticks);
                let j = i + ticks;
                let found = -1;
                while (j < len) {
                    if (source[j] === '`') {
                        let closeTicks = 0;
                        while (j + closeTicks < len && source[j + closeTicks] === '`') closeTicks++;
                        if (closeTicks === ticks) {
                            found = j;
                            break;
                        }
                        j += closeTicks;
                        continue;
                    }
                    if (source[j] === '\n' && source[j + 1] === '\n') break;
                    j++;
                }
                if (found !== -1) {
                    const token = `FLXCODE${codeTokens.length}Z`;
                    codeTokens.push(source.slice(i, found + ticks));
                    out += token;
                    i = found + ticks;
                    continue;
                }
                out += opener;
                i += ticks;
                continue;
            }

            // 4. Escaped characters (\$, \\, \[, \()
            if (ch === '\\' && i + 1 < len) {
                const next = source[i + 1];
                if (next === '[') {
                    const closeIdx = this._findUnescaped(source, '\\]', i + 2, len);
                    if (closeIdx !== -1) {
                        emitDisplayMath(source.slice(i + 2, closeIdx), i, closeIdx + 2);
                        i = closeIdx + 2;
                        continue;
                    }
                } else if (next === '(') {
                    const closeIdx = this._findUnescaped(source, '\\)', i + 2, len);
                    if (closeIdx !== -1) {
                        const rawTex = source.slice(i + 2, closeIdx);
                        if (rawTex.trim()) {
                            const token = `FLXIMATH${inlineMath.length}Z`;
                            inlineMath.push(rawTex.trim());
                            out += token;
                            i = closeIdx + 2;
                            continue;
                        }
                    }
                }
                out += source.slice(i, i + 2);
                i += 2;
                continue;
            }

            // 5. Display math $$...$$
            if (ch === '$' && source[i + 1] === '$') {
                const closeIdx = this._findUnescaped(source, '$$', i + 2, len);
                if (closeIdx !== -1) {
                    emitDisplayMath(source.slice(i + 2, closeIdx), i, closeIdx + 2);
                    i = closeIdx + 2;
                    continue;
                }
            }

            // 6. Inline math $...$
            if (ch === '$' && source[i + 1] !== '$') {
                const lineEnd = source.indexOf('\n', i + 1);
                const limit = lineEnd === -1 ? len : lineEnd;
                const closeIdx = this._findUnescaped(source, '$', i + 1, limit);
                if (closeIdx !== -1 && closeIdx > i + 1) {
                    const rawTex = source.slice(i + 1, closeIdx);
                    if (rawTex.trim()) {
                        const token = `FLXIMATH${inlineMath.length}Z`;
                        inlineMath.push(rawTex);
                        out += token;
                        i = closeIdx + 1;
                        continue;
                    }
                }
            }

            out += ch;
            i++;
        }

        // Restore code tokens before Marked parses markdown
        out = out.replace(/FLXCODE(\d+)Z/g, (_, idx) => codeTokens[Number(idx)] || '');
        return { text: out, displayMath, inlineMath };
    },

    _findUnescaped(str, token, start, limit) {
        let j = start;
        while (j <= limit - token.length) {
            if (str.startsWith(token, j)) {
                return j;
            }
            if (str[j] === '\\') {
                j += 2;
                continue;
            }
            j++;
        }
        return -1;
    },

    createMathNode(tex, displayMode, doc = document) {
        const cleanTex = String(tex || '').trim();
        const tag = displayMode ? 'div' : 'span';
        const el = doc.createElement(tag);
        el.className = displayMode ? 're-math-block' : 're-math-inline';
        el.setAttribute('contenteditable', 'false');
        el.setAttribute('data-tex', cleanTex);
        el.setAttribute('role', 'button');
        el.setAttribute('tabindex', '-1');
        el.innerHTML = this.renderKatex(cleanTex, displayMode);
        return el;
    },

    createTaskItem(checked, contentFragment, nestedLists, doc = document) {
        const li = doc.createElement('li');
        li.className = `re-task-item${checked ? ' is-checked' : ''}`;
        li.setAttribute('data-task', 'true');
        li.setAttribute('data-checked', checked ? 'true' : 'false');

        const checkWrap = doc.createElement('span');
        checkWrap.className = 're-task-check-wrap';
        checkWrap.setAttribute('contenteditable', 'false');

        const cb = doc.createElement('input');
        cb.type = 'checkbox';
        cb.className = 're-task-checkbox';
        cb.checked = !!checked;
        if (checked) cb.setAttribute('checked', 'checked');
        checkWrap.appendChild(cb);

        const textSpan = doc.createElement('span');
        textSpan.className = 're-task-text';
        if (contentFragment) {
            // Remove empty text nodes so <br> is properly inserted for empty items
            Array.from(contentFragment.childNodes).forEach(n => {
                if (n.nodeType === Node.TEXT_NODE && !n.nodeValue) n.remove();
            });
        }
        const hasContent = contentFragment && (
            contentFragment.textContent.length > 0 ||
            !!contentFragment.querySelector?.('.re-math-inline, br, code, a, strong, em, u, s')
        );
        if (hasContent) {
            textSpan.appendChild(contentFragment);
        } else {
            textSpan.appendChild(doc.createElement('br'));
        }

        li.appendChild(checkWrap);
        li.appendChild(textSpan);
        if (Array.isArray(nestedLists)) {
            nestedLists.forEach(nl => li.appendChild(nl));
        }
        return li;
    },

    createHrBlock(doc = document) {
        const wrap = doc.createElement('div');
        wrap.className = 're-hr-block';
        wrap.setAttribute('contenteditable', 'false');
        const hr = doc.createElement('hr');
        wrap.appendChild(hr);
        return wrap;
    },

    createTableWrap(headers, bodyRows, alignments = [], doc = document) {
        const wrap = doc.createElement('div');
        wrap.className = 're-table-wrap';
        const table = doc.createElement('table');
        table.className = 're-table';

        const colCount = Math.max(
            1,
            headers.length,
            ...bodyRows.map(r => r.length)
        );

        const thead = doc.createElement('thead');
        const htr = doc.createElement('tr');
        for (let c = 0; c < colCount; c++) {
            const th = doc.createElement('th');
            const align = alignments[c] || 'left';
            th.setAttribute('data-align', align);
            th.style.textAlign = align;
            const cellVal = headers[c];
            if (cellVal instanceof Node) {
                th.appendChild(cellVal);
            } else if (cellVal) {
                th.textContent = String(cellVal);
            } else {
                th.appendChild(doc.createElement('br'));
            }
            htr.appendChild(th);
        }
        thead.appendChild(htr);
        table.appendChild(thead);

        const tbody = doc.createElement('tbody');
        const rowsToBuild = bodyRows.length > 0 ? bodyRows : [new Array(colCount).fill('')];
        rowsToBuild.forEach(row => {
            const tr = doc.createElement('tr');
            for (let c = 0; c < colCount; c++) {
                const td = doc.createElement('td');
                const align = alignments[c] || 'left';
                td.setAttribute('data-align', align);
                td.style.textAlign = align;
                const cellVal = row[c];
                if (cellVal instanceof Node) {
                    td.appendChild(cellVal);
                } else if (cellVal) {
                    td.textContent = String(cellVal);
                } else {
                    td.appendChild(doc.createElement('br'));
                }
                tr.appendChild(td);
            }
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        return wrap;
    },

    /**
     * Converts Markdown + LaTeX string into a sanitized HTML string
     * ready to be placed inside the rich editor root.
     */
    markdownToHtml(markdown) {
        const raw = String(markdown || '').replace(/\r\n?/g, '\n');
        if (!raw.trim()) {
            return '<p><br></p>';
        }

        const { text, displayMath, inlineMath } = this._extractProtectedRegions(raw);

        if (window.marked && typeof window.marked.setOptions === 'function') {
            window.marked.setOptions({ breaks: true, gfm: true });
        }
        const parsedHtml = window.marked
            ? window.marked.parse(text)
            : `<p>${this._escapeHtml(text).replace(/\n/g, '<br>')}</p>`;

        const parser = new DOMParser();
        const srcDoc = parser.parseFromString(`<!DOCTYPE html><html><body>${parsedHtml}</body></html>`, 'text/html');
        const outDoc = document.implementation.createHTMLDocument('');
        const container = outDoc.createElement('div');

        const sentinelRegex = /(FLXDMATH\d+Z|FLXIMATH\d+Z)/g;

        const appendTextWithMath = (parent, str) => {
            if (!str) return;
            let lastIdx = 0;
            sentinelRegex.lastIndex = 0;
            let match;
            while ((match = sentinelRegex.exec(str)) !== null) {
                if (match.index > lastIdx) {
                    parent.appendChild(outDoc.createTextNode(str.slice(lastIdx, match.index)));
                }
                const tok = match[1];
                if (tok.startsWith('FLXDMATH')) {
                    const idx = Number(tok.slice(8, -1));
                    parent.appendChild(this.createMathNode(displayMath[idx] || '', true, outDoc));
                } else {
                    const idx = Number(tok.slice(8, -1));
                    parent.appendChild(this.createMathNode(inlineMath[idx] || '', false, outDoc));
                }
                lastIdx = match.index + tok.length;
            }
            if (lastIdx < str.length) {
                parent.appendChild(outDoc.createTextNode(str.slice(lastIdx)));
            }
        };

        const convertInlineChildren = (srcNode, destParent) => {
            const nodes = Array.from(srcNode.childNodes);
            nodes.forEach(node => {
                if (node.nodeType === Node.TEXT_NODE) {
                    appendTextWithMath(destParent, node.nodeValue || '');
                    return;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) return;

                const tag = node.tagName.toLowerCase();
                if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed') return;
                if (tag === 'input' && node.type === 'checkbox') return;

                if (tag === 'br') {
                    destParent.appendChild(outDoc.createElement('br'));
                    return;
                }
                if (tag === 'strong' || tag === 'b') {
                    const el = outDoc.createElement('strong');
                    convertInlineChildren(node, el);
                    if (el.childNodes.length > 0) destParent.appendChild(el);
                    return;
                }
                if (tag === 'em' || tag === 'i') {
                    const el = outDoc.createElement('em');
                    convertInlineChildren(node, el);
                    if (el.childNodes.length > 0) destParent.appendChild(el);
                    return;
                }
                if (tag === 'u' || tag === 'ins') {
                    const el = outDoc.createElement('u');
                    convertInlineChildren(node, el);
                    if (el.childNodes.length > 0) destParent.appendChild(el);
                    return;
                }
                if (tag === 'del' || tag === 's' || tag === 'strike') {
                    const el = outDoc.createElement('s');
                    convertInlineChildren(node, el);
                    if (el.childNodes.length > 0) destParent.appendChild(el);
                    return;
                }
                if (tag === 'code') {
                    const el = outDoc.createElement('code');
                    el.textContent = node.textContent || '';
                    destParent.appendChild(el);
                    return;
                }
                if (tag === 'a') {
                    const safeHref = this._sanitizeUrl(node.getAttribute('href') || '');
                    if (safeHref) {
                        const a = outDoc.createElement('a');
                        a.href = safeHref;
                        a.setAttribute('data-href', safeHref);
                        a.setAttribute('rel', 'noopener noreferrer');
                        convertInlineChildren(node, a);
                        if (a.childNodes.length === 0) a.textContent = safeHref;
                        destParent.appendChild(a);
                    } else {
                        convertInlineChildren(node, destParent);
                    }
                    return;
                }
                if (tag === 'p') {
                    convertInlineChildren(node, destParent);
                    return;
                }
                // Unwrap unknown inline containers safely
                convertInlineChildren(node, destParent);
            });
        };

        const splitAroundBlockMath = (parentNode) => {
            const segments = [];
            let curInlineNodes = [];

            const flushInline = () => {
                if (curInlineNodes.length > 0) {
                    segments.push({ type: 'inline', nodes: curInlineNodes });
                    curInlineNodes = [];
                }
            };

            Array.from(parentNode.childNodes).forEach(child => {
                if (child.nodeType === Node.ELEMENT_NODE && child.classList.contains('re-math-block')) {
                    flushInline();
                    segments.push({ type: 'block', el: child });
                } else if (child.nodeType === Node.ELEMENT_NODE && child.querySelector('.re-math-block')) {
                    const innerSegs = splitAroundBlockMath(child);
                    innerSegs.forEach(seg => {
                        if (seg.type === 'block') {
                            flushInline();
                            segments.push(seg);
                        } else {
                            const wrapper = child.cloneNode(false);
                            seg.nodes.forEach(n => wrapper.appendChild(n));
                            curInlineNodes.push(wrapper);
                        }
                    });
                } else {
                    curInlineNodes.push(child);
                }
            });
            flushInline();
            return segments;
        };

        const hasMeaningfulInline = (el) => {
            if (!el) return false;
            return (el.textContent || '').replace(/\u200B/g, '').trim().length > 0 ||
                !!el.querySelector('.re-math-inline');
        };

        const convertList = (srcList) => {
            const ordered = srcList.tagName.toLowerCase() === 'ol';
            const destList = outDoc.createElement(ordered ? 'ol' : 'ul');
            if (ordered) {
                const startAttr = parseInt(srcList.getAttribute('start') || '1', 10);
                if (Number.isFinite(startAttr) && startAttr !== 1) {
                    destList.setAttribute('start', String(startAttr));
                }
            }

            const blockChildTags = new Set(['pre', 'blockquote', 'table', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
            let lastLi = null;

            Array.from(srcList.children).forEach(childItem => {
                const itemTag = childItem.tagName ? childItem.tagName.toLowerCase() : '';
                if (itemTag === 'ul' || itemTag === 'ol') {
                    const nested = convertList(childItem);
                    if (lastLi) {
                        lastLi.appendChild(nested);
                    } else {
                        const wrapperLi = outDoc.createElement('li');
                        wrapperLi.appendChild(outDoc.createElement('br'));
                        wrapperLi.appendChild(nested);
                        destList.appendChild(wrapperLi);
                        lastLi = wrapperLi;
                    }
                    return;
                }
                if (itemTag !== 'li') return;

                const srcLi = childItem;
                const cb = srcLi.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
                const isTask = !!cb;
                const isChecked = isTask && (cb.checked || cb.hasAttribute('checked'));

                const nestedBlocks = [];
                const frag = outDoc.createDocumentFragment();
                let seenP = false;

                Array.from(srcLi.childNodes).forEach(child => {
                    if (child.nodeType === Node.ELEMENT_NODE) {
                        const cTag = child.tagName.toLowerCase();
                        if (cTag === 'ul' || cTag === 'ol') {
                            nestedBlocks.push(convertList(child));
                            return;
                        }
                        if (blockChildTags.has(cTag)) {
                            convertBlocks({ childNodes: [child] }, {
                                appendChild(n) { nestedBlocks.push(n); }
                            });
                            return;
                        }
                        if (cTag === 'p') {
                            const pTmp = outDoc.createElement('p');
                            convertInlineChildren(child, pTmp);
                            if (pTmp.querySelector('.re-math-block')) {
                                const segs = splitAroundBlockMath(pTmp);
                                segs.forEach(seg => {
                                    if (seg.type === 'block') {
                                        nestedBlocks.push(seg.el);
                                    } else {
                                        const segWrap = outDoc.createElement('span');
                                        seg.nodes.forEach(n => segWrap.appendChild(n));
                                        if (hasMeaningfulInline(segWrap)) {
                                            if (nestedBlocks.length === 0 && frag.childNodes.length > 0 && seenP) {
                                                frag.appendChild(outDoc.createElement('br'));
                                            }
                                            while (segWrap.firstChild) frag.appendChild(segWrap.firstChild);
                                            seenP = true;
                                        }
                                    }
                                });
                            } else {
                                if (seenP && frag.childNodes.length > 0 && hasMeaningfulInline(pTmp)) {
                                    frag.appendChild(outDoc.createElement('br'));
                                }
                                while (pTmp.firstChild) frag.appendChild(pTmp.firstChild);
                                seenP = true;
                            }
                            return;
                        }
                    }

                    if (child.nodeType === Node.TEXT_NODE) {
                        const val = child.nodeValue || '';
                        if (isTask && frag.childNodes.length === 0) {
                            appendTextWithMath(frag, val.replace(/^\s+/, ''));
                        } else {
                            appendTextWithMath(frag, val);
                        }
                    } else {
                        const tmp = outDoc.createElement('span');
                        convertInlineChildren({ childNodes: [child] }, tmp);
                        if (tmp.querySelector('.re-math-block')) {
                            const segs = splitAroundBlockMath(tmp);
                            segs.forEach(seg => {
                                if (seg.type === 'block') nestedBlocks.push(seg.el);
                                else seg.nodes.forEach(n => frag.appendChild(n));
                            });
                        } else {
                            while (tmp.firstChild) frag.appendChild(tmp.firstChild);
                        }
                    }
                });

                if (frag.lastChild && frag.lastChild.nodeType === Node.TEXT_NODE && nestedBlocks.length > 0) {
                    frag.lastChild.nodeValue = frag.lastChild.nodeValue.replace(/\n+$/, '');
                    if (!frag.lastChild.nodeValue) frag.lastChild.remove();
                }

                if (isTask) {
                    destList.classList.add('re-task-list');
                    const ti = this.createTaskItem(isChecked, frag, nestedBlocks, outDoc);
                    destList.appendChild(ti);
                    lastLi = ti;
                } else {
                    const li = outDoc.createElement('li');
                    const hasFragContent = frag.textContent.length > 0 ||
                        !!frag.querySelector?.('.re-math-inline, br, code, a, strong, em, u, s');
                    if (hasFragContent) {
                        li.appendChild(frag);
                    } else if (nestedBlocks.length === 0) {
                        li.appendChild(outDoc.createElement('br'));
                    }
                    nestedBlocks.forEach(nl => li.appendChild(nl));
                    destList.appendChild(li);
                    lastLi = li;
                }
            });

            return destList;
        };

        const convertBlocks = (srcParent, destParent) => {
            const children = Array.from(srcParent.childNodes);
            children.forEach(node => {
                if (node.nodeType === Node.TEXT_NODE) {
                    const txt = (node.nodeValue || '').trim();
                    if (!txt) return;
                    const dMath = txt.match(/^FLXDMATH(\d+)Z$/);
                    if (dMath) {
                        destParent.appendChild(this.createMathNode(displayMath[Number(dMath[1])] || '', true, outDoc));
                    } else {
                        const p = outDoc.createElement('p');
                        appendTextWithMath(p, txt);
                        destParent.appendChild(p);
                    }
                    return;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) return;

                const tag = node.tagName.toLowerCase();
                if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed') return;

                if (tag === 'p') {
                    const rawText = (node.textContent || '').trim();
                    const soleDisplayMath = rawText.match(/^FLXDMATH(\d+)Z$/);
                    if (soleDisplayMath && node.children.length === 0) {
                        destParent.appendChild(this.createMathNode(displayMath[Number(soleDisplayMath[1])] || '', true, outDoc));
                        return;
                    }
                    if (node.children.length === 0 && node.textContent === '\u00A0') {
                        const emptyP = outDoc.createElement('p');
                        emptyP.appendChild(outDoc.createElement('br'));
                        destParent.appendChild(emptyP);
                        return;
                    }
                    const p = outDoc.createElement('p');
                    convertInlineChildren(node, p);
                    if (p.querySelector('.re-math-block')) {
                        const segments = splitAroundBlockMath(p);
                        segments.forEach(seg => {
                            if (seg.type === 'block') {
                                destParent.appendChild(seg.el);
                            } else {
                                const segP = outDoc.createElement('p');
                                seg.nodes.forEach(n => segP.appendChild(n));
                                if (hasMeaningfulInline(segP)) {
                                    destParent.appendChild(segP);
                                }
                            }
                        });
                    } else {
                        if (p.childNodes.length === 0) p.appendChild(outDoc.createElement('br'));
                        destParent.appendChild(p);
                    }
                    return;
                }

                if (/^h[1-6]$/.test(tag)) {
                    const h = outDoc.createElement(tag);
                    convertInlineChildren(node, h);
                    if (h.childNodes.length === 0) h.appendChild(outDoc.createElement('br'));
                    destParent.appendChild(h);
                    return;
                }

                if (tag === 'ul' || tag === 'ol') {
                    destParent.appendChild(convertList(node));
                    return;
                }

                if (tag === 'blockquote') {
                    const bq = outDoc.createElement('blockquote');
                    convertBlocks(node, bq);
                    if (bq.childNodes.length === 0) {
                        const p = outDoc.createElement('p');
                        p.appendChild(outDoc.createElement('br'));
                        bq.appendChild(p);
                    }
                    destParent.appendChild(bq);
                    return;
                }

                if (tag === 'pre') {
                    const pre = outDoc.createElement('pre');
                    pre.className = 're-code-block';
                    const codeEl = node.querySelector('code');
                    let lang = '';
                    if (codeEl && codeEl.className) {
                        const lm = codeEl.className.match(/language-([a-zA-Z0-9_+-]+)/);
                        if (lm) lang = lm[1];
                    }
                    if (lang) pre.setAttribute('data-lang', lang);
                    const newCode = outDoc.createElement('code');
                    if (lang) newCode.className = `language-${lang}`;
                    const codeText = (codeEl ? codeEl.textContent : node.textContent) || '';
                    newCode.textContent = codeText.replace(/\r\n?/g, '\n').replace(/\n$/, '');
                    pre.appendChild(newCode);
                    destParent.appendChild(pre);
                    return;
                }

                if (tag === 'table') {
                    const headerCells = [];
                    const bodyRows = [];
                    const alignments = [];

                    const readAlign = (cell) => {
                        const rawA = (cell.style && cell.style.textAlign) || cell.getAttribute('align') || 'left';
                        return (rawA === 'center' || rawA === 'right') ? rawA : 'left';
                    };

                    const thead = node.querySelector('thead');
                    if (thead) {
                        const tr = thead.querySelector('tr');
                        if (tr) {
                            Array.from(tr.children).forEach(cell => {
                                alignments.push(readAlign(cell));
                                const frag = outDoc.createDocumentFragment();
                                convertInlineChildren(cell, frag);
                                headerCells.push(frag);
                            });
                        }
                    }

                    const trs = Array.from(node.querySelectorAll('tbody > tr, tfoot > tr, :scope > tr'));
                    trs.forEach(tr => {
                        const rowArr = [];
                        Array.from(tr.children).forEach((cell, cIdx) => {
                            if (headerCells.length === 0 && alignments.length <= cIdx) {
                                alignments.push(readAlign(cell));
                            }
                            const frag = outDoc.createDocumentFragment();
                            convertInlineChildren(cell, frag);
                            rowArr.push(frag);
                        });
                        if (headerCells.length === 0) {
                            rowArr.forEach(f => headerCells.push(f));
                        } else {
                            bodyRows.push(rowArr);
                        }
                    });

                    if (headerCells.length > 0) {
                        destParent.appendChild(this.createTableWrap(headerCells, bodyRows, alignments, outDoc));
                    }
                    return;
                }

                if (tag === 'hr') {
                    destParent.appendChild(this.createHrBlock(outDoc));
                    return;
                }

                // Fallback container
                convertBlocks(node, destParent);
            });
        };

        convertBlocks(srcDoc.body, container);

        if (container.childNodes.length === 0) {
            return '<p><br></p>';
        }

        return container.innerHTML;
    },

    /**
     * Losslessly serializes the editor DOM back into clean canonical Markdown + LaTeX.
     */
    domToMarkdown(rootEl) {
        if (!rootEl) return '';

        const wrapInline = (inner, marker, isHtmlTag = false) => {
            if (!inner) return '';
            // Do not wrap pure whitespace
            if (!inner.trim()) return inner;
            const leadMatch = inner.match(/^(\s*)/);
            const trailMatch = inner.match(/(\s*)$/);
            const lead = leadMatch ? leadMatch[1] : '';
            const trail = trailMatch ? trailMatch[1] : '';
            const core = inner.slice(lead.length, inner.length - trail.length);
            if (!core) return inner;
            if (isHtmlTag) {
                return `${lead}<${marker}>${core}</${marker}>${trail}`;
            }
            return `${lead}${marker}${core}${marker}${trail}`;
        };

        const encodeLeadingNbsp = (str) => {
            if (!str) return '';
            return str
                .split('\n')
                .map(line => {
                    const m = line.match(/^\u00A0+/);
                    const rest = m ? line.slice(m[0].length) : line;
                    return (m ? '&nbsp;'.repeat(m[0].length) : '') + rest.replace(/\u00A0/g, ' ');
                })
                .join('\n');
        };

        const escapeListContinuationLine = (ln) => {
            if (/^[ \t]*\d+\.[ \t]/.test(ln)) {
                return ln.replace(/^([ \t]*\d+)\.([ \t])/, '$1\\.$2');
            }
            return ln.replace(/^([ \t]*)(#{1,6}[ \t]|>[ \t]?|[-*+][ \t]|---+|\*\*\*+|___+)/, '$1\\$2');
        };

        const EMPTY_STYLES = { bold: false, italic: false, underline: false, strike: false };

        const serializeInline = (node, inTableCell = false, activeStyles = EMPTY_STYLES) => {
            if (!node) return '';
            if (node.nodeType === Node.TEXT_NODE) {
                let txt = (node.nodeValue || '').replace(/\u200B/g, '');
                txt = txt.replace(/<(?=[a-zA-Z/!?])/g, '&lt;');
                if (inTableCell) {
                    txt = txt.replace(/\u00A0/g, ' ').replace(/\|/g, '\\|');
                }
                return txt;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return '';

            const el = node;
            const tag = el.tagName.toLowerCase();

            if (tag === 'script' || tag === 'style' || tag === 'meta' || tag === 'link' ||
                tag === 'title' || tag === 'head' || tag === 'noscript') {
                return '';
            }
            if (el.classList.contains('re-task-check-wrap') || tag === 'input') {
                return '';
            }
            if (el.classList.contains('re-math-inline')) {
                const tex = (el.getAttribute('data-tex') || '').replace(/\r?\n+/g, ' ').trim();
                return tex ? `$${tex}$` : '';
            }
            if (el.classList.contains('re-math-block')) {
                const tex = (el.getAttribute('data-tex') || '').trim();
                if (!tex) return '';
                return inTableCell ? `$${tex.replace(/\r?\n+/g, ' ')}$` : `$$${tex}$$`;
            }
            if (tag === 'br') {
                return inTableCell ? '<br>' : '\n';
            }

            if (tag === 'code') {
                const rawCode = (el.textContent || '').replace(/\u200B/g, '').replace(/\u00A0/g, ' ');
                if (!rawCode) return '';
                const code = inTableCell ? rawCode.replace(/\|/g, '\\|') : rawCode;
                const ticks = Math.max(0, ...(code.match(/`+/g) || []).map(m => m.length)) + 1;
                const fence = '`'.repeat(ticks);
                const needsSpace = code.startsWith('`') || code.endsWith('`') ||
                    (ticks > 1 && (code.startsWith(' ') || code.endsWith(' '))) ||
                    (/^ .+ $/.test(code) && code.trim().length > 0);
                return needsSpace ? `${fence} ${code} ${fence}` : `${fence}${code}${fence}`;
            }

            const isBoldTag = tag === 'strong' || tag === 'b';
            const isItalicTag = tag === 'em' || tag === 'i';
            const isUnderlineTag = tag === 'u' || tag === 'ins';
            const isStrikeTag = tag === 's' || tag === 'del' || tag === 'strike';

            let spanBold = false;
            let spanItalic = false;
            let spanUnderline = false;
            let spanStrike = false;
            if (tag === 'span' && el.style) {
                const fw = el.style.fontWeight || '';
                const fs = el.style.fontStyle || '';
                const td = (el.style.textDecoration || el.style.textDecorationLine || '').toLowerCase();
                spanBold = fw === 'bold' || parseInt(fw, 10) >= 600;
                spanItalic = fs === 'italic';
                spanUnderline = td.includes('underline');
                spanStrike = td.includes('line-through');
            }

            const nextStyles = {
                bold: activeStyles.bold || isBoldTag || spanBold,
                italic: activeStyles.italic || isItalicTag || spanItalic,
                underline: activeStyles.underline || isUnderlineTag || spanUnderline,
                strike: activeStyles.strike || isStrikeTag || spanStrike
            };

            const inner = Array.from(el.childNodes).map(c => serializeInline(c, inTableCell, nextStyles)).join('');

            if (isBoldTag) return activeStyles.bold ? inner : wrapInline(inner, '**');
            if (isItalicTag) return activeStyles.italic ? inner : wrapInline(inner, '*');
            if (isUnderlineTag) return activeStyles.underline ? inner : wrapInline(inner, 'u', true);
            if (isStrikeTag) return activeStyles.strike ? inner : wrapInline(inner, '~~');

            if (tag === 'a') {
                const rawHref = this._sanitizeUrl(el.getAttribute('data-href') || el.getAttribute('href') || '');
                if (!rawHref) return inner;
                const safeLabel = (inner.trim() || rawHref).replace(/([\[\]])/g, '\\$1');
                const safeHref = rawHref
                    .replace(/\s/g, ch => encodeURIComponent(ch))
                    .replace(/\(/g, '%28')
                    .replace(/\)/g, '%29');
                return `[${safeLabel}](${safeHref})`;
            }
            if (tag === 'span') {
                let res = inner;
                if (spanBold && !activeStyles.bold) res = wrapInline(res, '**');
                if (spanItalic && !activeStyles.italic) res = wrapInline(res, '*');
                if (spanUnderline && !activeStyles.underline) res = wrapInline(res, 'u', true);
                if (spanStrike && !activeStyles.strike) res = wrapInline(res, '~~');
                return res;
            }
            return inner;
        };

        const isListBlockTag = (tag) => (
            tag === 'ul' || tag === 'ol' || tag === 'pre' || tag === 'blockquote' ||
            tag === 'table' || tag === 'hr' || /^h[1-6]$/.test(tag)
        );

        const serializeList = (listEl, depth = 0) => {
            const ordered = listEl.tagName.toLowerCase() === 'ol';
            let counter = ordered ? (parseInt(listEl.getAttribute('start') || '1', 10) || 1) : 1;
            const indent = '    '.repeat(depth);
            const lines = [];

            Array.from(listEl.children).forEach(child => {
                if (!child.tagName) return;
                const childTag = child.tagName.toLowerCase();

                if (childTag === 'ul' || childTag === 'ol') {
                    const nestedStr = serializeList(child, depth + 1);
                    if (nestedStr) lines.push(nestedStr);
                    return;
                }
                if (childTag !== 'li') return;

                const isTask = child.getAttribute('data-task') === 'true' || child.classList.contains('re-task-item');
                const cb = isTask ? child.querySelector(':scope > .re-task-check-wrap input[type="checkbox"], :scope > input[type="checkbox"]') : null;
                const checked = isTask && ((cb && cb.checked) || child.getAttribute('data-checked') === 'true');

                const nestedBlocks = [];
                let itemText = '';
                Array.from(child.childNodes).forEach(c => {
                    if (c.nodeType === Node.ELEMENT_NODE) {
                        const ct = c.tagName.toLowerCase();
                        if (ct === 'ul' || ct === 'ol') {
                            nestedBlocks.push({ kind: 'list', el: c });
                            return;
                        }
                        if (isListBlockTag(ct) || c.classList.contains('re-math-block') ||
                            c.classList.contains('re-table-wrap') || c.classList.contains('re-hr-block')) {
                            nestedBlocks.push({ kind: 'block', el: c });
                            return;
                        }
                        if (c.classList.contains('re-task-check-wrap')) return;
                    }
                    itemText += serializeInline(c, false, EMPTY_STYLES);
                });

                const currentNum = counter;
                const prefix = isTask
                    ? `${indent}- [${checked ? 'x' : ' '}] `
                    : (ordered ? `${indent}${counter++}. ` : `${indent}- `);
                const contIndent = indent + ' '.repeat(ordered ? (String(currentNum).length + 2) : 2);
                const childBlockIndent = '    '.repeat(depth + 1);

                itemText = encodeLeadingNbsp(itemText.replace(/\n+$/, '').trimEnd());
                const textLines = itemText.split('\n').map((ln, idx) => (
                    idx === 0 ? ln : `${contIndent}${escapeListContinuationLine(ln)}`
                ));

                lines.push(`${prefix}${textLines.join('\n')}`);
                nestedBlocks.forEach(nb => {
                    if (nb.kind === 'list') {
                        const nestedStr = serializeList(nb.el, depth + 1);
                        if (nestedStr) lines.push(nestedStr);
                    } else {
                        const tmp = (listEl.ownerDocument || document).createElement('div');
                        tmp.appendChild(nb.el.cloneNode(true));
                        const md = serializeBlocks(tmp, false);
                        if (md) {
                            const indentedMd = md.split('\n').map(l => (l ? `${childBlockIndent}${l}` : '')).join('\n');
                            lines.push(indentedMd);
                        }
                    }
                });
            });

            return lines.join('\n');
        };

        const serializeTable = (tableEl) => {
            const theadRows = Array.from(tableEl.querySelectorAll(':scope > thead > tr'));
            const tbodyRows = Array.from(tableEl.querySelectorAll(':scope > tbody > tr'));
            const tfootRows = Array.from(tableEl.querySelectorAll(':scope > tfoot > tr'));
            const directRows = Array.from(tableEl.querySelectorAll(':scope > tr'));

            const allRows = theadRows.length > 0
                ? [...theadRows, ...directRows, ...tbodyRows, ...tfootRows]
                : [...directRows, ...tbodyRows, ...tfootRows];
            if (allRows.length === 0) return '';

            const headerCells = Array.from(allRows[0].children);
            const rows = allRows.slice(1);
            const colCount = Math.max(1, ...allRows.map(tr => tr.children.length));
            if (headerCells.length === 0) return '';

            const alignments = [];
            for (let c = 0; c < colCount; c++) {
                const cell = headerCells[c];
                const a = cell ? (cell.getAttribute('data-align') || (cell.style && cell.style.textAlign) || 'left') : 'left';
                alignments.push((a === 'center' || a === 'right') ? a : 'left');
            }

            const formatRow = (cells) => {
                const vals = [];
                for (let c = 0; c < colCount; c++) {
                    const cell = cells[c];
                    const txt = cell ? serializeInline(cell, true, EMPTY_STYLES).replace(/\s*\n\s*/g, ' ').trim() : '';
                    vals.push(txt);
                }
                return `| ${vals.join(' | ')} |`;
            };

            const sepRow = `| ${alignments.map(a => {
                if (a === 'center') return ':---:';
                if (a === 'right') return '---:';
                return '---';
            }).join(' | ')} |`;

            const out = [formatRow(headerCells), sepRow];
            rows.forEach(tr => {
                out.push(formatRow(Array.from(tr.children)));
            });
            return out.join('\n');
        };

        const serializeBlocks = (parent, insideQuote = false) => {
            const blocks = [];
            let inlineRun = '';

            const flushInlineRun = () => {
                const trimmed = inlineRun.replace(/\n+$/, '');
                if (trimmed.trim() || trimmed.includes('\n')) {
                    blocks.push({ type: 'p', text: encodeLeadingNbsp(trimmed) });
                }
                inlineRun = '';
            };

            Array.from(parent.childNodes).forEach(node => {
                if (node.nodeType === Node.TEXT_NODE) {
                    const txt = (node.nodeValue || '').replace(/\u200B/g, '').replace(/<(?=[a-zA-Z/!?])/g, '&lt;');
                    if (txt) inlineRun += txt;
                    return;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) return;

                const el = node;
                const tag = el.tagName.toLowerCase();

                if (tag === 'script' || tag === 'style' || tag === 'meta' || tag === 'link' ||
                    tag === 'title' || tag === 'head' || tag === 'noscript') {
                    return;
                }

                if (el.classList.contains('re-math-block')) {
                    flushInlineRun();
                    const tex = (el.getAttribute('data-tex') || '').trim();
                    if (tex) {
                        const md = tex.includes('\n') ? `$$\n${tex}\n$$` : `$$${tex}$$`;
                        blocks.push({ type: 'math', text: md });
                    }
                    return;
                }

                if (el.classList.contains('re-hr-block') || tag === 'hr') {
                    flushInlineRun();
                    blocks.push({ type: 'hr', text: '---' });
                    return;
                }

                if (el.classList.contains('re-table-wrap')) {
                    flushInlineRun();
                    const tbl = el.querySelector('table');
                    if (tbl) {
                        const md = serializeTable(tbl);
                        if (md) blocks.push({ type: 'table', text: md });
                    }
                    return;
                }

                if (tag === 'table') {
                    flushInlineRun();
                    const md = serializeTable(el);
                    if (md) blocks.push({ type: 'table', text: md });
                    return;
                }

                if (tag === 'pre') {
                    flushInlineRun();
                    const codeEl = el.querySelector('code');
                    let lang = (el.getAttribute('data-lang') || '').trim();
                    if (!lang && codeEl && codeEl.className) {
                        const lm = codeEl.className.match(/language-([a-zA-Z0-9_+-]+)/);
                        if (lm) lang = lm[1];
                    }
                    const sourceEl = codeEl || el;
                    const clone = sourceEl.cloneNode(true);
                    const ownerDoc = el.ownerDocument || document;
                    clone.querySelectorAll('br').forEach(br => br.replaceWith(ownerDoc.createTextNode('\n')));
                    const codeText = (clone.textContent || '').replace(/\r\n?/g, '\n');
                    const maxTicks = Math.max(2, ...(codeText.match(/`+/g) || []).map(m => m.length));
                    const fence = '`'.repeat(maxTicks + 1);
                    blocks.push({ type: 'code', text: `${fence}${lang}\n${codeText}\n${fence}` });
                    return;
                }

                if (tag === 'blockquote') {
                    flushInlineRun();
                    const inner = serializeBlocks(el, true);
                    const quoted = (inner || '')
                        .split('\n')
                        .map(line => (line ? `> ${line}` : '>'))
                        .join('\n');
                    blocks.push({ type: 'quote', text: quoted });
                    return;
                }

                if (/^h[1-6]$/.test(tag)) {
                    flushInlineRun();
                    const level = parseInt(tag[1], 10);
                    const rawTxt = serializeInline(el, false, EMPTY_STYLES).replace(/\n+$/, '');
                    const lines = rawTxt.split('\n').map((l, idx) => (idx === 0 ? encodeLeadingNbsp(l.trimEnd()) : l.trimEnd()));
                    const combined = lines.join('<br>').trim();
                    blocks.push({ type: 'heading', text: combined ? `${'#'.repeat(level)} ${combined}` : '' });
                    return;
                }

                if (tag === 'ul' || tag === 'ol') {
                    flushInlineRun();
                    const md = serializeList(el, 0);
                    if (md) blocks.push({ type: 'list', text: md });
                    return;
                }

                if (tag === 'p' || tag === 'div') {
                    flushInlineRun();
                    const hasBlockChild = Array.from(el.children).some(ch => {
                        const ct = ch.tagName.toLowerCase();
                        return ct === 'p' || ct === 'div' || ct === 'ul' || ct === 'ol' || ct === 'blockquote' ||
                            ct === 'pre' || ct === 'table' || ct === 'hr' || /^h[1-6]$/.test(ct);
                    });
                    if (hasBlockChild) {
                        const innerMd = serializeBlocks(el, insideQuote);
                        if (innerMd) blocks.push({ type: 'p', text: innerMd });
                    } else {
                        let txt = serializeInline(el, false, EMPTY_STYLES);
                        if (el.childNodes.length === 1 && el.firstChild.nodeName === 'BR') {
                            txt = '';
                        } else {
                            txt = encodeLeadingNbsp(txt.replace(/\n$/, ''));
                        }
                        blocks.push({ type: 'p', text: txt });
                    }
                    return;
                }

                inlineRun += serializeInline(el, false, EMPTY_STYLES);
            });

            flushInlineRun();

            while (blocks.length > 1 && blocks[0].text === '' &&
                (blocks[1].type === 'code' || blocks[1].type === 'math' || blocks[1].type === 'quote')) {
                blocks.shift();
            }

            while (blocks.length > 0 && blocks[blocks.length - 1].text === '') {
                blocks.pop();
            }

            if (blocks.length === 0) return '';

            let result = '';
            for (let i = 0; i < blocks.length; i++) {
                const b = blocks[i];
                const bText = (b.text === '' && !insideQuote) ? '&nbsp;' : b.text;
                if (i === 0) {
                    result += bText;
                    continue;
                }
                const prev = blocks[i - 1];
                if (insideQuote && (b.text === '' || prev.text === '')) {
                    result += '\n' + bText;
                    continue;
                }
                const needBlankLine = (
                    prev.type === 'heading' || b.type === 'heading' ||
                    prev.type === 'hr' || b.type === 'hr' ||
                    prev.type === 'table' || b.type === 'table' ||
                    prev.type === 'code' || b.type === 'code' ||
                    prev.type === 'math' || b.type === 'math' ||
                    prev.type === 'list' || b.type === 'list' ||
                    prev.type === 'quote' || b.type === 'quote' ||
                    (prev.type === 'p' && b.type === 'p')
                );
                result += (needBlankLine ? '\n\n' : '\n') + bText;
            }
            return result;
        };

        return serializeBlocks(rootEl, false);
    },

    /**
     * Extracts canonical Markdown + LaTeX from HTML copied inside Flux,
     * providing a reliable fallback when Safari/iPadOS strips custom MIME types.
     */
    extractFluxPayloadFromHtml(rawHtml) {
        if (!rawHtml || typeof rawHtml !== 'string') return null;
        const parser = new DOMParser();
        const doc = parser.parseFromString(`<!DOCTYPE html><html><body>${rawHtml}</body></html>`, 'text/html');
        const root = doc.querySelector('[data-flux-rich-root]') ||
            (doc.querySelector('.re-math-inline[data-tex], .re-math-block[data-tex]') ? doc.body : null);
        if (!root) return null;

        root.querySelectorAll('h1 span, h2 span, h3 span, h4 span, h5 span, h6 span, th span').forEach(sp => {
            if (sp.style && sp.style.fontWeight) {
                sp.style.fontWeight = '';
            }
        });

        const children = Array.from(root.childNodes);
        let liGroup = null;
        let tableGroup = null;
        let rowCellsGroup = null;

        const flushLi = () => { liGroup = null; };
        const flushRowCells = () => { rowCellsGroup = null; };
        const flushTable = () => { flushRowCells(); tableGroup = null; };

        children.forEach(node => {
            const tag = node.nodeType === Node.ELEMENT_NODE ? node.tagName.toLowerCase() : '';
            if (tag === 'li') {
                flushTable();
                if (!liGroup) {
                    liGroup = doc.createElement('ul');
                    root.insertBefore(liGroup, node);
                }
                if (node.getAttribute('data-task') === 'true' || node.classList.contains('re-task-item')) {
                    liGroup.classList.add('re-task-list');
                }
                liGroup.appendChild(node);
            } else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
                flushLi();
                flushRowCells();
                if (!tableGroup) {
                    tableGroup = doc.createElement('table');
                    root.insertBefore(tableGroup, node);
                }
                tableGroup.appendChild(node);
            } else if (tag === 'tr') {
                flushLi();
                flushRowCells();
                if (!tableGroup) {
                    tableGroup = doc.createElement('table');
                    root.insertBefore(tableGroup, node);
                }
                let tbody = tableGroup.querySelector(':scope > tbody');
                if (!tbody) {
                    tbody = doc.createElement('tbody');
                    tableGroup.appendChild(tbody);
                }
                tbody.appendChild(node);
            } else if (tag === 'td' || tag === 'th') {
                flushLi();
                if (!tableGroup) {
                    tableGroup = doc.createElement('table');
                    root.insertBefore(tableGroup, node);
                }
                if (!rowCellsGroup) {
                    const section = tableGroup.querySelector(':scope > tbody') || tableGroup.appendChild(doc.createElement('tbody'));
                    rowCellsGroup = doc.createElement('tr');
                    section.appendChild(rowCellsGroup);
                }
                rowCellsGroup.appendChild(node);
            } else {
                flushLi();
                flushTable();
            }
        });

        const md = this.domToMarkdown(root);
        return md ? md : null;
    },

    /**
     * Heuristic: returns true when pasted plain text contains Markdown or LaTeX constructs
     * worth converting into rich visual blocks.
     */
    looksLikeMarkdown(text) {
        if (!text || typeof text !== 'string') return false;
        const s = text.trim();
        if (!s) return false;
        return (
            /^#{1,6}[ \t]+\S/m.test(s) ||
            /^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+/m.test(s) ||
            /^[ \t]*[-*+][ \t]+\S/m.test(s) ||
            /^[ \t]*\d+\.[ \t]+\S/m.test(s) ||
            /^[ \t]*>[ \t]+\S/m.test(s) ||
            /^[ \t]*(?:---|\*\*\*|___)[ \t]*$/m.test(s) ||
            /```[\s\S]*```|~~~[\s\S]*~~~/.test(s) ||
            /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$(?![ \t]|\d+(?:[.,]\d+)*(?:[ \t]|$))[^\$\n]*[^ \t\$\n]\$/.test(s) ||
            /\*\*[^*\n]+\*\*|~~[^~\n]+~~|\[[^\]\n]+\]\(https?:\/\/[^)\n]+\)|`[^`\n]+`/.test(s) ||
            /^\|.+\|\s*\n\|[ \t]*:?-{2,}:?[ \t]*\|/m.test(s)
        );
    },

    /**
     * Sanitizes pasted HTML (from Word, Google Docs, web pages) into our clean semantic subset.
     */
    sanitizePastedHtml(rawHtml) {
        if (!rawHtml) return '';
        const parser = new DOMParser();
        const srcDoc = parser.parseFromString(`<!DOCTYPE html><html><body>${rawHtml}</body></html>`, 'text/html');
        const outDoc = document.implementation.createHTMLDocument('');
        const container = outDoc.createElement('div');

        const isDangerousTag = (t) => (
            t === 'script' || t === 'style' || t === 'meta' || t === 'link' ||
            t === 'iframe' || t === 'object' || t === 'embed' || t === 'svg' ||
            t === 'noscript' || t === 'head' || t === 'title'
        );

        const cleanInline = (srcNode, dest) => {
            Array.from(srcNode.childNodes).forEach(node => {
                if (node.nodeType === Node.TEXT_NODE) {
                    dest.appendChild(outDoc.createTextNode(node.nodeValue || ''));
                    return;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) return;
                const tag = node.tagName.toLowerCase();
                if (isDangerousTag(tag)) return;

                if (tag === 'br') {
                    dest.appendChild(outDoc.createElement('br'));
                    return;
                }
                if (tag === 'code') {
                    const c = outDoc.createElement('code');
                    c.textContent = node.textContent || '';
                    dest.appendChild(c);
                    return;
                }
                if (tag === 'a') {
                    const safeHref = this._sanitizeUrl(node.getAttribute('href') || '');
                    if (safeHref) {
                        const a = outDoc.createElement('a');
                        a.href = safeHref;
                        a.setAttribute('data-href', safeHref);
                        a.setAttribute('rel', 'noopener noreferrer');
                        cleanInline(node, a);
                        if (a.childNodes.length === 0) a.textContent = safeHref;
                        dest.appendChild(a);
                    } else {
                        cleanInline(node, dest);
                    }
                    return;
                }

                const style = node.style || {};
                const fw = style.fontWeight || '';
                const isBold = tag === 'strong' || tag === 'b' || fw === 'bold' || parseInt(fw, 10) >= 600;
                const isItalic = tag === 'em' || tag === 'i' || style.fontStyle === 'italic';
                const td = (style.textDecoration || style.textDecorationLine || '').toLowerCase();
                const isUnderline = tag === 'u' || tag === 'ins' || td.includes('underline');
                const isStrike = tag === 's' || tag === 'del' || tag === 'strike' || td.includes('line-through');

                let target = dest;
                const wrappers = [];
                if (isBold) wrappers.push('strong');
                if (isItalic) wrappers.push('em');
                if (isUnderline) wrappers.push('u');
                if (isStrike) wrappers.push('s');

                if (wrappers.length > 0) {
                    const innerFrag = outDoc.createDocumentFragment();
                    cleanInline(node, innerFrag);
                    if (innerFrag.childNodes.length > 0) {
                        let wrapped = innerFrag;
                        for (let w = wrappers.length - 1; w >= 0; w--) {
                            const el = outDoc.createElement(wrappers[w]);
                            el.appendChild(wrapped);
                            wrapped = el;
                        }
                        target.appendChild(wrapped);
                    }
                } else {
                    cleanInline(node, target);
                }
            });
        };

        const cleanList = (srcList) => {
            const ordered = srcList.tagName.toLowerCase() === 'ol';
            const destList = outDoc.createElement(ordered ? 'ol' : 'ul');
            Array.from(srcList.children).forEach(child => {
                if (!child.tagName || child.tagName.toLowerCase() !== 'li') return;
                const li = outDoc.createElement('li');
                const nested = [];
                Array.from(child.childNodes).forEach(c => {
                    if (c.nodeType === Node.ELEMENT_NODE && (c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol')) {
                        nested.push(cleanList(c));
                    } else if (c.nodeType === Node.ELEMENT_NODE && c.tagName.toLowerCase() === 'p') {
                        cleanInline(c, li);
                    } else {
                        cleanInline({ childNodes: [c] }, li);
                    }
                });
                if (li.childNodes.length === 0) li.appendChild(outDoc.createElement('br'));
                nested.forEach(n => li.appendChild(n));
                destList.appendChild(li);
            });
            return destList;
        };

        const cleanBlocks = (srcParent, destParent) => {
            let inlineAcc = null;
            const flushInline = () => {
                if (inlineAcc && (inlineAcc.textContent.trim() || inlineAcc.querySelector('br'))) {
                    destParent.appendChild(inlineAcc);
                }
                inlineAcc = null;
            };

            Array.from(srcParent.childNodes).forEach(node => {
                if (node.nodeType === Node.TEXT_NODE) {
                    const txt = node.nodeValue || '';
                    if (!txt.trim()) return;
                    if (!inlineAcc) inlineAcc = outDoc.createElement('p');
                    inlineAcc.appendChild(outDoc.createTextNode(txt));
                    return;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) return;
                const tag = node.tagName.toLowerCase();
                if (isDangerousTag(tag)) return;

                if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main' || tag === 'header' || tag === 'footer') {
                    flushInline();
                    const hasBlockChild = Array.from(node.children).some(ch => {
                        const ct = ch.tagName.toLowerCase();
                        return ['p', 'div', 'ul', 'ol', 'blockquote', 'pre', 'table', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(ct);
                    });
                    if (hasBlockChild) {
                        cleanBlocks(node, destParent);
                    } else {
                        const p = outDoc.createElement('p');
                        cleanInline(node, p);
                        if (p.childNodes.length > 0 && (p.textContent.trim() || p.querySelector('br'))) {
                            destParent.appendChild(p);
                        }
                    }
                    return;
                }
                if (/^h[1-6]$/.test(tag)) {
                    flushInline();
                    const h = outDoc.createElement(tag);
                    cleanInline(node, h);
                    if (h.childNodes.length > 0) destParent.appendChild(h);
                    return;
                }
                if (tag === 'ul' || tag === 'ol') {
                    flushInline();
                    const list = cleanList(node);
                    if (list.children.length > 0) destParent.appendChild(list);
                    return;
                }
                if (tag === 'blockquote') {
                    flushInline();
                    const bq = outDoc.createElement('blockquote');
                    cleanBlocks(node, bq);
                    if (bq.children.length > 0) destParent.appendChild(bq);
                    return;
                }
                if (tag === 'pre') {
                    flushInline();
                    const pre = outDoc.createElement('pre');
                    pre.className = 're-code-block';
                    const code = outDoc.createElement('code');
                    code.textContent = (node.textContent || '').replace(/\r\n?/g, '\n');
                    pre.appendChild(code);
                    destParent.appendChild(pre);
                    return;
                }
                if (tag === 'table') {
                    flushInline();
                    const trs = Array.from(node.querySelectorAll('tr'));
                    if (trs.length > 0) {
                        const toCells = (tr) => Array.from(tr.children)
                            .filter(c => c.tagName && (c.tagName.toLowerCase() === 'th' || c.tagName.toLowerCase() === 'td'))
                            .map(c => {
                                const f = outDoc.createDocumentFragment();
                                cleanInline(c, f);
                                return f;
                            });
                        const hCells = toCells(trs[0]);
                        const bRows = trs.slice(1).map(toCells);
                        if (hCells.length > 0) {
                            destParent.appendChild(this.createTableWrap(hCells, bRows, [], outDoc));
                        }
                    }
                    return;
                }
                if (tag === 'hr') {
                    flushInline();
                    destParent.appendChild(this.createHrBlock(outDoc));
                    return;
                }

                // Inline element at block level
                if (!inlineAcc) inlineAcc = outDoc.createElement('p');
                cleanInline({ childNodes: [node] }, inlineAcc);
            });
            flushInline();
        };

        cleanBlocks(srcDoc.body, container);
        return container.innerHTML;
    },

    /**
     * Collects H1–H3 headings directly from the live editor DOM for the headings index.
     */
    parseHeadingsFromDom(rootEl) {
        if (!rootEl) return [];
        const nodes = rootEl.querySelectorAll('h1, h2, h3');
        const headings = [];
        for (let i = 0; i < nodes.length; i++) {
            const el = nodes[i];
            const title = (el.textContent || '').replace(/\u200B/g, '').trim();
            if (!title) continue;
            headings.push({
                level: parseInt(el.tagName[1], 10),
                title,
                element: el
            });
        }
        return headings;
    }
};

window.FluxRichEditorCodec = FluxRichEditorCodec;
