/**
 * EduSoft Blog & CMS - Shared UI Components
 * Provides accessible Modals (focus-trapped), Confirm Delete, Media Picker,
 * Preview Post modal, Toast Stack (max 3), Empty, Loading & Error states.
 */
(function initEduUI(globalScope) {
    'use strict';

    const Utils = (typeof module !== 'undefined' && module.exports)
        ? require('./utils.js')
        : globalScope.EduUtils;

    const Repos = (typeof module !== 'undefined' && module.exports)
        ? require('./repositories.js')
        : globalScope.EduRepos;

    let activeModalEntry = null;

    function getFocusableElements(container) {
        if (!container) return [];
        const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
        return Array.from(container.querySelectorAll(selector)).filter((el) => el.offsetParent !== null || el === document.activeElement);
    }

    function ensureToastContainer() {
        let container = document.getElementById('eduToastContainer');
        if (!container) {
            container = document.createElement('div');
            container.id = 'eduToastContainer';
            container.className = 'edu-toast-container';
            container.setAttribute('aria-live', 'polite');
            container.setAttribute('aria-atomic', 'false');
            document.body.appendChild(container);
        }
        return container;
    }

    /**
     * Show non-blocking notification toast (max 3 stacked, auto-dismiss 4s).
     */
    function toast({ type = 'info', message = '', duration = 4000 } = {}) {
        if (typeof document === 'undefined') return null;
        const container = ensureToastContainer();

        // Enforce max 3 visible toasts
        while (container.children.length >= 3) {
            container.removeChild(container.firstElementChild);
        }

        const icons = {
            success: '✓',
            error: '!',
            warning: '⚠',
            info: 'i'
        };

        const item = document.createElement('div');
        item.className = `edu-toast edu-toast--${type}`;
        item.setAttribute('role', 'status');
        item.innerHTML = `
            <span class="edu-toast-icon" aria-hidden="true">${icons[type] || icons.info}</span>
            <div class="edu-toast-body">${Utils.escapeHtml(message)}</div>
            <button type="button" class="edu-toast-close" aria-label="Đóng thông báo">&times;</button>
        `;

        let closed = false;
        let timer = null;
        const closeToast = () => {
            if (closed) return;
            closed = true;
            if (timer) clearTimeout(timer);
            item.classList.add('edu-toast--closing');
            setTimeout(() => {
                if (item.parentNode) item.parentNode.removeChild(item);
            }, 200);
        };

        item.querySelector('.edu-toast-close').addEventListener('click', closeToast);
        container.appendChild(item);

        if (duration > 0) {
            timer = setTimeout(closeToast, duration);
        }
        return { close: closeToast };
    }

    /**
     * Open an accessible focus-trapped modal dialog.
     */
    function openModal({
        title = '',
        content = '',
        footer = '',
        size = 'md',
        closeOnBackdrop = true,
        closeOnEsc = true,
        initialFocusSelector = null,
        onClose = null
    } = {}) {
        if (typeof document === 'undefined') return null;

        if (activeModalEntry) {
            activeModalEntry.close(true);
        }

        const previousFocus = document.activeElement;
        const titleId = Utils.generateId('modal_title');
        const backdrop = document.createElement('div');
        backdrop.className = 'edu-modal-backdrop';
        backdrop.innerHTML = `
            <div class="edu-modal edu-modal--${size}" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
                <div class="edu-modal-header">
                    <h2 class="edu-modal-title" id="${titleId}">${Utils.escapeHtml(title)}</h2>
                    <button type="button" class="edu-modal-close" data-modal-close aria-label="Đóng hộp thoại">&times;</button>
                </div>
                <div class="edu-modal-body"></div>
                ${footer ? `<div class="edu-modal-footer"></div>` : ''}
            </div>
        `;

        const dialog = backdrop.querySelector('.edu-modal');
        const bodyEl = backdrop.querySelector('.edu-modal-body');
        const footerEl = backdrop.querySelector('.edu-modal-footer');

        if (typeof content === 'string') {
            bodyEl.innerHTML = content;
        } else if (content instanceof Node) {
            bodyEl.appendChild(content);
        }

        if (footerEl) {
            if (typeof footer === 'string') {
                footerEl.innerHTML = footer;
            } else if (footer instanceof Node) {
                footerEl.appendChild(footer);
            }
        }

        let isLocked = false;
        const setLocked = (locked) => {
            isLocked = Boolean(locked);
            dialog.querySelectorAll('[data-modal-close]').forEach((btn) => {
                btn.disabled = isLocked;
            });
        };

        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && closeOnEsc && !isLocked) {
                e.preventDefault();
                close();
                return;
            }
            if (e.key === 'Tab') {
                const focusables = getFocusableElements(dialog);
                if (!focusables.length) {
                    e.preventDefault();
                    return;
                }
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        };

        const close = (silent = false) => {
            if (!backdrop.parentNode) return;
            document.removeEventListener('keydown', handleKeyDown, true);
            backdrop.parentNode.removeChild(backdrop);
            document.body.classList.remove('edu-modal-open');
            activeModalEntry = null;
            if (previousFocus && typeof previousFocus.focus === 'function') {
                previousFocus.focus();
            }
            if (!silent && typeof onClose === 'function') {
                onClose();
            }
        };

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop && closeOnBackdrop && !isLocked) {
                close();
            }
        });
        dialog.querySelectorAll('[data-modal-close]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (!isLocked) close();
            });
        });

        document.body.appendChild(backdrop);
        document.body.classList.add('edu-modal-open');
        document.addEventListener('keydown', handleKeyDown, true);

        activeModalEntry = { close, setLocked, dialog, bodyEl, footerEl };

        requestAnimationFrame(() => {
            const target = initialFocusSelector ? dialog.querySelector(initialFocusSelector) : null;
            if (target && typeof target.focus === 'function') {
                target.focus();
            } else {
                const focusables = getFocusableElements(dialog);
                if (focusables[0]) focusables[0].focus();
            }
        });

        return activeModalEntry;
    }

    /**
     * Confirmation dialog for destructive deletions (safe focus on Cancel, inline loading).
     */
    function confirmDelete({
        title = 'Xác nhận xóa',
        message = 'Hành động này không thể hoàn tác. Bạn có chắc chắn muốn xóa mục này?',
        itemName = '',
        confirmLabel = 'Xóa',
        cancelLabel = 'Hủy',
        onConfirm = null
    } = {}) {
        return new Promise((resolve) => {
            const safeItemBlock = itemName
                ? `<div class="edu-confirm-item">${Utils.escapeHtml(itemName)}</div>`
                : '';

            const bodyHtml = `
                <div class="edu-confirm-box">
                    <div class="edu-confirm-icon" aria-hidden="true">⚠</div>
                    <div>
                        <p class="edu-confirm-message">${Utils.escapeHtml(message)}</p>
                        ${safeItemBlock}
                    </div>
                </div>
            `;
            const footerHtml = `
                <button type="button" class="edu-btn edu-btn--secondary" data-confirm-cancel>${Utils.escapeHtml(cancelLabel)}</button>
                <button type="button" class="edu-btn edu-btn--danger" data-confirm-ok>${Utils.escapeHtml(confirmLabel)}</button>
            `;

            let settled = false;
            const modal = openModal({
                title,
                content: bodyHtml,
                footer: footerHtml,
                size: 'sm',
                initialFocusSelector: '[data-confirm-cancel]',
                onClose: () => {
                    if (!settled) {
                        settled = true;
                        resolve(false);
                    }
                }
            });
            if (!modal) {
                resolve(false);
                return;
            }

            const cancelBtn = modal.footerEl.querySelector('[data-confirm-cancel]');
            const okBtn = modal.footerEl.querySelector('[data-confirm-ok]');

            cancelBtn.addEventListener('click', () => modal.close());

            okBtn.addEventListener('click', async () => {
                if (typeof onConfirm !== 'function') {
                    settled = true;
                    modal.close(true);
                    resolve(true);
                    return;
                }
                modal.setLocked(true);
                cancelBtn.disabled = true;
                okBtn.disabled = true;
                okBtn.innerHTML = `<span class="edu-btn-spinner" aria-hidden="true"></span><span>Đang xóa...</span>`;

                try {
                    await onConfirm();
                    settled = true;
                    modal.close(true);
                    resolve(true);
                } catch (err) {
                    modal.setLocked(false);
                    cancelBtn.disabled = false;
                    okBtn.disabled = false;
                    okBtn.textContent = confirmLabel;
                    toast({ type: 'error', message: err.message || 'Không thể xóa mục đã chọn.' });
                }
            });
        });
    }

    /**
     * Pick one or multiple images from MediaRepo or upload directly inside the modal.
     */
    function pickMedia({ multiple = false, selectedIds = [], onSelect = null } = {}) {
        return new Promise((resolve) => {
            const bodyHtml = `
                <div class="edu-picker-tabs">
                    <div class="edu-tab-group" role="tablist">
                        <button type="button" class="edu-tab-btn is-active" role="tab" aria-selected="true" data-tab="library">Thư viện Media</button>
                        <button type="button" class="edu-tab-btn" role="tab" aria-selected="false" data-tab="upload">Tải ảnh lên</button>
                    </div>
                    <div class="edu-picker-search">
                        <input type="search" class="edu-picker-input" placeholder="Tìm theo tên hoặc alt ảnh..." aria-label="Tìm ảnh trong thư viện" data-media-search>
                    </div>
                </div>
                <div data-pane="library">
                    <div class="edu-picker-layout">
                        <div data-media-list-area></div>
                        <aside class="edu-picker-sidebar" data-media-inspector>
                            <div class="edu-picker-meta">Chọn một hình ảnh ở danh sách để xem thông tin hoặc chỉnh mô tả (Alt).</div>
                        </aside>
                    </div>
                </div>
                <div data-pane="upload" hidden>
                    <label class="edu-upload-dropzone" data-upload-dropzone>
                        <input type="file" accept="image/*" ${multiple ? 'multiple' : ''} hidden data-upload-input>
                        <div style="font-size:1.75rem;margin-bottom:0.5rem;color:#0072FF;">+</div>
                        <div style="font-weight:700;color:#0F172A;margin-bottom:0.25rem;">Kéo thả ảnh vào đây hoặc nhấn để chọn tệp</div>
                        <div style="font-size:0.82rem;color:#64748B;">Hỗ trợ PNG, JPG, WebP, SVG (tự động nén tối ưu tối đa 1600px)</div>
                    </label>
                    <div style="margin-top:0.85rem;" data-upload-status></div>
                </div>
            `;

            const footerHtml = `
                <span style="margin-right:auto;font-size:0.82rem;color:#64748B;" data-selected-count>Chưa chọn ảnh nào</span>
                <button type="button" class="edu-btn edu-btn--secondary" data-modal-close>Hủy</button>
                <button type="button" class="edu-btn edu-btn--primary" data-media-confirm disabled>Chèn ảnh</button>
            `;

            let settled = false;
            const modal = openModal({
                title: multiple ? 'Chọn hình ảnh từ Thư viện' : 'Chọn ảnh từ Thư viện Media',
                content: bodyHtml,
                footer: footerHtml,
                size: 'lg',
                initialFocusSelector: '[data-media-search]',
                onClose: () => {
                    if (!settled) {
                        settled = true;
                        resolve(multiple ? [] : null);
                    }
                }
            });
            if (!modal) {
                resolve(multiple ? [] : null);
                return;
            }

            const selectedMap = new Map();
            let allItems = [];
            let activeItem = null;

            const listArea = modal.bodyEl.querySelector('[data-media-list-area]');
            const inspector = modal.bodyEl.querySelector('[data-media-inspector]');
            const searchInput = modal.bodyEl.querySelector('[data-media-search]');
            const confirmBtn = modal.footerEl.querySelector('[data-media-confirm]');
            const countLabel = modal.footerEl.querySelector('[data-selected-count]');
            const tabButtons = modal.bodyEl.querySelectorAll('[data-tab]');
            const panes = {
                library: modal.bodyEl.querySelector('[data-pane="library"]'),
                upload: modal.bodyEl.querySelector('[data-pane="upload"]')
            };

            function switchTab(name) {
                tabButtons.forEach((btn) => {
                    const active = btn.getAttribute('data-tab') === name;
                    btn.classList.toggle('is-active', active);
                    btn.setAttribute('aria-selected', String(active));
                });
                Object.keys(panes).forEach((k) => {
                    panes[k].hidden = k !== name;
                });
                searchInput.style.visibility = name === 'library' ? 'visible' : 'hidden';
            }

            tabButtons.forEach((btn) => {
                btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
            });

            function updateFooter() {
                const count = selectedMap.size;
                confirmBtn.disabled = count === 0;
                countLabel.textContent = count > 0 ? `Đã chọn ${count} ảnh` : 'Chưa chọn ảnh nào';
            }

            function renderInspector(item) {
                if (!item) {
                    inspector.innerHTML = `<div class="edu-picker-meta">Chọn một hình ảnh ở danh sách để xem thông tin hoặc chỉnh mô tả (Alt).</div>`;
                    return;
                }
                const src = Utils.resolveAssetUrl(item.url);
                inspector.innerHTML = `
                    <img src="${Utils.escapeHtml(src)}" alt="${Utils.escapeHtml(item.alt || item.name)}">
                    <div class="edu-picker-meta">
                        <div><strong>${Utils.escapeHtml(item.name)}</strong></div>
                        <div>${item.width || 0} × ${item.height || 0}px • ${Utils.formatFileSize(item.size)}</div>
                    </div>
                    <label style="display:block;font-size:0.78rem;font-weight:600;color:#334155;">
                        Văn bản thay thế (Alt)
                        <input type="text" class="edu-picker-input" style="margin-top:0.35rem;" value="${Utils.escapeHtml(item.alt || '')}" data-alt-edit>
                    </label>
                    <button type="button" class="edu-btn edu-btn--secondary" style="font-size:0.8rem;padding:0.45rem 0.75rem;" data-alt-save>Lưu Alt</button>
                `;

                const altInput = inspector.querySelector('[data-alt-edit]');
                const altSaveBtn = inspector.querySelector('[data-alt-save]');
                altSaveBtn.addEventListener('click', async () => {
                    altSaveBtn.disabled = true;
                    try {
                        const updated = await Repos.MediaRepo.update(item.id, { alt: altInput.value });
                        item.alt = updated.alt;
                        if (selectedMap.has(item.id)) selectedMap.set(item.id, { ...item });
                        toast({ type: 'success', message: 'Đã cập nhật mô tả Alt cho ảnh.' });
                    } catch (err) {
                        toast({ type: 'error', message: err.message || 'Không thể lưu Alt.' });
                    } finally {
                        altSaveBtn.disabled = false;
                    }
                });
            }

            function renderMediaGrid(items) {
                if (!items.length) {
                    empty(listArea, {
                        title: 'Chưa có hình ảnh phù hợp',
                        desc: 'Hãy thử từ khóa khác hoặc tải ảnh mới lên thư viện.',
                        actionLabel: 'Tải ảnh lên',
                        onAction: () => switchTab('upload')
                    });
                    return;
                }

                const grid = document.createElement('div');
                grid.className = 'edu-picker-grid';
                items.forEach((m) => {
                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = `edu-picker-card${selectedMap.has(m.id) ? ' is-selected' : ''}`;
                    card.innerHTML = `
                        <img class="edu-picker-thumb" src="${Utils.escapeHtml(Utils.resolveAssetUrl(m.url))}" alt="${Utils.escapeHtml(m.alt || m.name)}" loading="lazy" decoding="async">
                        <div class="edu-picker-name">${Utils.escapeHtml(m.name)}</div>
                        <span class="edu-picker-check" aria-hidden="true">✓</span>
                    `;
                    card.addEventListener('click', () => {
                        if (!multiple) {
                            selectedMap.clear();
                            grid.querySelectorAll('.edu-picker-card').forEach((c) => c.classList.remove('is-selected'));
                        }
                        if (selectedMap.has(m.id)) {
                            selectedMap.delete(m.id);
                            card.classList.remove('is-selected');
                        } else {
                            selectedMap.set(m.id, m);
                            card.classList.add('is-selected');
                        }
                        activeItem = m;
                        renderInspector(m);
                        updateFooter();
                    });
                    grid.appendChild(card);
                });
                listArea.innerHTML = '';
                listArea.appendChild(grid);
            }

            async function loadLibrary(q = '') {
                loading(listArea, 'spinner', { message: 'Đang tải thư viện ảnh...' });
                try {
                    const res = await Repos.MediaRepo.list({ q });
                    allItems = res.items || [];
                    if (selectedIds.length && selectedMap.size === 0) {
                        allItems.forEach((it) => {
                            if (selectedIds.includes(it.id)) {
                                selectedMap.set(it.id, it);
                                activeItem = it;
                            }
                        });
                    }
                    renderMediaGrid(allItems);
                    renderInspector(activeItem);
                    updateFooter();
                } catch (err) {
                    error(listArea, {
                        message: err.message || 'Không thể tải danh sách ảnh.',
                        onRetry: () => loadLibrary(searchInput.value)
                    });
                }
            }

            searchInput.addEventListener('input', Utils.debounce(() => loadLibrary(searchInput.value), 250));

            // Upload handlers
            const dropzone = modal.bodyEl.querySelector('[data-upload-dropzone]');
            const fileInput = modal.bodyEl.querySelector('[data-upload-input]');
            const uploadStatus = modal.bodyEl.querySelector('[data-upload-status]');

            async function handleUploadFiles(fileList) {
                const files = Array.from(fileList || []);
                if (!files.length) return;
                loading(uploadStatus, 'spinner', { message: `Đang tải lên ${files.length} tệp...` });
                try {
                    let lastUploaded = null;
                    for (const file of files) {
                        lastUploaded = await Repos.MediaRepo.uploadFile(file);
                        if (!multiple) selectedMap.clear();
                        selectedMap.set(lastUploaded.id, lastUploaded);
                    }
                    activeItem = lastUploaded;
                    uploadStatus.innerHTML = '';
                    toast({ type: 'success', message: `Đã tải lên thành công ${files.length} ảnh.` });
                    switchTab('library');
                    await loadLibrary('');
                } catch (err) {
                    error(uploadStatus, { message: err.message || 'Tải ảnh thất bại.' });
                    toast({ type: 'error', message: err.message || 'Tải ảnh thất bại.' });
                }
            }

            fileInput.addEventListener('change', () => {
                handleUploadFiles(fileInput.files);
                fileInput.value = '';
            });
            dropzone.addEventListener('dragover', (e) => {
                e.preventDefault();
                dropzone.classList.add('is-dragover');
            });
            dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
            dropzone.addEventListener('drop', (e) => {
                e.preventDefault();
                dropzone.classList.remove('is-dragover');
                handleUploadFiles(e.dataTransfer.files);
            });

            confirmBtn.addEventListener('click', () => {
                const chosen = Array.from(selectedMap.values());
                const result = multiple ? chosen : (chosen[0] || null);
                settled = true;
                modal.close(true);
                if (typeof onSelect === 'function') onSelect(result);
                resolve(result);
            });

            loadLibrary('');
        });
    }

    /**
     * Preview post draft inside a responsive Desktop / Tablet / Mobile modal.
     */
    function previewPost(postDraft = {}) {
        const cleanHtml = Utils.sanitizeHtml(postDraft.contentHtml || '<p>Chưa có nội dung bài viết.</p>');
        const title = postDraft.title || 'Tiêu đề bài viết xem trước';
        const authorName = postDraft.authorName || 'Ban biên tập Edusoft';
        const categoryName = postDraft.categoryName || 'Chuyển đổi số';
        const dateLabel = Utils.formatDate(postDraft.publishedAt || new Date().toISOString(), 'short');
        const readMins = postDraft.readingMinutes || Utils.readingTime(cleanHtml);
        const coverUrl = postDraft.coverUrl ? Utils.resolveAssetUrl(postDraft.coverUrl) : '';

        const contentNode = document.createElement('div');
        contentNode.innerHTML = `
            <div class="edu-preview-toolbar">
                <div class="edu-preview-banner">Chế độ xem trước – chưa công khai</div>
                <div class="edu-tab-group" role="group" aria-label="Chuyển đổi khung thiết bị">
                    <button type="button" class="edu-tab-btn is-active" data-device="desktop">Desktop</button>
                    <button type="button" class="edu-tab-btn" data-device="tablet">Tablet</button>
                    <button type="button" class="edu-tab-btn" data-device="mobile">Mobile</button>
                </div>
            </div>
            <div class="edu-preview-stage">
                <article class="edu-preview-frame edu-preview-frame--desktop edu-preview-article" data-preview-frame>
                    <span style="display:inline-block;padding:0.25rem 0.7rem;border-radius:999px;background:#EFF6FF;color:#0072FF;font-size:0.78rem;font-weight:600;">
                        ${Utils.escapeHtml(categoryName)}
                    </span>
                    <h1>${Utils.escapeHtml(title)}</h1>
                    <div class="edu-preview-meta">
                        <span>Tác giả: <strong>${Utils.escapeHtml(authorName)}</strong></span>
                        <span>•</span>
                        <span>${Utils.escapeHtml(dateLabel)}</span>
                        <span>•</span>
                        <span>${readMins} phút đọc</span>
                    </div>
                    ${coverUrl ? `<img class="edu-preview-cover" src="${Utils.escapeHtml(coverUrl)}" alt="${Utils.escapeHtml(title)}">` : ''}
                    ${postDraft.excerpt ? `<p style="font-size:1.05rem;color:#475569;font-weight:500;margin-bottom:1.25rem;">${Utils.escapeHtml(postDraft.excerpt)}</p>` : ''}
                    <div class="edu-preview-content">${cleanHtml}</div>
                </article>
            </div>
        `;

        const modal = openModal({
            title: 'Xem trước bài viết',
            content: contentNode,
            size: 'xl'
        });

        if (modal) {
            modal.bodyEl.style.padding = '0';
            const frame = modal.bodyEl.querySelector('[data-preview-frame]');
            const btns = modal.bodyEl.querySelectorAll('[data-device]');
            btns.forEach((btn) => {
                btn.addEventListener('click', () => {
                    const device = btn.getAttribute('data-device');
                    btns.forEach((b) => b.classList.toggle('is-active', b === btn));
                    frame.className = `edu-preview-frame edu-preview-frame--${device} edu-preview-article`;
                });
            });
        }
        return modal;
    }

    /**
     * Render Loading state ('skeleton' or 'spinner') into target container.
     */
    function loading(target, mode = 'skeleton', options = {}) {
        const el = typeof target === 'string' ? document.querySelector(target) : target;
        if (!el) return;
        const { count = 6, message = 'Đang tải dữ liệu...' } = options;

        if (mode === 'spinner') {
            el.innerHTML = `
                <div class="edu-spinner-wrap" role="status" aria-live="polite">
                    <div class="edu-spinner" aria-hidden="true"></div>
                    <span>${Utils.escapeHtml(message)}</span>
                </div>
            `;
            return;
        }

        const cards = Array.from({ length: count }, () => `
            <div class="edu-skeleton-card" aria-hidden="true">
                <div class="edu-skeleton-shimmer edu-skeleton-thumb"></div>
                <div class="edu-skeleton-shimmer edu-skeleton-line edu-skeleton-line--sm"></div>
                <div class="edu-skeleton-shimmer edu-skeleton-line edu-skeleton-line--lg"></div>
                <div class="edu-skeleton-shimmer edu-skeleton-line"></div>
            </div>
        `).join('');
        el.innerHTML = `<div class="edu-skeleton-grid" role="status" aria-label="${Utils.escapeHtml(message)}">${cards}</div>`;
    }

    /**
     * Render Empty State into target container.
     */
    function empty(target, options = {}) {
        const el = typeof target === 'string' ? document.querySelector(target) : target;
        if (!el) return;
        const {
            icon = '☰',
            title = 'Chưa có dữ liệu',
            desc = 'Không tìm thấy nội dung phù hợp với yêu cầu hiện tại.',
            actionLabel = '',
            onAction = null
        } = options;

        el.innerHTML = `
            <div class="edu-state-box">
                <div class="edu-state-icon" aria-hidden="true">${Utils.escapeHtml(icon)}</div>
                <h3 class="edu-state-title">${Utils.escapeHtml(title)}</h3>
                <p class="edu-state-desc">${Utils.escapeHtml(desc)}</p>
                ${actionLabel ? `<button type="button" class="edu-btn edu-btn--primary" data-empty-action>${Utils.escapeHtml(actionLabel)}</button>` : ''}
            </div>
        `;
        if (actionLabel && typeof onAction === 'function') {
            el.querySelector('[data-empty-action]').addEventListener('click', onAction);
        }
    }

    /**
     * Render Error State into target container with Retry action.
     */
    function error(target, options = {}) {
        const el = typeof target === 'string' ? document.querySelector(target) : target;
        if (!el) return;
        const {
            title = 'Đã xảy ra lỗi khi tải dữ liệu',
            message = 'Vui lòng kiểm tra kết nối hoặc thử lại sau ít phút.',
            retryLabel = 'Thử lại',
            onRetry = null
        } = options;

        el.innerHTML = `
            <div class="edu-state-box edu-state-box--error" role="alert">
                <div class="edu-state-icon" aria-hidden="true">!</div>
                <h3 class="edu-state-title">${Utils.escapeHtml(title)}</h3>
                <p class="edu-state-desc">${Utils.escapeHtml(message)}</p>
                ${typeof onRetry === 'function' ? `<button type="button" class="edu-btn edu-btn--primary" data-error-retry>${Utils.escapeHtml(retryLabel)}</button>` : ''}
            </div>
        `;
        if (typeof onRetry === 'function') {
            el.querySelector('[data-error-retry]').addEventListener('click', onRetry);
        }
    }

    const api = {
        toast,
        openModal,
        confirmDelete,
        pickMedia,
        previewPost,
        loading,
        empty,
        error
    };

    globalScope.EduUI = api;
    globalScope.UI = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : window);
