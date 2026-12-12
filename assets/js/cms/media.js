/**
 * EduSoft Blog CMS - Media Library Controller
 * Grid/List view toggle, multi-file drag-and-drop upload with compression,
 * quota usage bar (~4MB), inspector panel (edit name/alt, copy URL, usage list),
 * and confirm delete with usage warning.
 */
(function initCmsMediaPage() {
    'use strict';

    const Repos = window.EduRepos;
    const Auth = window.EduAuth;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    const state = {
        viewMode: 'grid', // 'grid' | 'list'
        type: '',
        q: '',
        sort: 'newest',
        items: [],
        selectedId: null,
        user: null
    };

    function renderQuota(quota) {
        const textEl = document.getElementById('mediaQuotaText');
        const fillEl = document.getElementById('mediaQuotaFill');
        if (!quota || !textEl || !fillEl) return;
        textEl.textContent = `${Utils.formatFileSize(quota.usedBytes)} / ${Utils.formatFileSize(quota.limitBytes)} (${quota.percent}%)`;
        fillEl.style.width = `${quota.percent}%`;
        fillEl.className = 'cms-quota-fill';
        if (quota.overLimit) fillEl.classList.add('is-danger');
        else if (quota.nearLimit) fillEl.classList.add('is-warn');
    }

    function renderInspector() {
        const panel = document.getElementById('mediaInspectorPanel');
        if (!panel) return;
        const item = state.items.find((m) => m.id === state.selectedId);
        if (!item) {
            panel.innerHTML = `<div class="cms-help-text">Chọn một hình ảnh ở danh sách để xem thông tin chi tiết, chỉnh sửa văn bản thay thế (Alt) hoặc sao chép đường dẫn.</div>`;
            return;
        }

        const resolvedUrl = Utils.resolveAssetUrl(item.url, '../');
        const canDelete = Auth.hasPermission('media.delete', state.user);
        const usageList = (item.usedInPosts || []).length
            ? `<ul style="margin:0.4rem 0 0;padding-left:1.1rem;font-size:0.8rem;color:#475569;list-style:disc;">${item.usedInPosts.map((p) => `<li><a href="bai-viet-soan.html?id=${encodeURIComponent(p.id)}" style="color:#0072FF;">${Utils.escapeHtml(p.title)}</a></li>`).join('')}</ul>`
            : `<span class="cms-help-text">Chưa được gắn trong bài viết nào.</span>`;

        panel.innerHTML = `
            <img class="cms-media-inspector-img" src="${Utils.escapeHtml(resolvedUrl)}" alt="${Utils.escapeHtml(item.alt || item.name)}">
            <div style="font-size:0.82rem;color:#64748B;margin-bottom:1rem;">
                <div>Kích thước: <strong>${item.width || 0} × ${item.height || 0}px</strong></div>
                <div>Dung lượng: <strong>${Utils.formatFileSize(item.size)}</strong></div>
                <div>Định dạng: <strong>${Utils.escapeHtml(item.type || 'image')}</strong></div>
            </div>
            <div class="cms-field">
                <label class="cms-label" for="mediaNameEdit">Tên tệp</label>
                <input type="text" id="mediaNameEdit" class="cms-input" value="${Utils.escapeHtml(item.name)}">
            </div>
            <div class="cms-field">
                <label class="cms-label" for="mediaAltEdit">Văn bản thay thế (Alt SEO)</label>
                <input type="text" id="mediaAltEdit" class="cms-input" value="${Utils.escapeHtml(item.alt || '')}">
            </div>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:1rem;">
                <button type="button" class="edu-btn edu-btn--primary" id="saveMediaMetaBtn" style="flex:1;">Lưu thông tin</button>
                <button type="button" class="edu-btn edu-btn--secondary" id="copyMediaUrlBtn">Copy URL</button>
            </div>
            <div style="padding-top:0.85rem;border-top:1px solid #E2E8F0;margin-bottom:1rem;">
                <div style="font-size:0.82rem;font-weight:700;color:#0F172A;">Đang sử dụng (${item.usageCount} bài):</div>
                ${usageList}
            </div>
            ${canDelete ? `<button type="button" class="edu-btn edu-btn--danger" id="deleteMediaBtn" style="width:100%;">Xóa ảnh này</button>` : ''}
        `;

        panel.querySelector('#saveMediaMetaBtn').addEventListener('click', async () => {
            try {
                await Repos.MediaRepo.update(item.id, {
                    name: panel.querySelector('#mediaNameEdit').value,
                    alt: panel.querySelector('#mediaAltEdit').value
                });
                UI.toast({ type: 'success', message: 'Đã cập nhật thông tin ảnh.' });
                await loadMedia();
            } catch (err) {
                UI.toast({ type: 'error', message: err.message || 'Không thể lưu thông tin ảnh.' });
            }
        });

        panel.querySelector('#copyMediaUrlBtn').addEventListener('click', async () => {
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(item.url);
                }
                UI.toast({ type: 'success', message: 'Đã sao chép đường dẫn ảnh.' });
            } catch (_) {
                UI.toast({ type: 'info', message: item.url });
            }
        });

        const delBtn = panel.querySelector('#deleteMediaBtn');
        if (delBtn) {
            delBtn.addEventListener('click', () => {
                const warnMsg = item.usageCount > 0
                    ? `CẢNH BÁO: Ảnh này đang được dùng trong ${item.usageCount} bài viết! Nếu xóa, các bài đó sẽ bị mất ảnh đại diện.`
                    : 'Bạn có chắc muốn xóa hình ảnh này khỏi thư viện?';
                UI.confirmDelete({
                    title: 'Xóa tệp Media',
                    message: warnMsg,
                    itemName: item.name,
                    onConfirm: async () => {
                        await Repos.MediaRepo.remove(item.id);
                        if (state.selectedId === item.id) state.selectedId = null;
                        UI.toast({ type: 'success', message: 'Đã xóa ảnh khỏi thư viện.' });
                        await loadMedia();
                    }
                });
            });
        }
    }

    async function loadMedia() {
        const listArea = document.getElementById('mediaLibraryArea');
        if (!listArea) return;
        UI.loading(listArea, 'spinner', { message: 'Đang tải thư viện Media...' });

        try {
            const res = await Repos.MediaRepo.list({
                type: state.type,
                q: state.q,
                sort: state.sort
            });
            state.items = res.items || [];
            renderQuota(res.quota);

            if (!state.items.length) {
                UI.empty(listArea, {
                    title: 'Chưa có hình ảnh nào phù hợp',
                    desc: 'Kéo thả hoặc bấm "Tải ảnh lên" để thêm hình ảnh mới vào thư viện.'
                });
                renderInspector();
                return;
            }

            if (state.viewMode === 'grid') {
                listArea.innerHTML = `
                    <div class="cms-media-grid">
                        ${state.items.map((m) => `
                            <button type="button" class="cms-media-tile ${m.id === state.selectedId ? 'is-selected' : ''}" data-media-id="${Utils.escapeHtml(m.id)}">
                                <img src="${Utils.escapeHtml(Utils.resolveAssetUrl(m.url, '../'))}" alt="${Utils.escapeHtml(m.alt || m.name)}" loading="lazy">
                                <div class="cms-media-tile-info">
                                    <div class="cms-media-tile-name">${Utils.escapeHtml(m.name)}</div>
                                    <div class="cms-media-tile-meta">${Utils.formatFileSize(m.size)} • ${m.usageCount} bài</div>
                                </div>
                            </button>
                        `).join('')}
                    </div>
                `;
            } else {
                listArea.innerHTML = `
                    <div class="cms-table-wrap">
                        <table class="cms-table">
                            <thead>
                                <tr>
                                    <th>Ảnh</th>
                                    <th>Tên / Alt</th>
                                    <th>Kích thước</th>
                                    <th>Dung lượng</th>
                                    <th>Sử dụng</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${state.items.map((m) => `
                                    <tr data-media-id="${Utils.escapeHtml(m.id)}" style="cursor:pointer;${m.id === state.selectedId ? 'background:#EFF6FF;' : ''}">
                                        <td><img src="${Utils.escapeHtml(Utils.resolveAssetUrl(m.url, '../'))}" alt="" style="width:52px;height:36px;object-fit:cover;border-radius:6px;"></td>
                                        <td><strong>${Utils.escapeHtml(m.name)}</strong><br><span class="cms-help-text">${Utils.escapeHtml(m.alt || '—')}</span></td>
                                        <td>${m.width || 0} × ${m.height || 0}</td>
                                        <td>${Utils.formatFileSize(m.size)}</td>
                                        <td><span class="cms-badge cms-badge--draft">${m.usageCount} bài</span></td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                `;
            }

            listArea.querySelectorAll('[data-media-id]').forEach((el) => {
                el.addEventListener('click', () => {
                    state.selectedId = el.getAttribute('data-media-id');
                    listArea.querySelectorAll('[data-media-id]').forEach((n) => {
                        n.classList.toggle('is-selected', n.getAttribute('data-media-id') === state.selectedId);
                    });
                    renderInspector();
                });
            });

            renderInspector();
        } catch (err) {
            UI.error(listArea, { message: err.message || 'Không thể tải thư viện media.', onRetry: loadMedia });
        }
    }

    async function handleUploadFiles(filesList) {
        const files = Array.from(filesList || []);
        if (!files.length) return;
        const progressWrap = document.getElementById('mediaUploadProgress');
        if (progressWrap) {
            progressWrap.hidden = false;
            progressWrap.textContent = `Đang nén và tải lên ${files.length} tệp...`;
        }
        try {
            let last = null;
            for (const f of files) {
                last = await Repos.MediaRepo.uploadFile(f);
            }
            if (last) state.selectedId = last.id;
            UI.toast({ type: 'success', message: `Đã tải lên thành công ${files.length} ảnh.` });
            await loadMedia();
        } catch (err) {
            UI.toast({ type: 'error', message: err.message || 'Tải ảnh thất bại.' });
        } finally {
            if (progressWrap) progressWrap.hidden = true;
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        window.CmsShell.boot({
            activeNav: 'media',
            breadcrumb: 'Thư viện Media',
            permission: 'media.upload',
            onReady: async (user) => {
                state.user = user;

                const fileInput = document.getElementById('mediaFileInput');
                const dropzone = document.getElementById('mediaDropzone');
                const searchInput = document.getElementById('mediaSearchInput');
                const typeSelect = document.getElementById('mediaTypeFilter');
                const viewGridBtn = document.getElementById('mediaViewGridBtn');
                const viewListBtn = document.getElementById('mediaViewListBtn');

                fileInput.addEventListener('change', () => {
                    handleUploadFiles(fileInput.files);
                    fileInput.value = '';
                });
                dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('is-dragover'); });
                dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
                dropzone.addEventListener('drop', (e) => {
                    e.preventDefault();
                    dropzone.classList.remove('is-dragover');
                    handleUploadFiles(e.dataTransfer.files);
                });

                searchInput.addEventListener('input', Utils.debounce(() => {
                    state.q = searchInput.value.trim();
                    loadMedia();
                }, 250));

                typeSelect.addEventListener('change', () => {
                    state.type = typeSelect.value;
                    loadMedia();
                });

                viewGridBtn.addEventListener('click', () => {
                    state.viewMode = 'grid';
                    viewGridBtn.classList.add('is-active');
                    viewListBtn.classList.remove('is-active');
                    loadMedia();
                });
                viewListBtn.addEventListener('click', () => {
                    state.viewMode = 'list';
                    viewListBtn.classList.add('is-active');
                    viewGridBtn.classList.remove('is-active');
                    loadMedia();
                });

                await loadMedia();
            }
        });
    });
})();
