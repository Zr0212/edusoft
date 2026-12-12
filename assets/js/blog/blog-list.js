/**
 * EduSoft Blog List (A2) & Category (A3) Controller
 * Supports query params (?page=, ?sort=, ?cat=, ?slug=), category chips,
 * dynamic pagination, Loading/Empty/Error states, and SEO meta updates.
 */
(function initBlogListAndCategory() {
    'use strict';

    const Repos = window.EduRepos;
    const UI = window.EduUI;
    const Shared = window.BlogShared;
    const Utils = window.EduUtils;

    const state = {
        mode: 'list', // 'list' | 'category'
        categorySlug: '',
        sort: 'newest',
        page: 1,
        limit: 9
    };

    function syncStateFromUrl() {
        const params = new URLSearchParams(window.location.search);
        state.page = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);
        state.sort = params.get('sort') === 'views' ? 'views' : 'newest';
        if (state.mode === 'category') {
            state.categorySlug = params.get('slug') || '';
        } else {
            state.categorySlug = params.get('cat') || '';
        }
    }

    function pushUrlState() {
        const params = new URLSearchParams();
        if (state.mode === 'category' && state.categorySlug) {
            params.set('slug', state.categorySlug);
        } else if (state.categorySlug) {
            params.set('cat', state.categorySlug);
        }
        if (state.sort && state.sort !== 'newest') {
            params.set('sort', state.sort);
        }
        if (state.page > 1) {
            params.set('page', String(state.page));
        }
        const qs = params.toString();
        const nextUrl = `${window.location.pathname}${qs ? '?' + qs : ''}`;
        window.history.pushState({ ...state }, '', nextUrl);
    }

    function renderChips(container, categories, activeSlug, isCategoryPage) {
        if (!container) return;
        const allChip = isCategoryPage
            ? `<a href="bai-viet.html" class="blog-chip">Tất cả bài viết</a>`
            : `<button type="button" class="blog-chip ${!activeSlug ? 'is-active' : ''}" data-cat-slug="">Tất cả</button>`;

        const catChips = categories.map((cat) => {
            const active = cat.slug === activeSlug ? 'is-active' : '';
            if (isCategoryPage) {
                return `<a href="danh-muc.html?slug=${encodeURIComponent(cat.slug)}" class="blog-chip ${active}">${Utils.escapeHtml(cat.name)} (${cat.postCount})</a>`;
            }
            return `<button type="button" class="blog-chip ${active}" data-cat-slug="${Utils.escapeHtml(cat.slug)}">${Utils.escapeHtml(cat.name)} (${cat.postCount})</button>`;
        }).join('');

        container.innerHTML = allChip + catChips;

        if (!isCategoryPage) {
            container.querySelectorAll('[data-cat-slug]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    state.categorySlug = btn.getAttribute('data-cat-slug') || '';
                    state.page = 1;
                    pushUrlState();
                    loadPage();
                });
            });
        }
    }

    async function loadPage() {
        const gridContainer = document.getElementById('blogListGrid');
        const paginationContainer = document.getElementById('blogListPagination');
        const chipsContainer = document.getElementById('blogFilterChips');
        const sortSelect = document.getElementById('blogSortSelect');

        if (!gridContainer) return;

        if (sortSelect) sortSelect.value = state.sort;
        UI.loading(gridContainer, 'skeleton', { count: 6 });
        if (paginationContainer) paginationContainer.innerHTML = '';

        try {
            const [settings, categories] = await Promise.all([
                Repos.SettingRepo.get(),
                Repos.CategoryRepo.list({ includeCounts: true, publicOnly: true })
            ]);
            state.limit = Number(settings.postsPerPage) || 9;

            if (state.mode === 'category') {
                const activeCat = categories.find((c) => c.slug === state.categorySlug);
                if (!state.categorySlug || !activeCat) {
                    window.location.replace('404.html');
                    return;
                }

                // Populate category hero banner & SEO
                const titleEl = document.getElementById('catBannerTitle');
                const descEl = document.getElementById('catBannerDesc');
                const countEl = document.getElementById('catBannerCount');
                const crumbEl = document.getElementById('catBreadcrumbName');

                if (titleEl) titleEl.textContent = activeCat.name;
                if (descEl) descEl.textContent = activeCat.description || '';
                if (countEl) countEl.textContent = `${activeCat.postCount} bài viết`;
                if (crumbEl) crumbEl.textContent = activeCat.name;

                Shared.updateSeoMeta({
                    title: `${activeCat.name} - Blog Edusoft`,
                    description: activeCat.description || `Tổng hợp bài viết chuyên mục ${activeCat.name} từ Edusoft.`,
                    canonicalUrl: `https://edusoft.vn/blog/danh-muc.html?slug=${encodeURIComponent(activeCat.slug)}`
                });
                Shared.setJsonLd({
                    '@context': 'https://schema.org',
                    '@type': 'CollectionPage',
                    name: `${activeCat.name} - Edusoft Blog`,
                    description: activeCat.description,
                    url: `https://edusoft.vn/blog/danh-muc.html?slug=${encodeURIComponent(activeCat.slug)}`,
                    inLanguage: 'vi-VN'
                });
            }

            renderChips(chipsContainer, categories, state.categorySlug, state.mode === 'category');

            const res = await Repos.PostRepo.list({
                publicOnly: true,
                categorySlug: state.categorySlug,
                sort: state.sort,
                page: state.page,
                limit: state.limit
            });

            if (!res.items.length) {
                UI.empty(gridContainer, {
                    title: 'Chưa có bài viết',
                    desc: 'Chuyên mục hoặc bộ lọc hiện tại chưa có bài viết được xuất bản.',
                    actionLabel: 'Xem tất cả bài viết',
                    onAction: () => {
                        if (state.mode === 'category') {
                            window.location.href = 'bai-viet.html';
                        } else {
                            state.categorySlug = '';
                            state.page = 1;
                            pushUrlState();
                            loadPage();
                        }
                    }
                });
                return;
            }

            gridContainer.innerHTML = `<div class="blog-cards-grid-3">${res.items.map((p) => Shared.renderVerticalCard(p)).join('')}</div>`;
            Shared.renderPagination(paginationContainer, res, (nextPage) => {
                state.page = nextPage;
                pushUrlState();
                loadPage();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        } catch (err) {
            UI.error(gridContainer, {
                message: err.message || 'Không thể tải danh sách bài viết.',
                onRetry: loadPage
            });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        const root = document.querySelector('[data-blog-page]');
        if (!root) return;
        state.mode = root.getAttribute('data-blog-page') === 'category' ? 'category' : 'list';
        syncStateFromUrl();

        const sortSelect = document.getElementById('blogSortSelect');
        if (sortSelect) {
            sortSelect.addEventListener('change', () => {
                state.sort = sortSelect.value;
                state.page = 1;
                pushUrlState();
                loadPage();
            });
        }

        window.addEventListener('popstate', () => {
            syncStateFromUrl();
            loadPage();
        });

        loadPage();
    });
})();
