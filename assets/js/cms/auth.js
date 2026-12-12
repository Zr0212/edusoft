/**
 * EduSoft Blog CMS - Login Controller
 */
(function initCmsAuthPage() {
    'use strict';

    const Auth = window.EduAuth;
    const Storage = window.EduStorage;
    const UI = window.EduUI;

    function getSafeRedirectUrl(user) {
        const params = new URLSearchParams(window.location.search);
        const raw = params.get('redirect') || '';
        // Only allow local /cms/ paths to avoid open redirects
        if (raw && (raw.includes('/cms/') || /^[a-z0-9-]+\.html/i.test(raw)) && !raw.startsWith('//') && !/^https?:/i.test(raw)) {
            if (!raw.includes('dang-nhap.html')) return raw;
        }
        return Auth.hasPermission('dashboard.view', user) ? 'index.html' : 'bai-viet.html';
    }

    document.addEventListener('DOMContentLoaded', async () => {
        let alreadyUser = null;
        if (Auth.useFirebase()) {
            alreadyUser = await Auth.initFirebaseSession().catch(() => null);
            const demoBox = document.getElementById('cmsDemoBox');
            if (demoBox) {
                demoBox.innerHTML = `<div><strong>Chế độ Firebase Auth (edusoft-55764):</strong> đăng nhập bằng email &amp; mật khẩu bạn đã tạo trong Firebase Console (<code>admin@edusoft.vn</code>…).</div>`;
            }
        } else {
            await Storage.init();
            alreadyUser = Auth.getCurrentUser();
        }

        if (alreadyUser) {
            window.location.replace(getSafeRedirectUrl(alreadyUser));
            return;
        }

        const form = document.getElementById('cmsLoginForm');
        const emailInput = document.getElementById('loginEmail');
        const passInput = document.getElementById('loginPassword');
        const rememberInput = document.getElementById('loginRemember');
        const togglePassBtn = document.getElementById('togglePassBtn');
        const alertBox = document.getElementById('loginAlert');
        const submitBtn = document.getElementById('loginSubmitBtn');

        // Toggle password visibility
        if (togglePassBtn && passInput) {
            togglePassBtn.addEventListener('click', () => {
                const isPwd = passInput.type === 'password';
                passInput.type = isPwd ? 'text' : 'password';
                togglePassBtn.setAttribute('aria-label', isPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
                togglePassBtn.innerHTML = `<iconify-icon icon="${isPwd ? 'ph:eye-slash' : 'ph:eye'}"></iconify-icon>`;
            });
        }

        // Demo quick-fill pills
        document.querySelectorAll('[data-demo-email]').forEach((btn) => {
            btn.addEventListener('click', () => {
                emailInput.value = btn.getAttribute('data-demo-email') || '';
                passInput.value = btn.getAttribute('data-demo-pass') || '';
                if (alertBox) alertBox.hidden = true;
            });
        });

        let countdownTimer = null;
        function startLockoutCountdown(seconds) {
            if (countdownTimer) clearInterval(countdownTimer);
            let rem = seconds;
            const updateMsg = () => {
                alertBox.hidden = false;
                alertBox.textContent = `Bạn đã nhập sai quá 5 lần. Vui lòng thử lại sau ${rem} giây.`;
                submitBtn.disabled = true;
            };
            updateMsg();
            countdownTimer = setInterval(() => {
                rem -= 1;
                if (rem <= 0) {
                    clearInterval(countdownTimer);
                    countdownTimer = null;
                    alertBox.hidden = true;
                    submitBtn.disabled = false;
                } else {
                    updateMsg();
                }
            }, 1000);
        }

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (alertBox) alertBox.hidden = true;

            const email = emailInput.value.trim();
            const password = passInput.value;
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                alertBox.hidden = false;
                alertBox.textContent = 'Vui lòng nhập địa chỉ email hợp lệ.';
                emailInput.focus();
                return;
            }
            if (!password) {
                alertBox.hidden = false;
                alertBox.textContent = 'Vui lòng nhập mật khẩu.';
                passInput.focus();
                return;
            }

            submitBtn.disabled = true;
            const origHtml = submitBtn.innerHTML;
            submitBtn.innerHTML = `<span class="edu-btn-spinner" aria-hidden="true"></span><span>Đang đăng nhập...</span>`;

            try {
                const user = await Auth.login(email, password, rememberInput ? rememberInput.checked : false);
                UI.toast({ type: 'success', message: `Chào mừng ${user.name} quay trở lại!` });
                setTimeout(() => {
                    window.location.replace(getSafeRedirectUrl(user));
                }, 250);
            } catch (err) {
                if (err && err.code === 'RATE_LIMITED' && err.remainingSeconds) {
                    startLockoutCountdown(err.remainingSeconds);
                } else {
                    alertBox.hidden = false;
                    alertBox.textContent = err.message || 'Đăng nhập thất bại.';
                    submitBtn.disabled = false;
                }
                submitBtn.innerHTML = origHtml;
            }
        });
    });
})();
