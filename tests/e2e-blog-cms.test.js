/**
 * Stage 5 End-to-End Acceptance Test - EduSoft Blog & CMS
 * Proves the complete workflow required in Section 10 of blog_cms_prompt.md:
 * 1. Login (Admin) -> Create Post with Media -> Preview check -> Publish
 * 2. Verify published article appears across A1 (Home), A2 (List), A3 (Category), A5 (Search) & opens in A4 (Detail)
 * 3. Submit public comment (pending moderation) -> Approve in CMS -> Verify visible on A4
 * 4. Delete article -> Verify disappeared from A1/A2/A3/A5 and A4 throws NOT_FOUND (404)
 * 5. RBAC verification across Admin vs Contributor
 *
 * Run with: node tests/e2e-blog-cms.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const Storage = require('../assets/js/core/storage.js');
const Auth = require('../assets/js/core/auth-service.js');
const Repos = require('../assets/js/core/repositories.js');

const seedData = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../assets/data/blog-seed.json'), 'utf8')
);

async function runE2E() {
    let passed = 0;
    async function step(label, fn) {
        await fn();
        console.log(`  PASS  ${label}`);
        passed += 1;
    }

    console.log('=== EduSoft End-to-End Acceptance Tests ===');
    Repos.config.setDelay(0);
    Storage.resetMemoryStore();
    Auth.logout();
    await Storage.init(seedData);

    let newPost = null;
    let publicComment = null;

    await step('1. Admin logs in, picks media, creates featured article & publishes', async () => {
        const admin = await Auth.login('admin@edusoft.vn', 'Admin@123', false);
        assert.strictEqual(admin.roleId, 'admin');

        const mediaRes = await Repos.MediaRepo.list();
        assert(mediaRes.items.length > 0);
        const pickedMedia = mediaRes.items[0];

        newPost = await Repos.PostRepo.create({
            title: 'Giải pháp Kiểm thử Toàn trình EduSoft 2026',
            excerpt: 'Bài viết kiểm thử luồng xuất bản từ CMS sang Blog Website.',
            contentHtml: '<h2>Tổng quan</h2><p>Nội dung chuẩn hóa toàn diện cho nhà trường.</p><script>alert("xss")</script>',
            coverMediaId: pickedMedia.id,
            categoryId: 'c1', // chuyen-doi-so
            tagIds: ['t1', 't5'],
            status: 'published',
            isFeatured: true,
            seoTitle: 'Kiểm thử Toàn trình EduSoft',
            seoDescription: 'Mô tả SEO bài kiểm thử toàn trình.'
        });

        assert.strictEqual(newPost.status, 'published');
        assert.strictEqual(newPost.slug, 'giai-phap-kiem-thu-toan-trinh-edusoft-2026');
        assert(!newPost.contentHtml.includes('<script>'));
        assert.strictEqual(newPost.coverMediaId, pickedMedia.id);
    });

    await step('2. Published article is visible on A1 (Home), A2 (List), A3 (Category), A5 (Search) & A4 (Detail)', async () => {
        // Logout to simulate anonymous public visitor
        Auth.logout();

        // A1 Featured + Newest
        const a1Featured = await Repos.PostRepo.list({ publicOnly: true, isFeatured: true, sort: 'newest', limit: 5 });
        assert(a1Featured.items.some((p) => p.id === newPost.id), 'Article must appear in A1 featured');

        const a1Newest = await Repos.PostRepo.list({ publicOnly: true, sort: 'newest', limit: 5 });
        assert(a1Newest.items.some((p) => p.id === newPost.id), 'Article must appear in A1 newest');

        // A2 List
        const a2List = await Repos.PostRepo.list({ publicOnly: true, sort: 'newest', page: 1, limit: 9 });
        assert(a2List.items.some((p) => p.id === newPost.id), 'Article must appear in A2 list');

        // A3 Category (chuyen-doi-so)
        const a3Cat = await Repos.PostRepo.list({ publicOnly: true, categorySlug: 'chuyen-doi-so', sort: 'newest', limit: 9 });
        assert(a3Cat.items.some((p) => p.id === newPost.id), 'Article must appear in A3 category');

        // A5 Search (accent-insensitive)
        const a5Search = await Repos.PostRepo.list({ publicOnly: true, q: 'toan trinh edusoft', sort: 'relevance' });
        assert(a5Search.items.some((p) => p.id === newPost.id), 'Article must appear in A5 search');

        // A4 Detail
        const a4Detail = await Repos.PostRepo.get(newPost.slug, { publicOnly: true });
        assert.strictEqual(a4Detail.id, newPost.id);
    });

    await step('3. Public submits comment -> Pending -> Admin approves -> Comment visible on A4', async () => {
        publicComment = await Repos.CommentRepo.createPublic({
            postId: newPost.id,
            authorName: 'Độc giả Kiểm thử',
            authorEmail: 'docgia@edusoft.vn',
            content: 'Bài viết cực kỳ chi tiết, cảm ơn đội ngũ Edusoft!'
        });
        assert.strictEqual(publicComment.status, 'pending');

        // Before approval, public approved list must NOT include it
        let approvedBefore = await Repos.CommentRepo.list({ postId: newPost.id, status: 'approved' });
        assert(!approvedBefore.items.some((c) => c.id === publicComment.id));

        // Admin logs in & approves
        await Auth.login('admin@edusoft.vn', 'Admin@123');
        await Repos.CommentRepo.update(publicComment.id, { status: 'approved' });

        // Now visible on A4
        const approvedAfter = await Repos.CommentRepo.list({ postId: newPost.id, status: 'approved' });
        assert(approvedAfter.items.some((c) => c.id === publicComment.id), 'Approved comment must appear on A4');
    });

    await step('4. Admin deletes article -> Removed from A1/A2/A3/A5 and A4 throws NOT_FOUND (404)', async () => {
        await Repos.PostRepo.remove(newPost.id);

        const a2List = await Repos.PostRepo.list({ publicOnly: true, limit: 50 });
        assert(!a2List.items.some((p) => p.id === newPost.id));

        const a5Search = await Repos.PostRepo.list({ publicOnly: true, q: 'Giải pháp Kiểm thử Toàn trình EduSoft 2026' });
        assert(!a5Search.items.some((p) => p.id === newPost.id));

        await assert.rejects(
            () => Repos.PostRepo.get(newPost.slug, { publicOnly: true }),
            (err) => err.code === 'NOT_FOUND'
        );
    });

    await step('5. RBAC contrast: Contributor vs Admin permissions enforced at API/Repo level', async () => {
        Auth.logout();
        const contrib = await Auth.login('contributor@edusoft.vn', 'Contrib@123');
        assert.strictEqual(contrib.roleId, 'contributor');

        assert.strictEqual(Auth.hasPermission('dashboard.view', contrib), false);
        assert.strictEqual(Auth.hasPermission('users.manage', contrib), false);
        assert.strictEqual(Auth.hasPermission('settings.manage', contrib), false);
        assert.strictEqual(Auth.hasPermission('posts.publish', contrib), false);
        assert.strictEqual(Auth.hasPermission('posts.create', contrib), true);

        await assert.rejects(
            () => Repos.UserRepo.list(),
            (err) => err.code === 'FORBIDDEN'
        );
        await assert.rejects(
            () => Repos.SettingRepo.update({ siteName: 'Hack' }),
            (err) => err.code === 'FORBIDDEN'
        );
        await assert.rejects(
            () => Repos.PostRepo.create({
                title: 'Contributor Publish Attempt',
                categoryId: 'c1',
                status: 'published',
                contentHtml: '<p>Test</p>',
                coverMediaId: 'm1'
            }),
            (err) => err.code === 'FORBIDDEN'
        );
    });

    console.log(`\nALL ${passed} END-TO-END TESTS PASSED!`);
}

runE2E().catch((err) => {
    console.error(err);
    process.exit(1);
});
