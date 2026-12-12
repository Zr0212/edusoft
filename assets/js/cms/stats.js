/**
 * EduSoft Blog CMS - Blog Analytics & Statistics Controller
 * Time filter (7/30/90 days), SVG views line chart, category distribution chart,
 * top posts, author leaderboard, and CSV report export.
 */
(function initCmsStatsPage() {
    'use strict';

    const Repos = window.EduRepos;
    const UI = window.EduUI;
    const Utils = window.EduUtils;

    let currentDays = 30;
    let latestData = null;

    function renderLineSvg(svgEl, series) {
        if (!svgEl || !series.length) return;
        const w = 720;
        const h = 230;
        const padL = 44;
        const padR = 16;
        const padT = 18;
        const padB = 30;
        const innerW = w - padL - padR;
        const innerH = h - padT - padB;
        const maxVal = Math.max(10, ...series.map((d) => Number(d.total) || 0));

        const pts = series.map((d, i) => ({
            x: padL + (series.length === 1 ? innerW / 2 : (i / (series.length - 1)) * innerW),
            y: padT + innerH - ((Number(d.total) || 0) / maxVal) * innerH,
            date: d.date,
            total: d.total
        }));

        const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${padT + innerH} L ${pts[0].x.toFixed(1)} ${padT + innerH} Z`;
        const stepLabel = Math.max(1, Math.floor(pts.length / 6));

        svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svgEl.innerHTML = `
            <defs>
                <linearGradient id="statsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#0072FF" stop-opacity="0.28"/>
                    <stop offset="100%" stop-color="#0072FF" stop-opacity="0.02"/>
                </linearGradient>
            </defs>
            ${[0, 0.5, 1].map((r) => {
                const y = (padT + innerH * (1 - r)).toFixed(1);
                return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#E2E8F0" stroke-dasharray="4 4"/>
                        <text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" font-size="11" fill="#64748B">${Math.round(maxVal * r)}</text>`;
            }).join('')}
            <path d="${area}" fill="url(#statsAreaGrad)"/>
            <path d="${line}" fill="none" stroke="#0072FF" stroke-width="2.5"/>
            ${pts.filter((_, idx) => idx % stepLabel === 0 || idx === pts.length - 1).map((p) => `
                <text x="${p.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10.5" fill="#64748B">${Utils.escapeHtml(p.date.slice(5))}</text>
            `).join('')}
            ${pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3" fill="#0072FF"><title>${p.date}: ${p.total} lượt xem</title></circle>`).join('')}
        `;
    }

    function renderCategoryBars(container, byCategory) {
        if (!container) return;
        const maxViews = Math.max(1, ...byCategory.map((c) => c.views || 0));
        container.innerHTML = byCategory.map((c) => {
            const pct = Math.round(((c.views || 0) / maxViews) * 100);
            return `
                <div style="margin-bottom:0.85rem;">
                    <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:0.25rem;">
                        <strong>${Utils.escapeHtml(c.name)} (${c.postCount} bài)</strong>
                        <span style="color:#64748B;">${(c.views || 0).toLocaleString('vi-VN')} lượt xem</span>
                    </div>
                    <div style="height:8px;border-radius:999px;background:#F1F5F9;overflow:hidden;">
                        <div style="width:${pct}%;height:100%;background:${Utils.escapeHtml(c.color || '#0072FF')};border-radius:999px;"></div>
                    </div>
                </div>
            `;
        }).join('');
    }

    async function loadStats() {
        const container = document.getElementById('statsContentArea');
        if (!container) return;
        UI.loading(container, 'spinner', { message: 'Đang tổng hợp dữ liệu thống kê...' });

        try {
            const data = await Repos.StatsRepo.getAnalytics({ days: currentDays });
            latestData = data;
            const totalRangeViews = (data.dailySeries || []).reduce((s, d) => s + (d.total || 0), 0);

            container.innerHTML = `
                <div class="cms-kpi-grid">
                    <div class="cms-kpi-card">
                        <div>
                            <div class="cms-kpi-label">Lượt xem (${currentDays} ngày)</div>
                            <div class="cms-kpi-value">${totalRangeViews.toLocaleString('vi-VN')}</div>
                        </div>
                        <div class="cms-kpi-icon cms-kpi-icon--blue"><iconify-icon icon="ph:eye-bold"></iconify-icon></div>
                    </div>
                    <div class="cms-kpi-card">
                        <div>
                            <div class="cms-kpi-label">Tổng lượt xem tích lũy</div>
                            <div class="cms-kpi-value">${(data.summary.totalViews || 0).toLocaleString('vi-VN')}</div>
                        </div>
                        <div class="cms-kpi-icon cms-kpi-icon--green"><iconify-icon icon="ph:trend-up-bold"></iconify-icon></div>
                    </div>
                    <div class="cms-kpi-card">
                        <div>
                            <div class="cms-kpi-label">Bài đã xuất bản</div>
                            <div class="cms-kpi-value">${data.summary.publishedPosts}</div>
                        </div>
                        <div class="cms-kpi-icon cms-kpi-icon--purple"><iconify-icon icon="ph:article-bold"></iconify-icon></div>
                    </div>
                    <div class="cms-kpi-card">
                        <div>
                            <div class="cms-kpi-label">Bình luận chờ duyệt</div>
                            <div class="cms-kpi-value">${data.summary.pendingComments}</div>
                        </div>
                        <div class="cms-kpi-icon cms-kpi-icon--amber"><iconify-icon icon="ph:chat-dots-bold"></iconify-icon></div>
                    </div>
                </div>

                <div class="cms-dash-grid">
                    <section class="cms-card">
                        <div class="cms-card-header">
                            <h2 class="cms-card-title">Lượt xem theo ngày (${currentDays} ngày)</h2>
                        </div>
                        <div class="cms-chart-wrap">
                            <svg class="cms-chart-svg" id="statsLineSvg"></svg>
                        </div>
                    </section>

                    <section class="cms-card">
                        <div class="cms-card-header">
                            <h2 class="cms-card-title">Lượt xem theo danh mục</h2>
                        </div>
                        <div id="statsCategoryBars"></div>
                    </section>
                </div>

                <div class="cms-dash-bottom-grid">
                    <section class="cms-card">
                        <div class="cms-card-header"><h2 class="cms-card-title">Top bài viết xem nhiều</h2></div>
                        <ul class="cms-list-compact">
                            ${data.topPosts.map((p) => `
                                <li>
                                    <a href="bai-viet-soan.html?id=${encodeURIComponent(p.id)}" class="cms-post-title-link" style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${Utils.escapeHtml(p.title)}</a>
                                    <strong style="color:#0072FF;">${(p.views || 0).toLocaleString('vi-VN')}</strong>
                                </li>
                            `).join('')}
                        </ul>
                    </section>

                    <section class="cms-card">
                        <div class="cms-card-header"><h2 class="cms-card-title">Hiệu suất theo tác giả</h2></div>
                        <div class="cms-table-wrap">
                            <table class="cms-table">
                                <thead>
                                    <tr>
                                        <th>Tác giả</th>
                                        <th>Đã đăng</th>
                                        <th>Lượt xem</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${data.byAuthor.map((a) => `
                                        <tr>
                                            <td><strong>${Utils.escapeHtml(a.name)}</strong></td>
                                            <td>${a.publishedCount} / ${a.postCount}</td>
                                            <td>${(a.views || 0).toLocaleString('vi-VN')}</td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                    </section>
                </div>
            `;

            renderLineSvg(document.getElementById('statsLineSvg'), data.dailySeries || []);
            renderCategoryBars(document.getElementById('statsCategoryBars'), data.byCategory || []);
        } catch (err) {
            UI.error(container, { message: err.message || 'Không thể tải dữ liệu thống kê.', onRetry: loadStats });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        window.CmsShell.boot({
            activeNav: 'stats',
            breadcrumb: 'Thống kê Blog',
            permission: ['stats.view_all', 'stats.view_own'],
            onReady: async () => {
                document.getElementById('statsRangeSelect').addEventListener('change', (e) => {
                    currentDays = Number(e.target.value) || 30;
                    loadStats();
                });

                document.getElementById('exportCsvBtn').addEventListener('click', () => {
                    if (!latestData) return;
                    const csv = '\uFEFF' + Repos.StatsRepo.exportCsv(latestData);
                    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `edusoft-blog-stats-${currentDays}d.csv`;
                    a.click();
                    URL.revokeObjectURL(url);
                    UI.toast({ type: 'success', message: 'Đã xuất tệp thống kê CSV.' });
                });

                await loadStats();
            }
        });
    });
})();
