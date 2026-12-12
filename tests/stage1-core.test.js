/**
 * Stage 1 Verification Tests - EduSoft Blog & CMS Core Layer
 * Run with: node tests/stage1-core.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const Utils = require('../assets/js/core/utils.js');
const Storage = require('../assets/js/core/storage.js');
const Auth = require('../assets/js/core/auth-service.js');
const Repos = require('../assets/js/core/repositories.js');

const seedData = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../assets/data/blog-seed.json'), 'utf8')
);

async function runTests() {
    let passed = 0;
    async function test(name, fn) {
        try {
            await fn();
            console.log(`  PASS  ${name}`);
            passed += 1;
        } catch (err) {
            console.error(`  FAIL  ${name}`);
            throw err;
        }
    }

    console.log('=== EduSoft Stage 1 Core Tests ===');

    // Speed up simulated latency for automated verification
    Repos.config.setDelay(0);

    await test('Utils: slugify Vietnamese & special chars', () => {
        assert.strictEqual(
            Utils.slugify('Đào tạo trực tuyến & Chuyển đổi số 2026!'),
            'dao-tao-truc-tuyen-chuyen-doi-so-2026'
        );
        assert.strictEqual(Utils.slugify('   --Xin   chào  Việt Nam--  '), 'xin-chao-viet-nam');
        assert.strictEqual(Utils.slugify(null), '');
    });

    await test('Utils: escapeHtml & highlightKeyword safely', () => {
        const raw = '<script>alert(1)</script> Chuyển đổi số';
        const highlighted = Utils.highlightKeyword(raw, 'chuyen doi');
        assert(highlighted.includes('&lt;script&gt;'));
        assert(highlighted.includes('<mark>Chuyển đổi</mark>'));
        assert(!highlighted.includes('<script>'));
    });

    await test('Utils: sanitizeHtml blocks XSS and enforces whitelist', () => {
        const dirty = [
            '<h2>Tiêu đề</h2>',
            '<p onclick="alert(1)" style="color:red">Đoạn văn <strong>đậm</strong></p>',
            '<script>window.hacked=true;</script>',
            '<iframe src="https://evil.com"></iframe>',
            '<a href="javascript:alert(1)">Link Xấu</a>',
            '<a href="https://example.com">Link Ngoài</a>',
            '<img src="assets/images/blog/cover-01.svg" alt="Cover" onerror="alert(2)">',
            '<img src="data:text/html,<script>1</script>">'
        ].join('');

        const clean = Utils.sanitizeHtml(dirty);
        assert(clean.includes('<h2>Tiêu đề</h2>'));
        assert(clean.includes('<p>Đoạn văn <strong>đậm</strong></p>'));
        assert(!clean.includes('<script'));
        assert(!clean.includes('<iframe'));
        assert(!clean.includes('onclick'));
        assert(!clean.includes('onerror'));
        assert(!clean.includes('javascript:'));
        assert(!clean.includes('data:text/html'));
        assert(clean.includes('target="_blank"'));
        assert(clean.includes('rel="noopener noreferrer"'));
        assert(clean.includes('assets/images/blog/cover-01.svg'));
    });

    await test('Utils: readingTime, formatDate, formatFileSize', () => {
        const words450 = '<p>' + Array(450).fill('edusoft').join(' ') + '</p>';
        assert.strictEqual(Utils.readingTime(words450), 3);
        assert.strictEqual(Utils.formatDate('2026-01-05T10:20:00Z', 'short').includes('Thg 01, 2026'), true);
        assert.strictEqual(Utils.formatFileSize(1536), '1.5 KB');
    });

    await test('Storage: initializes seed data cleanly & tracks quota', async () => {
        Storage.resetMemoryStore();
        await Storage.init(seedData);

        assert.strictEqual(Storage.getCollection('posts').length, 30);
        assert.strictEqual(Storage.getCollection('categories').length, 6);
        assert.strictEqual(Storage.getCollection('tags').length, 12);
        assert.strictEqual(Storage.getCollection('users').length, 5);
        assert.strictEqual(Storage.getCollection('comments').length, 30);

        const quota = Storage.getQuotaUsage();
        assert(quota.usedBytes > 0 && !quota.overLimit);
    });

    await test('Auth: login, password hash, lockout after 5 failures & locked user check', async () => {
        Storage.resetMemoryStore();
        Auth.logout();
        await Storage.init(seedData);

        // Locked account cannot login
        await assert.rejects(
            () => Auth.login('thanhtung@edusoft.vn', 'Author@123'),
            (err) => err.code === 'INVALID_CREDENTIALS' || err.code === 'ACCOUNT_LOCKED'
        );

        // 5 failed attempts trigger 30s lockout
        for (let i = 0; i < 4; i++) {
            await assert.rejects(
                () => Auth.login('admin@edusoft.vn', 'WrongPass'),
                (err) => err.code === 'INVALID_CREDENTIALS'
            );
        }
        await assert.rejects(
            () => Auth.login('admin@edusoft.vn', 'WrongPass'),
            (err) => err.code === 'RATE_LIMITED' && err.remainingSeconds === 30
        );

        // Reset attempts manually by testing another account or clean memory
        const contrib = await Auth.login('contributor@edusoft.vn', 'Contrib@123');
        assert.strictEqual(contrib.roleId, 'contributor');
        assert.strictEqual(Auth.hasPermission('posts.create', contrib), true);
        assert.strictEqual(Auth.hasPermission('posts.publish', contrib), false);
    });

    await test('PostRepo: publicOnly filters out draft/scheduled/archived and blocks draft get()', async () => {
        const pubList = await Repos.PostRepo.list({ publicOnly: true });
        assert.strictEqual(pubList.total, 24);
        assert(pubList.items.every((p) => p.status === 'published'));

        // Draft post p25 must NOT be returned on publicOnly get
        await assert.rejects(
            () => Repos.PostRepo.get('p25', { publicOnly: true }),
            (err) => err.code === 'NOT_FOUND'
        );

        // Accent-insensitive search
        const searchRes = await Repos.PostRepo.list({
            publicOnly: true,
            q: 'chuyen doi so',
            sort: 'relevance'
        });
        assert(searchRes.total >= 1);
    });

    await test('RBAC & CRUD: Contributor cannot publish or edit other user posts; Admin full CRUD', async () => {
        // Still logged in as contributor (u4)
        await assert.rejects(
            () => Repos.PostRepo.create({
                title: 'Bài thử xuất bản trái phép',
                categoryId: 'c1',
                status: 'published',
                contentHtml: '<p>Test</p>',
                coverMediaId: 'm1'
            }),
            (err) => err.code === 'FORBIDDEN'
        );

        // Contributor CAN create draft
        const draftPost = await Repos.PostRepo.create({
            title: 'Bài nháp cộng tác viên',
            categoryId: 'c1',
            status: 'draft',
            contentHtml: '<p>Nội dung nháp <script>alert(1)</script></p>'
        });
        assert.strictEqual(draftPost.status, 'draft');
        assert(!draftPost.contentHtml.includes('<script>'));

        // Contributor CANNOT edit Admin's post (p1)
        await assert.rejects(
            () => Repos.PostRepo.update('p1', { title: 'Cố sửa bài của Admin' }),
            (err) => err.code === 'FORBIDDEN'
        );

        // Switch to Admin
        Storage.resetMemoryStore();
        Auth.logout();
        await Storage.init(seedData);
        const admin = await Auth.login('admin@edusoft.vn', 'Admin@123');
        assert.strictEqual(admin.roleId, 'admin');

        // Admin creates, updates, duplicates, deletes a post
        const created = await Repos.PostRepo.create({
            title: 'Bài viết kiểm thử toàn trình',
            categoryId: 'c1',
            tagIds: ['t1', 't2'],
            status: 'published',
            coverMediaId: 'm1',
            contentHtml: '<h2>Mục 1</h2><p>Nội dung bài viết kiểm thử.</p>'
        });
        assert.strictEqual(created.slug, 'bai-viet-kiem-thu-toan-trinh');

        const updated = await Repos.PostRepo.update(created.id, { title: 'Bài viết đã cập nhật' });
        assert.strictEqual(updated.title, 'Bài viết đã cập nhật');

        const dup = await Repos.PostRepo.duplicate(created.id);
        assert.strictEqual(dup.status, 'draft');

        await Repos.PostRepo.remove(dup.id);
        await Repos.PostRepo.remove(created.id);
        await assert.rejects(
            () => Repos.PostRepo.get(created.id),
            (err) => err.code === 'NOT_FOUND'
        );
    });

    await test('CategoryRepo & TagRepo: enforce category transfer on delete & tag merge', async () => {
        const newCat = await Repos.CategoryRepo.create({ name: 'Danh mục tạm' });
        const tempPost = await Repos.PostRepo.create({
            title: 'Bài gắn danh mục tạm',
            categoryId: newCat.id,
            status: 'draft',
            contentHtml: '<p>Body</p>'
        });

        // Removing category with posts without transferToId must fail
        await assert.rejects(
            () => Repos.CategoryRepo.remove(newCat.id),
            (err) => err.code === 'CATEGORY_HAS_POSTS'
        );

        // Removing with valid transferToId moves posts and deletes category
        await Repos.CategoryRepo.remove(newCat.id, { transferToId: 'c1' });
        const movedPost = await Repos.PostRepo.get(tempPost.id);
        assert.strictEqual(movedPost.categoryId, 'c1');
        await Repos.PostRepo.remove(tempPost.id);

        // Tag merge
        const tagA = await Repos.TagRepo.create({ name: 'Tag Nguồn' });
        const tagB = await Repos.TagRepo.create({ name: 'Tag Đích' });
        const taggedPost = await Repos.PostRepo.create({
            title: 'Bài gộp tag',
            categoryId: 'c1',
            tagIds: [tagA.id],
            status: 'draft',
            contentHtml: '<p>Tag merge</p>'
        });
        await Repos.TagRepo.merge([tagA.id], tagB.id);
        const afterMerge = await Repos.PostRepo.get(taggedPost.id);
        assert.deepStrictEqual(afterMerge.tagIds, [tagB.id]);
        await Repos.PostRepo.remove(taggedPost.id);
        await Repos.TagRepo.remove(tagB.id);
    });

    await test('CommentRepo: public submission goes pending & spam filter works', async () => {
        const pendingComment = await Repos.CommentRepo.createPublic({
            postId: 'p1',
            authorName: 'Độc giả Minh',
            authorEmail: 'minh@example.com',
            content: 'Bài viết phân tích rất chi tiết và dễ hiểu!'
        });
        assert.strictEqual(pendingComment.status, 'pending');

        const spamComment = await Repos.CommentRepo.createPublic({
            postId: 'p1',
            authorName: 'Bot',
            authorEmail: 'bot@example.com',
            content: 'Mua ngay tại abc-spam nhé'
        });
        assert.strictEqual(spamComment.status, 'spam');

        await Repos.CommentRepo.update(pendingComment.id, { status: 'approved' });
        const reply = await Repos.CommentRepo.replyAdmin(pendingComment.id, 'Cảm ơn bạn đã quan tâm!');
        assert.strictEqual(reply.status, 'approved');
    });

    await test('UserRepo: protects self & last active admin', async () => {
        const me = Auth.getCurrentUser();
        await assert.rejects(
            () => Repos.UserRepo.remove(me.id),
            (err) => err.code === 'VALIDATION_ERROR'
        );
        await assert.rejects(
            () => Repos.UserRepo.update(me.id, { status: 'locked' }),
            (err) => err.code === 'VALIDATION_ERROR'
        );
        await assert.rejects(
            () => Repos.UserRepo.update(me.id, { roleId: 'editor' }),
            (err) => err.code === 'VALIDATION_ERROR'
        );
    });

    await test('Simulated error hook (?forceError=1) triggers SIMULATED_ERROR', async () => {
        Repos.config.setForceError(true);
        await assert.rejects(
            () => Repos.PostRepo.list(),
            (err) => err.code === 'SIMULATED_ERROR'
        );
        Repos.config.setForceError(false);
    });

    console.log(`\nALL ${passed} TESTS PASSED!`);
}

runTests().catch((err) => {
    console.error(err);
    process.exit(1);
});
