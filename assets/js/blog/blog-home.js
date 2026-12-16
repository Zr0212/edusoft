/**
 * EduSoft Blog Home (A1) Controller
 * Renders Featured Carousel, New Posts Bento, For You 2x2,
 * Top Category Showcases, and Dynamic Blog Stats.
 */
(function initBlogHomePage() {
    'use strict';

    const Repos = window.EduRepos;
    const UI = window.EduUI;
    const Shared = window.BlogShared;
    const Utils = window.EduUtils;

    function bindFeaturedDragScroll(track) {
        if (!track || track.dataset.dragBound === '1') return;
        track.dataset.dragBound = '1';

        let isDown = false;
        let didDrag = false;
        let startX = 0;
        let startScrollLeft = 0;

        track.addEventListener('dragstart', (e) => {
            e.preventDefault();
        });

        track.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            isDown = true;
            didDrag = false;
            startX = e.pageX;
            startScrollLeft = track.scrollLeft;
        });

        window.addEventListener('mousemove', (e) => {
            if (!isDown) return;
            const dx = e.pageX - startX;
            if (!didDrag && Math.abs(dx) > 5) {
                didDrag = true;
                track.classList.add('is-dragging');
            }
            if (didDrag) {
                track.scrollLeft = startScrollLeft - dx;
            }
        });

        const stopDrag = () => {
            if (!isDown) return;
            isDown = false;
            track.classList.remove('is-dragging');
            if (didDrag) {
                window.setTimeout(() => { didDrag = false; }, 0);
            }
        };

        window.addEventListener('mouseup', stopDrag);
        window.addEventListener('blur', stopDrag);

        track.addEventListener('click', (e) => {
            if (didDrag) {
                e.preventDefault();
                e.stopPropagation();
            }
        }, true);

        track.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            const firstCard = track.querySelector('.blog-featured-card');
            const step = firstCard ? firstCard.offsetWidth + 20 : 420;
            track.scrollBy({ left: e.key === 'ArrowRight' ? step : -step, behavior: 'smooth' });
        });
    }

    async function loadHomeSections() {
        const featuredTrack = document.getElementById('featuredCarouselTrack');
        const newPostsContainer = document.getElementById('newPostsBentoGrid');
        const forYouContainer = document.getElementById('forYouGrid');
        const categoryBlocksContainer = document.getElementById('categoryShowcaseBlocks');
        const statPostsEl = document.getElementById('blogStatPosts');
        const statReadersEl = document.getElementById('blogStatReaders');

        if (newPostsContainer) UI.loading(newPostsContainer, 'skeleton', { count: 3 });
        if (forYouContainer) UI.loading(forYouContainer, 'spinner', { message: 'Đang tải bài viết gợi ý...' });
        if (categoryBlocksContainer) UI.loading(categoryBlocksContainer, 'skeleton', { count: 6 });

        try {
            const [settings, featuredRes, newestRes, topViewedRes, categories] = await Promise.all([
                Repos.SettingRepo.get(),
                Repos.PostRepo.list({ publicOnly: true, isFeatured: true, sort: 'newest', limit: 6 }),
                Repos.PostRepo.list({ publicOnly: true, sort: 'newest', limit: 5 }),
                Repos.PostRepo.list({ publicOnly: true, sort: 'views', limit: 12 }),
                Repos.CategoryRepo.list({ includeCounts: true, publicOnly: true })
            ]);

            // 1. Featured Carousel (respecting settings.featuredCount)
            if (featuredTrack) {
                const featuredLimit = Math.max(1, Number(settings && settings.featuredCount) || 5);
                let featuredItems = (featuredRes.items || []).slice(0, featuredLimit);
                if (featuredItems.length < 3) {
                    featuredItems = (newestRes.items || []).slice(0, featuredLimit);
                }
                if (featuredItems.length) {
                    featuredTrack.innerHTML = featuredItems.map((p) => Shared.renderFeaturedCard(p)).join('');
                    bindFeaturedDragScroll(featuredTrack);
                } else {
                    featuredTrack.innerHTML = `<div style="color:#fff;padding:1rem;">Chưa có bài viết nổi bật.</div>`;
                }
            }

            // 2. "Bài đăng mới" Bento (1 large card + 4 vertical cards)
            if (newPostsContainer) {
                const newest = newestRes.items || [];
                if (!newest.length) {
                    UI.empty(newPostsContainer, {
                        title: 'Chưa có bài viết mới',
                        desc: 'Hệ thống chưa có bài viết nào được xuất bản.'
                    });
                } else {
                    const first = newest[0];
                    const rest = newest.slice(1, 5);
                    newPostsContainer.innerHTML = `
                        <div class="blog-bento-grid">
                            ${Shared.renderBentoLargeCard(first)}
                            ${rest.map((p) => Shared.renderVerticalCard(p)).join('')}
                        </div>
                    `;
                }
            }

            // 3. "Dành cho bạn" 2x2 horizontal cards
            if (forYouContainer) {
                const newestIds = new Set((newestRes.items || []).slice(0, 2).map((p) => p.id));
                const candidates = (topViewedRes.items || []).filter((p) => !newestIds.has(p.id));
                const picks = (candidates.length >= 4 ? candidates : (topViewedRes.items || [])).slice(0, 4);

                if (!picks.length) {
                    UI.empty(forYouContainer, { title: 'Chưa có bài viết đề xuất' });
                } else {
                    forYouContainer.innerHTML = `
                        <div class="blog-foryou-grid">
                            ${picks.map((p) => Shared.renderForYouCard(p)).join('')}
                        </div>
                    `;
                }
            }

            // 4. Category Blocks (Top 2 categories by published post count)
            if (categoryBlocksContainer) {
                const sortedCats = (categories || [])
                    .filter((c) => c.postCount > 0)
                    .sort((a, b) => b.postCount - a.postCount)
                    .slice(0, 2);

                if (!sortedCats.length) {
                    categoryBlocksContainer.innerHTML = '';
                } else {
                    const catPostResults = await Promise.all(
                        sortedCats.map((c) => Repos.PostRepo.list({
                            publicOnly: true,
                            categoryId: c.id,
                            sort: 'newest',
                            limit: 6
                        }))
                    );

                    categoryBlocksContainer.innerHTML = sortedCats.map((cat, idx) => {
                        const posts = catPostResults[idx].items || [];
                        return `
                            <section class="blog-section" aria-labelledby="cat-heading-${Utils.escapeHtml(cat.id)}">
                                <div class="container">
                                    <div class="blog-section-header">
                                        <h2 class="blog-section-title" id="cat-heading-${Utils.escapeHtml(cat.id)}">${Utils.escapeHtml(cat.name)}</h2>
                                        <a href="${Shared.getCategoryHref(cat)}" class="blog-view-all">
                                            <span>Xem tất cả</span>
                                            <iconify-icon icon="ph:arrow-right-bold"></iconify-icon>
                                        </a>
                                    </div>
                                    <div class="blog-cards-grid-3">
                                        ${posts.map((p) => Shared.renderVerticalCard(p)).join('')}
                                    </div>
                                </div>
                            </section>
                        `;
                    }).join('');
                }
            }

            // 5. Dynamic stats labels from settings
            if (settings && settings.stats) {
                if (statPostsEl && settings.stats.postsLabel) statPostsEl.textContent = settings.stats.postsLabel;
                if (statReadersEl && settings.stats.readersLabel) statReadersEl.textContent = settings.stats.readersLabel;
            }
        } catch (err) {
            const target = newPostsContainer || categoryBlocksContainer;
            if (target) {
                UI.error(target, {
                    message: err.message || 'Không thể tải dữ liệu Blog.',
                    onRetry: loadHomeSections
                });
            }
            if (forYouContainer) forYouContainer.innerHTML = '';
            if (categoryBlocksContainer) categoryBlocksContainer.innerHTML = '';
        }
    }

    document.addEventListener('DOMContentLoaded', loadHomeSections);
})();
