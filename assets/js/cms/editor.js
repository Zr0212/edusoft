/**
 * EduSoft Blog CMS - Post Editor Controller (Create & Edit ?id=)
 * Built with native contenteditable + Selection API, Media Picker integration,
 * HTML source mode toggle, tag autocomplete/quick-create, SEO live preview,
 * 30s auto-save draft recovery, and beforeunload protection.
 */
(function initCmsEditorPage() {
    'use strict';

    const Repos = window.EduRepos;
    const Auth = window.EduAuth;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    const state = {
        user: null,
        postId: null,
        existingPost: null,
        isDirty: false,
        slugTouched: false,
        sourceMode: false,
        coverMediaId: null,
        coverUrl: '',
        categories: [],
        allTags: [],
        selectedTagIds: new Set(),
        savedRange: null
    };

    function saveSelection(surface) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && surface.contains(sel.anchorNode)) {
            state.savedRange = sel.getRangeAt(0).cloneRange();
        }
    }

    function restoreSelection(surface) {
        surface.focus();
        if (state.savedRange) {
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(state.savedRange);
        }
    }

    function insertHtmlAtSelection(surface, html) {
        restoreSelection(surface);
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            range.deleteContents();
            const frag = range.createContextualFragment(html);
            const lastNode = frag.lastChild;
            range.insertNode(frag);
            if (lastNode) {
                range.setStartAfter(lastNode);
                range.collapse(true);
                sel.removeAllRanges();
                sel.addRange(range);
            }
        } else {
            surface.insertAdjacentHTML('beforeend', html);
        }
        markDirty();
    }

    function markDirty() {
        state.isDirty = true;
    }

    function getEditorHtml() {
        const surface = document.getElementById('rteSurface');
        const source = document.getElementById('rteSource');
        if (state.sourceMode && source) {
            return Utils.sanitizeHtml(source.value);
        }
        return Utils.sanitizeHtml(surface ? surface.innerHTML : '');
    }

    function setEditorHtml(html) {
        const clean = Utils.sanitizeHtml(html || '');
        const surface = document.getElementById('rteSurface');
        const source = document.getElementById('rteSource');
        if (surface) surface.innerHTML = clean;
        if (source) source.value = clean;
    }

    function updateCountersAndSerp() {
        const title = (document.getElementById('postTitleInput').value || '').trim();
        const slug = (document.getElementById('postSlugInput').value || '').trim();
        const excerpt = document.getElementById('postExcerptInput').value || '';
        const seoTitle = document.getElementById('seoTitleInput').value || '';
        const seoDesc = document.getElementById('seoDescInput').value || '';

        const excerptCount = document.getElementById('excerptCounter');
        const seoTitleCount = document.getElementById('seoTitleCounter');
        const seoDescCount = document.getElementById('seoDescCounter');

        if (excerptCount) excerptCount.textContent = `${excerpt.length} / 200`;
        if (seoTitleCount) seoTitleCount.textContent = `${seoTitle.length} / 60`;
        if (seoDescCount) seoDescCount.textContent = `${seoDesc.length} / 160`;

        const serpUrl = document.getElementById('serpUrlPreview');
        const serpTitle = document.getElementById('serpTitlePreview');
        const serpDesc = document.getElementById('serpDescPreview');

        if (serpUrl) serpUrl.textContent = `https://edusoft.vn/blog/chi-tiet.html?slug=${slug || 'duong-dan-bai-viet'}`;
        if (serpTitle) serpTitle.textContent = seoTitle || title || 'Tiêu đề hiển thị trên Google';
        if (serpDesc) serpDesc.textContent = seoDesc || excerpt || 'Mô tả SEO của bài viết sẽ hiển thị tại đây...';
    }

    function renderCategoryRadios(selectedId) {
        const wrap = document.getElementById('editorCategoriesList');
        if (!wrap) return;
        if (!state.categories.length) {
            wrap.innerHTML = `<span class="cms-help-text">Chưa có danh mục.</span>`;
            return;
        }
        wrap.innerHTML = state.categories.map((cat) => `
            <label class="cms-radio-item">
                <input type="radio" name="postCategory" value="${Utils.escapeHtml(cat.id)}" ${cat.id === selectedId ? 'checked' : ''}>
                <span>${Utils.escapeHtml(cat.name)}</span>
            </label>
        `).join('');

        wrap.querySelectorAll('input[name="postCategory"]').forEach((r) => {
            r.addEventListener('change', markDirty);
        });
    }

    function renderSelectedTags() {
        const wrap = document.getElementById('editorTagPills');
        if (!wrap) return;
        const tagMap = new Map(state.allTags.map((t) => [t.id, t]));
        const items = Array.from(state.selectedTagIds).map((id) => tagMap.get(id)).filter(Boolean);

        wrap.innerHTML = items.map((t) => `
            <span class="cms-tag-chip">
                #${Utils.escapeHtml(t.name)}
                <button type="button" data-remove-tag="${Utils.escapeHtml(t.id)}" aria-label="Bỏ tag ${Utils.escapeHtml(t.name)}">&times;</button>
            </span>
        `).join('');

        wrap.querySelectorAll('[data-remove-tag]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.selectedTagIds.delete(btn.getAttribute('data-remove-tag'));
                renderSelectedTags();
                markDirty();
            });
        });

        const datalist = document.getElementById('editorTagSuggestions');
        if (datalist) {
            datalist.innerHTML = state.allTags
                .filter((t) => !state.selectedTagIds.has(t.id))
                .map((t) => `<option value="${Utils.escapeHtml(t.name)}">`)
                .join('');
        }
    }

    function renderCoverPreview() {
        const box = document.getElementById('editorCoverPreview');
        const clearBtn = document.getElementById('clearCoverBtn');
        if (!box) return;
        if (!state.coverMediaId || !state.coverUrl) {
            box.innerHTML = `<span>Chưa chọn ảnh đại diện</span>`;
            if (clearBtn) clearBtn.hidden = true;
            return;
        }
        const resolved = Utils.resolveAssetUrl(state.coverUrl, '../');
        box.innerHTML = `<img src="${Utils.escapeHtml(resolved)}" alt="Ảnh đại diện bài viết">`;
        if (clearBtn) clearBtn.hidden = false;
    }

    function collectFormData(overrideStatus = null) {
        const checkedCat = document.querySelector('input[name="postCategory"]:checked');
        const statusSelect = document.getElementById('postStatusSelect');
        const schedInput = document.getElementById('postScheduledAt');
        const featuredCb = document.getElementById('postFeaturedCb');

        const status = overrideStatus || (statusSelect ? statusSelect.value : 'draft');
        let publishedAt = null;
        if (status === 'scheduled' && schedInput && schedInput.value) {
            publishedAt = new Date(schedInput.value).toISOString();
        } else if (status === 'published') {
            publishedAt = (state.existingPost && state.existingPost.publishedAt) || new Date().toISOString();
        }

        return {
            title: document.getElementById('postTitleInput').value.trim(),
            slug: document.getElementById('postSlugInput').value.trim(),
            excerpt: document.getElementById('postExcerptInput').value.trim(),
            contentHtml: getEditorHtml(),
            categoryId: checkedCat ? checkedCat.value : '',
            tagIds: Array.from(state.selectedTagIds),
            coverMediaId: state.coverMediaId,
            coverUrl: state.coverUrl,
            status,
            publishedAt,
            isFeatured: featuredCb ? featuredCb.checked : false,
            seoTitle: document.getElementById('seoTitleInput').value.trim(),
            seoDescription: document.getElementById('seoDescInput').value.trim()
        };
    }

    function openInsertLinkModal(surface) {
        saveSelection(surface);
        const selText = window.getSelection() ? window.getSelection().toString() : '';

        const formNode = document.createElement('div');
        formNode.innerHTML = `
            <div class="cms-field">
                <label class="cms-label" for="rteLinkUrl">Đường dẫn (URL) *</label>
                <input type="url" id="rteLinkUrl" class="cms-input" placeholder="https://edusoft.vn/demo.html" value="https://">
            </div>
            <div class="cms-field" style="margin-bottom:0;">
                <label class="cms-label" for="rteLinkText">Văn bản hiển thị</label>
                <input type="text" id="rteLinkText" class="cms-input" placeholder="Tìm hiểu thêm" value="${Utils.escapeHtml(selText)}">
            </div>
        `;

        const modal = UI.openModal({
            title: 'Chèn liên kết',
            content: formNode,
            footer: `
                <button type="button" class="edu-btn edu-btn--secondary" data-modal-close>Hủy</button>
                <button type="button" class="edu-btn edu-btn--primary" id="rteConfirmLinkBtn">Chèn liên kết</button>
            `,
            size: 'sm',
            initialFocusSelector: '#rteLinkUrl'
        });

        modal.footerEl.querySelector('#rteConfirmLinkBtn').addEventListener('click', () => {
            const url = formNode.querySelector('#rteLinkUrl').value.trim();
            const label = formNode.querySelector('#rteLinkText').value.trim() || url;
            if (!Utils.isSafeUrl(url, 'a')) {
                UI.toast({ type: 'error', message: 'Đường dẫn không hợp lệ hoặc không an toàn.' });
                return;
            }
            modal.close(true);
            insertHtmlAtSelection(
                surface,
                `<a href="${Utils.escapeHtml(url)}">${Utils.escapeHtml(label)}</a> `
            );
        });
    }

    function bindRichTextEditor() {
        const surface = document.getElementById('rteSurface');
        const source = document.getElementById('rteSource');
        const toolbar = document.getElementById('rteToolbar');
        if (!surface || !source || !toolbar) return;

        surface.addEventListener('input', markDirty);
        surface.addEventListener('keyup', () => saveSelection(surface));
        surface.addEventListener('mouseup', () => saveSelection(surface));
        source.addEventListener('input', markDirty);

        toolbar.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-cmd]');
            if (!btn) return;
            const cmd = btn.getAttribute('data-cmd');

            if (cmd === 'toggleSource') {
                state.sourceMode = !state.sourceMode;
                btn.classList.toggle('is-active', state.sourceMode);
                if (state.sourceMode) {
                    source.value = Utils.sanitizeHtml(surface.innerHTML);
                    surface.hidden = true;
                    source.hidden = false;
                    source.focus();
                } else {
                    surface.innerHTML = Utils.sanitizeHtml(source.value);
                    source.hidden = true;
                    surface.hidden = false;
                    surface.focus();
                }
                return;
            }

            if (state.sourceMode) {
                UI.toast({ type: 'warning', message: 'Hãy tắt chế độ HTML để dùng thanh công cụ định dạng.' });
                return;
            }

            if (cmd === 'insertImage') {
                saveSelection(surface);
                const media = await UI.pickMedia({ multiple: false });
                if (media) {
                    const resolved = Utils.resolveAssetUrl(media.url, '../');
                    const alt = media.alt || media.name || '';
                    insertHtmlAtSelection(
                        surface,
                        `<figure><img src="${Utils.escapeHtml(resolved)}" alt="${Utils.escapeHtml(alt)}"><figcaption>${Utils.escapeHtml(alt)}</figcaption></figure><p><br></p>`
                    );
                }
                return;
            }

            if (cmd === 'createLink') {
                openInsertLinkModal(surface);
                return;
            }

            if (cmd === 'insertTable') {
                insertHtmlAtSelection(
                    surface,
                    `<table><thead><tr><th>Tiêu chí</th><th>Mô tả</th><th>Ghi chú</th></tr></thead><tbody><tr><td>Mục 1</td><td>Nội dung 1</td><td>—</td></tr><tr><td>Mục 2</td><td>Nội dung 2</td><td>—</td></tr></tbody></table><p><br></p>`
                );
                return;
            }

            if (cmd === 'insertCode') {
                const text = window.getSelection().toString() || 'console.log("Edusoft");';
                insertHtmlAtSelection(surface, `<pre><code>${Utils.escapeHtml(text)}</code></pre><p><br></p>`);
                return;
            }

            restoreSelection(surface);
            const blockCmds = { h2: '<h2>', h3: '<h3>', p: '<p>', blockquote: '<blockquote>' };
            if (blockCmds[cmd]) {
                document.execCommand('formatBlock', false, blockCmds[cmd]);
            } else if (cmd === 'hr') {
                document.execCommand('insertHorizontalRule', false, null);
            } else {
                document.execCommand(cmd, false, null);
            }
            markDirty();
        });
    }

    function getAutosaveKey() {
        return `edusoft.blog.autosave.${state.postId || 'new'}`;
    }

    function clearAutosave() {
        try {
            localStorage.removeItem(getAutosaveKey());
        } catch (_) { /* ignore */ }
    }

    function startAutosaveLoop() {
        const statusEl = document.getElementById('editorAutosaveStatus');
        setInterval(() => {
            if (!state.isDirty) return;
            const titleVal = document.getElementById('postTitleInput').value.trim();
            if (!titleVal) return;

            try {
                const snapshot = collectFormData();
                snapshot.savedAt = new Date().toISOString();
                localStorage.setItem(getAutosaveKey(), JSON.stringify(snapshot));
                if (statusEl) {
                    statusEl.textContent = `Đã tự động lưu nháp lúc ${Utils.formatDate(snapshot.savedAt, 'datetime').split(' ')[1]}`;
                }
            } catch (_) { /* ignore */ }
        }, 30000);
    }

    async function savePost(overrideStatus = null) {
        const saveDraftBtn = document.getElementById('saveDraftBtn');
        const publishBtn = document.getElementById('publishPostBtn');
        const payload = collectFormData(overrideStatus);

        saveDraftBtn.disabled = true;
        if (publishBtn) publishBtn.disabled = true;

        try {
            let saved;
            if (state.postId) {
                saved = await Repos.PostRepo.update(state.postId, payload);
            } else {
                saved = await Repos.PostRepo.create(payload);
                state.postId = saved.id;
                window.history.replaceState({}, '', `bai-viet-soan.html?id=${encodeURIComponent(saved.id)}`);
            }
            state.existingPost = saved;
            state.isDirty = false;
            clearAutosave();

            const headingEl = document.getElementById('editorHeading');
            if (headingEl) headingEl.textContent = 'Chỉnh sửa bài viết';

            UI.toast({
                type: 'success',
                message: payload.status === 'published'
                    ? 'Đã xuất bản bài viết thành công!'
                    : (payload.status === 'scheduled' ? 'Đã đặt lịch xuất bản bài viết!' : 'Đã lưu bản nháp thành công!')
            });
        } catch (err) {
            UI.toast({ type: 'error', message: err.message || 'Không thể lưu bài viết.' });
        } finally {
            saveDraftBtn.disabled = false;
            if (publishBtn) publishBtn.disabled = false;
        }
    }

    function openPreviewTab() {
        const draft = collectFormData();
        const cat = state.categories.find((c) => c.id === draft.categoryId);
        const tagMap = new Map(state.allTags.map((t) => [t.id, t]));
        const enrichedDraft = {
            ...draft,
            authorName: state.user.name,
            authorAvatar: state.user.avatar,
            authorBio: state.user.bio || '',
            categoryName: cat ? cat.name : 'Chuyển đổi số',
            tags: Array.from(state.selectedTagIds).map((id) => tagMap.get(id)).filter(Boolean),
            readingMinutes: Utils.readingTime(draft.contentHtml)
        };
        const draftKey = `draft_${Date.now()}`;
        try {
            sessionStorage.setItem(`edusoft.blog.preview.${draftKey}`, JSON.stringify(enrichedDraft));
            window.open(`xem-truoc.html?draft=${encodeURIComponent(draftKey)}`, '_blank', 'noopener');
        } catch (_) {
            UI.previewPost(enrichedDraft);
        }
    }

    async function initEditorPage(user) {
        state.user = user;
        const params = new URLSearchParams(window.location.search);
        state.postId = params.get('id') || null;

        const container = document.getElementById('editorShellInner');
        const headingEl = document.getElementById('editorHeading');

        try {
            const [cats, tags] = await Promise.all([
                Repos.CategoryRepo.list({ includeCounts: false }),
                Repos.TagRepo.list()
            ]);
            state.categories = cats;
            state.allTags = tags;

            if (state.postId) {
                const post = await Repos.PostRepo.get(state.postId, { publicOnly: false });
                if (!Auth.canEditPost(post, user)) {
                    UI.error(container, {
                        title: 'Không có quyền sửa bài viết này',
                        message: 'Bạn chỉ có thể chỉnh sửa bài viết thuộc quyền sở hữu của mình.',
                        retryLabel: 'Quay lại danh sách',
                        onRetry: () => { window.location.href = 'bai-viet.html'; }
                    });
                    return;
                }
                state.existingPost = post;
                if (headingEl) headingEl.textContent = 'Chỉnh sửa bài viết';

                document.getElementById('postTitleInput').value = post.title || '';
                document.getElementById('postSlugInput').value = post.slug || '';
                document.getElementById('postExcerptInput').value = post.excerpt || '';
                document.getElementById('seoTitleInput').value = post.seoTitle || '';
                document.getElementById('seoDescInput').value = post.seoDescription || '';
                document.getElementById('postStatusSelect').value = post.status || 'draft';
                if (post.publishedAt) {
                    document.getElementById('postScheduledAt').value = Utils.formatDate(post.publishedAt, 'input');
                }
                document.getElementById('postFeaturedCb').checked = Boolean(post.isFeatured);

                state.slugTouched = true;
                state.coverMediaId = post.coverMediaId || null;
                state.coverUrl = post.coverUrl || '';
                state.selectedTagIds = new Set(post.tagIds || []);
                setEditorHtml(post.contentHtml || '');
                renderCategoryRadios(post.categoryId);
            } else {
                renderCategoryRadios(cats[0] ? cats[0].id : '');
            }

            // Permissions adjustments for Contributor
            const canPublish = Auth.hasPermission('posts.publish', user);
            const statusSelect = document.getElementById('postStatusSelect');
            const publishBtn = document.getElementById('publishPostBtn');
            const featuredRow = document.getElementById('featuredCheckboxRow');
            const scheduledRow = document.getElementById('scheduledAtRow');

            if (!canPublish) {
                Array.from(statusSelect.options).forEach((opt) => {
                    if (opt.value === 'published' || opt.value === 'scheduled' || opt.value === 'archived') {
                        opt.disabled = true;
                    }
                });
                statusSelect.value = 'draft';
                if (publishBtn) publishBtn.hidden = true;
                if (featuredRow) featuredRow.hidden = true;
            } else if (publishBtn && state.existingPost && state.existingPost.status === 'published') {
                publishBtn.textContent = 'Cập nhật bài';
            }

            const syncScheduleVisibility = () => {
                if (scheduledRow) scheduledRow.hidden = statusSelect.value !== 'scheduled';
            };
            statusSelect.addEventListener('change', () => {
                syncScheduleVisibility();
                markDirty();
            });
            syncScheduleVisibility();

            // Check autosave recovery banner if newer unsaved draft exists
            try {
                const rawAuto = localStorage.getItem(getAutosaveKey());
                if (rawAuto) {
                    const snap = JSON.parse(rawAuto);
                    const banner = document.getElementById('autosaveRecoveryBanner');
                    if (banner && snap && snap.title) {
                        banner.hidden = false;
                        banner.querySelector('[data-restore-autosave]').addEventListener('click', () => {
                            document.getElementById('postTitleInput').value = snap.title || '';
                            document.getElementById('postSlugInput').value = snap.slug || '';
                            document.getElementById('postExcerptInput').value = snap.excerpt || '';
                            setEditorHtml(snap.contentHtml || '');
                            updateCountersAndSerp();
                            banner.hidden = true;
                            UI.toast({ type: 'info', message: 'Đã khôi phục bản nháp tự động.' });
                        });
                        banner.querySelector('[data-dismiss-autosave]').addEventListener('click', () => {
                            clearAutosave();
                            banner.hidden = true;
                        });
                    }
                }
            } catch (_) { /* ignore */ }

            renderSelectedTags();
            renderCoverPreview();
            updateCountersAndSerp();
            bindRichTextEditor();
            startAutosaveLoop();
        } catch (err) {
            UI.error(container, {
                message: err.message || 'Không thể tải dữ liệu trình soạn thảo.',
                onRetry: () => initEditorPage(user)
            });
        }
    }

    function bindStaticControls() {
        const titleInput = document.getElementById('postTitleInput');
        const slugInput = document.getElementById('postSlugInput');
        const excerptInput = document.getElementById('postExcerptInput');
        const seoTitleInput = document.getElementById('seoTitleInput');
        const seoDescInput = document.getElementById('seoDescInput');
        const tagInput = document.getElementById('editorTagInput');
        const addTagBtn = document.getElementById('editorAddTagBtn');

        titleInput.addEventListener('input', () => {
            if (!state.slugTouched) {
                slugInput.value = Utils.slugify(titleInput.value);
            }
            markDirty();
            updateCountersAndSerp();
        });

        slugInput.addEventListener('input', () => {
            state.slugTouched = true;
            markDirty();
            updateCountersAndSerp();
        });

        [excerptInput, seoTitleInput, seoDescInput].forEach((inp) => {
            inp.addEventListener('input', () => {
                markDirty();
                updateCountersAndSerp();
            });
        });

        // Tag adding & quick create
        async function handleAddTag() {
            const name = tagInput.value.trim();
            if (!name) return;
            const norm = Utils.slugify(name);
            let existing = state.allTags.find((t) => t.slug === norm || Utils.stripAccents(t.name) === Utils.stripAccents(name));
            if (!existing) {
                if (!Auth.hasPermission('taxonomy.manage', state.user)) {
                    UI.toast({ type: 'warning', message: 'Bạn chỉ có thể chọn trong danh sách tag có sẵn.' });
                    return;
                }
                try {
                    existing = await Repos.TagRepo.create({ name });
                    state.allTags.push(existing);
                    UI.toast({ type: 'success', message: `Đã tạo tag mới "${existing.name}".` });
                } catch (err) {
                    UI.toast({ type: 'error', message: err.message || 'Không thể tạo tag mới.' });
                    return;
                }
            }
            state.selectedTagIds.add(existing.id);
            tagInput.value = '';
            renderSelectedTags();
            markDirty();
        }

        addTagBtn.addEventListener('click', handleAddTag);
        tagInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleAddTag();
            }
        });

        // Cover Picker
        document.getElementById('pickCoverBtn').addEventListener('click', async () => {
            const media = await UI.pickMedia({ multiple: false, selectedIds: state.coverMediaId ? [state.coverMediaId] : [] });
            if (media) {
                state.coverMediaId = media.id;
                state.coverUrl = media.url;
                renderCoverPreview();
                markDirty();
            }
        });
        document.getElementById('clearCoverBtn').addEventListener('click', () => {
            state.coverMediaId = null;
            state.coverUrl = '';
            renderCoverPreview();
            markDirty();
        });

        // Action buttons
        document.getElementById('saveDraftBtn').addEventListener('click', () => savePost('draft'));
        const pubBtn = document.getElementById('publishPostBtn');
        if (pubBtn) {
            pubBtn.addEventListener('click', () => {
                const statusSelect = document.getElementById('postStatusSelect');
                const target = statusSelect.value === 'scheduled' ? 'scheduled' : 'published';
                savePost(target);
            });
        }
        document.getElementById('previewPopupBtn').addEventListener('click', () => {
            const draft = collectFormData();
            const cat = state.categories.find((c) => c.id === draft.categoryId);
            UI.previewPost({
                ...draft,
                authorName: state.user.name,
                categoryName: cat ? cat.name : 'Chuyển đổi số'
            });
        });
        document.getElementById('previewTabBtn').addEventListener('click', openPreviewTab);

        window.addEventListener('beforeunload', (e) => {
            if (state.isDirty) {
                e.preventDefault();
                e.returnValue = '';
            }
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        bindStaticControls();
        window.CmsShell.boot({
            activeNav: 'post-create',
            breadcrumb: 'Soạn thảo bài viết',
            permission: 'posts.create',
            onReady: initEditorPage
        });
    });
})();
