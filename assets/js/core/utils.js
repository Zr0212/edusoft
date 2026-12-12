/**
 * EduSoft Blog & CMS - Core Utilities
 * Pure helpers for Vietnamese slugification, HTML escaping & sanitization,
 * date formatting, reading time calculation, and asset path resolution.
 */
(function initEduUtils(globalScope) {
    'use strict';

    const ALLOWED_HTML_TAGS = new Set([
        'p', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote',
        'pre', 'code', 'strong', 'em', 'u', 's', 'sub', 'sup', 'span', 'mark',
        'a', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
        'hr', 'br'
    ]);

    const BLOCKED_SUBTREE_TAGS = new Set([
        'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math',
        'noscript', 'template', 'form', 'input', 'button', 'textarea', 'select', 'meta', 'link'
    ]);

    const VOID_TAGS = new Set(['img', 'hr', 'br']);
    const INLINE_STYLE_TAGS = new Set(['span', 'strong', 'em', 'u', 's', 'mark', 'sub', 'sup']);
    const QUILL_CLASS_RE = /^ql-(align-(center|right|justify|left)|indent-[1-8]|size-(small|large|huge)|font-(serif|monospace))$/;
    const SAFE_CSS_COLOR_RE = /^(#[0-9a-f]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(0|1|0?\.\d+)\s*\)|hsl\(\s*\d{1,3}\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%\s*\)|hsla\(\s*\d{1,3}\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%\s*,\s*(0|1|0?\.\d+)\s*\)|[a-z]{3,20})$/i;

    function sanitizeClassList(rawClass) {
        if (!rawClass) return '';
        return String(rawClass)
            .split(/\s+/)
            .map((cls) => cls.trim())
            .filter((cls) => QUILL_CLASS_RE.test(cls))
            .join(' ');
    }

    function sanitizeInlineStyle(rawStyle, tag) {
        if (!rawStyle || !INLINE_STYLE_TAGS.has(tag)) return '';
        const safeDecls = [];
        String(rawStyle).split(';').forEach((decl) => {
            const colonIdx = decl.indexOf(':');
            if (colonIdx === -1) return;
            const prop = decl.slice(0, colonIdx).trim().toLowerCase();
            const val = decl.slice(colonIdx + 1).trim();
            if ((prop === 'color' || prop === 'background-color') && SAFE_CSS_COLOR_RE.test(val)) {
                safeDecls.push(`${prop}: ${val}`);
            }
        });
        return safeDecls.join('; ');
    }

    /**
     * Remove Vietnamese diacritics while keeping spaces and casing/original structure or lowercasing.
     */
    function stripAccents(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    /**
     * Convert Vietnamese text to URL-safe slug.
     */
    function slugify(str) {
        if (str === null || str === undefined) return '';
        return stripAccents(str)
            .replace(/[^a-z0-9\s-]/g, ' ')
            .trim()
            .replace(/[\s_-]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    /**
     * Escape plain text before injecting into HTML strings.
     */
    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /**
     * Check whether a URL is safe for <a href> or <img src>.
     */
    function isSafeUrl(url, kind) {
        if (!url || typeof url !== 'string') return false;
        // Strip control characters and whitespace for scheme inspection
        const cleaned = url.replace(/[\u0000-\u001F\u007F\s]+/g, '').toLowerCase();
        if (!cleaned) return false;

        if (cleaned.startsWith('javascript:') || cleaned.startsWith('vbscript:')) {
            return false;
        }

        if (cleaned.startsWith('data:')) {
            if (kind === 'img') {
                return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(cleaned);
            }
            return false;
        }

        // Allow relative URLs, anchors, http(s)
        if (
            cleaned.startsWith('/') ||
            cleaned.startsWith('./') ||
            cleaned.startsWith('../') ||
            cleaned.startsWith('#') ||
            cleaned.startsWith('http://') ||
            cleaned.startsWith('https://') ||
            cleaned.startsWith('mailto:') ||
            cleaned.startsWith('tel:') ||
            !/^[a-z][a-z0-9+.-]*:/i.test(cleaned)
        ) {
            if (kind === 'img' && (cleaned.startsWith('mailto:') || cleaned.startsWith('tel:'))) {
                return false;
            }
            return true;
        }

        return false;
    }

    function isExternalHttpUrl(url) {
        if (!url || !/^https?:\/\//i.test(url.trim())) return false;
        if (typeof window !== 'undefined' && window.location && window.location.host) {
            try {
                const parsed = new URL(url, window.location.href);
                return parsed.host !== window.location.host;
            } catch (_) {
                return true;
            }
        }
        return true;
    }

    /**
     * Browser DOM-based HTML sanitizer with strict whitelist.
     */
    function sanitizeWithDomParser(rawHtml) {
        const parser = new window.DOMParser();
        const doc = parser.parseFromString(String(rawHtml), 'text/html');

        function cleanNode(node) {
            if (!node) return null;
            if (node.nodeType === 3) {
                return doc.createTextNode(node.nodeValue || '');
            }
            if (node.nodeType !== 1) {
                return null;
            }

            const tag = node.tagName.toLowerCase();
            if (BLOCKED_SUBTREE_TAGS.has(tag)) {
                return null;
            }

            // Map legacy inline formatting tags cleanly
            const normalizedTag = tag === 'b' ? 'strong' : (tag === 'i' ? 'em' : tag);

            if (!ALLOWED_HTML_TAGS.has(normalizedTag)) {
                // Unwrap unsupported container tags (e.g., div, span) while sanitizing children
                const frag = doc.createDocumentFragment();
                Array.from(node.childNodes).forEach((child) => {
                    const cleanedChild = cleanNode(child);
                    if (cleanedChild) frag.appendChild(cleanedChild);
                });
                return frag;
            }

            const el = doc.createElement(normalizedTag);

            const cleanClass = sanitizeClassList(node.getAttribute('class'));
            if (cleanClass) el.setAttribute('class', cleanClass);

            const cleanStyle = sanitizeInlineStyle(node.getAttribute('style'), normalizedTag);
            if (cleanStyle) el.setAttribute('style', cleanStyle);

            if (normalizedTag === 'a') {
                const rawHref = (node.getAttribute('href') || '').trim();
                if (isSafeUrl(rawHref, 'a')) {
                    el.setAttribute('href', rawHref);
                    if (isExternalHttpUrl(rawHref)) {
                        el.setAttribute('target', '_blank');
                        el.setAttribute('rel', 'noopener noreferrer');
                    }
                }
                const title = node.getAttribute('title');
                if (title) el.setAttribute('title', title);
            } else if (normalizedTag === 'img') {
                const rawSrc = (node.getAttribute('src') || '').trim();
                if (!isSafeUrl(rawSrc, 'img')) {
                    return null;
                }
                el.setAttribute('src', rawSrc);
                const alt = node.getAttribute('alt') || '';
                el.setAttribute('alt', alt);
                el.setAttribute('loading', 'lazy');
                el.setAttribute('decoding', 'async');
            }

            if (!VOID_TAGS.has(normalizedTag)) {
                Array.from(node.childNodes).forEach((child) => {
                    const cleanedChild = cleanNode(child);
                    if (cleanedChild) el.appendChild(cleanedChild);
                });
            }

            return el;
        }

        const out = doc.createElement('div');
        Array.from(doc.body.childNodes).forEach((child) => {
            const cleanedChild = cleanNode(child);
            if (cleanedChild) out.appendChild(cleanedChild);
        });
        return out.innerHTML;
    }

    /**
     * Fallback tokenizer sanitizer for non-DOM environments (e.g. Node.js tests).
     */
    function sanitizeWithFallback(rawHtml) {
        let html = String(rawHtml || '');

        // Drop blocked tags and everything inside them
        BLOCKED_SUBTREE_TAGS.forEach((tag) => {
            const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
            html = html.replace(pairRe, '');
            const singleRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
            html = html.replace(singleRe, '');
        });

        // Parse remaining tags and filter attributes strictly
        return html.replace(/<(\/?)([a-zA-Z0-9-]+)([^>]*)>/g, (full, slash, rawTag, attrs) => {
            let tag = rawTag.toLowerCase();
            if (tag === 'b') tag = 'strong';
            if (tag === 'i') tag = 'em';

            if (!ALLOWED_HTML_TAGS.has(tag)) {
                return '';
            }

            if (slash) {
                return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
            }

            const classMatch = attrs.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
            const cleanClass = sanitizeClassList(classMatch ? (classMatch[1] ?? classMatch[2] ?? '') : '');
            const classAttr = cleanClass ? ` class="${escapeHtml(cleanClass)}"` : '';

            const styleMatch = attrs.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
            const cleanStyle = sanitizeInlineStyle(styleMatch ? (styleMatch[1] ?? styleMatch[2] ?? '') : '', tag);
            const styleAttr = cleanStyle ? ` style="${escapeHtml(cleanStyle)}"` : '';

            if (tag === 'a') {
                const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
                const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '').trim() : '';
                if (!isSafeUrl(rawHref, 'a')) {
                    return `<a${classAttr}>`;
                }
                const titleMatch = attrs.match(/\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
                const titleAttr = titleMatch ? ` title="${escapeHtml(titleMatch[1] ?? titleMatch[2] ?? '')}"` : '';
                const extAttr = isExternalHttpUrl(rawHref) ? ' target="_blank" rel="noopener noreferrer"' : '';
                return `<a href="${escapeHtml(rawHref)}"${titleAttr}${extAttr}${classAttr}>`;
            }

            if (tag === 'img') {
                const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
                const rawSrc = srcMatch ? (srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? '').trim() : '';
                if (!isSafeUrl(rawSrc, 'img')) {
                    return '';
                }
                const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
                const altVal = altMatch ? (altMatch[1] ?? altMatch[2] ?? '') : '';
                return `<img src="${escapeHtml(rawSrc)}" alt="${escapeHtml(altVal)}" loading="lazy" decoding="async">`;
            }

            return `<${tag}${classAttr}${styleAttr}>`;
        });
    }

    /**
     * Sanitize rich-text HTML against XSS before rendering or storing.
     */
    function sanitizeHtml(rawHtml) {
        if (!rawHtml) return '';
        if (typeof window !== 'undefined' && typeof window.DOMParser === 'function') {
            return sanitizeWithDomParser(rawHtml);
        }
        return sanitizeWithFallback(rawHtml);
    }

    /**
     * Estimate reading duration in minutes from HTML or plain text (~200 words/min).
     */
    function readingTime(htmlOrText) {
        if (!htmlOrText) return 1;
        const plain = String(htmlOrText)
            .replace(/<[^>]+>/g, ' ')
            .replace(/&[a-z0-9#]+;/gi, ' ')
            .trim();
        if (!plain) return 1;
        const words = plain.split(/\s+/).filter(Boolean).length;
        return Math.max(1, Math.ceil(words / 200));
    }

    /**
     * Format ISO date string in Vietnamese UI conventions.
     * style: 'short' ("01 Thg 01, 2026"), 'datetime' ("01/01/2026 14:30"), 'input' ("YYYY-MM-DDTHH:mm")
     */
    function formatDate(isoString, style = 'short') {
        if (!isoString) return '—';
        const d = new Date(isoString);
        if (Number.isNaN(d.getTime())) return '—';

        const dd = String(d.getDate()).padStart(2, '0');
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const yyyy = d.getFullYear();
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');

        if (style === 'short') {
            return `${dd} Thg ${mm}, ${yyyy}`;
        }
        if (style === 'datetime') {
            return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
        }
        if (style === 'date') {
            return `${dd}/${mm}/${yyyy}`;
        }
        if (style === 'input') {
            return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
        }
        return `${dd} Thg ${mm}, ${yyyy}`;
    }

    /**
     * Format relative time in Vietnamese.
     */
    function formatRelativeTime(isoString, nowMs = Date.now()) {
        if (!isoString) return '';
        const d = new Date(isoString);
        if (Number.isNaN(d.getTime())) return '';
        const diffSec = Math.floor((nowMs - d.getTime()) / 1000);
        if (diffSec < 60) return 'vừa xong';
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return `${diffMin} phút trước`;
        const diffHour = Math.floor(diffMin / 60);
        if (diffHour < 24) return `${diffHour} giờ trước`;
        const diffDay = Math.floor(diffHour / 24);
        if (diffDay < 7) return `${diffDay} ngày trước`;
        return formatDate(isoString, 'short');
    }

    /**
     * Determine current base path prefix when running inside /blog/ or /cms/.
     */
    function getBasePrefix() {
        if (typeof window === 'undefined' || !window.location) return '';
        const path = window.location.pathname.replace(/\\/g, '/').toLowerCase();
        if (path.includes('/blog/') || path.includes('/cms/')) {
            return '../';
        }
        return '';
    }

    /**
     * Resolve stored relative asset URL for the active page depth.
     */
    function resolveAssetUrl(url, basePrefix) {
        if (!url) return '';
        const trimmed = String(url).trim();
        if (!trimmed) return '';
        if (
            trimmed.startsWith('data:') ||
            trimmed.startsWith('http://') ||
            trimmed.startsWith('https://') ||
            trimmed.startsWith('/') ||
            trimmed.startsWith('../')
        ) {
            return trimmed;
        }
        const prefix = typeof basePrefix === 'string' ? basePrefix : getBasePrefix();
        return `${prefix}${trimmed.replace(/^\.\//, '')}`;
    }

    /**
     * Format file size in human-readable units.
     */
    function formatFileSize(bytes) {
        const size = Number(bytes) || 0;
        if (size < 1024) return `${size} B`;
        if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
        return `${(size / (1024 * 1024)).toFixed(2)} MB`;
    }

    /**
     * Debounce helper for search inputs & autosave.
     */
    function debounce(fn, wait = 250) {
        let timer = null;
        return function debounced(...args) {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                timer = null;
                fn.apply(this, args);
            }, wait);
        };
    }

    /**
     * Generate unique string ID with readable prefix.
     */
    function generateId(prefix = 'id') {
        const rand = Math.random().toString(36).slice(2, 7);
        return `${prefix}_${Date.now().toString(36)}_${rand}`;
    }

    /**
     * Highlight matching search keyword safely (accent-insensitive) using <mark>.
     */
    function highlightKeyword(text, query) {
        const raw = String(text || '');
        const cleanQuery = stripAccents(query || '');
        if (!cleanQuery) return escapeHtml(raw);

        const words = cleanQuery.split(/\s+/).filter(Boolean);
        if (!words.length) return escapeHtml(raw);

        // Map accent-stripped positions back to original characters
        const charMap = [];
        let stripped = '';
        for (let i = 0; i < raw.length; i++) {
            const ch = raw[i];
            const piece = ch
                .replace(/đ/g, 'd')
                .replace(/Đ/g, 'D')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase();
            for (let k = 0; k < piece.length; k++) {
                charMap.push(i);
                stripped += piece[k];
            }
        }

        const ranges = [];
        const tokens = words.length > 1 ? [cleanQuery, ...words] : words;
        tokens.forEach((token) => {
            let idx = 0;
            while ((idx = stripped.indexOf(token, idx)) !== -1) {
                const startOrig = charMap[idx];
                const endOrig = charMap[idx + token.length - 1] + 1;
                ranges.push([startOrig, endOrig]);
                idx += token.length;
            }
        });

        if (!ranges.length) return escapeHtml(raw);

        // Merge overlapping ranges
        ranges.sort((a, b) => a[0] - b[0]);
        const merged = [ranges[0]];
        for (let i = 1; i < ranges.length; i++) {
            const last = merged[merged.length - 1];
            if (ranges[i][0] <= last[1]) {
                last[1] = Math.max(last[1], ranges[i][1]);
            } else {
                merged.push(ranges[i]);
            }
        }

        let result = '';
        let cursor = 0;
        merged.forEach(([start, end]) => {
            if (start > cursor) {
                result += escapeHtml(raw.slice(cursor, start));
            }
            result += `<mark>${escapeHtml(raw.slice(start, end))}</mark>`;
            cursor = end;
        });
        if (cursor < raw.length) {
            result += escapeHtml(raw.slice(cursor));
        }
        return result;
    }

    const api = {
        ALLOWED_HTML_TAGS,
        stripAccents,
        slugify,
        escapeHtml,
        isSafeUrl,
        sanitizeHtml,
        readingTime,
        formatDate,
        formatRelativeTime,
        getBasePrefix,
        resolveAssetUrl,
        formatFileSize,
        debounce,
        generateId,
        highlightKeyword
    };

    globalScope.EduUtils = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : window);
