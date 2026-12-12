/**
 * EduSoft Blog Search (A5) Controller
 * Accent-insensitive search with 250ms debounce, keyword highlighting,
 * relevance ordering, pagination, and category/keyword suggestions on empty results.
 */
(function initBlogSearchPage() {
    'use strict';

    const Repos = window.EduRepos;
    const UI = window.EduUI;
    const Shared = window.BlogShared;
    const Utils = window.EduUtils;

    const SUGGESTED_KEYWORDS = ['Chuyển đổi số', 'LMS', 'Dữ liệu', 'Tự động hóa', 'Khảo thí'];
    let currentQuery = '';
    let currentPage = 1;

    function syncUrl(replace = true) {
        const params = new URLSearchParams();
        if (currentQuery) params.set('q', currentQuery);
        if (currentPage > 1) params.set('page', String(currentPage));
        const qs = params.toString();
        const url = `${window.location.pathname}${qs ? '?' + qs : ''}`;
        if (replace) {
            window.history.replaceState({ q: currentQuery, page: currentPage }, '', url);
        } else {
            window.history.pushState({ q: currentQuery, page: currentPage }, '', url);
        }
    }

    async function runSearch() {
        const summaryEl = document.getElementById('searchSummary');
        const resultsEl = document.getElementById('searchResultsGrid');
        const paginationEl = document.getElementById('searchPagination');
        const suggestionsEl = document.getElementById('searchSuggestions');
        if (!resultsEl) return;

        UI.loading(resultsEl, 'skeleton', { count: 6 });
        if (paginationEl) paginationEl.innerHTML = '';

        try {
            const [settings, categories] = await Promise.all([
                Repos.SettingRepo.get(),
                Repos.CategoryRepo.list({ includeCounts: true, publicOnly: true })
            ]);
            const limit = Number(settings.postsPerPage) || 9;

            if (suggestionsEl) {
                suggestionsEl.innerHTML = `
                    <span class="search-suggestions-label">Từ khóa gợi ý:</span>
                    <div class="blog-chips-scroll" style="justify-content:center;flex-wrap:wrap;">
                        ${SUGGESTED_KEYWORDS.map((kw) => `<button type="button" class="blog-chip" data-suggest-kw="${Utils.escapeHtml(kw)}">${Utils.escapeHtml(kw)}</button>`).join('')}
                        ${categories.slice(0, 4).map((c) => `<a href="${Shared.getCategoryHref(c)}" class="blog-chip">${Utils.escapeHtml(c.name)}</a>`).join('')}
                    </div>
                `;
                suggestionsEl.querySelectorAll('[data-suggest-kw]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const kw = btn.getAttribute('data-suggest-kw') || '';
                        const input = document.getElementById('searchPageInput');
                        if (input) input.value = kw;
                        currentQuery = kw;
                        currentPage = 1;
                        syncUrl(false);
                        runSearch();
                    });
                });
            }

            if (!currentQuery) {
                if (summaryEl) summaryEl.textContent = 'Nhập từ khóa để tìm kiếm bài viết';
                const recent = await Repos.PostRepo.list({ publicOnly: true, sort: 'newest', limit: 6 });
                resultsEl.innerHTML = `<div class="blog-cards-grid-3">${recent.items.map((p) => Shared.renderVerticalCard(p)).join('')}</div>`;
                return;
            }

            const res = await Repos.PostRepo.list({
                publicOnly: true,
                q: currentQuery,
                sort: 'relevance',
                page: currentPage,
                limit
            });

            if (summaryEl) {
                summaryEl.innerHTML = `Tìm thấy <strong>${res.total}</strong> kết quả cho “${Utils.escapeHtml(currentQuery)}”`;
            }

            if (!res.items.length) {
                UI.empty(resultsEl, {
                    icon: '🔍',
                    title: `Không tìm thấy kết quả nào cho “${currentQuery}”`,
                    desc: 'Hãy thử từ khóa ngắn gọn hơn hoặc chọn một trong các chủ đề gợi ý phía trên.',
                    actionLabel: 'Xem tất cả bài viết',
                    onAction: () => { window.location.href = 'bai-viet.html'; }
                });
                return;
            }

            resultsEl.innerHTML = `<div class="blog-cards-grid-3">${res.items.map((p) => Shared.renderVerticalCard(p, { highlightQuery: currentQuery })).join('')}</div>`;
            Shared.renderPagination(paginationEl, res, (nextPage) => {
                currentPage = nextPage;
                syncUrl(false);
                runSearch();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        } catch (err) {
            UI.error(resultsEl, {
                message: err.message || 'Không thể thực hiện tìm kiếm.',
                onRetry: runSearch
            });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        const input = document.getElementById('searchPageInput');
        const form = document.getElementById('searchPageForm');
        if (!input || !form) return;

        const params = new URLSearchParams(window.location.search);
        currentQuery = (params.get('q') || '').trim();
        currentPage = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);
        input.value = currentQuery;

        const debouncedSearch = Utils.debounce(() => {
            currentQuery = input.value.trim();
            currentPage = 1;
            syncUrl(true);
            runSearch();
        }, 250);

        input.addEventListener('input', debouncedSearch);
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            currentQuery = input.value.trim();
            currentPage = 1;
            syncUrl(false);
            runSearch();
        });

        window.addEventListener('popstate', () => {
            const p = new URLSearchParams(window.location.search);
            currentQuery = (p.get('q') || '').trim();
            currentPage = Math.max(1, parseInt(p.get('page') || '1', 10) || 1);
            input.value = currentQuery;
            runSearch();
        });

        runSearch();
    });
})();
