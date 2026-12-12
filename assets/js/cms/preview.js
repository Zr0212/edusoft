/**
 * EduSoft Blog CMS - Standalone Preview Page Controller
 * Loads draft preview from sessionStorage (?draft=) or saved post (?id=),
 * requires active CMS session, renders sanitized HTML, and toggles device width.
 */
(function initCmsPreviewPage() {
    'use strict';

    document.addEventListener('DOMContentLoaded', async () => {
        const Utils = window.EduUtils;
        const Auth = window.EduAuth;
        const Repos = window.EduRepos;
        const UI = window.EduUI;
        const canvas = document.getElementById('previewCanvas');

        const user = await Auth.requireAuth();
        if (!user) return;

        const params = new URLSearchParams(window.location.search);
        const draftKey = params.get('draft');
        const postId = params.get('id');

        let post = null;
        if (draftKey) {
            try {
                const raw = sessionStorage.getItem(`edusoft.blog.preview.${draftKey}`);
                if (raw) post = JSON.parse(raw);
            } catch (_) { /* ignore */ }
        } else if (postId) {
            try {
                const p = await Repos.PostRepo.get(postId, { publicOnly: false });
                post = {
                    ...p,
                    categoryName: p.category ? p.category.name : 'Chuyển đổi số',
                    authorName: p.author ? p.author.name : 'Ban biên tập',
                    authorAvatar: p.author ? p.author.avatar : '',
                    authorBio: p.author ? p.author.bio : ''
                };
            } catch (err) {
                UI.error(canvas, { message: err.message || 'Không tìm thấy bài viết xem trước.' });
                return;
            }
        }

        if (!post) {
            UI.empty(canvas, {
                title: 'Không có dữ liệu xem trước',
                desc: 'Hãy mở xem trước từ trình soạn thảo hoặc danh sách bài viết.'
            });
            return;
        }

        const topTitleEl = document.getElementById('previewTopTitle');
        if (topTitleEl) topTitleEl.textContent = post.title || 'Bản nháp chưa đặt tên';

        const coverSrc = post.coverUrl ? Utils.resolveAssetUrl(post.coverUrl, '../') : '';
        const avatarSrc = Utils.resolveAssetUrl(post.authorAvatar || 'assets/images/blog/avatar-default.svg', '../');
        const cleanHtml = Utils.sanitizeHtml(post.contentHtml || '<p>Chưa có nội dung.</p>');

        canvas.innerHTML = `
            <header class="article-header-block">
                <span class="article-cat-badge">${Utils.escapeHtml(post.categoryName || 'Chuyển đổi số')}</span>
                <h1 class="article-title">${Utils.escapeHtml(post.title || 'Tiêu đề bài viết')}</h1>
                <div class="article-meta-bar">
                    <div class="article-author-mini">
                        <img src="${Utils.escapeHtml(avatarSrc)}" alt="${Utils.escapeHtml(post.authorName || user.name)}">
                        <span>${Utils.escapeHtml(post.authorName || user.name)}</span>
                    </div>
                    <span class="article-meta-item">${Utils.escapeHtml(Utils.formatDate(post.publishedAt || new Date().toISOString(), 'short'))}</span>
                    <span class="article-meta-item">${post.readingMinutes || Utils.readingTime(cleanHtml)} phút đọc</span>
                </div>
            </header>
            ${coverSrc ? `<figure class="article-cover-box"><img src="${Utils.escapeHtml(coverSrc)}" alt="${Utils.escapeHtml(post.title || '')}"></figure>` : ''}
            <div class="article-body-prose" style="max-width:760px;">${cleanHtml}</div>
        `;

        canvas.querySelectorAll('.article-body-prose img').forEach((img) => {
            const src = img.getAttribute('src');
            if (src) img.setAttribute('src', Utils.resolveAssetUrl(src, '../'));
        });

        document.querySelectorAll('[data-preview-device]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const dev = btn.getAttribute('data-preview-device');
                document.querySelectorAll('[data-preview-device]').forEach((b) => b.classList.toggle('is-active', b === btn));
                canvas.className = `preview-canvas preview-canvas--${dev}`;
            });
        });

        const backBtn = document.getElementById('previewBackBtn');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                window.close();
                if (window.history.length > 1) window.history.back();
                else window.location.href = 'bai-viet.html';
            });
        }
    });
})();
