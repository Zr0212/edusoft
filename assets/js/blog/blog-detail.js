/**
 * EduSoft Blog Article Detail (A4) Controller
 * Loads published article by ?slug=, sanitizes HTML, builds sticky TOC,
 * updates SEO meta & BlogPosting JSON-LD, increments views, renders related posts
 * and handles public comment submission with inline validation.
 */
(function initBlogDetailPage() {
    'use strict';

    const Repos = window.EduRepos;
    const UI = window.EduUI;
    const Shared = window.BlogShared;
    const Utils = window.EduUtils;

    let activePost = null;

    function buildTableOfContents(articleEl, tocListEl, tocCardEl) {
        if (!articleEl || !tocListEl) return;
        const headings = Array.from(articleEl.querySelectorAll('h2, h3'));
        if (!headings.length) {
            if (tocCardEl) tocCardEl.hidden = true;
            return;
        }
        if (tocCardEl) tocCardEl.hidden = false;

        const usedIds = new Set();
        tocListEl.innerHTML = headings.map((h, idx) => {
            let id = Utils.slugify(h.textContent) || `muc-${idx + 1}`;
            if (usedIds.has(id)) id = `${id}-${idx + 1}`;
            usedIds.add(id);
            h.id = id;
            const subClass = h.tagName === 'H3' ? 'is-sub' : '';
            return `<li><a href="#${id}" class="article-toc-link ${subClass}" data-toc-id="${id}">${Utils.escapeHtml(h.textContent)}</a></li>`;
        }).join('');

        // Scroll spy using IntersectionObserver
        if (typeof IntersectionObserver === 'function') {
            const links = Array.from(tocListEl.querySelectorAll('.article-toc-link'));
            const observer = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        const targetId = entry.target.id;
                        links.forEach((lnk) => {
                            lnk.classList.toggle('is-active', lnk.getAttribute('data-toc-id') === targetId);
                        });
                    }
                });
            }, { rootMargin: '-95px 0px -65% 0px', threshold: 0.1 });
            headings.forEach((h) => observer.observe(h));
        }
    }

    async function loadComments(postId) {
        const listEl = document.getElementById('articleCommentsList');
        const countEl = document.getElementById('articleCommentsCount');
        if (!listEl) return;

        UI.loading(listEl, 'spinner', { message: 'Đang tải bình luận...' });
        try {
            const res = await Repos.CommentRepo.list({ postId, status: 'approved' });
            const items = res.items || [];
            if (countEl) countEl.textContent = `(${items.length})`;

            if (!items.length) {
                UI.empty(listEl, {
                    icon: '💬',
                    title: 'Chưa có bình luận nào',
                    desc: 'Hãy là người đầu tiên chia sẻ cảm nhận hoặc đặt câu hỏi về bài viết này.'
                });
                return;
            }

            // Group top-level and replies
            const repliesByParent = new Map();
            const roots = [];
            items.forEach((cm) => {
                if (cm.parentId) {
                    const arr = repliesByParent.get(cm.parentId) || [];
                    arr.push(cm);
                    repliesByParent.set(cm.parentId, arr);
                } else {
                    roots.push(cm);
                }
            });

            const renderItem = (cm, isReply = false) => `
                <article class="comment-card ${isReply ? 'comment-card--reply' : ''}">
                    <div class="comment-card-head">
                        <strong>${Utils.escapeHtml(cm.authorName)}</strong>
                        <span class="comment-card-date">${Utils.escapeHtml(Utils.formatDate(cm.createdAt, 'datetime'))}</span>
                    </div>
                    <p class="comment-card-body">${Utils.escapeHtml(cm.content)}</p>
                </article>
            `;

            listEl.innerHTML = roots.map((cm) => {
                const replies = repliesByParent.get(cm.id) || [];
                return renderItem(cm, false) + replies.map((r) => renderItem(r, true)).join('');
            }).join('');
        } catch (err) {
            UI.error(listEl, {
                message: err.message || 'Không thể tải bình luận.',
                onRetry: () => loadComments(postId)
            });
        }
    }

    function bindCommentForm(post, settings) {
        const formWrap = document.getElementById('commentFormWrapper');
        if (!formWrap) return;

        if (settings && settings.allowComments === false) {
            formWrap.innerHTML = `
                <div class="edu-state-box" style="padding:1.5rem;">
                    <p class="edu-state-desc">Tính năng gửi bình luận mới hiện đang tạm đóng.</p>
                </div>
            `;
            return;
        }

        const form = document.getElementById('articleCommentForm');
        if (!form) return;

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const nameInput = document.getElementById('commentName');
            const emailInput = document.getElementById('commentEmail');
            const contentInput = document.getElementById('commentContent');
            const submitBtn = document.getElementById('commentSubmitBtn');
            const errBox = document.getElementById('commentFormError');

            errBox.textContent = '';
            const authorName = nameInput.value.trim();
            const authorEmail = emailInput.value.trim();
            const content = contentInput.value.trim();

            if (authorName.length < 2) {
                errBox.textContent = 'Vui lòng nhập họ tên (ít nhất 2 ký tự).';
                nameInput.focus();
                return;
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authorEmail)) {
                errBox.textContent = 'Vui lòng nhập địa chỉ email hợp lệ.';
                emailInput.focus();
                return;
            }
            if (content.length < 4) {
                errBox.textContent = 'Nội dung bình luận phải có ít nhất 4 ký tự.';
                contentInput.focus();
                return;
            }

            submitBtn.disabled = true;
            const origText = submitBtn.textContent;
            submitBtn.textContent = 'Đang gửi...';

            try {
                const created = await Repos.CommentRepo.createPublic({
                    postId: post.id,
                    authorName,
                    authorEmail,
                    content
                });
                form.reset();
                if (created.status === 'approved') {
                    UI.toast({ type: 'success', message: 'Đã đăng bình luận của bạn thành công!' });
                    await loadComments(post.id);
                } else {
                    UI.toast({
                        type: 'success',
                        message: 'Cảm ơn bạn! Bình luận đã được gửi và đang chờ biên tập viên duyệt.'
                    });
                }
            } catch (err) {
                errBox.textContent = err.message || 'Không thể gửi bình luận.';
                UI.toast({ type: 'error', message: err.message || 'Gửi bình luận thất bại.' });
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = origText;
            }
        });
    }

    function bindShareButtons(post) {
        const url = window.location.href;
        const copyBtn = document.getElementById('shareCopyBtn');
        const fbLink = document.getElementById('shareFacebookLink');
        const liLink = document.getElementById('shareLinkedInLink');

        if (fbLink) {
            fbLink.href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
        }
        if (liLink) {
            liLink.href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
        }
        if (copyBtn) {
            copyBtn.addEventListener('click', async () => {
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(url);
                    }
                    UI.toast({ type: 'success', message: 'Đã sao chép liên kết bài viết!' });
                } catch (_) {
                    UI.toast({ type: 'info', message: `Liên kết bài viết: ${url}` });
                }
            });
        }
    }

    async function loadArticle() {
        const mainStage = document.getElementById('articleStage');
        if (!mainStage) return;

        const params = new URLSearchParams(window.location.search);
        const slug = params.get('slug') || '';
        if (!slug) {
            window.location.replace('404.html');
            return;
        }

        UI.loading(mainStage, 'spinner', { message: 'Đang tải nội dung bài viết...' });

        try {
            const [post, settings] = await Promise.all([
                Repos.PostRepo.get(slug, { publicOnly: true }),
                Repos.SettingRepo.get()
            ]);
            activePost = post;

            // Fire and forget session-deduplicated view increment
            Repos.PostRepo.incrementView(post.id).catch(() => {});

            const coverUrl = Shared.getCoverSrc(post);
            const authorName = post.author ? post.author.name : 'Ban biên tập Edusoft';
            const authorBio = post.author && post.author.bio ? post.author.bio : 'Chuyên gia chuyển đổi số giáo dục tại Edusoft.';
            const authorAvatar = Utils.resolveAssetUrl(
                (post.author && post.author.avatar) || 'assets/images/blog/avatar-default.svg',
                '../'
            );
            const category = post.category || { id: '', name: 'Chuyển đổi số', slug: 'chuyen-doi-so' };

            // SEO Update
            const canonicalUrl = `https://edusoft.vn/blog/chi-tiet.html?slug=${encodeURIComponent(post.slug)}`;
            const seoTitle = post.seoTitle ? `${post.seoTitle} | Edusoft Blog` : `${post.title} - Edusoft Blog`;
            const seoDesc = post.seoDescription || post.excerpt || '';
            const absCover = post.coverUrl && post.coverUrl.startsWith('http')
                ? post.coverUrl
                : `https://edusoft.vn/${(post.coverUrl || 'assets/images/common/logo.png').replace(/^(\.\.\/)+/, '')}`;

            Shared.updateSeoMeta({
                title: seoTitle,
                description: seoDesc,
                canonicalUrl,
                ogType: 'article',
                ogImage: absCover
            });
            Shared.setJsonLd({
                '@context': 'https://schema.org',
                '@type': 'BlogPosting',
                headline: post.title,
                description: seoDesc,
                image: absCover,
                datePublished: post.publishedAt,
                dateModified: post.updatedAt || post.publishedAt,
                author: {
                    '@type': 'Person',
                    name: authorName
                },
                publisher: {
                    '@type': 'Organization',
                    name: 'Edusoft',
                    logo: {
                        '@type': 'ImageObject',
                        url: 'https://edusoft.vn/assets/images/common/logo.png'
                    }
                },
                mainEntityOfPage: canonicalUrl,
                inLanguage: 'vi-VN'
            });

            const cleanContent = Utils.sanitizeHtml(post.contentHtml || '');

            mainStage.innerHTML = `
                <nav class="blog-breadcrumb" aria-label="Breadcrumb">
                    <a href="../index.html">Trang chủ</a>
                    <span>/</span>
                    <a href="index.html">Blog</a>
                    <span>/</span>
                    <a href="${Shared.getCategoryHref(category)}">${Utils.escapeHtml(category.name)}</a>
                    <span>/</span>
                    <span class="is-current">${Utils.escapeHtml(post.title)}</span>
                </nav>

                <header class="article-header-block">
                    <a href="${Shared.getCategoryHref(category)}" class="article-cat-badge">${Utils.escapeHtml(category.name)}</a>
                    <h1 class="article-title">${Utils.escapeHtml(post.title)}</h1>
                    <div class="article-meta-bar">
                        <div class="article-author-mini">
                            <img src="${Utils.escapeHtml(authorAvatar)}" alt="${Utils.escapeHtml(authorName)}" width="34" height="34">
                            <span>${Utils.escapeHtml(authorName)}</span>
                        </div>
                        <span class="article-meta-item">
                            <iconify-icon icon="ph:calendar-blank"></iconify-icon>
                            ${Utils.escapeHtml(Utils.formatDate(post.publishedAt, 'short'))}
                        </span>
                        <span class="article-meta-item">
                            <iconify-icon icon="ph:clock"></iconify-icon>
                            ${post.readingMinutes || 2} phút đọc
                        </span>
                        <span class="article-meta-item">
                            <iconify-icon icon="ph:eye"></iconify-icon>
                            ${((post.views || 0) + 1).toLocaleString('vi-VN')} lượt xem
                        </span>
                    </div>
                </header>

                <figure class="article-cover-box">
                    <img src="${Utils.escapeHtml(coverUrl)}" alt="${Utils.escapeHtml(post.coverAlt || post.title)}" width="1200" height="675">
                </figure>

                <div class="article-layout">
                    <div>
                        <div class="article-body-prose" id="articleBodyProse">${cleanContent}</div>

                        <div class="article-footer-meta">
                            <div class="article-tags">
                                ${(post.tags || []).map((t) => `<a href="tim-kiem.html?q=${encodeURIComponent(t.name)}" class="article-tag-pill">#${Utils.escapeHtml(t.name)}</a>`).join('')}
                            </div>
                            <div class="article-share-row" aria-label="Chia sẻ bài viết">
                                <button type="button" class="article-share-btn" id="shareCopyBtn">
                                    <iconify-icon icon="ph:link-bold"></iconify-icon> Sao chép link
                                </button>
                                <a href="#" target="_blank" rel="noopener noreferrer" class="article-share-btn" id="shareFacebookLink" aria-label="Chia sẻ lên Facebook">Facebook</a>
                                <a href="#" target="_blank" rel="noopener noreferrer" class="article-share-btn" id="shareLinkedInLink" aria-label="Chia sẻ lên LinkedIn">LinkedIn</a>
                            </div>
                        </div>

                        <div class="article-author-box">
                            <img src="${Utils.escapeHtml(authorAvatar)}" alt="${Utils.escapeHtml(authorName)}" width="64" height="64">
                            <div>
                                <h3>${Utils.escapeHtml(authorName)}</h3>
                                <p>${Utils.escapeHtml(authorBio)}</p>
                            </div>
                        </div>
                    </div>

                    <aside class="article-toc-aside" aria-label="Mục lục bài viết">
                        <div class="article-toc-card" id="articleTocCard">
                            <h2 class="article-toc-title">Mục lục bài viết</h2>
                            <ul class="article-toc-list" id="articleTocList"></ul>
                        </div>
                    </aside>
                </div>

                <section class="article-comments-section" aria-labelledby="commentsHeading">
                    <h2 class="blog-section-title" id="commentsHeading" style="margin-bottom:1.25rem;">
                        Bình luận <span id="articleCommentsCount" style="color:#64748B;font-weight:500;"></span>
                    </h2>
                    <div id="articleCommentsList" class="article-comments-list"></div>
                    <div id="commentFormWrapper" class="comment-form-card">
                        <h3 style="margin:0 0 1rem;font-size:1.05rem;">Để lại bình luận của bạn</h3>
                        <form id="articleCommentForm" novalidate>
                            <div class="comment-form-grid">
                                <div class="comment-field">
                                    <label for="commentName">Họ tên <span style="color:#EF4444;">*</span></label>
                                    <input type="text" id="commentName" class="comment-input" placeholder="Nguyễn Văn A" required>
                                </div>
                                <div class="comment-field">
                                    <label for="commentEmail">Email <span style="color:#EF4444;">*</span></label>
                                    <input type="email" id="commentEmail" class="comment-input" placeholder="ten@donvi.edu.vn" required>
                                </div>
                            </div>
                            <div class="comment-field" style="margin-bottom:1rem;">
                                <label for="commentContent">Nội dung bình luận <span style="color:#EF4444;">*</span></label>
                                <textarea id="commentContent" class="comment-textarea" rows="4" placeholder="Chia sẻ ý kiến hoặc câu hỏi của bạn..." required></textarea>
                            </div>
                            <div id="commentFormError" class="comment-error-text" role="alert" style="margin-bottom:0.75rem;"></div>
                            <button type="submit" id="commentSubmitBtn" class="edu-btn edu-btn--primary">Gửi bình luận</button>
                        </form>
                    </div>
                </section>

                <section class="article-related-section" aria-labelledby="relatedHeading">
                    <div class="blog-section-header">
                        <h2 class="blog-section-title" id="relatedHeading">Bài viết liên quan</h2>
                        <a href="bai-viet.html" class="blog-view-all">Xem thêm bài viết →</a>
                    </div>
                    <div id="articleRelatedGrid"></div>
                </section>
            `;

            // Wrap tables for horizontal overflow & fix relative image/link URLs inside sanitized body
            const bodyProse = document.getElementById('articleBodyProse');
            if (bodyProse) {
                bodyProse.querySelectorAll('img').forEach((img) => {
                    const src = img.getAttribute('src');
                    if (src) img.setAttribute('src', Utils.resolveAssetUrl(src, '../'));
                });
                bodyProse.querySelectorAll('a[href]').forEach((lnk) => {
                    const href = lnk.getAttribute('href') || '';
                    if (href === 'demo.html' || href === 'index.html' || href === 'quan-ly-dao-tao.html' || href === 'quan-ly-hoc-tap.html') {
                        lnk.setAttribute('href', `../${href}`);
                    }
                });
                bodyProse.querySelectorAll('table').forEach((tbl) => {
                    const wrap = document.createElement('div');
                    wrap.className = 'article-table-wrap';
                    tbl.parentNode.insertBefore(wrap, tbl);
                    wrap.appendChild(tbl);
                });
            }

            buildTableOfContents(
                bodyProse,
                document.getElementById('articleTocList'),
                document.getElementById('articleTocCard')
            );
            bindShareButtons(post);
            bindCommentForm(post, settings);
            loadComments(post.id);

            // Load Related Posts
            const relatedGrid = document.getElementById('articleRelatedGrid');
            const related = await Repos.PostRepo.getRelated(post, 3);
            if (related.length) {
                relatedGrid.innerHTML = `<div class="blog-cards-grid-3">${related.map((p) => Shared.renderVerticalCard(p)).join('')}</div>`;
            } else {
                relatedGrid.innerHTML = `<p style="color:#64748B;">Chưa có bài viết liên quan.</p>`;
            }
        } catch (err) {
            if (err && err.code === 'NOT_FOUND') {
                window.location.replace('404.html');
                return;
            }
            UI.error(mainStage, {
                message: err.message || 'Không thể tải bài viết.',
                onRetry: loadArticle
            });
        }
    }

    document.addEventListener('DOMContentLoaded', loadArticle);
})();
