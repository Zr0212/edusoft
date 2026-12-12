/**
 * EduSoft Blog CMS - Posts List Controller
 * Status tabs, multi-filter (search, category, author), sorting, pagination,
 * bulk actions, and row actions (Edit, Preview, Duplicate, Delete).
 */
(function initCmsPostsPage() {
    'use strict';

    const Repos = window.EduRepos;
    const Auth = window.EduAuth;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    const STATUS_LABELS = {
        published: 'Đã đăng',
        draft: 'Nháp',
        scheduled: 'Lên lịch',
        archived: 'Lưu trữ'
    };

    const state = {
        status: 'all',
        q: '',
        categoryId: '',
        authorId: '',
        sort: 'newest',
        page: 1,
        limit: 10,
        selectedIds: new Set(),
        user: null,
        items: []
    };

    function updateBulkBar() {
        const bar = document.getElementById('postsBulkBar');
        const countEl = document.getElementById('bulkSelectedCount');
        if (!bar) return;
        const count = state.selectedIds.size;
        bar.hidden = count === 0;
        if (countEl) countEl.textContent = String(count);
    }

    function renderTabs(counts = {}) {
        const tabsEl = document.getElementById('postsStatusTabs');
        if (!tabsEl) return;
        const tabs = [
            { key: 'all', label: 'Tất cả', count: counts.all || 0 },
            { key: 'published', label: 'Đã đăng', count: counts.published || 0 },
            { key: 'draft', label: 'Nháp', count: counts.draft || 0 },
            { key: 'scheduled', label: 'Lên lịch', count: counts.scheduled || 0 },
            { key: 'archived', label: 'Lưu trữ', count: counts.archived || 0 }
        ];
        tabsEl.innerHTML = tabs.map((t) => `
            <button type="button" class="cms-tab-link ${state.status === t.key ? 'is-active' : ''}" data-status-tab="${t.key}">
                <span>${t.label}</span>
                <span class="cms-tab-count">${t.count}</span>
            </button>
        `).join('');

        tabsEl.querySelectorAll('[data-status-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.status = btn.getAttribute('data-status-tab');
                state.page = 1;
                state.selectedIds.clear();
                loadPosts();
            });
        });
    }

    function renderPagination(meta) {
        const el = document.getElementById('postsPagination');
        if (!el) return;
        if (!meta.totalPages || meta.totalPages <= 1) {
            el.innerHTML = '';
            return;
        }
        const btns = Array.from({ length: meta.totalPages }, (_, i) => i + 1).map((p) => `
            <button type="button" class="blog-page-btn ${p === meta.page ? 'is-active' : ''}" data-page="${p}">${p}</button>
        `).join('');
        el.innerHTML = `
            <div class="blog-pagination" style="margin-top:1.25rem;">
                <button type="button" class="blog-page-btn" data-page="${meta.page - 1}" ${meta.page <= 1 ? 'disabled' : ''}>← Trước</button>
                ${btns}
                <button type="button" class="blog-page-btn" data-page="${meta.page + 1}" ${meta.page >= meta.totalPages ? 'disabled' : ''}>Sau →</button>
            </div>
        `;
        el.querySelectorAll('[data-page]').forEach((b) => {
            b.addEventListener('click', () => {
                const next = Number(b.getAttribute('data-page'));
                if (!b.disabled && next !== state.page) {
                    state.page = next;
                    state.selectedIds.clear();
                    loadPosts();
                }
            });
        });
    }

    async function loadFilters() {
        const catSelect = document.getElementById('filterCategorySelect');
        const authorSelect = document.getElementById('filterAuthorSelect');
        try {
            const [cats, users] = await Promise.all([
                Repos.CategoryRepo.list({ includeCounts: false }),
                Repos.UserRepo.listAuthors()
            ]);
            if (catSelect) {
                catSelect.innerHTML = `<option value="">Tất cả danh mục</option>` +
                    cats.map((c) => `<option value="${Utils.escapeHtml(c.id)}">${Utils.escapeHtml(c.name)}</option>`).join('');
            }
            if (authorSelect) {
                authorSelect.innerHTML = `<option value="">Tất cả tác giả</option>` +
                    users.map((u) => `<option value="${Utils.escapeHtml(u.id)}">${Utils.escapeHtml(u.name)}</option>`).join('');
            }
        } catch (_) { /* ignore */ }
    }

    async function loadPosts() {
        const tableArea = document.getElementById('postsTableArea');
        if (!tableArea) return;

        UI.loading(tableArea, 'spinner', { message: 'Đang tải danh sách bài viết...' });
        updateBulkBar();

        try {
            const res = await Repos.PostRepo.list({
                publicOnly: false,
                status: state.status,
                q: state.q,
                categoryId: state.categoryId,
                authorId: state.authorId,
                sort: state.sort,
                page: state.page,
                limit: state.limit
            });

            state.items = res.items || [];
            renderTabs(res.countsByStatus);

            if (!state.items.length) {
                UI.empty(tableArea, {
                    title: 'Không có bài viết nào phù hợp',
                    desc: 'Thử bỏ bớt bộ lọc tìm kiếm hoặc tạo một bài viết mới.',
                    actionLabel: Auth.hasPermission('posts.create', state.user) ? 'Viết bài mới' : '',
                    onAction: () => { window.location.href = 'bai-viet-soan.html'; }
                });
                renderPagination({ totalPages: 0 });
                return;
            }

            const canPublish = Auth.hasPermission('posts.publish', state.user);
            const allSelected = state.items.every((p) => state.selectedIds.has(p.id));

            tableArea.innerHTML = `
                <div class="cms-table-wrap">
                    <table class="cms-table">
                        <thead>
                            <tr>
                                <th style="width:40px;"><input type="checkbox" id="selectAllPostsCb" aria-label="Chọn tất cả" ${allSelected ? 'checked' : ''}></th>
                                <th>Bài viết</th>
                                <th>Danh mục</th>
                                <th>Tác giả</th>
                                <th>Trạng thái</th>
                                <th>Ngày cập nhật</th>
                                <th>Lượt xem</th>
                                <th style="text-align:right;">Thao tác</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${state.items.map((p) => {
                                const thumb = Utils.resolveAssetUrl(p.coverUrl || 'assets/images/blog/cover-01.svg', '../');
                                const canEdit = Auth.canEditPost(p, state.user);
                                const canDel = Auth.canDeletePost(p, state.user);
                                const checked = state.selectedIds.has(p.id) ? 'checked' : '';
                                return `
                                    <tr>
                                        <td><input type="checkbox" data-row-cb="${Utils.escapeHtml(p.id)}" aria-label="Chọn bài ${Utils.escapeHtml(p.title)}" ${checked}></td>
                                        <td>
                                            <div class="cms-post-cell">
                                                <img class="cms-post-thumb" src="${Utils.escapeHtml(thumb)}" alt="" loading="lazy">
                                                <div>
                                                    ${canEdit
                                                        ? `<a href="bai-viet-soan.html?id=${encodeURIComponent(p.id)}" class="cms-post-title-link">${Utils.escapeHtml(p.title)}</a>`
                                                        : `<span class="cms-post-title-link">${Utils.escapeHtml(p.title)}</span>`}
                                                    <span class="cms-help-text">/${Utils.escapeHtml(p.slug)}</span>
                                                </div>
                                            </div>
                                        </td>
                                        <td>${Utils.escapeHtml(p.category ? p.category.name : '—')}</td>
                                        <td>${Utils.escapeHtml(p.author ? p.author.name : '—')}</td>
                                        <td><span class="cms-badge cms-badge--${p.status}">${STATUS_LABELS[p.status] || p.status}</span></td>
                                        <td>${Utils.escapeHtml(Utils.formatDate(p.updatedAt || p.publishedAt || p.createdAt, 'datetime'))}</td>
                                        <td>${(p.views || 0).toLocaleString('vi-VN')}</td>
                                        <td style="text-align:right;white-space:nowrap;">
                                            <div class="cms-row-actions">
                                                ${canEdit ? `<a href="bai-viet-soan.html?id=${encodeURIComponent(p.id)}" class="cms-icon-btn">Sửa</a>` : ''}
                                                <button type="button" class="cms-icon-btn" data-preview-id="${Utils.escapeHtml(p.id)}">Xem</button>
                                                ${Auth.hasPermission('posts.create', state.user) ? `<button type="button" class="cms-icon-btn" data-dup-id="${Utils.escapeHtml(p.id)}">Nhân bản</button>` : ''}
                                                ${canDel ? `<button type="button" class="cms-icon-btn cms-icon-btn--danger" data-del-id="${Utils.escapeHtml(p.id)}">Xóa</button>` : ''}
                                            </div>
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            `;

            // Bind checkboxes
            const selectAllCb = document.getElementById('selectAllPostsCb');
            if (selectAllCb) {
                selectAllCb.addEventListener('change', () => {
                    state.items.forEach((p) => {
                        if (selectAllCb.checked) state.selectedIds.add(p.id);
                        else state.selectedIds.delete(p.id);
                    });
                    tableArea.querySelectorAll('[data-row-cb]').forEach((cb) => { cb.checked = selectAllCb.checked; });
                    updateBulkBar();
                });
            }

            tableArea.querySelectorAll('[data-row-cb]').forEach((cb) => {
                cb.addEventListener('change', () => {
                    const id = cb.getAttribute('data-row-cb');
                    if (cb.checked) state.selectedIds.add(id);
                    else state.selectedIds.delete(id);
                    updateBulkBar();
                });
            });

            // Bind row preview
            tableArea.querySelectorAll('[data-preview-id]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-preview-id');
                    const post = state.items.find((p) => p.id === id);
                    if (post) {
                        UI.previewPost({
                            ...post,
                            authorName: post.author ? post.author.name : '',
                            categoryName: post.category ? post.category.name : ''
                        });
                    }
                });
            });

            // Bind duplicate
            tableArea.querySelectorAll('[data-dup-id]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const id = btn.getAttribute('data-dup-id');
                    btn.disabled = true;
                    try {
                        await Repos.PostRepo.duplicate(id);
                        UI.toast({ type: 'success', message: 'Đã nhân bản bài viết thành bản nháp mới.' });
                        loadPosts();
                    } catch (err) {
                        UI.toast({ type: 'error', message: err.message || 'Không thể nhân bản bài viết.' });
                        btn.disabled = false;
                    }
                });
            });

            // Bind delete
            tableArea.querySelectorAll('[data-del-id]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-del-id');
                    const post = state.items.find((p) => p.id === id);
                    if (!post) return;
                    UI.confirmDelete({
                        title: 'Xóa bài viết',
                        message: 'Bài viết và toàn bộ bình luận liên quan sẽ bị xóa vĩnh viễn.',
                        itemName: post.title,
                        onConfirm: async () => {
                            await Repos.PostRepo.remove(id);
                            state.selectedIds.delete(id);
                            UI.toast({ type: 'success', message: 'Đã xóa bài viết.' });
                            await loadPosts();
                        }
                    });
                });
            });

            // Toggle publish bulk button visibility for contributors
            const bulkPublishBtn = document.querySelector('[data-bulk-action="publish"]');
            if (bulkPublishBtn) bulkPublishBtn.hidden = !canPublish;
            const bulkArchiveBtn = document.querySelector('[data-bulk-action="archive"]');
            if (bulkArchiveBtn) bulkArchiveBtn.hidden = !canPublish;

            renderPagination(res);
        } catch (err) {
            UI.error(tableArea, {
                message: err.message || 'Không thể tải danh sách bài viết.',
                onRetry: loadPosts
            });
        }
    }

    function bindToolbar() {
        const searchInput = document.getElementById('filterSearchInput');
        const catSelect = document.getElementById('filterCategorySelect');
        const authorSelect = document.getElementById('filterAuthorSelect');
        const sortSelect = document.getElementById('filterSortSelect');

        if (searchInput) {
            searchInput.addEventListener('input', Utils.debounce(() => {
                state.q = searchInput.value.trim();
                state.page = 1;
                loadPosts();
            }, 250));
        }
        if (catSelect) {
            catSelect.addEventListener('change', () => {
                state.categoryId = catSelect.value;
                state.page = 1;
                loadPosts();
            });
        }
        if (authorSelect) {
            authorSelect.addEventListener('change', () => {
                state.authorId = authorSelect.value;
                state.page = 1;
                loadPosts();
            });
        }
        if (sortSelect) {
            sortSelect.addEventListener('change', () => {
                state.sort = sortSelect.value;
                state.page = 1;
                loadPosts();
            });
        }

        document.querySelectorAll('[data-bulk-action]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const action = btn.getAttribute('data-bulk-action');
                const ids = Array.from(state.selectedIds);
                if (!ids.length) return;

                if (action === 'delete') {
                    UI.confirmDelete({
                        title: 'Xóa nhiều bài viết',
                        message: `Bạn có chắc muốn xóa ${ids.length} bài viết đã chọn?`,
                        onConfirm: async () => {
                            await Repos.PostRepo.bulkAction(ids, 'delete');
                            state.selectedIds.clear();
                            UI.toast({ type: 'success', message: `Đã xóa ${ids.length} bài viết.` });
                            await loadPosts();
                        }
                    });
                    return;
                }

                try {
                    await Repos.PostRepo.bulkAction(ids, action);
                    state.selectedIds.clear();
                    UI.toast({ type: 'success', message: `Đã cập nhật ${ids.length} bài viết.` });
                    await loadPosts();
                } catch (err) {
                    UI.toast({ type: 'error', message: err.message || 'Thao tác hàng loạt thất bại.' });
                }
            });
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        window.CmsShell.boot({
            activeNav: 'posts',
            breadcrumb: 'Danh sách bài viết',
            permission: ['posts.create', 'posts.edit_own', 'posts.edit_any'],
            onReady: async (user) => {
                state.user = user;
                bindToolbar();
                await loadFilters();
                await loadPosts();
            }
        });
    });
})();
