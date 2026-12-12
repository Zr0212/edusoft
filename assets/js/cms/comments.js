/**
 * EduSoft Blog CMS - Comments Moderation Controller
 * Tabs (All, Pending, Approved, Spam, Trash), search, bulk actions,
 * quick admin reply, and delete confirmation with live badge sync.
 */
(function initCmsCommentsPage() {
    'use strict';

    const Repos = window.EduRepos;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    const STATUS_LABELS = {
        pending: 'Chờ duyệt',
        approved: 'Đã duyệt',
        spam: 'Spam',
        trash: 'Thùng rác'
    };

    const state = {
        status: 'all',
        q: '',
        page: 1,
        limit: 12,
        selectedIds: new Set(),
        user: null
    };

    function updateBulkBar() {
        const bar = document.getElementById('commentsBulkBar');
        const cnt = document.getElementById('commentsSelectedCount');
        if (!bar) return;
        bar.hidden = state.selectedIds.size === 0;
        if (cnt) cnt.textContent = String(state.selectedIds.size);
    }

    function renderTabs(counts = {}) {
        const el = document.getElementById('commentsStatusTabs');
        if (!el) return;
        const defs = [
            { key: 'all', label: 'Tất cả', count: counts.all || 0 },
            { key: 'pending', label: 'Chờ duyệt', count: counts.pending || 0 },
            { key: 'approved', label: 'Đã duyệt', count: counts.approved || 0 },
            { key: 'spam', label: 'Spam', count: counts.spam || 0 },
            { key: 'trash', label: 'Thùng rác', count: counts.trash || 0 }
        ];
        el.innerHTML = defs.map((t) => `
            <button type="button" class="cms-tab-link ${state.status === t.key ? 'is-active' : ''}" data-cm-tab="${t.key}">
                <span>${t.label}</span>
                <span class="cms-tab-count">${t.count}</span>
            </button>
        `).join('');

        el.querySelectorAll('[data-cm-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.status = btn.getAttribute('data-cm-tab');
                state.page = 1;
                state.selectedIds.clear();
                loadComments();
            });
        });
    }

    function openQuickReplyModal(comment) {
        const node = document.createElement('div');
        node.innerHTML = `
            <div style="padding:0.75rem;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;margin-bottom:1rem;font-size:0.86rem;">
                <strong>${Utils.escapeHtml(comment.authorName)}</strong>:
                <p style="margin:0.35rem 0 0;color:#475569;">${Utils.escapeHtml(comment.content)}</p>
            </div>
            <div class="cms-field" style="margin-bottom:0;">
                <label class="cms-label" for="quickReplyContent">Nội dung phản hồi (tự động duyệt bình luận gốc)</label>
                <textarea id="quickReplyContent" class="cms-textarea" rows="4" placeholder="Nhập câu trả lời từ đội ngũ Edusoft..."></textarea>
            </div>
        `;
        const modal = UI.openModal({
            title: 'Trả lời bình luận',
            content: node,
            footer: `
                <button type="button" class="edu-btn edu-btn--secondary" data-modal-close>Hủy</button>
                <button type="button" class="edu-btn edu-btn--primary" id="submitReplyBtn">Gửi phản hồi</button>
            `,
            size: 'sm',
            initialFocusSelector: '#quickReplyContent'
        });
        modal.footerEl.querySelector('#submitReplyBtn').addEventListener('click', async () => {
            const text = node.querySelector('#quickReplyContent').value.trim();
            if (!text) {
                UI.toast({ type: 'warning', message: 'Vui lòng nhập nội dung phản hồi.' });
                return;
            }
            try {
                await Repos.CommentRepo.replyAdmin(comment.id, text);
                modal.close(true);
                UI.toast({ type: 'success', message: 'Đã gửi phản hồi công khai.' });
                await loadComments();
                window.CmsShell.refreshPendingBadge(state.user);
            } catch (err) {
                UI.toast({ type: 'error', message: err.message || 'Không thể gửi phản hồi.' });
            }
        });
    }

    function renderPagination(meta) {
        const el = document.getElementById('commentsPagination');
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
                    loadComments();
                }
            });
        });
    }

    async function loadComments() {
        const area = document.getElementById('commentsTableArea');
        if (!area) return;
        UI.loading(area, 'spinner', { message: 'Đang tải danh sách bình luận...' });
        updateBulkBar();

        try {
            const res = await Repos.CommentRepo.list({
                status: state.status,
                q: state.q,
                page: state.page,
                limit: state.limit
            });
            renderTabs(res.countsByStatus);
            const items = res.items || [];

            if (!items.length) {
                UI.empty(area, { title: 'Không có bình luận nào', desc: 'Chưa có bình luận phù hợp với trạng thái hoặc từ khóa tìm kiếm.' });
                renderPagination({ totalPages: 0 });
                return;
            }

            const allChecked = items.every((c) => state.selectedIds.has(c.id));
            area.innerHTML = `
                <div class="cms-table-wrap">
                    <table class="cms-table">
                        <thead>
                            <tr>
                                <th style="width:40px;"><input type="checkbox" id="selectAllCommentsCb" ${allChecked ? 'checked' : ''} aria-label="Chọn tất cả"></th>
                                <th>Người gửi</th>
                                <th>Nội dung bình luận</th>
                                <th>Bài viết</th>
                                <th>Trạng thái</th>
                                <th>Thời gian</th>
                                <th style="text-align:right;">Thao tác</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${items.map((c) => `
                                <tr>
                                    <td><input type="checkbox" data-cm-cb="${Utils.escapeHtml(c.id)}" ${state.selectedIds.has(c.id) ? 'checked' : ''}></td>
                                    <td>
                                        <strong>${Utils.escapeHtml(c.authorName)}</strong><br>
                                        <span class="cms-help-text">${Utils.escapeHtml(c.authorEmail)}</span>
                                    </td>
                                    <td style="max-width:340px;">
                                        ${c.parentId ? `<span class="cms-help-text" style="display:block;">↳ Trả lời bình luận</span>` : ''}
                                        <span>${Utils.escapeHtml(c.content)}</span>
                                    </td>
                                    <td style="max-width:210px;">
                                        ${c.post
                                            ? `<a href="../blog/chi-tiet.html?slug=${encodeURIComponent(c.post.slug)}" target="_blank" rel="noopener" style="color:#0072FF;font-weight:500;">${Utils.escapeHtml(c.post.title)}</a>`
                                            : '<span class="cms-help-text">Bài viết đã xóa</span>'}
                                    </td>
                                    <td><span class="cms-badge cms-badge--${c.status}">${STATUS_LABELS[c.status] || c.status}</span></td>
                                    <td style="white-space:nowrap;">${Utils.escapeHtml(Utils.formatDate(c.createdAt, 'datetime'))}</td>
                                    <td style="text-align:right;white-space:nowrap;">
                                        <div class="cms-row-actions">
                                            ${c.status !== 'approved' ? `<button type="button" class="cms-icon-btn" data-cm-status="${Utils.escapeHtml(c.id)}" data-next="approved">Duyệt</button>` : ''}
                                            <button type="button" class="cms-icon-btn" data-cm-reply="${Utils.escapeHtml(c.id)}">Trả lời</button>
                                            ${c.status !== 'spam' ? `<button type="button" class="cms-icon-btn" data-cm-status="${Utils.escapeHtml(c.id)}" data-next="spam">Spam</button>` : ''}
                                            ${c.status !== 'trash'
                                                ? `<button type="button" class="cms-icon-btn" data-cm-status="${Utils.escapeHtml(c.id)}" data-next="trash">Thùng rác</button>`
                                                : `<button type="button" class="cms-icon-btn cms-icon-btn--danger" data-cm-del="${Utils.escapeHtml(c.id)}">Xóa hẳn</button>`}
                                        </div>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;

            const selectAll = document.getElementById('selectAllCommentsCb');
            if (selectAll) {
                selectAll.addEventListener('change', () => {
                    items.forEach((c) => (selectAll.checked ? state.selectedIds.add(c.id) : state.selectedIds.delete(c.id)));
                    area.querySelectorAll('[data-cm-cb]').forEach((cb) => { cb.checked = selectAll.checked; });
                    updateBulkBar();
                });
            }
            area.querySelectorAll('[data-cm-cb]').forEach((cb) => {
                cb.addEventListener('change', () => {
                    const id = cb.getAttribute('data-cm-cb');
                    if (cb.checked) state.selectedIds.add(id);
                    else state.selectedIds.delete(id);
                    updateBulkBar();
                });
            });

            area.querySelectorAll('[data-cm-status]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const id = btn.getAttribute('data-cm-status');
                    const next = btn.getAttribute('data-next');
                    try {
                        await Repos.CommentRepo.update(id, { status: next });
                        UI.toast({ type: 'success', message: `Đã chuyển bình luận sang trạng thái "${STATUS_LABELS[next]}".` });
                        await loadComments();
                        window.CmsShell.refreshPendingBadge(state.user);
                    } catch (err) {
                        UI.toast({ type: 'error', message: err.message || 'Cập nhật thất bại.' });
                    }
                });
            });

            area.querySelectorAll('[data-cm-reply]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const cm = items.find((c) => c.id === btn.getAttribute('data-cm-reply'));
                    if (cm) openQuickReplyModal(cm);
                });
            });

            area.querySelectorAll('[data-cm-del]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-cm-del');
                    UI.confirmDelete({
                        title: 'Xóa vĩnh viễn bình luận',
                        message: 'Bình luận và các phản hồi con sẽ bị xóa hoàn toàn khỏi hệ thống.',
                        onConfirm: async () => {
                            await Repos.CommentRepo.remove(id);
                            state.selectedIds.delete(id);
                            UI.toast({ type: 'success', message: 'Đã xóa vĩnh viễn bình luận.' });
                            await loadComments();
                            window.CmsShell.refreshPendingBadge(state.user);
                        }
                    });
                });
            });

            renderPagination(res);
        } catch (err) {
            UI.error(area, { message: err.message || 'Không thể tải bình luận.', onRetry: loadComments });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        window.CmsShell.boot({
            activeNav: 'comments',
            breadcrumb: 'Quản lý bình luận',
            permission: 'comments.moderate',
            onReady: async (user) => {
                state.user = user;
                const searchInput = document.getElementById('commentsSearchInput');
                searchInput.addEventListener('input', Utils.debounce(() => {
                    state.q = searchInput.value.trim();
                    state.page = 1;
                    loadComments();
                }, 250));

                document.querySelectorAll('[data-cm-bulk]').forEach((btn) => {
                    btn.addEventListener('click', async () => {
                        const action = btn.getAttribute('data-cm-bulk');
                        const ids = Array.from(state.selectedIds);
                        if (!ids.length) return;

                        if (action === 'delete') {
                            UI.confirmDelete({
                                title: 'Xóa nhiều bình luận',
                                message: `Bạn có chắc muốn xóa vĩnh viễn ${ids.length} bình luận đã chọn?`,
                                onConfirm: async () => {
                                    await Repos.CommentRepo.bulkRemove(ids);
                                    state.selectedIds.clear();
                                    UI.toast({ type: 'success', message: 'Đã xóa bình luận đã chọn.' });
                                    await loadComments();
                                    window.CmsShell.refreshPendingBadge(state.user);
                                }
                            });
                            return;
                        }

                        try {
                            await Repos.CommentRepo.bulkUpdateStatus(ids, action);
                            state.selectedIds.clear();
                            UI.toast({ type: 'success', message: `Đã cập nhật ${ids.length} bình luận.` });
                            await loadComments();
                            window.CmsShell.refreshPendingBadge(state.user);
                        } catch (err) {
                            UI.toast({ type: 'error', message: err.message || 'Thao tác hàng loạt thất bại.' });
                        }
                    });
                });

                await loadComments();
            }
        });
    });
})();
