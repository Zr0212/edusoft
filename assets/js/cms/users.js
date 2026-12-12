/**
 * EduSoft Blog CMS - Users List & User Authoring Controller
 * Handles both nguoi-dung.html (table, filter, lock/unlock, delete)
 * and nguoi-dung-soan.html[?id=] (create/edit, password strength meter, avatar picker).
 */
(function initCmsUsersPage() {
    'use strict';

    const Repos = window.EduRepos;
    const Auth = window.EduAuth;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    const state = {
        roleId: '',
        q: '',
        currentUser: null
    };

    /* ==================== LIST PAGE ==================== */
    async function loadUsersList() {
        const area = document.getElementById('usersTableArea');
        if (!area) return;
        UI.loading(area, 'spinner', { message: 'Đang tải danh sách người dùng...' });

        try {
            const users = await Repos.UserRepo.list({ roleId: state.roleId, q: state.q });
            if (!users.length) {
                UI.empty(area, {
                    title: 'Không tìm thấy tài khoản nào',
                    desc: 'Thử điều chỉnh từ khóa tìm kiếm hoặc tạo người dùng mới.',
                    actionLabel: 'Thêm người dùng',
                    onAction: () => { window.location.href = 'nguoi-dung-soan.html'; }
                });
                return;
            }

            area.innerHTML = `
                <div class="cms-table-wrap">
                    <table class="cms-table">
                        <thead>
                            <tr>
                                <th>Thành viên</th>
                                <th>Email</th>
                                <th>Vai trò</th>
                                <th>Số bài</th>
                                <th>Trạng thái</th>
                                <th>Đăng nhập gần nhất</th>
                                <th style="text-align:right;">Thao tác</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${users.map((u) => {
                                const isSelf = u.id === state.currentUser.id;
                                const avatarSrc = Utils.resolveAssetUrl(u.avatar || 'assets/images/blog/avatar-default.svg', '../');
                                return `
                                    <tr>
                                        <td>
                                            <div style="display:flex;align-items:center;gap:0.65rem;">
                                                <img src="${Utils.escapeHtml(avatarSrc)}" alt="" style="width:36px;height:36px;border-radius:50%;object-fit:cover;border:1px solid #E2E8F0;">
                                                <div>
                                                    <strong>${Utils.escapeHtml(u.name)}</strong>
                                                    ${isSelf ? '<span class="cms-badge cms-badge--published" style="margin-left:0.35rem;">Bạn</span>' : ''}
                                                </div>
                                            </div>
                                        </td>
                                        <td>${Utils.escapeHtml(u.email)}</td>
                                        <td><span class="cms-badge cms-badge--draft">${Utils.escapeHtml(u.roleName)}</span></td>
                                        <td>${u.postCount || 0}</td>
                                        <td><span class="cms-badge cms-badge--${u.status}">${u.status === 'locked' ? 'Đang khóa' : 'Hoạt động'}</span></td>
                                        <td>${u.lastLoginAt ? Utils.escapeHtml(Utils.formatDate(u.lastLoginAt, 'datetime')) : 'Chưa đăng nhập'}</td>
                                        <td style="text-align:right;white-space:nowrap;">
                                            <div class="cms-row-actions">
                                                <a href="nguoi-dung-soan.html?id=${encodeURIComponent(u.id)}" class="cms-icon-btn">Sửa</a>
                                                ${!isSelf ? `
                                                    <button type="button" class="cms-icon-btn" data-toggle-lock="${Utils.escapeHtml(u.id)}">${u.status === 'locked' ? 'Mở khóa' : 'Khóa'}</button>
                                                    <button type="button" class="cms-icon-btn cms-icon-btn--danger" data-del-user="${Utils.escapeHtml(u.id)}">Xóa</button>
                                                ` : ''}
                                            </div>
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            `;

            area.querySelectorAll('[data-toggle-lock]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const id = btn.getAttribute('data-toggle-lock');
                    try {
                        const updated = await Repos.UserRepo.toggleLock(id);
                        UI.toast({
                            type: 'success',
                            message: updated.status === 'locked' ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.'
                        });
                        await loadUsersList();
                    } catch (err) {
                        UI.toast({ type: 'error', message: err.message || 'Không thể thay đổi trạng thái tài khoản.' });
                    }
                });
            });

            area.querySelectorAll('[data-del-user]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const user = users.find((u) => u.id === btn.getAttribute('data-del-user'));
                    if (!user) return;
                    UI.confirmDelete({
                        title: 'Xóa tài khoản người dùng',
                        message: 'Tài khoản này sẽ không thể đăng nhập CMS nữa.',
                        itemName: `${user.name} (${user.email})`,
                        onConfirm: async () => {
                            await Repos.UserRepo.remove(user.id);
                            UI.toast({ type: 'success', message: 'Đã xóa người dùng.' });
                            await loadUsersList();
                        }
                    });
                });
            });
        } catch (err) {
            UI.error(area, { message: err.message || 'Không thể tải danh sách người dùng.', onRetry: loadUsersList });
        }
    }

    /* ==================== CREATE / EDIT FORM PAGE ==================== */
    async function initUserForm() {
        const params = new URLSearchParams(window.location.search);
        const userId = params.get('id') || null;
        const heading = document.getElementById('userFormHeading');
        const form = document.getElementById('cmsUserForm');
        const roleSelect = document.getElementById('userRoleSelect');
        const passInput = document.getElementById('userPasswordInput');
        const passHint = document.getElementById('userPasswordHint');
        const strengthBar = document.getElementById('userPassStrengthText');
        const avatarPreview = document.getElementById('userAvatarPreview');
        const avatarInput = document.getElementById('userAvatarInput');

        try {
            const roles = await Repos.RoleRepo.list();
            roleSelect.innerHTML = roles.map((r) => `<option value="${Utils.escapeHtml(r.id)}">${Utils.escapeHtml(r.name)}</option>`).join('');

            if (userId) {
                if (heading) heading.textContent = 'Chỉnh sửa người dùng';
                if (passHint) passHint.textContent = '(Để trống nếu giữ nguyên mật khẩu hiện tại)';
                const target = await Repos.UserRepo.get(userId);
                document.getElementById('userNameInput').value = target.name || '';
                document.getElementById('userEmailInput').value = target.email || '';
                roleSelect.value = target.roleId || 'author';
                document.getElementById('userStatusSelect').value = target.status || 'active';
                document.getElementById('userBioInput').value = target.bio || '';
                avatarInput.value = target.avatar || 'assets/images/blog/avatar-default.svg';
                avatarPreview.src = Utils.resolveAssetUrl(avatarInput.value, '../');

                if (userId === state.currentUser.id) {
                    roleSelect.disabled = true;
                    document.getElementById('userStatusSelect').disabled = true;
                }
            } else {
                passInput.required = true;
                avatarPreview.src = Utils.resolveAssetUrl('assets/images/blog/avatar-default.svg', '../');
            }
        } catch (err) {
            UI.error(document.getElementById('userFormContainer'), {
                message: err.message || 'Không thể tải thông tin người dùng.',
                onRetry: initUserForm
            });
            return;
        }

        passInput.addEventListener('input', () => {
            if (!passInput.value) {
                strengthBar.textContent = '';
                return;
            }
            const res = Auth.validatePasswordStrength(passInput.value);
            const colors = ['#DC2626', '#EF4444', '#F59E0B', '#22C55E', '#16A34A'];
            strengthBar.style.color = colors[res.score] || '#64748B';
            strengthBar.textContent = `Độ mạnh: ${res.label} (tối thiểu 6 ký tự, nên kết hợp chữ hoa, số & ký tự đặc biệt)`;
        });

        document.getElementById('pickUserAvatarBtn').addEventListener('click', async () => {
            const media = await UI.pickMedia({ multiple: false });
            if (media) {
                avatarInput.value = media.url;
                avatarPreview.src = Utils.resolveAssetUrl(media.url, '../');
            }
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = document.getElementById('saveUserSubmitBtn');
            const payload = {
                name: document.getElementById('userNameInput').value.trim(),
                email: document.getElementById('userEmailInput').value.trim(),
                roleId: roleSelect.value,
                status: document.getElementById('userStatusSelect').value,
                bio: document.getElementById('userBioInput').value.trim(),
                avatar: avatarInput.value.trim() || 'assets/images/blog/avatar-default.svg'
            };
            if (passInput.value) {
                payload.password = passInput.value;
            }

            submitBtn.disabled = true;
            try {
                if (userId) {
                    await Repos.UserRepo.update(userId, payload);
                    UI.toast({ type: 'success', message: 'Đã cập nhật thông tin người dùng!' });
                } else {
                    await Repos.UserRepo.create(payload);
                    UI.toast({ type: 'success', message: 'Đã tạo người dùng mới thành công!' });
                }
                setTimeout(() => { window.location.href = 'nguoi-dung.html'; }, 350);
            } catch (err) {
                UI.toast({ type: 'error', message: err.message || 'Không thể lưu người dùng.' });
                submitBtn.disabled = false;
            }
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        const pageType = document.body.getAttribute('data-cms-page') || 'users-list';
        window.CmsShell.boot({
            activeNav: 'users',
            breadcrumb: pageType === 'users-form' ? 'Thông tin người dùng' : 'Danh sách người dùng',
            permission: 'users.manage',
            onReady: async (user) => {
                state.currentUser = user;
                if (pageType === 'users-form') {
                    await initUserForm();
                } else {
                    document.getElementById('usersSearchInput').addEventListener('input', Utils.debounce((e) => {
                        state.q = e.target.value.trim();
                        loadUsersList();
                    }, 250));
                    document.getElementById('usersRoleFilter').addEventListener('change', (e) => {
                        state.roleId = e.target.value;
                        loadUsersList();
                    });
                    await loadUsersList();
                }
            }
        });
    });
})();
