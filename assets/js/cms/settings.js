/**
 * EduSoft Blog CMS - System Settings & Account Security Controller
 * Tabs: General, Display & Stats, Comments, Default SEO, My Password, Backup & Seed Reset.
 */
(function initCmsSettingsPage() {
    'use strict';

    const Repos = window.EduRepos;
    const Auth = window.EduAuth;
    const Storage = window.EduStorage;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    function refreshQuotaDisplay() {
        const el = document.getElementById('settingsQuotaText');
        if (!el) return;
        if (Auth.useFirebase()) {
            el.textContent = 'Đang kết nối trực tiếp tới Cloud Firestore (edusoft-55764).';
            return;
        }
        const q = Storage.getQuotaUsage();
        el.textContent = `Đang sử dụng ${Utils.formatFileSize(q.usedBytes)} / ${Utils.formatFileSize(q.limitBytes)} (${q.percent}%)`;
    }

    function switchTab(tabKey) {
        document.querySelectorAll('[data-setting-tab]').forEach((btn) => {
            btn.classList.toggle('is-active', btn.getAttribute('data-setting-tab') === tabKey);
        });
        document.querySelectorAll('[data-setting-pane]').forEach((pane) => {
            pane.hidden = pane.getAttribute('data-setting-pane') !== tabKey;
        });
        const saveBar = document.getElementById('settingsSaveBar');
        if (saveBar) {
            saveBar.hidden = tabKey === 'account' || tabKey === 'backup';
        }
    }

    async function loadSettings() {
        try {
            const s = await Repos.SettingRepo.get();
            document.getElementById('setSiteName').value = s.siteName || 'Edusoft Blog';
            document.getElementById('setSiteDesc').value = s.siteDescription || '';
            document.getElementById('setLogo').value = s.logo || '';
            document.getElementById('setFavicon').value = s.favicon || '';

            document.getElementById('setPostsPerPage').value = s.postsPerPage || 9;
            document.getElementById('setFeaturedCount').value = s.featuredCount || 5;
            document.getElementById('setStatPostsLabel').value = (s.stats && s.stats.postsLabel) || '300+';
            document.getElementById('setStatReadersLabel').value = (s.stats && s.stats.readersLabel) || '100k+';

            document.getElementById('setAllowComments').checked = s.allowComments !== false;
            document.getElementById('setModerateComments').checked = s.moderateComments !== false;
            document.getElementById('setBlockedWords').value = Array.isArray(s.commentBlockedWords)
                ? s.commentBlockedWords.join(', ')
                : '';

            document.getElementById('setSeoTitle').value = s.seoTitle || '';
            document.getElementById('setSeoDesc').value = s.seoDescription || '';
            refreshQuotaDisplay();
        } catch (err) {
            const pane = document.getElementById('settingsMainForm');
            if (pane) {
                UI.error(pane, {
                    message: err.message || 'Không thể tải cấu hình hệ thống.',
                    onRetry: loadSettings
                });
            } else {
                UI.toast({ type: 'error', message: err.message || 'Không thể tải cấu hình hệ thống.' });
            }
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        document.querySelectorAll('[data-setting-tab]').forEach((btn) => {
            btn.addEventListener('click', () => switchTab(btn.getAttribute('data-setting-tab')));
        });

        window.CmsShell.boot({
            activeNav: 'settings',
            breadcrumb: 'Cài đặt hệ thống',
            permission: 'settings.manage',
            onReady: async () => {
                await loadSettings();

                // Save general + display + comments + SEO settings
                document.getElementById('settingsMainForm').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const btn = document.getElementById('saveSettingsBtn');
                    btn.disabled = true;
                    try {
                        const blockedArr = document.getElementById('setBlockedWords').value
                            .split(',')
                            .map((w) => w.trim())
                            .filter(Boolean);

                        await Repos.SettingRepo.update({
                            siteName: document.getElementById('setSiteName').value.trim(),
                            siteDescription: document.getElementById('setSiteDesc').value.trim(),
                            logo: document.getElementById('setLogo').value.trim(),
                            favicon: document.getElementById('setFavicon').value.trim(),
                            postsPerPage: Math.max(1, Number(document.getElementById('setPostsPerPage').value) || 9),
                            featuredCount: Math.max(1, Number(document.getElementById('setFeaturedCount').value) || 5),
                            stats: {
                                postsLabel: document.getElementById('setStatPostsLabel').value.trim() || '300+',
                                readersLabel: document.getElementById('setStatReadersLabel').value.trim() || '100k+'
                            },
                            allowComments: document.getElementById('setAllowComments').checked,
                            moderateComments: document.getElementById('setModerateComments').checked,
                            commentBlockedWords: blockedArr,
                            seoTitle: document.getElementById('setSeoTitle').value.trim(),
                            seoDescription: document.getElementById('setSeoDesc').value.trim()
                        });
                        UI.toast({ type: 'success', message: 'Đã lưu cấu hình hệ thống.' });
                    } catch (err) {
                        UI.toast({ type: 'error', message: err.message || 'Không thể lưu cài đặt.' });
                    } finally {
                        btn.disabled = false;
                    }
                });

                // Media picker buttons for Logo / Favicon
                document.getElementById('pickLogoBtn').addEventListener('click', async () => {
                    const m = await UI.pickMedia({ multiple: false });
                    if (m) document.getElementById('setLogo').value = m.url;
                });
                document.getElementById('pickFaviconBtn').addEventListener('click', async () => {
                    const m = await UI.pickMedia({ multiple: false });
                    if (m) document.getElementById('setFavicon').value = m.url;
                });

                // Change own password
                const newPwdInp = document.getElementById('myNewPassword');
                const strengthEl = document.getElementById('myPassStrength');
                newPwdInp.addEventListener('input', () => {
                    if (!newPwdInp.value) { strengthEl.textContent = ''; return; }
                    const res = Auth.validatePasswordStrength(newPwdInp.value);
                    strengthEl.textContent = `Độ mạnh mật khẩu: ${res.label}`;
                });

                document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const oldPwd = document.getElementById('myOldPassword').value;
                    const newPwd = newPwdInp.value;
                    const confirmPwd = document.getElementById('myConfirmPassword').value;
                    if (newPwd !== confirmPwd) {
                        UI.toast({ type: 'error', message: 'Xác nhận mật khẩu mới không khớp.' });
                        return;
                    }
                    try {
                        await Repos.UserRepo.changeOwnPassword(oldPwd, newPwd);
                        e.target.reset();
                        strengthEl.textContent = '';
                        UI.toast({ type: 'success', message: 'Đã đổi mật khẩu thành công.' });
                    } catch (err) {
                        UI.toast({ type: 'error', message: err.message || 'Không thể đổi mật khẩu.' });
                    }
                });

                // Data export / import / reset
                document.getElementById('exportBackupBtn').addEventListener('click', async () => {
                    try {
                        const dump = await Repos.SettingRepo.exportData();
                        const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `edusoft-blog-backup-${new Date().toISOString().slice(0, 10)}.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                        UI.toast({ type: 'success', message: 'Đã xuất tệp sao lưu JSON.' });
                    } catch (err) {
                        UI.toast({ type: 'error', message: err.message || 'Xuất sao lưu thất bại.' });
                    }
                });

                document.getElementById('importBackupInput').addEventListener('change', async (e) => {
                    const file = e.target.files[0];
                    if (!file) return;
                    try {
                        const text = await file.text();
                        const json = JSON.parse(text);
                        await Repos.SettingRepo.importData(json);
                        UI.toast({ type: 'success', message: 'Đã khôi phục dữ liệu từ tệp sao lưu.' });
                        await loadSettings();
                    } catch (err) {
                        UI.toast({ type: 'error', message: err.message || 'Tệp sao lưu không hợp lệ.' });
                    } finally {
                        e.target.value = '';
                    }
                });

                document.getElementById('resetSeedBtn').addEventListener('click', () => {
                    UI.confirmDelete({
                        title: 'Khôi phục dữ liệu mẫu ban đầu',
                        message: 'Toàn bộ bài viết, media, bình luận và cài đặt do bạn chỉnh sửa trong trình duyệt sẽ bị ghi đè về dữ liệu mẫu.',
                        confirmLabel: 'Khôi phục ngay',
                        onConfirm: async () => {
                            await Repos.SettingRepo.resetToSeed();
                            UI.toast({ type: 'success', message: 'Đã khôi phục dữ liệu mẫu thành công!' });
                            await loadSettings();
                        }
                    });
                });
            }
        });
    });
})();
