/**
 * EduSoft Blog Website - Shared Rendering & SEO Helpers
 */
(function initBlogShared(globalScope) {
    'use strict';

    const Utils = globalScope.EduUtils;
    const Repos = globalScope.EduRepos;

    function formatCardMeta(post) {
        const dateStr = Utils.formatDate(post.publishedAt || post.createdAt, 'short');
        const diffDays = post.publishedAt
            ? Math.floor((Date.now() - new Date(post.publishedAt).getTime()) / (1000 * 60 * 60 * 24))
            : 99;
        const suffix = diffDays >= 0 && diffDays < 7
            ? Utils.formatRelativeTime(post.publishedAt)
            : `${post.readingMinutes || 2} phút đọc`;
        return `${dateStr} • ${suffix}`;
    }

    function getCoverSrc(post) {
        const raw = (post && post.coverUrl) ? post.coverUrl : 'assets/images/blog/cover-01.svg';
        return Utils.resolveAssetUrl(raw, '../');
    }

    function getPostHref(post) {
        return `chi-tiet.html?slug=${encodeURIComponent(post.slug)}`;
    }

    function getCategoryHref(category) {
        return `danh-muc.html?slug=${encodeURIComponent(category.slug)}`;
    }

    /**
     * Render standard vertical blog card (matches "Bài đăng mới" & "Chuyển đổi số" cards).
     */
    function renderVerticalCard(post, options = {}) {
        const { highlightQuery = '' } = options;
        const href = getPostHref(post);
        const coverSrc = getCoverSrc(post);
        const titleHtml = highlightQuery
            ? Utils.highlightKeyword(post.title, highlightQuery)
            : Utils.escapeHtml(post.title);
        const excerptHtml = highlightQuery
            ? Utils.highlightKeyword(post.excerpt || '', highlightQuery)
            : Utils.escapeHtml(post.excerpt || '');

        return `
            <article class="blog-card">
                <a href="${href}" class="blog-card-thumb-link" aria-label="${Utils.escapeHtml(post.title)}">
                    <img class="blog-card-thumb"
                         src="${Utils.escapeHtml(coverSrc)}"
                         alt="${Utils.escapeHtml(post.coverAlt || post.title)}"
                         width="400" height="250"
                         loading="lazy" decoding="async">
                </a>
                <div class="blog-card-body">
                    <div class="blog-card-meta">${Utils.escapeHtml(formatCardMeta(post))}</div>
                    <h3 class="blog-card-title">
                        <a href="${href}">${titleHtml}</a>
                    </h3>
                    <p class="blog-card-excerpt">${excerptHtml}</p>
                    <a href="${href}" class="blog-card-readmore">Đọc thêm</a>
                </div>
            </article>
        `;
    }

    /**
     * Render featured carousel horizontal card (inside Hero box).
     */
    function renderFeaturedCard(post) {
        const href = getPostHref(post);
        const coverSrc = getCoverSrc(post);
        return `
            <article class="blog-featured-card">
                <a href="${href}" class="blog-featured-thumb-link" aria-label="${Utils.escapeHtml(post.title)}">
                    <img class="blog-featured-thumb"
                         src="${Utils.escapeHtml(coverSrc)}"
                         alt="${Utils.escapeHtml(post.coverAlt || post.title)}"
                         width="160" height="160"
                         loading="lazy" decoding="async">
                </a>
                <div class="blog-featured-body">
                    <h3 class="blog-featured-title">
                        <a href="${href}">${Utils.escapeHtml(post.title)}</a>
                    </h3>
                    <p class="blog-featured-excerpt">${Utils.escapeHtml(post.excerpt || '')}</p>
                    <a href="${href}" class="blog-featured-readmore">Đọc thêm</a>
                </div>
            </article>
        `;
    }

    /**
     * Render large Bento overlay card (Card 1 in "Bài đăng mới").
     */
    function renderBentoLargeCard(post) {
        const href = getPostHref(post);
        const coverSrc = getCoverSrc(post);
        return `
            <article class="blog-bento-featured">
                <a href="${href}" class="blog-bento-overlay-card">
                    <img class="blog-bento-overlay-img"
                         src="${Utils.escapeHtml(coverSrc)}"
                         alt="${Utils.escapeHtml(post.coverAlt || post.title)}"
                         width="800" height="450"
                         loading="lazy" decoding="async">
                    <div class="blog-bento-overlay-scrim" aria-hidden="true"></div>
                    <div class="blog-bento-overlay-content">
                        <div class="blog-bento-overlay-meta">${Utils.escapeHtml(formatCardMeta(post))}</div>
                        <h3 class="blog-bento-overlay-title">${Utils.escapeHtml(post.title)}</h3>
                        <p class="blog-bento-overlay-excerpt">${Utils.escapeHtml(post.excerpt || '')}</p>
                    </div>
                </a>
            </article>
        `;
    }

    /**
     * Render "Dành cho bạn" horizontal card with outline pill button + blue circle arrow.
     */
    function renderForYouCard(post) {
        const href = getPostHref(post);
        const coverSrc = getCoverSrc(post);
        const dateOnly = Utils.formatDate(post.publishedAt || post.createdAt, 'short');
        return `
            <article class="blog-foryou-card">
                <a href="${href}" class="blog-foryou-thumb-link" aria-label="${Utils.escapeHtml(post.title)}">
                    <img class="blog-foryou-thumb"
                         src="${Utils.escapeHtml(coverSrc)}"
                         alt="${Utils.escapeHtml(post.coverAlt || post.title)}"
                         width="200" height="200"
                         loading="lazy" decoding="async">
                </a>
                <div class="blog-foryou-body">
                    <div class="blog-card-meta">${Utils.escapeHtml(dateOnly)}</div>
                    <h3 class="blog-card-title">
                        <a href="${href}">${Utils.escapeHtml(post.title)}</a>
                    </h3>
                    <p class="blog-card-excerpt">${Utils.escapeHtml(post.excerpt || '')}</p>
                    <a href="${href}" class="blog-foryou-btn">
                        <span>Đọc thêm</span>
                        <span class="blog-foryou-btn-icon" aria-hidden="true">
                            <iconify-icon icon="ph:arrow-right-bold"></iconify-icon>
                        </span>
                    </a>
                </div>
            </article>
        `;
    }

    /**
     * Render pagination bar into target container and bind page click callback.
     */
    function renderPagination(container, { page, totalPages }, onPageChange) {
        if (!container) return;
        if (!totalPages || totalPages <= 1) {
            container.innerHTML = '';
            return;
        }

        const pages = [];
        for (let p = 1; p <= totalPages; p++) {
            if (p === 1 || p === totalPages || Math.abs(p - page) <= 1) {
                pages.push(p);
            } else if (pages[pages.length - 1] !== '...') {
                pages.push('...');
            }
        }

        const buttonsHtml = pages.map((p) => {
            if (p === '...') {
                return `<span style="padding:0 0.4rem;color:#64748B;">...</span>`;
            }
            const active = p === page ? 'is-active' : '';
            return `<button type="button" class="blog-page-btn ${active}" data-page="${p}" ${p === page ? 'aria-current="page"' : ''}>${p}</button>`;
        }).join('');

        container.innerHTML = `
            <nav class="blog-pagination" aria-label="Phân trang bài viết">
                <button type="button" class="blog-page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← Trước</button>
                ${buttonsHtml}
                <button type="button" class="blog-page-btn" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Sau →</button>
            </nav>
        `;

        container.querySelectorAll('[data-page]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetPage = Number(btn.getAttribute('data-page'));
                if (!btn.disabled && targetPage >= 1 && targetPage <= totalPages && targetPage !== page) {
                    onPageChange(targetPage);
                }
            });
        });
    }

    /**
     * Bind hero/header search forms to navigate cleanly to tim-kiem.html?q=...
     */
    function bindSearchForms() {
        document.querySelectorAll('[data-blog-search-form]').forEach((form) => {
            if (form.dataset.bound === '1') return;
            form.dataset.bound = '1';
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const input = form.querySelector('input[name="q"]');
                const val = input ? input.value.trim() : '';
                if (!val) {
                    window.location.href = 'tim-kiem.html';
                    return;
                }
                window.location.href = `tim-kiem.html?q=${encodeURIComponent(val)}`;
            });
        });
    }

    /**
     * Dynamically update document SEO tags (<title>, description, canonical, OG, Twitter).
     */
    function updateSeoMeta({
        title = '',
        description = '',
        canonicalUrl = '',
        ogImage = 'https://edusoft.vn/assets/images/common/logo.png',
        ogType = 'website'
    } = {}) {
        if (title) document.title = title;

        const setMeta = (selector, attr, keyName, content) => {
            if (!content) return;
            let el = document.head.querySelector(selector);
            if (!el) {
                el = document.createElement('meta');
                el.setAttribute(attr, keyName);
                document.head.appendChild(el);
            }
            el.setAttribute('content', content);
        };

        setMeta('meta[name="description"]', 'name', 'description', description);
        setMeta('meta[property="og:type"]', 'property', 'og:type', ogType);
        setMeta('meta[property="og:title"]', 'property', 'og:title', title);
        setMeta('meta[property="og:description"]', 'property', 'og:description', description);
        setMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
        setMeta('meta[property="og:image"]', 'property', 'og:image', ogImage);
        setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', title);
        setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description);
        setMeta('meta[name="twitter:image"]', 'name', 'twitter:image', ogImage);

        if (canonicalUrl) {
            let link = document.head.querySelector('link[rel="canonical"]');
            if (!link) {
                link = document.createElement('link');
                link.setAttribute('rel', 'canonical');
                document.head.appendChild(link);
            }
            link.setAttribute('href', canonicalUrl);
        }
    }

    function setJsonLd(schemaObj) {
        if (!schemaObj) return;
        let script = document.getElementById('blogDynamicJsonLd');
        if (!script) {
            script = document.createElement('script');
            script.type = 'application/ld+json';
            script.id = 'blogDynamicJsonLd';
            document.head.appendChild(script);
        }
        script.textContent = JSON.stringify(schemaObj);
    }

    /**
     * Initialize 404 suggested posts if current page is blog/404.html.
     */
    async function init404Suggestions() {
        const container = document.getElementById('blog404Suggestions');
        if (!container || !Repos) return;
        globalScope.EduUI.loading(container, 'skeleton', { count: 3 });
        try {
            const res = await Repos.PostRepo.list({ publicOnly: true, sort: 'views', limit: 3 });
            if (!res.items.length) {
                container.innerHTML = '';
                return;
            }
            container.innerHTML = `<div class="blog-cards-grid-3">${res.items.map((p) => renderVerticalCard(p)).join('')}</div>`;
        } catch (err) {
            globalScope.EduUI.error(container, {
                message: err.message || 'Không thể tải bài viết gợi ý.',
                onRetry: init404Suggestions
            });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        bindSearchForms();
        if (document.getElementById('blog404Suggestions')) {
            init404Suggestions();
        }
    });

    globalScope.BlogShared = {
        formatCardMeta,
        getCoverSrc,
        getPostHref,
        getCategoryHref,
        renderVerticalCard,
        renderFeaturedCard,
        renderBentoLargeCard,
        renderForYouCard,
        renderPagination,
        bindSearchForms,
        updateSeoMeta,
        setJsonLd
    };
})(typeof globalThis !== 'undefined' ? globalThis : window);
