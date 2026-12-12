/**
 * EduSoft Blog CMS - Role Permissions Matrix Controller
 */
(function initCmsRolesPage() {
    'use strict';

    const Repos = window.EduRepos;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    const PERMISSION_CATALOG = [
        { key: 'dashboard.view', label: 'Xem Dashboard tổng quan' },
        { key: 'stats.view_all', label: 'Xem thống kê toàn bộ hệ thống' },
        { key: 'stats.view_own', label: 'Xem thống kê bài viết của mình' },
        { key: 'posts.create', label: 'Tạo bài viết mới' },
        { key: 'posts.edit_own', label: 'Chỉnh sửa bài viết của mình' },
        { key: 'posts.edit_any', label: 'Chỉnh sửa bài viết của người khác' },
        { key: 'posts.delete_own', label: 'Xóa bài viết của mình' },
        { key: 'posts.delete_any', label: 'Xóa bài viết của người khác' },
        { key: 'posts.publish', label: 'Xuất bản / đặt lịch / lưu trữ bài viết' },
        { key: 'taxonomy.manage', label: 'Quản lý Danh mục & Tags' },
        { key: 'media.upload', label: 'Tải lên & chỉnh sửa Media' },
        { key: 'media.delete', label: 'Xóa tệp khỏi thư viện Media' },
        { key: 'comments.moderate', label: 'Kiểm duyệt & trả lời bình luận' },
        { key: 'users.manage', label: 'Quản lý Người dùng & Phân quyền' },
        { key: 'settings.manage', label: 'Quản lý Cài đặt hệ thống & Sao lưu' }
    ];

    let rolesData = [];

    function renderMatrix() {
        const area = document.getElementById('rolesMatrixArea');
        if (!area) return;

        area.innerHTML = `
            <div class="cms-table-wrap">
                <table class="cms-table">
                    <thead>
                        <tr>
                            <th>Quyền chức năng</th>
                            ${rolesData.map((r) => `
                                <th style="text-align:center;">
                                    <div>${Utils.escapeHtml(r.name)}</div>
                                    ${r.locked ? `<span class="cms-badge cms-badge--published" style="margin-top:4px;font-size:0.68rem;">Mặc định khóa</span>` : ''}
                                </th>
                            `).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${PERMISSION_CATALOG.map((perm) => `
                            <tr>
                                <td>
                                    <strong>${Utils.escapeHtml(perm.label)}</strong><br>
                                    <code style="font-size:0.75rem;color:#64748B;">${perm.key}</code>
                                </td>
                                ${rolesData.map((role) => {
                                    const checked = (role.permissions || []).includes(perm.key);
                                    return `
                                        <td style="text-align:center;">
                                            <input type="checkbox"
                                                   data-role-id="${Utils.escapeHtml(role.id)}"
                                                   data-perm-key="${perm.key}"
                                                   aria-label="${Utils.escapeHtml(perm.label)} cho ${Utils.escapeHtml(role.name)}"
                                                   ${checked ? 'checked' : ''}
                                                   ${role.locked ? 'disabled' : ''}>
                                        </td>
                                    `;
                                }).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    async function loadRoles() {
        const area = document.getElementById('rolesMatrixArea');
        UI.loading(area, 'spinner', { message: 'Đang tải ma trận phân quyền...' });
        try {
            rolesData = await Repos.RoleRepo.list();
            renderMatrix();
        } catch (err) {
            UI.error(area, { message: err.message || 'Không thể tải ma trận phân quyền.', onRetry: loadRoles });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        window.CmsShell.boot({
            activeNav: 'roles',
            breadcrumb: 'Phân quyền người dùng',
            permission: 'users.manage',
            onReady: async () => {
                document.getElementById('saveRolesBtn').addEventListener('click', async () => {
                    const btn = document.getElementById('saveRolesBtn');
                    btn.disabled = true;
                    try {
                        for (const role of rolesData) {
                            if (role.locked) continue;
                            const cbs = Array.from(document.querySelectorAll(`input[data-role-id="${role.id}"]:checked`));
                            const perms = cbs.map((cb) => cb.getAttribute('data-perm-key'));
                            await Repos.RoleRepo.update(role.id, { permissions: perms });
                        }
                        UI.toast({ type: 'success', message: 'Đã lưu cấu hình phân quyền.' });
                        await loadRoles();
                    } catch (err) {
                        UI.toast({ type: 'error', message: err.message || 'Lưu phân quyền thất bại.' });
                    } finally {
                        btn.disabled = false;
                    }
                });

                document.getElementById('resetRolesBtn').addEventListener('click', () => {
                    UI.confirmDelete({
                        title: 'Khôi phục phân quyền mặc định',
                        message: 'Toàn bộ chỉnh sửa quyền của Biên tập viên, Tác giả và Cộng tác viên sẽ trở về mặc định.',
                        confirmLabel: 'Khôi phục',
                        onConfirm: async () => {
                            rolesData = await Repos.RoleRepo.resetDefaults();
                            renderMatrix();
                            UI.toast({ type: 'success', message: 'Đã khôi phục ma trận phân quyền mặc định.' });
                        }
                    });
                });

                await loadRoles();
            }
        });
    });
})();
