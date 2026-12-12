/**
 * EduSoft Blog CMS - Shared Shell & RBAC Guard
 * Renders responsive sidebar, topbar, pending comment bell, user dropdown,
 * and enforces page-level permissions before page controller init.
 */
(function initCmsShell(globalScope) {
    'use strict';

    const Auth = globalScope.EduAuth;
    const Repos = globalScope.EduRepos;
    const Utils = globalScope.EduUtils;
    const UI = globalScope.EduUI;

    const MENU_GROUPS = [
        {
            label: 'Tổng quan',
            items: [
                { id: 'dashboard', label: 'Bảng điều khiển', href: 'index.html', icon: 'ph:squares-four-bold', perm: 'dashboard.view' }
            ]
        },
        {
            label: 'Nội dung Blog',
            items: [
                { id: 'posts', label: 'Tất cả bài viết', href: 'bai-viet.html', icon: 'ph:article-bold', perm: ['posts.create', 'posts.edit_own', 'posts.edit_any'] },
                { id: 'post-create', label: 'Viết bài mới', href: 'bai-viet-soan.html', icon: 'ph:note-pencil-bold', perm: 'posts.create' },
                { id: 'categories', label: 'Danh mục', href: 'danh-muc.html', icon: 'ph:folders-bold', perm: 'taxonomy.manage' },
                { id: 'tags', label: 'Tags', href: 'tags.html', icon: 'ph:tag-bold', perm: 'taxonomy.manage' },
                { id: 'media', label: 'Thư viện Media', href: 'media.html', icon: 'ph:images-bold', perm: 'media.upload' },
                { id: 'comments', label: 'Bình luận', href: 'binh-luan.html', icon: 'ph:chat-dots-bold', perm: 'comments.moderate', badgeId: 'sidebarPendingComments' }
            ]
        },
        {
            label: 'Hệ thống',
            items: [
                { id: 'stats', label: 'Thống kê Blog', href: 'thong-ke.html', icon: 'ph:chart-line-up-bold', perm: ['stats.view_all', 'stats.view_own'] },
                { id: 'users', label: 'Người dùng', href: 'nguoi-dung.html', icon: 'ph:users-three-bold', perm: 'users.manage' },
                { id: 'roles', label: 'Phân quyền', href: 'phan-quyen.html', icon: 'ph:shield-check-bold', perm: 'users.manage' },
                { id: 'settings', label: 'Cài đặt hệ thống', href: 'cai-dat.html', icon: 'ph:gear-six-bold', perm: 'settings.manage' }
            ]
        }
    ];

    function getDefaultLandingPage(user) {
        if (Auth.hasPermission('dashboard.view', user)) return 'index.html';
        return 'bai-viet.html';
    }

    /**
     * Boot CMS page shell, verify auth + permission, and invoke callback with current user.
     */
    async function boot({ activeNav = 'dashboard', breadcrumb = 'Tổng quan', permission = null, onReady = null } = {}) {
        const shellRoot = document.getElementById('cmsShellRoot');
        let user = null;

        try {
            user = await Auth.requireAuth(permission);
            if (!user) return;
        } catch (err) {
            user = Auth.getCurrentUser();
            if (!user) return;

            renderShellChrome(shellRoot, user, activeNav, breadcrumb, true);
            const contentArea = document.getElementById('cmsPageContent');
            if (contentArea) {
                UI.error(contentArea, {
                    title: 'Không có quyền truy cập',
                    message: err.message || 'Vai trò tài khoản của bạn không được phép mở trang này.',
                    retryLabel: 'Về trang được phép',
                    onRetry: () => {
                        window.location.href = getDefaultLandingPage(user);
                    }
                });
            }
            return;
        }

        renderShellChrome(shellRoot, user, activeNav, breadcrumb, false);
        refreshPendingBadge(user);

        if (typeof onReady === 'function') {
            await onReady(user);
        }
    }

    function renderShellChrome(shellRoot, user, activeNav, breadcrumb, keepContentClear) {
        if (!shellRoot) return;

        // Preserve existing inner page HTML unless forbidden
        const existingContent = keepContentClear
            ? ''
            : (document.getElementById('cmsPageContent') ? document.getElementById('cmsPageContent').innerHTML : '');

        const navHtml = MENU_GROUPS.map((grp) => {
            const visibleItems = grp.items.filter((it) => Auth.hasPermission(it.perm, user));
            if (!visibleItems.length) return '';
            const itemsHtml = visibleItems.map((it) => {
                const active = it.id === activeNav ? 'is-active' : '';
                const badgeHtml = it.badgeId ? `<span class="cms-nav-badge" id="${it.badgeId}" hidden>0</span>` : '';
                return `
                    <li>
                        <a href="${it.href}" class="cms-nav-link ${active}">
                            <iconify-icon icon="${it.icon}"></iconify-icon>
                            <span>${Utils.escapeHtml(it.label)}</span>
                            ${badgeHtml}
                        </a>
                    </li>
                `;
            }).join('');

            return `
                <div>
                    <div class="cms-nav-group-label">${Utils.escapeHtml(grp.label)}</div>
                    <ul class="cms-nav-list">${itemsHtml}</ul>
                </div>
            `;
        }).join('');

        const avatarSrc = Utils.resolveAssetUrl(user.avatar || 'assets/images/blog/avatar-default.svg', '../');
        const showCommentsBell = Auth.hasPermission('comments.moderate', user);
        const showSettings = Auth.hasPermission('settings.manage', user);

        shellRoot.className = 'cms-shell';
        shellRoot.innerHTML = `
            <div class="cms-sidebar-backdrop" id="cmsSidebarBackdrop"></div>
            <aside class="cms-sidebar" id="cmsSidebar" aria-label="Menu quản trị">
                <a href="${getDefaultLandingPage(user)}" class="cms-sidebar-brand">
                    <img src="../assets/images/common/logo.png" alt="Edusoft Logo">
                    <span class="logo-title" style="font-size:1.15rem;">EDUSOFT</span>
                    <span class="cms-brand-badge">CMS</span>
                </a>
                <nav class="cms-nav">${navHtml}</nav>
            </aside>

            <div class="cms-main">
                <header class="cms-topbar">
                    <div class="cms-topbar-left">
                        <button type="button" class="cms-burger-btn" id="cmsBurgerBtn" aria-label="Mở menu quản trị">
                            <iconify-icon icon="ph:list-bold"></iconify-icon>
                        </button>
                        <nav class="cms-breadcrumb" aria-label="Breadcrumb">
                            <a href="${getDefaultLandingPage(user)}">CMS</a>
                            <span>/</span>
                            <span class="is-current">${Utils.escapeHtml(breadcrumb)}</span>
                        </nav>
                    </div>

                    <div class="cms-topbar-right">
                        <a href="../blog/index.html" target="_blank" rel="noopener noreferrer" class="edu-btn edu-btn--secondary" style="padding:0.45rem 0.85rem;font-size:0.82rem;">
                            <iconify-icon icon="ph:arrow-square-out-bold"></iconify-icon>
                            <span class="cms-topbar-hide-mobile">Xem blog</span>
                        </a>
                        ${showCommentsBell ? `
                            <a href="binh-luan.html" class="cms-bell-btn" aria-label="Bình luận chờ duyệt" title="Bình luận chờ duyệt">
                                <iconify-icon icon="ph:bell-bold"></iconify-icon>
                                <span class="cms-bell-count" id="topbarBellCount" hidden>0</span>
                            </a>
                        ` : ''}
                        <div class="cms-user-menu-wrap">
                            <button type="button" class="cms-user-btn" id="cmsUserMenuBtn" aria-expanded="false" aria-haspopup="true">
                                <img src="${Utils.escapeHtml(avatarSrc)}" alt="${Utils.escapeHtml(user.name)}">
                                <span class="cms-topbar-hide-mobile" style="font-weight:600;">${Utils.escapeHtml(user.name)}</span>
                                <iconify-icon icon="ph:caret-down-bold" style="font-size:0.75rem;color:#64748B;"></iconify-icon>
                            </button>
                            <div class="cms-user-dropdown" id="cmsUserDropdown" hidden>
                                <div class="cms-user-dropdown-head">
                                    <div style="font-weight:700;font-size:0.85rem;">${Utils.escapeHtml(user.name)}</div>
                                    <div style="font-size:0.75rem;color:#64748B;">${Utils.escapeHtml(user.roleName)}</div>
                                </div>
                                ${showSettings ? `<a href="cai-dat.html" class="cms-user-dropdown-item"><iconify-icon icon="ph:gear-six"></iconify-icon> Cài đặt hệ thống</a>` : ''}
                                <button type="button" class="cms-user-dropdown-item cms-user-dropdown-item--danger" id="cmsLogoutBtn">
                                    <iconify-icon icon="ph:sign-out"></iconify-icon> Đăng xuất
                                </button>
                            </div>
                        </div>
                    </div>
                </header>

                <main class="cms-content" id="cmsPageContent">${existingContent}</main>
            </div>
        `;

        // Mobile sidebar drawer handlers
        const sidebar = document.getElementById('cmsSidebar');
        const backdrop = document.getElementById('cmsSidebarBackdrop');
        const burger = document.getElementById('cmsBurgerBtn');
        const closeSidebar = () => {
            sidebar.classList.remove('is-open');
            backdrop.classList.remove('is-open');
        };
        if (burger) burger.addEventListener('click', () => {
            sidebar.classList.add('is-open');
            backdrop.classList.add('is-open');
        });
        if (backdrop) backdrop.addEventListener('click', closeSidebar);

        // User menu dropdown
        const menuBtn = document.getElementById('cmsUserMenuBtn');
        const dropdown = document.getElementById('cmsUserDropdown');
        if (menuBtn && dropdown) {
            menuBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const isHidden = dropdown.hidden;
                dropdown.hidden = !isHidden;
                menuBtn.setAttribute('aria-expanded', String(isHidden));
            });
            document.addEventListener('click', () => {
                dropdown.hidden = true;
                menuBtn.setAttribute('aria-expanded', 'false');
            });
        }

        // Logout handler
        const logoutBtn = document.getElementById('cmsLogoutBtn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => {
                Auth.logout();
                window.location.replace('dang-nhap.html');
            });
        }
    }

    async function refreshPendingBadge(user) {
        if (!Auth.hasPermission('comments.moderate', user)) return;
        try {
            const res = await Repos.CommentRepo.list({ status: 'pending' });
            const count = (res.countsByStatus && res.countsByStatus.pending) || 0;
            const bell = document.getElementById('topbarBellCount');
            const sideBadge = document.getElementById('sidebarPendingComments');
            if (bell) {
                bell.textContent = String(count);
                bell.hidden = count === 0;
            }
            if (sideBadge) {
                sideBadge.textContent = String(count);
                sideBadge.hidden = count === 0;
            }
        } catch (_) {
            // Silently ignore badge errors if simulated error active
        }
    }

    globalScope.CmsShell = {
        boot,
        refreshPendingBadge,
        getDefaultLandingPage
    };
})(typeof globalThis !== 'undefined' ? globalThis : window);
