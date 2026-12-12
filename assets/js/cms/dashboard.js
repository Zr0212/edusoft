/**
 * EduSoft Blog CMS - Dashboard Controller
 */
(function initCmsDashboard() {
    'use strict';

    const Repos = window.EduRepos;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    function renderViewsLineChart(svgEl, series) {
        if (!svgEl) return;
        const data = (series || []).slice(-30);
        if (!data.length) {
            svgEl.innerHTML = '';
            return;
        }

        const w = 720;
        const h = 230;
        const padL = 44;
        const padR = 16;
        const padT = 18;
        const padB = 30;
        const innerW = w - padL - padR;
        const innerH = h - padT - padB;

        const maxVal = Math.max(10, ...data.map((d) => Number(d.total) || 0));
        const points = data.map((d, idx) => {
            const x = padL + (data.length === 1 ? innerW / 2 : (idx / (data.length - 1)) * innerW);
            const y = padT + innerH - ((Number(d.total) || 0) / maxVal) * innerH;
            return { x, y, date: d.date, total: d.total };
        });

        const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

        const gridLines = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = (padT + innerH * (1 - ratio)).toFixed(1);
            const val = Math.round(maxVal * ratio);
            return `
                <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#E2E8F0" stroke-dasharray="4 4"/>
                <text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" font-size="11" fill="#64748B">${val}</text>
            `;
        }).join('');

        const stepLabel = Math.max(1, Math.floor(points.length / 6));
        const xLabels = points.filter((_, idx) => idx % stepLabel === 0 || idx === points.length - 1).map((p) => `
            <text x="${p.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10.5" fill="#64748B">${Utils.escapeHtml(p.date.slice(5))}</text>
        `).join('');

        const dots = points.map((p) => `
            <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="#0072FF" stroke="#FFFFFF" stroke-width="1.5">
                <title>${Utils.escapeHtml(p.date)}: ${Number(p.total).toLocaleString('vi-VN')} lượt xem</title>
            </circle>
        `).join('');

        svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svgEl.innerHTML = `
            <defs>
                <linearGradient id="cmsViewsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#0072FF" stop-opacity="0.28"/>
                    <stop offset="100%" stop-color="#0072FF" stop-opacity="0.02"/>
                </linearGradient>
            </defs>
            ${gridLines}
            <path d="${areaPath}" fill="url(#cmsViewsAreaGrad)"/>
            <path d="${linePath}" fill="none" stroke="#0072FF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            ${xLabels}
            ${dots}
        `;
    }

    async function loadDashboard() {
        const container = document.getElementById('dashboardBody');
        if (!container) return;

        UI.loading(container, 'spinner', { message: 'Đang tổng hợp số liệu tổng quan...' });

        try {
            const data = await Repos.StatsRepo.getAnalytics({ days: 30 });
            const { summary, dailySeries, topPosts, recentPosts, activities } = data;

            const statusLabels = {
                published: 'Đã đăng',
                draft: 'Nháp',
                scheduled: 'Lên lịch',
                archived: 'Lưu trữ'
            };

            container.innerHTML = `
                <div class="cms-kpi-grid">
                    <div class="cms-kpi-card">
                        <div>
                            <div class="cms-kpi-label">Tổng số bài viết</div>
                            <div class="cms-kpi-value">${summary.totalPosts}</div>
                        </div>
                        <div class="cms-kpi-icon cms-kpi-icon--blue"><iconify-icon icon="ph:article-bold"></iconify-icon></div>
                    </div>
                    <div class="cms-kpi-card">
                        <div>
                            <div class="cms-kpi-label">Bài đã xuất bản</div>
                            <div class="cms-kpi-value">${summary.publishedPosts}</div>
                        </div>
                        <div class="cms-kpi-icon cms-kpi-icon--green"><iconify-icon icon="ph:check-circle-bold"></iconify-icon></div>
                    </div>
                    <div class="cms-kpi-card">
                        <div>
                            <div class="cms-kpi-label">Bài nháp</div>
                            <div class="cms-kpi-value">${summary.draftPosts}</div>
                        </div>
                        <div class="cms-kpi-icon cms-kpi-icon--purple"><iconify-icon icon="ph:note-pencil-bold"></iconify-icon></div>
                    </div>
                    <div class="cms-kpi-card">
                        <div>
                            <div class="cms-kpi-label">Bình luận chờ duyệt</div>
                            <div class="cms-kpi-value">${summary.pendingComments}</div>
                        </div>
                        <div class="cms-kpi-icon cms-kpi-icon--amber"><iconify-icon icon="ph:chat-circle-dots-bold"></iconify-icon></div>
                    </div>
                </div>

                <div class="cms-dash-grid">
                    <section class="cms-card">
                        <div class="cms-card-header">
                            <h2 class="cms-card-title">Lượt xem 30 ngày gần nhất</h2>
                            <a href="thong-ke.html" class="cms-icon-btn">Xem thống kê chi tiết →</a>
                        </div>
                        <div class="cms-chart-wrap">
                            <svg class="cms-chart-svg" id="dashViewsSvg" role="img" aria-label="Biểu đồ lượt xem 30 ngày"></svg>
                        </div>
                    </section>

                    <section class="cms-card">
                        <div class="cms-card-header">
                            <h2 class="cms-card-title">Top 5 bài xem nhiều</h2>
                        </div>
                        <ul class="cms-list-compact">
                            ${topPosts.length ? topPosts.map((p) => `
                                <li>
                                    <a href="bai-viet-soan.html?id=${encodeURIComponent(p.id)}" class="cms-post-title-link" style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                        ${Utils.escapeHtml(p.title)}
                                    </a>
                                    <span style="font-weight:700;color:#0072FF;white-space:nowrap;">${(p.views || 0).toLocaleString('vi-VN')} lượt</span>
                                </li>
                            `).join('') : '<li style="color:#64748B;">Chưa có dữ liệu lượt xem.</li>'}
                        </ul>
                    </section>
                </div>

                <div class="cms-dash-bottom-grid">
                    <section class="cms-card">
                        <div class="cms-card-header">
                            <h2 class="cms-card-title">Bài viết mới sửa gần đây</h2>
                            <a href="bai-viet.html" class="cms-icon-btn">Tất cả bài viết</a>
                        </div>
                        <ul class="cms-list-compact">
                            ${recentPosts.map((p) => `
                                <li>
                                    <div style="min-width:0;flex:1;">
                                        <a href="bai-viet-soan.html?id=${encodeURIComponent(p.id)}" class="cms-post-title-link" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${Utils.escapeHtml(p.title)}</a>
                                        <span class="cms-help-text">${Utils.escapeHtml(Utils.formatDate(p.updatedAt || p.createdAt, 'datetime'))}</span>
                                    </div>
                                    <span class="cms-badge cms-badge--${p.status}">${statusLabels[p.status] || p.status}</span>
                                </li>
                            `).join('')}
                        </ul>
                    </section>

                    <section class="cms-card">
                        <div class="cms-card-header">
                            <h2 class="cms-card-title">Hoạt động gần đây</h2>
                        </div>
                        <ul class="cms-list-compact">
                            ${activities.length ? activities.map((act) => `
                                <li>
                                    <div style="flex:1;min-width:0;color:#334155;">${Utils.escapeHtml(act.message)}</div>
                                    <span class="cms-help-text" style="white-space:nowrap;">${Utils.escapeHtml(Utils.formatRelativeTime(act.createdAt))}</span>
                                </li>
                            `).join('') : '<li style="color:#64748B;">Chưa có hoạt động nào.</li>'}
                        </ul>
                    </section>
                </div>
            `;

            renderViewsLineChart(document.getElementById('dashViewsSvg'), dailySeries);
        } catch (err) {
            UI.error(container, {
                message: err.message || 'Không thể tải dữ liệu Dashboard.',
                onRetry: loadDashboard
            });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        window.CmsShell.boot({
            activeNav: 'dashboard',
            breadcrumb: 'Bảng điều khiển',
            permission: 'dashboard.view',
            onReady: loadDashboard
        });
    });
})();
