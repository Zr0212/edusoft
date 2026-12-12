/**
 * EduSoft Blog CMS - Categories & Tags Taxonomy Controller
 * Supports data-cms-page="categories" (CRUD, drag-drop reorder, safe delete with post transfer)
 * and data-cms-page="tags" (quick create, inline edit, search, merge, bulk delete).
 */
(function initCmsTaxonomyPage() {
    'use strict';

    const Repos = window.EduRepos;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    let dragSourceId = null;
    const selectedTagIds = new Set();

    /* ==================== CATEGORIES ==================== */
    async function loadCategories() {
        const listEl = document.getElementById('categoriesTableArea');
        if (!listEl) return;
        UI.loading(listEl, 'spinner', { message: 'Đang tải danh sách danh mục...' });

        try {
            const cats = await Repos.CategoryRepo.list({ includeCounts: true });
            if (!cats.length) {
                UI.empty(listEl, {
                    title: 'Chưa có danh mục nào',
                    desc: 'Tạo danh mục đầu tiên để phân loại bài viết cho Blog.',
                    actionLabel: 'Thêm danh mục',
                    onAction: () => openCategoryModal(null, cats)
                });
                return;
            }

            listEl.innerHTML = `
                <div class="cms-table-wrap">
                    <table class="cms-table">
                        <thead>
                            <tr>
                                <th style="width:44px;">Thứ tự</th>
                                <th>Tên danh mục</th>
                                <th>Slug</th>
                                <th>Mô tả</th>
                                <th>Số bài viết</th>
                                <th style="text-align:right;">Thao tác</th>
                            </tr>
                        </thead>
                        <tbody id="categoriesSortableBody">
                            ${cats.map((c, idx) => `
                                <tr draggable="true" data-cat-id="${Utils.escapeHtml(c.id)}" style="cursor:grab;">
                                    <td><span style="color:#94A3B8;font-weight:700;">#${idx + 1}</span></td>
                                    <td>
                                        <div style="display:flex;align-items:center;gap:0.6rem;">
                                            <span style="width:12px;height:12px;border-radius:50%;background:${Utils.escapeHtml(c.color || '#0072FF')};display:inline-block;flex-shrink:0;"></span>
                                            <strong>${Utils.escapeHtml(c.name)}</strong>
                                        </div>
                                    </td>
                                    <td><code>${Utils.escapeHtml(c.slug)}</code></td>
                                    <td style="max-width:300px;">${Utils.escapeHtml(c.description || '—')}</td>
                                    <td><span class="cms-badge cms-badge--published">${c.postCount} bài</span></td>
                                    <td style="text-align:right;white-space:nowrap;">
                                        <div class="cms-row-actions">
                                            <button type="button" class="cms-icon-btn" data-edit-cat="${Utils.escapeHtml(c.id)}">Sửa</button>
                                            <button type="button" class="cms-icon-btn cms-icon-btn--danger" data-del-cat="${Utils.escapeHtml(c.id)}">Xóa</button>
                                        </div>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;

            // Drag & drop reorder
            const tbody = document.getElementById('categoriesSortableBody');
            tbody.querySelectorAll('tr[data-cat-id]').forEach((row) => {
                row.addEventListener('dragstart', () => {
                    dragSourceId = row.getAttribute('data-cat-id');
                    row.style.opacity = '0.5';
                });
                row.addEventListener('dragend', () => {
                    row.style.opacity = '1';
                });
                row.addEventListener('dragover', (e) => e.preventDefault());
                row.addEventListener('drop', async (e) => {
                    e.preventDefault();
                    const targetId = row.getAttribute('data-cat-id');
                    if (!dragSourceId || dragSourceId === targetId) return;
                    const ordered = Array.from(tbody.querySelectorAll('tr[data-cat-id]')).map((r) => r.getAttribute('data-cat-id'));
                    const fromIdx = ordered.indexOf(dragSourceId);
                    const toIdx = ordered.indexOf(targetId);
                    ordered.splice(fromIdx, 1);
                    ordered.splice(toIdx, 0, dragSourceId);
                    try {
                        await Repos.CategoryRepo.reorder(ordered);
                        UI.toast({ type: 'success', message: 'Đã cập nhật thứ tự danh mục.' });
                        await loadCategories();
                    } catch (err) {
                        UI.toast({ type: 'error', message: err.message || 'Không thể sắp xếp danh mục.' });
                    }
                });
            });

            listEl.querySelectorAll('[data-edit-cat]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const cat = cats.find((c) => c.id === btn.getAttribute('data-edit-cat'));
                    if (cat) openCategoryModal(cat, cats);
                });
            });
            listEl.querySelectorAll('[data-del-cat]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const cat = cats.find((c) => c.id === btn.getAttribute('data-del-cat'));
                    if (cat) handleDeleteCategory(cat, cats);
                });
            });
        } catch (err) {
            UI.error(listEl, { message: err.message || 'Không thể tải danh mục.', onRetry: loadCategories });
        }
    }

    function openCategoryModal(cat, allCats) {
        const isEdit = Boolean(cat);
        const node = document.createElement('form');
        node.innerHTML = `
            <div class="cms-field">
                <label class="cms-label" for="catNameInput">Tên danh mục *</label>
                <input type="text" id="catNameInput" class="cms-input" value="${Utils.escapeHtml(cat ? cat.name : '')}" required>
            </div>
            <div class="cms-field">
                <label class="cms-label" for="catSlugInput">Đường dẫn (Slug)</label>
                <input type="text" id="catSlugInput" class="cms-input" value="${Utils.escapeHtml(cat ? cat.slug : '')}">
            </div>
            <div class="cms-field">
                <label class="cms-label" for="catColorInput">Màu đại diện</label>
                <input type="color" id="catColorInput" value="${Utils.escapeHtml(cat && cat.color ? cat.color : '#0072FF')}" style="width:64px;height:36px;border:1px solid #CBD5E1;border-radius:8px;">
            </div>
            <div class="cms-field" style="margin-bottom:0;">
                <label class="cms-label" for="catDescInput">Mô tả ngắn</label>
                <textarea id="catDescInput" class="cms-textarea" rows="3">${Utils.escapeHtml(cat ? cat.description : '')}</textarea>
            </div>
        `;

        const modal = UI.openModal({
            title: isEdit ? 'Chỉnh sửa danh mục' : 'Thêm danh mục mới',
            content: node,
            footer: `
                <button type="button" class="edu-btn edu-btn--secondary" data-modal-close>Hủy</button>
                <button type="button" class="edu-btn edu-btn--primary" id="saveCatBtn">${isEdit ? 'Cập nhật' : 'Tạo danh mục'}</button>
            `,
            size: 'sm',
            initialFocusSelector: '#catNameInput'
        });

        const nameInp = node.querySelector('#catNameInput');
        const slugInp = node.querySelector('#catSlugInput');
        let slugEdited = isEdit;
        nameInp.addEventListener('input', () => {
            if (!slugEdited) slugInp.value = Utils.slugify(nameInp.value);
        });
        slugInp.addEventListener('input', () => { slugEdited = true; });

        modal.footerEl.querySelector('#saveCatBtn').addEventListener('click', async () => {
            const payload = {
                name: nameInp.value.trim(),
                slug: slugInp.value.trim(),
                color: node.querySelector('#catColorInput').value,
                description: node.querySelector('#catDescInput').value.trim(),
                order: cat ? cat.order : allCats.length + 1
            };
            try {
                if (isEdit) await Repos.CategoryRepo.update(cat.id, payload);
                else await Repos.CategoryRepo.create(payload);
                modal.close(true);
                UI.toast({ type: 'success', message: isEdit ? 'Đã cập nhật danh mục.' : 'Đã thêm danh mục mới.' });
                await loadCategories();
            } catch (err) {
                UI.toast({ type: 'error', message: err.message || 'Không thể lưu danh mục.' });
            }
        });
    }

    function handleDeleteCategory(cat, allCats) {
        if (cat.postCount > 0) {
            const alternatives = allCats.filter((c) => c.id !== cat.id);
            if (!alternatives.length) {
                UI.toast({ type: 'error', message: 'Không thể xóa danh mục duy nhất khi vẫn còn bài viết.' });
                return;
            }
            const node = document.createElement('div');
            node.innerHTML = `
                <p style="margin:0 0 1rem;color:#334155;">Danh mục <strong>${Utils.escapeHtml(cat.name)}</strong> đang có <strong>${cat.postCount}</strong> bài viết. Vui lòng chọn danh mục thay thế để chuyển toàn bộ bài viết sang trước khi xóa:</p>
                <div class="cms-field" style="margin-bottom:0;">
                    <label class="cms-label" for="transferCatSelect">Chuyển bài viết sang danh mục</label>
                    <select id="transferCatSelect" class="cms-select">
                        ${alternatives.map((a) => `<option value="${Utils.escapeHtml(a.id)}">${Utils.escapeHtml(a.name)}</option>`).join('')}
                    </select>
                </div>
            `;
            const modal = UI.openModal({
                title: 'Chuyển bài viết & Xóa danh mục',
                content: node,
                footer: `
                    <button type="button" class="edu-btn edu-btn--secondary" data-modal-close>Hủy</button>
                    <button type="button" class="edu-btn edu-btn--danger" id="confirmTransferDeleteBtn">Chuyển bài &amp; Xóa</button>
                `,
                size: 'sm'
            });
            modal.footerEl.querySelector('#confirmTransferDeleteBtn').addEventListener('click', async () => {
                const transferToId = node.querySelector('#transferCatSelect').value;
                try {
                    await Repos.CategoryRepo.remove(cat.id, { transferToId });
                    modal.close(true);
                    UI.toast({ type: 'success', message: 'Đã chuyển bài viết và xóa danh mục.' });
                    await loadCategories();
                } catch (err) {
                    UI.toast({ type: 'error', message: err.message || 'Xóa danh mục thất bại.' });
                }
            });
            return;
        }

        UI.confirmDelete({
            title: 'Xóa danh mục',
            message: 'Bạn có chắc muốn xóa danh mục này?',
            itemName: cat.name,
            onConfirm: async () => {
                await Repos.CategoryRepo.remove(cat.id);
                UI.toast({ type: 'success', message: 'Đã xóa danh mục.' });
                await loadCategories();
            }
        });
    }

    /* ==================== TAGS ==================== */
    let currentTagQuery = '';

    function updateTagBulkBar() {
        const bar = document.getElementById('tagsBulkBar');
        const cnt = document.getElementById('tagsSelectedCount');
        if (!bar) return;
        bar.hidden = selectedTagIds.size === 0;
        if (cnt) cnt.textContent = String(selectedTagIds.size);
    }

    async function loadTags() {
        const area = document.getElementById('tagsTableArea');
        if (!area) return;
        UI.loading(area, 'spinner', { message: 'Đang tải danh sách tags...' });
        updateTagBulkBar();

        try {
            const tags = await Repos.TagRepo.list({ q: currentTagQuery });
            if (!tags.length) {
                UI.empty(area, { title: 'Chưa có tag phù hợp', desc: 'Hãy tạo tag mới bằng khung nhập phía trên.' });
                return;
            }

            area.innerHTML = `
                <div class="cms-table-wrap">
                    <table class="cms-table">
                        <thead>
                            <tr>
                                <th style="width:40px;"><input type="checkbox" id="selectAllTagsCb" aria-label="Chọn tất cả tags"></th>
                                <th>Tên Tag</th>
                                <th>Slug</th>
                                <th>Số bài sử dụng</th>
                                <th style="text-align:right;">Thao tác</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${tags.map((t) => `
                                <tr data-tag-row="${Utils.escapeHtml(t.id)}">
                                    <td><input type="checkbox" data-tag-cb="${Utils.escapeHtml(t.id)}" ${selectedTagIds.has(t.id) ? 'checked' : ''}></td>
                                    <td class="tag-name-cell"><strong>#${Utils.escapeHtml(t.name)}</strong></td>
                                    <td><code>${Utils.escapeHtml(t.slug)}</code></td>
                                    <td><span class="cms-badge cms-badge--draft">${t.postCount} bài</span></td>
                                    <td style="text-align:right;white-space:nowrap;">
                                        <div class="cms-row-actions">
                                            <button type="button" class="cms-icon-btn" data-edit-tag="${Utils.escapeHtml(t.id)}">Sửa nhanh</button>
                                            <button type="button" class="cms-icon-btn cms-icon-btn--danger" data-del-tag="${Utils.escapeHtml(t.id)}">Xóa</button>
                                        </div>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;

            const selectAll = document.getElementById('selectAllTagsCb');
            if (selectAll) {
                selectAll.checked = tags.every((t) => selectedTagIds.has(t.id));
                selectAll.addEventListener('change', () => {
                    tags.forEach((t) => (selectAll.checked ? selectedTagIds.add(t.id) : selectedTagIds.delete(t.id)));
                    area.querySelectorAll('[data-tag-cb]').forEach((cb) => { cb.checked = selectAll.checked; });
                    updateTagBulkBar();
                });
            }

            area.querySelectorAll('[data-tag-cb]').forEach((cb) => {
                cb.addEventListener('change', () => {
                    const id = cb.getAttribute('data-tag-cb');
                    if (cb.checked) selectedTagIds.add(id);
                    else selectedTagIds.delete(id);
                    updateTagBulkBar();
                });
            });

            // Inline edit
            area.querySelectorAll('[data-edit-tag]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-edit-tag');
                    const tag = tags.find((t) => t.id === id);
                    const row = area.querySelector(`tr[data-tag-row="${id}"]`);
                    if (!tag || !row) return;
                    const cell = row.querySelector('.tag-name-cell');
                    cell.innerHTML = `
                        <div style="display:flex;gap:0.4rem;align-items:center;">
                            <input type="text" class="cms-input" style="padding:0.3rem 0.55rem;" value="${Utils.escapeHtml(tag.name)}" data-inline-tag-input>
                            <button type="button" class="edu-btn edu-btn--primary" style="padding:0.35rem 0.65rem;font-size:0.78rem;" data-inline-save>Lưu</button>
                            <button type="button" class="edu-btn edu-btn--secondary" style="padding:0.35rem 0.65rem;font-size:0.78rem;" data-inline-cancel>Hủy</button>
                        </div>
                    `;
                    const inp = cell.querySelector('[data-inline-tag-input]');
                    inp.focus();
                    cell.querySelector('[data-inline-cancel]').addEventListener('click', loadTags);
                    cell.querySelector('[data-inline-save]').addEventListener('click', async () => {
                        try {
                            await Repos.TagRepo.update(id, { name: inp.value.trim() });
                            UI.toast({ type: 'success', message: 'Đã cập nhật tag.' });
                            await loadTags();
                        } catch (err) {
                            UI.toast({ type: 'error', message: err.message || 'Cập nhật tag thất bại.' });
                        }
                    });
                });
            });

            area.querySelectorAll('[data-del-tag]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const tag = tags.find((t) => t.id === btn.getAttribute('data-del-tag'));
                    if (!tag) return;
                    UI.confirmDelete({
                        title: 'Xóa tag',
                        message: `Tag sẽ bị gỡ khỏi ${tag.postCount} bài viết liên quan.`,
                        itemName: `#${tag.name}`,
                        onConfirm: async () => {
                            await Repos.TagRepo.remove(tag.id);
                            selectedTagIds.delete(tag.id);
                            UI.toast({ type: 'success', message: 'Đã xóa tag.' });
                            await loadTags();
                        }
                    });
                });
            });

            // Wire merge button safely with live tags
            const mergeBtn = document.getElementById('mergeTagsBtn');
            if (mergeBtn) {
                mergeBtn.onclick = () => openMergeTagsModal(tags);
            }
        } catch (err) {
            UI.error(area, { message: err.message || 'Không thể tải tags.', onRetry: loadTags });
        }
    }

    function openMergeTagsModal(allTags) {
        const ids = Array.from(selectedTagIds);
        if (ids.length < 2) {
            UI.toast({ type: 'warning', message: 'Vui lòng chọn ít nhất 2 tag để thực hiện gộp.' });
            return;
        }
        const selected = allTags.filter((t) => selectedTagIds.has(t.id));
        const node = document.createElement('div');
        node.innerHTML = `
            <p style="margin:0 0 1rem;color:#334155;">Chọn tag đích muốn giữ lại. Các tag còn lại trong nhóm đã chọn sẽ được gộp sang tag này và xóa đi:</p>
            <div class="cms-field" style="margin-bottom:0;">
                <label class="cms-label" for="mergeTargetSelect">Tag đích</label>
                <select id="mergeTargetSelect" class="cms-select">
                    ${selected.map((t) => `<option value="${Utils.escapeHtml(t.id)}">#${Utils.escapeHtml(t.name)} (${t.postCount} bài)</option>`).join('')}
                </select>
            </div>
        `;
        const modal = UI.openModal({
            title: 'Gộp Tags',
            content: node,
            footer: `
                <button type="button" class="edu-btn edu-btn--secondary" data-modal-close>Hủy</button>
                <button type="button" class="edu-btn edu-btn--primary" id="confirmMergeBtn">Gộp ngay</button>
            `,
            size: 'sm'
        });
        modal.footerEl.querySelector('#confirmMergeBtn').addEventListener('click', async () => {
            const targetId = node.querySelector('#mergeTargetSelect').value;
            try {
                await Repos.TagRepo.merge(ids, targetId);
                selectedTagIds.clear();
                modal.close(true);
                UI.toast({ type: 'success', message: 'Đã gộp tags thành công.' });
                await loadTags();
            } catch (err) {
                UI.toast({ type: 'error', message: err.message || 'Gộp tags thất bại.' });
            }
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        const pageEl = document.querySelector('[data-cms-page]');
        const mode = pageEl ? pageEl.getAttribute('data-cms-page') : 'categories';

        if (mode === 'categories') {
            window.CmsShell.boot({
                activeNav: 'categories',
                breadcrumb: 'Quản lý danh mục',
                permission: 'taxonomy.manage',
                onReady: async () => {
                    document.getElementById('addCategoryBtn').addEventListener('click', async () => {
                        const cats = await Repos.CategoryRepo.list({ includeCounts: false });
                        openCategoryModal(null, cats);
                    });
                    await loadCategories();
                }
            });
        } else {
            window.CmsShell.boot({
                activeNav: 'tags',
                breadcrumb: 'Quản lý Tags',
                permission: 'taxonomy.manage',
                onReady: async () => {
                    const createForm = document.getElementById('quickCreateTagForm');
                    const nameInput = document.getElementById('quickTagNameInput');
                    const searchInput = document.getElementById('tagsSearchInput');
                    const bulkDelBtn = document.getElementById('bulkDeleteTagsBtn');

                    createForm.addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const name = nameInput.value.trim();
                        if (!name) return;
                        try {
                            await Repos.TagRepo.create({ name });
                            nameInput.value = '';
                            UI.toast({ type: 'success', message: 'Đã thêm tag mới.' });
                            await loadTags();
                        } catch (err) {
                            UI.toast({ type: 'error', message: err.message || 'Không thể thêm tag.' });
                        }
                    });

                    searchInput.addEventListener('input', Utils.debounce(() => {
                        currentTagQuery = searchInput.value.trim();
                        loadTags();
                    }, 250));

                    bulkDelBtn.addEventListener('click', () => {
                        const ids = Array.from(selectedTagIds);
                        if (!ids.length) return;
                        UI.confirmDelete({
                            title: 'Xóa nhiều Tags',
                            message: `Bạn có chắc muốn xóa ${ids.length} tag đã chọn?`,
                            onConfirm: async () => {
                                await Repos.TagRepo.bulkRemove(ids);
                                selectedTagIds.clear();
                                UI.toast({ type: 'success', message: `Đã xóa ${ids.length} tag.` });
                                await loadTags();
                            }
                        });
                    });

                    await loadTags();
                }
            });
        }
    });
})();
