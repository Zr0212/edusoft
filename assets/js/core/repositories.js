/**
 * EduSoft Blog & CMS - Unified Repository Layer
 * Uses Cloud Firestore + Firebase Auth/Storage when Firebase SDK is active,
 * and falls back transparently to EduStorage (localStorage / memory) for Node.js tests.
 */
(function initEduRepos(globalScope) {
    'use strict';

    const Utils = (typeof module !== 'undefined' && module.exports)
        ? require('./utils.js')
        : globalScope.EduUtils;

    const Storage = (typeof module !== 'undefined' && module.exports)
        ? require('./storage.js')
        : globalScope.EduStorage;

    const Auth = (typeof module !== 'undefined' && module.exports)
        ? require('./auth-service.js')
        : globalScope.EduAuth;

    const Firebase = (typeof module !== 'undefined' && module.exports)
        ? require('./firebase-client.js')
        : globalScope.EduFirebase;

    const VIEWED_SESSION_KEY = 'edusoft.blog.viewedPosts';

    class AppError extends Error {
        constructor(code, message, details = null) {
            super(message);
            this.name = 'AppError';
            this.code = code || 'UNKNOWN_ERROR';
            this.details = details;
        }
    }

    const config = {
        minDelayMs: 120,
        maxDelayMs: 280,
        forceError: false,
        setDelay(minMs, maxMs = minMs) {
            this.minDelayMs = Math.max(0, Number(minMs) || 0);
            this.maxDelayMs = Math.max(this.minDelayMs, Number(maxMs) || 0);
        },
        setForceError(flag) {
            this.forceError = Boolean(flag);
        }
    };

    function useFirebase() {
        return Boolean(Firebase && Firebase.isAvailable());
    }

    function fbDb() {
        return Firebase.getDb();
    }

    function shouldSimulateError() {
        if (config.forceError) return true;
        if (typeof window !== 'undefined' && window.location && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            if (params.get('forceError') === '1') return true;
        }
        return false;
    }

    async function ensureReady() {
        if (shouldSimulateError()) {
            throw new AppError('SIMULATED_ERROR', 'Không thể tải hoặc lưu dữ liệu (lỗi mô phỏng ?forceError=1).');
        }
        if (useFirebase()) {
            return;
        }
        await Storage.init();
        const delay = config.maxDelayMs <= config.minDelayMs
            ? config.minDelayMs
            : Math.floor(config.minDelayMs + Math.random() * (config.maxDelayMs - config.minDelayMs));
        if (delay > 0) {
            await new Promise((resolve) => setTimeout(resolve, delay));
        }
        if (shouldSimulateError()) {
            throw new AppError('SIMULATED_ERROR', 'Không thể tải hoặc lưu dữ liệu (lỗi mô phỏng ?forceError=1).');
        }
    }

    function requireAuthenticatedUser() {
        const user = Auth.getCurrentUser();
        if (!user) {
            throw new AppError('UNAUTHORIZED', 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        }
        return user;
    }

    function requirePerm(permission) {
        const user = requireAuthenticatedUser();
        if (!Auth.hasPermission(permission, user)) {
            throw new AppError('FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này.');
        }
        return user;
    }

    function isPostPubliclyVisible(post, nowMs = Date.now()) {
        if (!post || post.status !== 'published') return false;
        if (!post.publishedAt) return false;
        const pubTime = new Date(post.publishedAt).getTime();
        return !Number.isNaN(pubTime) && pubTime <= nowMs;
    }

    function ensureUniqueSlug(items, baseSlug, excludeId = null) {
        const cleanBase = Utils.slugify(baseSlug) || `item-${Date.now()}`;
        let candidate = cleanBase;
        let counter = 2;
        const exists = (slug) => items.some((it) => it.slug === slug && it.id !== excludeId);
        while (exists(candidate)) {
            candidate = `${cleanBase}-${counter}`;
            counter += 1;
        }
        return candidate;
    }

    function mapSnap(snap) {
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    }

    function mapFirebaseError(err) {
        if (err instanceof AppError) return err;
        if (err && err.code === 'permission-denied') {
            return new AppError('FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này trên Firestore (permission-denied).');
        }
        if (err && (err.code === 'unavailable' || err.code === 'network-request-failed')) {
            return new AppError('NETWORK_ERROR', 'Mất kết nối tới máy chủ Firebase. Vui lòng thử lại.');
        }
        return new AppError(err && err.code ? err.code : 'UNKNOWN_ERROR', (err && err.message) || 'Đã xảy ra lỗi hệ thống.');
    }

    async function logActivityRemote({ type, message, actorId = null, entityType = null, entityId = null }) {
        if (!useFirebase()) {
            Storage.logActivity({ type, message, actorId, entityType, entityId });
            return;
        }
        try {
            await fbDb().collection('activities').add({
                type: type || 'system',
                message: String(message || ''),
                actorId,
                entityType,
                entityId,
                createdAt: new Date().toISOString()
            });
        } catch (_) { /* ignore non-critical audit log errors */ }
    }

    async function fetchRelationsMaps({ publicOnly = false } = {}) {
        if (!useFirebase()) {
            const categories = Storage.getCollection('categories');
            const tags = Storage.getCollection('tags');
            const media = Storage.getCollection('media');
            const users = Storage.getCollection('users');
            const comments = Storage.getCollection('comments');
            return buildMapsObject({ categories, tags, media, users, comments });
        }

        const db = fbDb();
        const [catSnap, tagSnap, mediaSnap, authorSnap, commentSnap] = await Promise.all([
            db.collection('categories').get(),
            db.collection('tags').get(),
            db.collection('media').get(),
            db.collection(publicOnly ? 'authorsPublic' : 'users').get().catch(() => db.collection('authorsPublic').get()),
            (publicOnly
                ? db.collection('comments').where('status', '==', 'approved').get()
                : db.collection('comments').get()
            ).catch(() => ({ docs: [] }))
        ]);

        return buildMapsObject({
            categories: mapSnap(catSnap),
            tags: mapSnap(tagSnap),
            media: mapSnap(mediaSnap),
            users: mapSnap(authorSnap),
            comments: mapSnap(commentSnap)
        });
    }

    function buildMapsObject({ categories, tags, media, users, comments }) {
        return {
            categoryMap: new Map(categories.map((c) => [c.id, c])),
            tagMap: new Map(tags.map((t) => [t.id, t])),
            mediaMap: new Map(media.map((m) => [m.id, m])),
            userMap: new Map(users.map((u) => [u.id, {
                id: u.id,
                name: u.name,
                email: u.email || '',
                roleId: u.roleId || '',
                avatar: u.avatar || 'assets/images/blog/avatar-default.svg',
                bio: u.bio || ''
            }])),
            commentCountMap: comments.reduce((acc, cm) => {
                if (cm.status === 'approved') acc.set(cm.postId, (acc.get(cm.postId) || 0) + 1);
                return acc;
            }, new Map())
        };
    }

    function enrichPost(post, maps) {
        if (!post) return null;
        const category = maps.categoryMap.get(post.categoryId) || null;
        const author = maps.userMap.get(post.authorId) || (post.authorName ? {
            id: post.authorId,
            name: post.authorName,
            avatar: post.authorAvatar || 'assets/images/blog/avatar-default.svg',
            bio: post.authorBio || ''
        } : null);
        const coverMedia = post.coverMediaId ? (maps.mediaMap.get(post.coverMediaId) || null) : null;
        const tags = (Array.isArray(post.tagIds) ? post.tagIds : [])
            .map((tid) => maps.tagMap.get(tid))
            .filter(Boolean);

        return {
            ...post,
            category,
            author,
            coverMedia,
            coverUrl: coverMedia ? coverMedia.url : (post.coverUrl || ''),
            coverAlt: coverMedia ? (coverMedia.alt || post.title) : post.title,
            tags,
            approvedCommentCount: maps.commentCountMap.get(post.id) || 0
        };
    }

    function computeSearchScore(post, enriched, normQuery) {
        if (!normQuery) return 0;
        const words = normQuery.split(/\s+/).filter(Boolean);
        const normTitle = Utils.stripAccents(post.title || '');
        const normCat = Utils.stripAccents(enriched.category ? enriched.category.name : '');
        const normTags = (enriched.tags || []).map((t) => Utils.stripAccents(t.name)).join(' ');
        const normExcerpt = Utils.stripAccents(post.excerpt || '');
        const normBody = Utils.stripAccents(String(post.contentHtml || '').replace(/<[^>]+>/g, ' '));

        let score = 0;
        if (normTitle.includes(normQuery)) score += 100;
        if (normTags.includes(normQuery)) score += 45;
        if (normCat.includes(normQuery)) score += 40;
        if (normExcerpt.includes(normQuery)) score += 25;

        let matchedAllWords = words.length > 0;
        words.forEach((w) => {
            let wordMatched = false;
            if (normTitle.includes(w)) { score += 30; wordMatched = true; }
            if (normTags.includes(w)) { score += 18; wordMatched = true; }
            if (normCat.includes(w)) { score += 15; wordMatched = true; }
            if (normExcerpt.includes(w)) { score += 10; wordMatched = true; }
            if (normBody.includes(w)) { score += 4; wordMatched = true; }
            if (!wordMatched) matchedAllWords = false;
        });

        if (matchedAllWords && words.length > 1) score += 20;
        return score;
    }

    async function fetchPostsRaw(publicOnly) {
        if (!useFirebase()) return Storage.getCollection('posts');
        const ref = fbDb().collection('posts');
        const snap = publicOnly
            ? await ref.where('status', '==', 'published').get()
            : await ref.get();
        return mapSnap(snap);
    }

    /* ==================== POST REPOSITORY ==================== */
    const PostRepo = {
        async list(query = {}) {
            try {
                await ensureReady();
                const {
                    publicOnly = false,
                    status = '',
                    categoryId = '',
                    categorySlug = '',
                    tagId = '',
                    tagSlug = '',
                    authorId = '',
                    isFeatured = null,
                    q = '',
                    sort = 'newest',
                    page = 1,
                    limit = 0,
                    includeRelations = true
                } = query;

                const [rawPosts, maps] = await Promise.all([
                    fetchPostsRaw(publicOnly),
                    fetchRelationsMaps({ publicOnly })
                ]);

                const nowMs = Date.now();
                let resolvedCatId = categoryId;
                if (!resolvedCatId && categorySlug) {
                    for (const c of maps.categoryMap.values()) {
                        if (c.slug === categorySlug) { resolvedCatId = c.id; break; }
                    }
                }
                let resolvedTagId = tagId;
                if (!resolvedTagId && tagSlug) {
                    for (const t of maps.tagMap.values()) {
                        if (t.slug === tagSlug) { resolvedTagId = t.id; break; }
                    }
                }

                const countsByStatus = { all: 0, published: 0, draft: 0, scheduled: 0, archived: 0 };
                rawPosts.forEach((p) => {
                    countsByStatus.all += 1;
                    if (countsByStatus[p.status] !== undefined) countsByStatus[p.status] += 1;
                });

                const normQuery = Utils.stripAccents(q || '');
                const filtered = [];

                rawPosts.forEach((p) => {
                    if (publicOnly && !isPostPubliclyVisible(p, nowMs)) return;
                    if (!publicOnly && status && status !== 'all' && p.status !== status) return;
                    if (resolvedCatId && p.categoryId !== resolvedCatId) return;
                    if (resolvedTagId && !(Array.isArray(p.tagIds) && p.tagIds.includes(resolvedTagId))) return;
                    if (authorId && p.authorId !== authorId) return;
                    if (isFeatured !== null && Boolean(p.isFeatured) !== Boolean(isFeatured)) return;

                    const enriched = includeRelations ? enrichPost(p, maps) : { ...p };
                    if (normQuery) {
                        const score = computeSearchScore(p, enriched, normQuery);
                        if (score <= 0) return;
                        enriched._score = score;
                    }
                    filtered.push(enriched);
                });

                filtered.sort((a, b) => {
                    if (sort === 'relevance' && normQuery && (b._score || 0) !== (a._score || 0)) {
                        return (b._score || 0) - (a._score || 0);
                    }
                    if (sort === 'views') return (b.views || 0) - (a.views || 0);
                    const dateA = new Date(a.publishedAt || a.updatedAt || a.createdAt || 0).getTime();
                    const dateB = new Date(b.publishedAt || b.updatedAt || b.createdAt || 0).getTime();
                    return sort === 'oldest' ? dateA - dateB : dateB - dateA;
                });

                const total = filtered.length;
                const cleanLimit = Number(limit) > 0 ? Number(limit) : total || 1;
                const totalPages = Math.max(1, Math.ceil(total / cleanLimit));
                const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
                const items = Number(limit) > 0
                    ? filtered.slice((safePage - 1) * cleanLimit, safePage * cleanLimit)
                    : filtered;

                return { items, total, page: safePage, limit: Number(limit) > 0 ? cleanLimit : total, totalPages, countsByStatus };
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async get(idOrSlug, { publicOnly = false } = {}) {
            try {
                await ensureReady();
                const [posts, maps] = await Promise.all([
                    fetchPostsRaw(publicOnly),
                    fetchRelationsMaps({ publicOnly })
                ]);
                const post = posts.find((p) => p.id === idOrSlug || p.slug === idOrSlug);
                if (!post || (publicOnly && !isPostPubliclyVisible(post))) {
                    throw new AppError('NOT_FOUND', 'Không tìm thấy bài viết.');
                }
                return enrichPost(post, maps);
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async getRelated(post, limit = 3) {
            try {
                await ensureReady();
                if (!post) return [];
                const [posts, maps] = await Promise.all([
                    fetchPostsRaw(true),
                    fetchRelationsMaps({ publicOnly: true })
                ]);
                const nowMs = Date.now();
                const tagSet = new Set(post.tagIds || []);
                return posts
                    .filter((p) => p.id !== post.id && isPostPubliclyVisible(p, nowMs))
                    .map((p) => {
                        let score = 0;
                        if (p.categoryId === post.categoryId) score += 10;
                        (p.tagIds || []).forEach((tid) => { if (tagSet.has(tid)) score += 4; });
                        return { post: enrichPost(p, maps), score };
                    })
                    .sort((a, b) => (b.score !== a.score ? b.score - a.score : new Date(b.post.publishedAt) - new Date(a.post.publishedAt)))
                    .slice(0, limit)
                    .map((s) => s.post);
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async create(data) {
            try {
                await ensureReady();
                const user = requirePerm('posts.create');

                const status = data.status || 'draft';
                const canPublish = Auth.hasPermission('posts.publish', user);
                if ((status === 'published' || status === 'scheduled') && !canPublish) {
                    throw new AppError('FORBIDDEN', 'Vai trò của bạn chỉ được phép lưu bài ở trạng thái Nháp.');
                }

                const title = String(data.title || '').trim();
                if (!title) throw new AppError('VALIDATION_ERROR', 'Tiêu đề bài viết không được để trống.');
                if (!data.categoryId) throw new AppError('VALIDATION_ERROR', 'Vui lòng chọn danh mục cho bài viết.');

                const cleanHtml = Utils.sanitizeHtml(data.contentHtml || '');
                if (status === 'published') {
                    if (!cleanHtml.replace(/<[^>]+>/g, '').trim()) {
                        throw new AppError('VALIDATION_ERROR', 'Nội dung bài viết không được để trống khi xuất bản.');
                    }
                    if (!data.coverMediaId) {
                        throw new AppError('VALIDATION_ERROR', 'Vui lòng chọn ảnh đại diện trước khi xuất bản.');
                    }
                }

                const posts = await fetchPostsRaw(false);
                const requestedSlug = Utils.slugify(data.slug || title);
                if (!requestedSlug) throw new AppError('VALIDATION_ERROR', 'Đường dẫn (slug) không hợp lệ.');
                if (data.slug && posts.some((p) => p.slug === requestedSlug)) {
                    throw new AppError('VALIDATION_ERROR', `Slug "${requestedSlug}" đã tồn tại. Vui lòng chọn slug khác.`);
                }
                const slug = data.slug ? requestedSlug : ensureUniqueSlug(posts, requestedSlug);

                const nowIso = new Date().toISOString();
                const id = Utils.generateId('p');
                const newPost = {
                    id,
                    slug,
                    title,
                    excerpt: String(data.excerpt || '').trim().slice(0, 200),
                    contentHtml: cleanHtml,
                    coverMediaId: data.coverMediaId || null,
                    categoryId: data.categoryId,
                    tagIds: Array.isArray(data.tagIds) ? Array.from(new Set(data.tagIds)) : [],
                    authorId: user.id,
                    status,
                    publishedAt: status === 'published'
                        ? (data.publishedAt || nowIso)
                        : (status === 'scheduled' ? (data.publishedAt || nowIso) : (data.publishedAt || null)),
                    createdAt: nowIso,
                    updatedAt: nowIso,
                    readingMinutes: Utils.readingTime(cleanHtml),
                    isFeatured: Boolean(data.isFeatured) && canPublish,
                    seoTitle: String(data.seoTitle || '').trim().slice(0, 60),
                    seoDescription: String(data.seoDescription || '').trim().slice(0, 160),
                    views: 0
                };

                if (useFirebase()) {
                    await fbDb().collection('posts').doc(id).set(newPost);
                } else {
                    posts.unshift(newPost);
                    Storage.setCollection('posts', posts);
                }

                await logActivityRemote({
                    type: status === 'published' ? 'post.publish' : 'post.create',
                    message: `${user.name} ${status === 'published' ? 'đã đăng bài' : 'đã tạo nháp'} "${newPost.title}"`,
                    actorId: user.id,
                    entityType: 'post',
                    entityId: id
                });

                const maps = await fetchRelationsMaps({ publicOnly: false });
                return enrichPost(newPost, maps);
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async update(id, patch) {
            try {
                await ensureReady();
                const user = requireAuthenticatedUser();
                const posts = await fetchPostsRaw(false);
                const index = posts.findIndex((p) => p.id === id);
                if (index === -1) throw new AppError('NOT_FOUND', 'Không tìm thấy bài viết cần cập nhật.');

                const existing = posts[index];
                if (!Auth.canEditPost(existing, user)) {
                    throw new AppError('FORBIDDEN', 'Bạn không có quyền chỉnh sửa bài viết này.');
                }

                const nextStatus = patch.status !== undefined ? patch.status : existing.status;
                const canPublish = Auth.hasPermission('posts.publish', user);
                if ((nextStatus === 'published' || nextStatus === 'scheduled') && !canPublish) {
                    throw new AppError('FORBIDDEN', 'Bạn không có quyền xuất bản hoặc đặt lịch bài viết.');
                }

                const title = patch.title !== undefined ? String(patch.title).trim() : existing.title;
                if (!title) throw new AppError('VALIDATION_ERROR', 'Tiêu đề bài viết không được để trống.');

                let slug = existing.slug;
                if (patch.slug !== undefined && patch.slug !== existing.slug) {
                    const candidate = Utils.slugify(patch.slug);
                    if (!candidate) throw new AppError('VALIDATION_ERROR', 'Đường dẫn (slug) không hợp lệ.');
                    if (posts.some((p) => p.slug === candidate && p.id !== id)) {
                        throw new AppError('VALIDATION_ERROR', `Slug "${candidate}" đã được sử dụng.`);
                    }
                    slug = candidate;
                }

                const cleanHtml = patch.contentHtml !== undefined ? Utils.sanitizeHtml(patch.contentHtml) : existing.contentHtml;
                const coverMediaId = patch.coverMediaId !== undefined ? patch.coverMediaId : existing.coverMediaId;
                const categoryId = patch.categoryId !== undefined ? patch.categoryId : existing.categoryId;

                if (nextStatus === 'published') {
                    if (!categoryId) throw new AppError('VALIDATION_ERROR', 'Vui lòng chọn danh mục.');
                    if (!cleanHtml.replace(/<[^>]+>/g, '').trim()) {
                        throw new AppError('VALIDATION_ERROR', 'Nội dung bài viết không được để trống khi xuất bản.');
                    }
                    if (!coverMediaId) throw new AppError('VALIDATION_ERROR', 'Vui lòng chọn ảnh đại diện khi xuất bản.');
                }

                const nowIso = new Date().toISOString();
                let publishedAt = patch.publishedAt !== undefined ? patch.publishedAt : existing.publishedAt;
                if (nextStatus === 'published' && !publishedAt) publishedAt = nowIso;

                const updated = {
                    ...existing,
                    ...patch,
                    id: existing.id,
                    authorId: existing.authorId,
                    title,
                    slug,
                    excerpt: patch.excerpt !== undefined ? String(patch.excerpt).trim().slice(0, 200) : existing.excerpt,
                    contentHtml: cleanHtml,
                    coverMediaId,
                    categoryId,
                    tagIds: patch.tagIds !== undefined ? Array.from(new Set(patch.tagIds)) : existing.tagIds,
                    status: nextStatus,
                    publishedAt,
                    updatedAt: nowIso,
                    readingMinutes: Utils.readingTime(cleanHtml),
                    isFeatured: patch.isFeatured !== undefined
                        ? (canPublish ? Boolean(patch.isFeatured) : existing.isFeatured)
                        : existing.isFeatured,
                    seoTitle: patch.seoTitle !== undefined ? String(patch.seoTitle).trim().slice(0, 60) : existing.seoTitle,
                    seoDescription: patch.seoDescription !== undefined ? String(patch.seoDescription).trim().slice(0, 160) : existing.seoDescription
                };

                if (useFirebase()) {
                    const { category, author, coverMedia, coverUrl, coverAlt, tags, approvedCommentCount, _score, ...cleanDoc } = updated;
                    await fbDb().collection('posts').doc(id).set(cleanDoc);
                } else {
                    posts[index] = updated;
                    Storage.setCollection('posts', posts);
                }

                await logActivityRemote({
                    type: nextStatus === 'published' && existing.status !== 'published' ? 'post.publish' : 'post.update',
                    message: `${user.name} đã cập nhật bài "${updated.title}"`,
                    actorId: user.id,
                    entityType: 'post',
                    entityId: id
                });

                const maps = await fetchRelationsMaps({ publicOnly: false });
                return enrichPost(updated, maps);
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async remove(id) {
            try {
                await ensureReady();
                const user = requireAuthenticatedUser();
                const posts = await fetchPostsRaw(false);
                const target = posts.find((p) => p.id === id);
                if (!target) throw new AppError('NOT_FOUND', 'Không tìm thấy bài viết.');
                if (!Auth.canDeletePost(target, user)) {
                    throw new AppError('FORBIDDEN', 'Bạn không có quyền xóa bài viết này.');
                }

                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    batch.delete(db.collection('posts').doc(id));
                    const cmSnap = await db.collection('comments').where('postId', '==', id).get();
                    cmSnap.docs.forEach((d) => batch.delete(d.ref));
                    await batch.commit();
                } else {
                    Storage.setCollection('posts', posts.filter((p) => p.id !== id));
                    Storage.setCollection('comments', Storage.getCollection('comments').filter((c) => c.postId !== id));
                }

                await logActivityRemote({
                    type: 'post.delete',
                    message: `${user.name} đã xóa bài "${target.title}"`,
                    actorId: user.id,
                    entityType: 'post',
                    entityId: id
                });
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async duplicate(id) {
            try {
                await ensureReady();
                const user = requirePerm('posts.create');
                const posts = await fetchPostsRaw(false);
                const source = posts.find((p) => p.id === id);
                if (!source) throw new AppError('NOT_FOUND', 'Không tìm thấy bài viết nguồn.');

                const nowIso = new Date().toISOString();
                const copyId = Utils.generateId('p');
                const copy = {
                    ...source,
                    id: copyId,
                    title: `${source.title} (Bản sao)`,
                    slug: ensureUniqueSlug(posts, `${source.slug}-ban-sao`),
                    authorId: user.id,
                    status: 'draft',
                    isFeatured: false,
                    publishedAt: null,
                    createdAt: nowIso,
                    updatedAt: nowIso,
                    views: 0
                };

                if (useFirebase()) {
                    await fbDb().collection('posts').doc(copyId).set(copy);
                } else {
                    posts.unshift(copy);
                    Storage.setCollection('posts', posts);
                }
                const maps = await fetchRelationsMaps({ publicOnly: false });
                return enrichPost(copy, maps);
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async bulkAction(ids, action) {
            try {
                await ensureReady();
                const user = requireAuthenticatedUser();
                if (!Array.isArray(ids) || !ids.length) return { affected: 0 };

                const posts = await fetchPostsRaw(false);
                const idSet = new Set(ids);
                let affected = 0;

                if (action === 'delete') {
                    const targets = posts.filter((p) => idSet.has(p.id));
                    targets.forEach((p) => {
                        if (!Auth.canDeletePost(p, user)) throw new AppError('FORBIDDEN', `Bạn không có quyền xóa bài "${p.title}".`);
                    });
                    affected = targets.length;

                    if (useFirebase()) {
                        const db = fbDb();
                        const batch = db.batch();
                        targets.forEach((p) => batch.delete(db.collection('posts').doc(p.id)));
                        await batch.commit();
                    } else {
                        Storage.setCollection('posts', posts.filter((p) => !idSet.has(p.id)));
                        Storage.setCollection('comments', Storage.getCollection('comments').filter((c) => !idSet.has(c.postId)));
                    }
                    return { affected };
                }

                if ((action === 'publish' || action === 'archive') && !Auth.hasPermission('posts.publish', user)) {
                    throw new AppError('FORBIDDEN', 'Bạn không có quyền thay đổi trạng thái xuất bản hàng loạt.');
                }

                const statusMap = { publish: 'published', archive: 'archived', draft: 'draft' };
                const targetStatus = statusMap[action];
                if (!targetStatus) throw new AppError('VALIDATION_ERROR', 'Hành động hàng loạt không hợp lệ.');

                const nowIso = new Date().toISOString();
                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    posts.forEach((p) => {
                        if (!idSet.has(p.id)) return;
                        if (!Auth.canEditPost(p, user)) throw new AppError('FORBIDDEN', `Bạn không có quyền sửa bài "${p.title}".`);
                        affected += 1;
                        batch.update(db.collection('posts').doc(p.id), {
                            status: targetStatus,
                            publishedAt: targetStatus === 'published' ? (p.publishedAt || nowIso) : p.publishedAt,
                            updatedAt: nowIso
                        });
                    });
                    await batch.commit();
                } else {
                    const updated = posts.map((p) => {
                        if (!idSet.has(p.id)) return p;
                        if (!Auth.canEditPost(p, user)) throw new AppError('FORBIDDEN', `Bạn không có quyền sửa bài "${p.title}".`);
                        affected += 1;
                        return { ...p, status: targetStatus, publishedAt: targetStatus === 'published' ? (p.publishedAt || nowIso) : p.publishedAt, updatedAt: nowIso };
                    });
                    Storage.setCollection('posts', updated);
                }
                return { affected };
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async incrementView(id) {
            try {
                if (!useFirebase()) await Storage.init();
                try {
                    if (typeof window !== 'undefined' && window.sessionStorage) {
                        const raw = window.sessionStorage.getItem(VIEWED_SESSION_KEY);
                        const viewed = raw ? JSON.parse(raw) : [];
                        if (viewed.includes(id)) return false;
                        viewed.push(id);
                        window.sessionStorage.setItem(VIEWED_SESSION_KEY, JSON.stringify(viewed));
                    }
                } catch (_) {}

                const todayStr = new Date().toISOString().slice(0, 10);
                if (useFirebase()) {
                    const db = fbDb();
                    await db.collection('posts').doc(id).update({ views: Firebase.increment(1) }).catch(() => {});
                    await db.collection('viewsDaily').doc(todayStr).set(
                        { date: todayStr, total: Firebase.increment(1) },
                        { merge: true }
                    ).catch(() => {});
                    return true;
                }

                const posts = Storage.getCollection('posts');
                const idx = posts.findIndex((p) => p.id === id);
                if (idx === -1) return false;
                posts[idx] = { ...posts[idx], views: (posts[idx].views || 0) + 1 };
                Storage.setCollection('posts', posts);

                const daily = Storage.getCollection('viewsDaily');
                const dIdx = daily.findIndex((d) => d.date === todayStr);
                if (dIdx >= 0) daily[dIdx] = { ...daily[dIdx], total: (daily[dIdx].total || 0) + 1 };
                else daily.push({ date: todayStr, total: 1 });
                Storage.setCollection('viewsDaily', daily.slice(-120));
                return true;
            } catch (_) {
                return false;
            }
        }
    };

    /* ==================== CATEGORY REPOSITORY ==================== */
    const CategoryRepo = {
        async list({ includeCounts = true, publicOnly = false } = {}) {
            try {
                await ensureReady();
                const categories = useFirebase()
                    ? mapSnap(await fbDb().collection('categories').get())
                    : Storage.getCollection('categories');
                const posts = includeCounts ? await fetchPostsRaw(publicOnly) : [];
                const nowMs = Date.now();

                const countMap = new Map();
                if (includeCounts) {
                    posts.forEach((p) => {
                        if (publicOnly && !isPostPubliclyVisible(p, nowMs)) return;
                        countMap.set(p.categoryId, (countMap.get(p.categoryId) || 0) + 1);
                    });
                }

                return categories
                    .map((c) => ({ ...c, postCount: countMap.get(c.id) || 0 }))
                    .sort((a, b) => (a.order || 0) - (b.order || 0));
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async get(idOrSlug) {
            const categories = await CategoryRepo.list({ includeCounts: true });
            const found = categories.find((c) => c.id === idOrSlug || c.slug === idOrSlug);
            if (!found) throw new AppError('NOT_FOUND', 'Không tìm thấy danh mục.');
            return found;
        },

        async create(data) {
            try {
                await ensureReady();
                const user = requirePerm('taxonomy.manage');
                const name = String(data.name || '').trim();
                if (!name) throw new AppError('VALIDATION_ERROR', 'Tên danh mục không được để trống.');

                const categories = useFirebase()
                    ? mapSnap(await fbDb().collection('categories').get())
                    : Storage.getCollection('categories');

                const slug = data.slug ? Utils.slugify(data.slug) : ensureUniqueSlug(categories, name);
                if (!slug) throw new AppError('VALIDATION_ERROR', 'Slug danh mục không hợp lệ.');
                if (categories.some((c) => c.slug === slug)) {
                    throw new AppError('VALIDATION_ERROR', `Slug danh mục "${slug}" đã tồn tại.`);
                }

                const maxOrder = categories.reduce((m, c) => Math.max(m, Number(c.order) || 0), 0);
                const id = Utils.generateId('c');
                const item = {
                    id,
                    slug,
                    name,
                    description: String(data.description || '').trim(),
                    color: data.color || '#0072FF',
                    order: data.order !== undefined ? Number(data.order) : maxOrder + 1
                };

                if (useFirebase()) {
                    await fbDb().collection('categories').doc(id).set(item);
                } else {
                    categories.push(item);
                    Storage.setCollection('categories', categories);
                }
                await logActivityRemote({
                    type: 'category.create',
                    message: `${user.name} đã thêm danh mục "${item.name}"`,
                    actorId: user.id,
                    entityType: 'category',
                    entityId: id
                });
                return { ...item, postCount: 0 };
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async update(id, patch) {
            try {
                await ensureReady();
                const user = requirePerm('taxonomy.manage');
                const categories = useFirebase()
                    ? mapSnap(await fbDb().collection('categories').get())
                    : Storage.getCollection('categories');
                const idx = categories.findIndex((c) => c.id === id);
                if (idx === -1) throw new AppError('NOT_FOUND', 'Không tìm thấy danh mục.');

                const existing = categories[idx];
                const name = patch.name !== undefined ? String(patch.name).trim() : existing.name;
                if (!name) throw new AppError('VALIDATION_ERROR', 'Tên danh mục không được để trống.');

                let slug = existing.slug;
                if (patch.slug !== undefined && patch.slug !== existing.slug) {
                    slug = Utils.slugify(patch.slug);
                    if (!slug) throw new AppError('VALIDATION_ERROR', 'Slug danh mục không hợp lệ.');
                    if (categories.some((c) => c.slug === slug && c.id !== id)) {
                        throw new AppError('VALIDATION_ERROR', `Slug "${slug}" đã tồn tại.`);
                    }
                }

                const updated = {
                    ...existing,
                    ...patch,
                    id,
                    name,
                    slug,
                    description: patch.description !== undefined ? String(patch.description).trim() : existing.description
                };

                if (useFirebase()) {
                    await fbDb().collection('categories').doc(id).set(updated);
                } else {
                    categories[idx] = updated;
                    Storage.setCollection('categories', categories);
                }
                await logActivityRemote({
                    type: 'category.update',
                    message: `${user.name} đã cập nhật danh mục "${updated.name}"`,
                    actorId: user.id,
                    entityType: 'category',
                    entityId: id
                });
                return updated;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async reorder(orderedIds) {
            try {
                await ensureReady();
                requirePerm('taxonomy.manage');
                const categories = useFirebase()
                    ? mapSnap(await fbDb().collection('categories').get())
                    : Storage.getCollection('categories');
                const orderMap = new Map(orderedIds.map((id, i) => [id, i + 1]));
                const updated = categories.map((c) => ({
                    ...c,
                    order: orderMap.has(c.id) ? orderMap.get(c.id) : c.order
                }));

                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    updated.forEach((c) => batch.update(db.collection('categories').doc(c.id), { order: c.order }));
                    await batch.commit();
                } else {
                    Storage.setCollection('categories', updated);
                }
                return updated.sort((a, b) => a.order - b.order);
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async remove(id, { transferToId = null } = {}) {
            try {
                await ensureReady();
                const user = requirePerm('taxonomy.manage');
                const categories = useFirebase()
                    ? mapSnap(await fbDb().collection('categories').get())
                    : Storage.getCollection('categories');
                const target = categories.find((c) => c.id === id);
                if (!target) throw new AppError('NOT_FOUND', 'Không tìm thấy danh mục.');

                const posts = await fetchPostsRaw(false);
                const affectedPosts = posts.filter((p) => p.categoryId === id);

                if (affectedPosts.length > 0) {
                    if (!transferToId || transferToId === id || !categories.some((c) => c.id === transferToId)) {
                        throw new AppError(
                            'CATEGORY_HAS_POSTS',
                            `Danh mục "${target.name}" đang có ${affectedPosts.length} bài viết. Vui lòng chọn danh mục khác để chuyển bài viết sang trước khi xóa.`,
                            { postCount: affectedPosts.length }
                        );
                    }
                }

                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    affectedPosts.forEach((p) => batch.update(db.collection('posts').doc(p.id), { categoryId: transferToId }));
                    batch.delete(db.collection('categories').doc(id));
                    await batch.commit();
                } else {
                    if (affectedPosts.length > 0) {
                        Storage.setCollection('posts', posts.map((p) => (p.categoryId === id ? { ...p, categoryId: transferToId } : p)));
                    }
                    Storage.setCollection('categories', categories.filter((c) => c.id !== id));
                }

                await logActivityRemote({
                    type: 'category.delete',
                    message: `${user.name} đã xóa danh mục "${target.name}"`,
                    actorId: user.id,
                    entityType: 'category',
                    entityId: id
                });
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        }
    };

    /* ==================== TAG REPOSITORY ==================== */
    const TagRepo = {
        async list({ q = '' } = {}) {
            try {
                await ensureReady();
                const tags = useFirebase() ? mapSnap(await fbDb().collection('tags').get()) : Storage.getCollection('tags');
                const posts = await fetchPostsRaw(false);
                const counts = new Map();
                posts.forEach((p) => (p.tagIds || []).forEach((tid) => counts.set(tid, (counts.get(tid) || 0) + 1)));
                const normQ = Utils.stripAccents(q);
                return tags
                    .map((t) => ({ ...t, postCount: counts.get(t.id) || 0 }))
                    .filter((t) => !normQ || Utils.stripAccents(t.name).includes(normQ) || t.slug.includes(normQ));
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async get(idOrSlug) {
            const tags = await TagRepo.list();
            const found = tags.find((t) => t.id === idOrSlug || t.slug === idOrSlug);
            if (!found) throw new AppError('NOT_FOUND', 'Không tìm thấy thẻ (tag).');
            return found;
        },

        async create(data) {
            try {
                await ensureReady();
                requirePerm('taxonomy.manage');
                const name = String(data.name || '').trim();
                if (!name) throw new AppError('VALIDATION_ERROR', 'Tên tag không được để trống.');

                const tags = useFirebase() ? mapSnap(await fbDb().collection('tags').get()) : Storage.getCollection('tags');
                const slug = data.slug ? Utils.slugify(data.slug) : ensureUniqueSlug(tags, name);
                if (tags.some((t) => t.slug === slug)) {
                    throw new AppError('VALIDATION_ERROR', `Tag "${name}" đã tồn tại.`);
                }

                const id = Utils.generateId('t');
                const item = { id, name, slug };
                if (useFirebase()) await fbDb().collection('tags').doc(id).set(item);
                else { tags.push(item); Storage.setCollection('tags', tags); }
                return { ...item, postCount: 0 };
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async update(id, patch) {
            try {
                await ensureReady();
                requirePerm('taxonomy.manage');
                const tags = useFirebase() ? mapSnap(await fbDb().collection('tags').get()) : Storage.getCollection('tags');
                const idx = tags.findIndex((t) => t.id === id);
                if (idx === -1) throw new AppError('NOT_FOUND', 'Không tìm thấy tag.');

                const name = patch.name !== undefined ? String(patch.name).trim() : tags[idx].name;
                if (!name) throw new AppError('VALIDATION_ERROR', 'Tên tag không được để trống.');
                const slug = patch.slug !== undefined ? Utils.slugify(patch.slug) : Utils.slugify(name);
                if (!slug) throw new AppError('VALIDATION_ERROR', 'Slug tag không hợp lệ.');
                if (tags.some((t) => t.slug === slug && t.id !== id)) {
                    throw new AppError('VALIDATION_ERROR', `Tag với slug "${slug}" đã tồn tại.`);
                }

                const updated = { ...tags[idx], name, slug };
                if (useFirebase()) await fbDb().collection('tags').doc(id).set(updated);
                else { tags[idx] = updated; Storage.setCollection('tags', tags); }
                return updated;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async remove(id) {
            return TagRepo.bulkRemove([id]);
        },

        async bulkRemove(ids) {
            try {
                await ensureReady();
                requirePerm('taxonomy.manage');
                const idSet = new Set(ids || []);
                const posts = await fetchPostsRaw(false);
                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    idSet.forEach((id) => batch.delete(db.collection('tags').doc(id)));
                    posts.forEach((p) => {
                        if ((p.tagIds || []).some((tid) => idSet.has(tid))) {
                            batch.update(db.collection('posts').doc(p.id), { tagIds: p.tagIds.filter((tid) => !idSet.has(tid)) });
                        }
                    });
                    await batch.commit();
                } else {
                    Storage.setCollection('tags', Storage.getCollection('tags').filter((t) => !idSet.has(t.id)));
                    Storage.setCollection('posts', posts.map((p) => ({
                        ...p,
                        tagIds: (p.tagIds || []).filter((tid) => !idSet.has(tid))
                    })));
                }
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async merge(sourceIds, targetId) {
            try {
                await ensureReady();
                requirePerm('taxonomy.manage');
                const tags = useFirebase() ? mapSnap(await fbDb().collection('tags').get()) : Storage.getCollection('tags');
                if (!tags.some((t) => t.id === targetId)) throw new AppError('NOT_FOUND', 'Tag đích không tồn tại.');
                const sourceSet = new Set((sourceIds || []).filter((sid) => sid !== targetId));
                if (!sourceSet.size) throw new AppError('VALIDATION_ERROR', 'Vui lòng chọn ít nhất 1 tag nguồn để gộp.');

                const posts = await fetchPostsRaw(false);
                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    posts.forEach((p) => {
                        const current = p.tagIds || [];
                        if (!current.some((tid) => sourceSet.has(tid))) return;
                        const next = [];
                        current.forEach((tid) => {
                            const mapped = sourceSet.has(tid) ? targetId : tid;
                            if (!next.includes(mapped)) next.push(mapped);
                        });
                        batch.update(db.collection('posts').doc(p.id), { tagIds: next });
                    });
                    sourceSet.forEach((sid) => batch.delete(db.collection('tags').doc(sid)));
                    await batch.commit();
                } else {
                    const nextPosts = posts.map((p) => {
                        const current = p.tagIds || [];
                        if (!current.some((tid) => sourceSet.has(tid))) return p;
                        const next = [];
                        current.forEach((tid) => {
                            const mapped = sourceSet.has(tid) ? targetId : tid;
                            if (!next.includes(mapped)) next.push(mapped);
                        });
                        return { ...p, tagIds: next };
                    });
                    Storage.setCollection('posts', nextPosts);
                    Storage.setCollection('tags', tags.filter((t) => !sourceSet.has(t.id)));
                }
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        }
    };

    /* ==================== MEDIA REPOSITORY ==================== */
    function readAndCompressImage(file, { maxDim = 1600, quality = 0.85 } = {}) {
        return new Promise((resolve, reject) => {
            if (!file || !file.type || !file.type.startsWith('image/')) {
                reject(new AppError('VALIDATION_ERROR', 'Chỉ hỗ trợ tải lên tệp hình ảnh (PNG, JPG, WebP, GIF, SVG).'));
                return;
            }
            const reader = new FileReader();
            reader.onerror = () => reject(new AppError('NETWORK_ERROR', 'Không thể đọc tệp từ máy tính.'));
            reader.onload = () => {
                const rawUrl = reader.result;
                if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
                    resolve({ url: rawUrl, type: file.type, size: file.size, width: 800, height: 600 });
                    return;
                }
                const img = new Image();
                img.onerror = () => reject(new AppError('VALIDATION_ERROR', 'Tệp ảnh bị lỗi hoặc không hợp lệ.'));
                img.onload = () => {
                    let { width, height } = img;
                    if (width > maxDim || height > maxDim) {
                        if (width >= height) {
                            height = Math.round((height * maxDim) / width);
                            width = maxDim;
                        } else {
                            width = Math.round((width * maxDim) / height);
                            height = maxDim;
                        }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                    const compressedUrl = canvas.toDataURL('image/jpeg', quality);
                    const approxBytes = Math.round((compressedUrl.length * 3) / 4);
                    resolve({ url: compressedUrl, type: 'image/jpeg', size: approxBytes, width, height, canvas });
                };
                img.src = rawUrl;
            };
            reader.readAsDataURL(file);
        });
    }

    const MediaRepo = {
        async list({ type = '', q = '', sort = 'newest' } = {}) {
            try {
                await ensureReady();
                const media = useFirebase() ? mapSnap(await fbDb().collection('media').get()) : Storage.getCollection('media');
                const posts = await fetchPostsRaw(false);
                const normQ = Utils.stripAccents(q);

                const filtered = media
                    .map((m) => {
                        const usedIn = posts.filter(
                            (p) => p.coverMediaId === m.id || (p.contentHtml && p.contentHtml.includes(m.url))
                        );
                        return { ...m, usageCount: usedIn.length, usedInPosts: usedIn.map((p) => ({ id: p.id, title: p.title })) };
                    })
                    .filter((m) => {
                        if (type && !String(m.type || '').includes(type)) return false;
                        if (normQ) {
                            const hitName = Utils.stripAccents(m.name || '').includes(normQ);
                            const hitAlt = Utils.stripAccents(m.alt || '').includes(normQ);
                            if (!hitName && !hitAlt) return false;
                        }
                        return true;
                    })
                    .sort((a, b) => {
                        const ta = new Date(a.createdAt || 0).getTime();
                        const tb = new Date(b.createdAt || 0).getTime();
                        return sort === 'oldest' ? ta - tb : tb - ta;
                    });

                const usedBytes = useFirebase()
                    ? media.reduce((s, m) => s + (m.url ? m.url.length : 0), 0)
                    : Storage.getQuotaUsage().usedBytes;

                return {
                    items: filtered,
                    quota: useFirebase()
                        ? { usedBytes, limitBytes: 100 * 1024 * 1024, percent: Math.min(100, Math.round((usedBytes / (100 * 1024 * 1024)) * 100)), nearLimit: false, overLimit: false }
                        : Storage.getQuotaUsage()
                };
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async get(id) {
            const res = await MediaRepo.list();
            const item = res.items.find((m) => m.id === id);
            if (!item) throw new AppError('NOT_FOUND', 'Không tìm thấy tệp media.');
            return item;
        },

        async uploadFile(file, alt = '') {
            try {
                await ensureReady();
                const user = requirePerm('media.upload');
                const id = Utils.generateId('m');
                const storageInstance = useFirebase() ? Firebase.getStorage() : null;

                // Keep <= 1000px & 0.75 quality on Firestore-inline mode so dataURL stays well below 1MB Firestore doc limit
                const compressOpts = (useFirebase() && !storageInstance)
                    ? { maxDim: 1000, quality: 0.75 }
                    : { maxDim: 1600, quality: 0.85 };
                const compressed = await readAndCompressImage(file, compressOpts);
                let finalUrl = compressed.url;

                if (useFirebase()) {
                    if (storageInstance) {
                        const safeName = (file.name || 'image.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
                        const ref = storageInstance.ref(`blog/${id}_${safeName}`);
                        await ref.putString(compressed.url, 'data_url');
                        finalUrl = await ref.getDownloadURL();
                    } else if (finalUrl.length > 750000) {
                        throw new AppError('STORAGE_QUOTA_EXCEEDED', 'Ảnh quá lớn so với giới hạn 1 MB/document của Firestore (chế độ miễn phí không dùng Storage). Hãy chọn ảnh nhẹ hơn hoặc bật Firebase Storage.');
                    }

                    const item = {
                        id,
                        name: file.name || 'image.jpg',
                        url: finalUrl,
                        type: compressed.type,
                        size: compressed.size,
                        width: compressed.width,
                        height: compressed.height,
                        alt: String(alt || file.name.replace(/\.[^.]+$/, '')).trim(),
                        uploadedBy: user.id,
                        createdAt: new Date().toISOString()
                    };
                    await fbDb().collection('media').doc(id).set(item);
                    await logActivityRemote({ type: 'media.upload', message: `${user.name} đã tải lên ảnh "${item.name}"`, actorId: user.id, entityType: 'media', entityId: id });
                    return { ...item, usageCount: 0, usedInPosts: [] };
                }

                const quota = Storage.getQuotaUsage();
                if (quota.usedBytes + finalUrl.length * 2 > Storage.QUOTA_LIMIT_BYTES) {
                    throw new AppError('STORAGE_QUOTA_EXCEEDED', 'Dung lượng lưu trữ demo (~4 MB) sắp đầy. Vui lòng xóa bớt ảnh cũ hoặc chọn ảnh nhẹ hơn.');
                }

                const item = {
                    id,
                    name: file.name || 'image.jpg',
                    url: finalUrl,
                    type: compressed.type,
                    size: compressed.size,
                    width: compressed.width,
                    height: compressed.height,
                    alt: String(alt || file.name.replace(/\.[^.]+$/, '')).trim(),
                    uploadedBy: user.id,
                    createdAt: new Date().toISOString()
                };
                const media = Storage.getCollection('media');
                media.unshift(item);
                Storage.setCollection('media', media);
                Storage.logActivity({ type: 'media.upload', message: `${user.name} đã tải lên ảnh "${item.name}"`, actorId: user.id, entityType: 'media', entityId: id });
                return { ...item, usageCount: 0, usedInPosts: [] };
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async create(data) {
            try {
                await ensureReady();
                const user = requirePerm('media.upload');
                if (!data || !data.url) throw new AppError('VALIDATION_ERROR', 'Đường dẫn ảnh không được để trống.');
                const id = Utils.generateId('m');
                const item = {
                    id,
                    name: String(data.name || 'image').trim(),
                    url: String(data.url).trim(),
                    type: data.type || 'image/jpeg',
                    size: Number(data.size) || 0,
                    width: Number(data.width) || 1200,
                    height: Number(data.height) || 675,
                    alt: String(data.alt || '').trim(),
                    uploadedBy: user.id,
                    createdAt: new Date().toISOString()
                };
                if (useFirebase()) await fbDb().collection('media').doc(id).set(item);
                else {
                    const media = Storage.getCollection('media');
                    media.unshift(item);
                    Storage.setCollection('media', media);
                }
                return item;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async update(id, patch) {
            try {
                await ensureReady();
                requirePerm('media.upload');
                const media = useFirebase() ? mapSnap(await fbDb().collection('media').get()) : Storage.getCollection('media');
                const idx = media.findIndex((m) => m.id === id);
                if (idx === -1) throw new AppError('NOT_FOUND', 'Không tìm thấy tệp media.');
                const updated = {
                    ...media[idx],
                    name: patch.name !== undefined ? String(patch.name).trim() : media[idx].name,
                    alt: patch.alt !== undefined ? String(patch.alt).trim() : media[idx].alt
                };
                if (useFirebase()) await fbDb().collection('media').doc(id).update({ name: updated.name, alt: updated.alt });
                else { media[idx] = updated; Storage.setCollection('media', media); }
                return updated;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async remove(id) {
            try {
                await ensureReady();
                const user = requirePerm('media.delete');
                const media = useFirebase() ? mapSnap(await fbDb().collection('media').get()) : Storage.getCollection('media');
                const target = media.find((m) => m.id === id);
                if (!target) throw new AppError('NOT_FOUND', 'Không tìm thấy tệp media.');

                const posts = await fetchPostsRaw(false);
                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    batch.delete(db.collection('media').doc(id));
                    posts.forEach((p) => { if (p.coverMediaId === id) batch.update(db.collection('posts').doc(p.id), { coverMediaId: null }); });
                    await batch.commit();
                } else {
                    Storage.setCollection('media', media.filter((m) => m.id !== id));
                    Storage.setCollection('posts', posts.map((p) => (p.coverMediaId === id ? { ...p, coverMediaId: null } : p)));
                }
                await logActivityRemote({ type: 'media.delete', message: `${user.name} đã xóa ảnh "${target.name}"`, actorId: user.id, entityType: 'media', entityId: id });
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        }
    };

    /* ==================== COMMENT REPOSITORY ==================== */
    const CommentRepo = {
        async list({ status = '', postId = '', q = '', page = 1, limit = 0 } = {}) {
            try {
                await ensureReady();
                let comments = [];
                let posts = [];
                if (useFirebase()) {
                    const db = fbDb();
                    const isPublicCall = status === 'approved' && !Auth.getCurrentUser();
                    const [cSnap, pList] = await Promise.all([
                        isPublicCall
                            ? db.collection('comments').where('status', '==', 'approved').get()
                            : db.collection('comments').get(),
                        isPublicCall ? fetchPostsRaw(true) : fetchPostsRaw(false)
                    ]);
                    comments = mapSnap(cSnap);
                    posts = pList;
                } else {
                    comments = Storage.getCollection('comments');
                    posts = Storage.getCollection('posts');
                }

                const postMap = new Map(posts.map((p) => [p.id, { id: p.id, title: p.title, slug: p.slug }]));
                const countsByStatus = { all: 0, pending: 0, approved: 0, spam: 0, trash: 0 };
                comments.forEach((c) => {
                    countsByStatus.all += 1;
                    if (countsByStatus[c.status] !== undefined) countsByStatus[c.status] += 1;
                });

                const normQ = Utils.stripAccents(q);
                const filtered = comments
                    .filter((c) => {
                        if (status && status !== 'all' && c.status !== status) return false;
                        if (postId && c.postId !== postId) return false;
                        if (normQ) {
                            const hitAuthor = Utils.stripAccents(c.authorName || '').includes(normQ);
                            const hitContent = Utils.stripAccents(c.content || '').includes(normQ);
                            if (!hitAuthor && !hitContent) return false;
                        }
                        return true;
                    })
                    .map((c) => ({ ...c, post: postMap.get(c.postId) || null }))
                    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

                const total = filtered.length;
                const cleanLimit = Number(limit) > 0 ? Number(limit) : total || 1;
                const totalPages = Math.max(1, Math.ceil(total / cleanLimit));
                const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
                const items = Number(limit) > 0 ? filtered.slice((safePage - 1) * cleanLimit, safePage * cleanLimit) : filtered;

                return { items, total, page: safePage, totalPages, countsByStatus };
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async get(id) {
            const res = await CommentRepo.list();
            const found = res.items.find((c) => c.id === id);
            if (!found) throw new AppError('NOT_FOUND', 'Không tìm thấy bình luận.');
            return found;
        },

        async createPublic({ postId, authorName, authorEmail, content, parentId = null }) {
            try {
                await ensureReady();
                const settings = await SettingRepo.get();
                if (settings.allowComments === false) {
                    throw new AppError('FORBIDDEN', 'Tính năng bình luận hiện đang tạm đóng.');
                }

                const posts = await fetchPostsRaw(true);
                const post = posts.find((p) => p.id === postId && isPostPubliclyVisible(p));
                if (!post) throw new AppError('NOT_FOUND', 'Không tìm thấy bài viết.');

                const name = String(authorName || '').trim();
                const email = String(authorEmail || '').trim();
                const text = String(content || '').trim();

                if (!name || name.length < 2) throw new AppError('VALIDATION_ERROR', 'Vui lòng nhập họ tên (ít nhất 2 ký tự).');
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError('VALIDATION_ERROR', 'Địa chỉ email không hợp lệ.');
                if (!text || text.length < 4) throw new AppError('VALIDATION_ERROR', 'Nội dung bình luận quá ngắn (ít nhất 4 ký tự).');

                const blockedWords = Array.isArray(settings.commentBlockedWords) ? settings.commentBlockedWords : [];
                const normText = Utils.stripAccents(text);
                const isSpam = blockedWords.some((w) => w && normText.includes(Utils.stripAccents(w)));
                const commentStatus = isSpam ? 'spam' : (settings.moderateComments !== false ? 'pending' : 'approved');

                const id = Utils.generateId('cm');
                const item = {
                    id,
                    postId,
                    parentId: parentId || null,
                    authorName: name,
                    authorEmail: email,
                    content: text,
                    status: commentStatus,
                    createdAt: new Date().toISOString()
                };

                if (useFirebase()) {
                    await fbDb().collection('comments').doc(id).set(item);
                } else {
                    const comments = Storage.getCollection('comments');
                    comments.unshift(item);
                    Storage.setCollection('comments', comments);
                }

                await logActivityRemote({
                    type: 'comment.create',
                    message: `${name} đã gửi bình luận trên "${post.title}"`,
                    actorId: null,
                    entityType: 'comment',
                    entityId: id
                });
                return item;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async create(data) {
            return CommentRepo.createPublic(data);
        },

        async replyAdmin(parentId, content) {
            try {
                await ensureReady();
                const user = requirePerm('comments.moderate');
                const parent = await CommentRepo.get(parentId);
                const text = String(content || '').trim();
                if (!text) throw new AppError('VALIDATION_ERROR', 'Vui lòng nhập nội dung phản hồi.');

                const id = Utils.generateId('cm');
                const reply = {
                    id,
                    postId: parent.postId,
                    parentId: parent.id,
                    authorName: `${user.name} (Edusoft)`,
                    authorEmail: user.email,
                    content: text,
                    status: 'approved',
                    createdAt: new Date().toISOString()
                };

                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    batch.set(db.collection('comments').doc(id), reply);
                    if (parent.status === 'pending') batch.update(db.collection('comments').doc(parent.id), { status: 'approved' });
                    await batch.commit();
                } else {
                    const comments = Storage.getCollection('comments');
                    comments.unshift(reply);
                    Storage.setCollection('comments', comments.map((c) => (c.id === parent.id && c.status === 'pending' ? { ...c, status: 'approved' } : c)));
                }

                await logActivityRemote({
                    type: 'comment.reply',
                    message: `${user.name} đã trả lời bình luận của ${parent.authorName}`,
                    actorId: user.id,
                    entityType: 'comment',
                    entityId: id
                });
                return reply;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async update(id, patch) {
            try {
                await ensureReady();
                requirePerm('comments.moderate');
                const validStatuses = ['pending', 'approved', 'spam', 'trash'];
                if (patch.status && !validStatuses.includes(patch.status)) {
                    throw new AppError('VALIDATION_ERROR', 'Trạng thái bình luận không hợp lệ.');
                }

                if (useFirebase()) {
                    await fbDb().collection('comments').doc(id).update(patch);
                    return CommentRepo.get(id);
                }

                const comments = Storage.getCollection('comments');
                const idx = comments.findIndex((c) => c.id === id);
                if (idx === -1) throw new AppError('NOT_FOUND', 'Không tìm thấy bình luận.');
                comments[idx] = { ...comments[idx], ...patch, id };
                Storage.setCollection('comments', comments);
                return comments[idx];
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async bulkUpdateStatus(ids, status) {
            try {
                await ensureReady();
                requirePerm('comments.moderate');
                const idSet = new Set(ids || []);
                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    idSet.forEach((id) => batch.update(db.collection('comments').doc(id), { status }));
                    await batch.commit();
                } else {
                    Storage.setCollection('comments', Storage.getCollection('comments').map((c) => (idSet.has(c.id) ? { ...c, status } : c)));
                }
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async remove(id) {
            try {
                await ensureReady();
                requirePerm('comments.moderate');
                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    batch.delete(db.collection('comments').doc(id));
                    const children = await db.collection('comments').where('parentId', '==', id).get();
                    children.docs.forEach((d) => batch.delete(d.ref));
                    await batch.commit();
                } else {
                    const comments = Storage.getCollection('comments');
                    if (!comments.some((c) => c.id === id)) throw new AppError('NOT_FOUND', 'Không tìm thấy bình luận.');
                    Storage.setCollection('comments', comments.filter((c) => c.id !== id && c.parentId !== id));
                }
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async bulkRemove(ids) {
            try {
                await ensureReady();
                requirePerm('comments.moderate');
                const idSet = new Set(ids || []);
                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    idSet.forEach((id) => batch.delete(db.collection('comments').doc(id)));
                    await batch.commit();
                } else {
                    Storage.setCollection('comments', Storage.getCollection('comments').filter((c) => !idSet.has(c.id)));
                }
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        }
    };

    /* ==================== USER REPOSITORY ==================== */
    const UserRepo = {
        async listAuthors() {
            try {
                await ensureReady();
                if (useFirebase()) {
                    return mapSnap(await fbDb().collection('authorsPublic').get());
                }
                return Storage.getCollection('users').map((u) => ({ id: u.id, name: u.name, avatar: u.avatar }));
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async list({ roleId = '', status = '', q = '' } = {}) {
            try {
                await ensureReady();
                requirePerm('users.manage');
                const users = useFirebase() ? mapSnap(await fbDb().collection('users').get()) : Storage.getCollection('users');
                const roles = useFirebase() ? mapSnap(await fbDb().collection('roles').get()) : Storage.getCollection('roles');
                const posts = await fetchPostsRaw(false);

                const roleMap = new Map(roles.map((r) => [r.id, r]));
                const postCountMap = new Map();
                posts.forEach((p) => postCountMap.set(p.authorId, (postCountMap.get(p.authorId) || 0) + 1));

                const normQ = Utils.stripAccents(q);
                return users
                    .map((u) => {
                        const { passwordHash, ...safe } = u;
                        return { ...safe, roleName: roleMap.get(u.roleId)?.name || u.roleId, postCount: postCountMap.get(u.id) || 0 };
                    })
                    .filter((u) => {
                        if (roleId && u.roleId !== roleId) return false;
                        if (status && u.status !== status) return false;
                        if (normQ) {
                            const hitName = Utils.stripAccents(u.name).includes(normQ);
                            const hitEmail = Utils.stripAccents(u.email).includes(normQ);
                            if (!hitName && !hitEmail) return false;
                        }
                        return true;
                    });
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async get(id) {
            try {
                await ensureReady();
                const current = requireAuthenticatedUser();
                if (current.id !== id && !Auth.hasPermission('users.manage', current)) {
                    throw new AppError('FORBIDDEN', 'Bạn không có quyền xem thông tin người dùng này.');
                }
                if (useFirebase()) {
                    const snap = await fbDb().collection('users').doc(id).get();
                    if (!snap.exists) throw new AppError('NOT_FOUND', 'Không tìm thấy người dùng.');
                    return { id: snap.id, ...snap.data() };
                }
                const user = Storage.getCollection('users').find((u) => u.id === id);
                if (!user) throw new AppError('NOT_FOUND', 'Không tìm thấy người dùng.');
                const { passwordHash, ...safe } = user;
                return safe;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async create(data) {
            try {
                await ensureReady();
                const actor = requirePerm('users.manage');
                const name = String(data.name || '').trim();
                const email = String(data.email || '').trim().toLowerCase();
                const password = String(data.password || '');

                if (!name) throw new AppError('VALIDATION_ERROR', 'Họ tên không được để trống.');
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError('VALIDATION_ERROR', 'Địa chỉ email không hợp lệ.');
                if (password.length < 6) throw new AppError('VALIDATION_ERROR', 'Mật khẩu phải có ít nhất 6 ký tự.');

                if (useFirebase()) {
                    const secAuth = Firebase.getSecondaryAuth();
                    const cred = await secAuth.createUserWithEmailAndPassword(email, password);
                    const uid = cred.user.uid;
                    const newUser = {
                        id: uid,
                        name,
                        email,
                        roleId: data.roleId || 'author',
                        status: data.status === 'locked' ? 'locked' : 'active',
                        avatar: data.avatar || 'assets/images/blog/avatar-default.svg',
                        bio: String(data.bio || '').trim(),
                        lastLoginAt: null,
                        createdAt: new Date().toISOString()
                    };
                    const db = fbDb();
                    await db.collection('users').doc(uid).set(newUser);
                    await db.collection('authorsPublic').doc(uid).set({ id: uid, name: newUser.name, avatar: newUser.avatar, bio: newUser.bio });
                    await secAuth.signOut();
                    await logActivityRemote({ type: 'user.create', message: `${actor.name} đã thêm tài khoản ${newUser.name} (${email})`, actorId: actor.id, entityType: 'user', entityId: uid });
                    return newUser;
                }

                const users = Storage.getCollection('users');
                if (users.some((u) => u.email.toLowerCase() === email)) {
                    throw new AppError('VALIDATION_ERROR', `Email "${email}" đã tồn tại.`);
                }
                const passwordHash = await Auth.hashPassword(email, password);
                const newUser = {
                    id: Utils.generateId('u'),
                    name,
                    email,
                    passwordHash,
                    roleId: data.roleId || 'author',
                    status: data.status === 'locked' ? 'locked' : 'active',
                    avatar: data.avatar || 'assets/images/blog/avatar-default.svg',
                    bio: String(data.bio || '').trim(),
                    lastLoginAt: null,
                    createdAt: new Date().toISOString()
                };
                users.push(newUser);
                Storage.setCollection('users', users);
                Storage.logActivity({ type: 'user.create', message: `${actor.name} đã thêm tài khoản ${newUser.name} (${email})`, actorId: actor.id, entityType: 'user', entityId: newUser.id });
                const { passwordHash: _omit, ...safe } = newUser;
                return safe;
            } catch (err) {
                if (err && err.code === 'auth/email-already-in-use') {
                    throw new AppError('VALIDATION_ERROR', 'Email này đã được đăng ký trên Firebase Authentication.');
                }
                throw mapFirebaseError(err);
            }
        },

        async update(id, patch) {
            try {
                await ensureReady();
                const actor = requirePerm('users.manage');
                const users = useFirebase() ? mapSnap(await fbDb().collection('users').get()) : Storage.getCollection('users');
                const idx = users.findIndex((u) => u.id === id);
                if (idx === -1) throw new AppError('NOT_FOUND', 'Không tìm thấy người dùng.');

                const existing = users[idx];
                const nextEmail = patch.email !== undefined ? String(patch.email).trim().toLowerCase() : existing.email;
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) throw new AppError('VALIDATION_ERROR', 'Địa chỉ email không hợp lệ.');
                if (users.some((u) => u.email.toLowerCase() === nextEmail && u.id !== id)) {
                    throw new AppError('VALIDATION_ERROR', `Email "${nextEmail}" đã được tài khoản khác sử dụng.`);
                }

                if (actor.id === id) {
                    if (patch.status === 'locked') throw new AppError('VALIDATION_ERROR', 'Bạn không thể tự khóa tài khoản của chính mình.');
                    if (patch.roleId && patch.roleId !== existing.roleId) throw new AppError('VALIDATION_ERROR', 'Bạn không thể tự hạ quyền hoặc đổi vai trò của chính mình.');
                }

                const nextRole = patch.roleId !== undefined ? patch.roleId : existing.roleId;
                const nextStatus = patch.status !== undefined ? patch.status : existing.status;
                if (existing.roleId === 'admin' && (nextRole !== 'admin' || nextStatus !== 'active')) {
                    const otherAdmins = users.filter((u) => u.id !== id && u.roleId === 'admin' && u.status === 'active');
                    if (otherAdmins.length === 0) throw new AppError('VALIDATION_ERROR', 'Hệ thống phải có ít nhất 1 Quản trị viên (Admin) đang hoạt động.');
                }

                if (useFirebase()) {
                    if (patch.password && id !== actor.id) {
                        throw new AppError('VALIDATION_ERROR', 'Firebase Client SDK chỉ hỗ trợ đổi mật khẩu của chính bạn; đổi mật khẩu hộ thành viên khác cần thao tác trên Firebase Console.');
                    }
                    const updated = {
                        ...existing,
                        name: patch.name !== undefined ? String(patch.name).trim() : existing.name,
                        email: nextEmail,
                        roleId: nextRole,
                        status: nextStatus,
                        avatar: patch.avatar !== undefined ? patch.avatar : existing.avatar,
                        bio: patch.bio !== undefined ? String(patch.bio).trim() : existing.bio
                    };
                    const db = fbDb();
                    await db.collection('users').doc(id).set(updated);
                    await db.collection('authorsPublic').doc(id).set({ id, name: updated.name, avatar: updated.avatar, bio: updated.bio });
                    return updated;
                }

                let passwordHash = existing.passwordHash;
                if (patch.password) {
                    if (String(patch.password).length < 6) throw new AppError('VALIDATION_ERROR', 'Mật khẩu mới phải có ít nhất 6 ký tự.');
                    passwordHash = await Auth.hashPassword(nextEmail, patch.password);
                } else if (nextEmail !== existing.email) {
                    throw new AppError('VALIDATION_ERROR', 'Khi đổi email, vui lòng nhập mật khẩu để cập nhật xác thực.');
                }

                const updated = {
                    ...existing,
                    name: patch.name !== undefined ? String(patch.name).trim() : existing.name,
                    email: nextEmail,
                    passwordHash,
                    roleId: nextRole,
                    status: nextStatus,
                    avatar: patch.avatar !== undefined ? patch.avatar : existing.avatar,
                    bio: patch.bio !== undefined ? String(patch.bio).trim() : existing.bio
                };
                users[idx] = updated;
                Storage.setCollection('users', users);
                const { passwordHash: _omit, ...safe } = updated;
                return safe;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async toggleLock(id) {
            const target = await UserRepo.get(id);
            return UserRepo.update(id, { status: target.status === 'locked' ? 'active' : 'locked' });
        },

        async remove(id) {
            try {
                await ensureReady();
                const actor = requirePerm('users.manage');
                if (actor.id === id) throw new AppError('VALIDATION_ERROR', 'Bạn không thể tự xóa tài khoản đang đăng nhập.');
                const users = useFirebase() ? mapSnap(await fbDb().collection('users').get()) : Storage.getCollection('users');
                const target = users.find((u) => u.id === id);
                if (!target) throw new AppError('NOT_FOUND', 'Không tìm thấy người dùng.');
                if (target.roleId === 'admin') {
                    const otherAdmins = users.filter((u) => u.id !== id && u.roleId === 'admin' && u.status === 'active');
                    if (otherAdmins.length === 0) throw new AppError('VALIDATION_ERROR', 'Không thể xóa Quản trị viên cuối cùng của hệ thống.');
                }
                if (useFirebase()) {
                    const db = fbDb();
                    await db.collection('users').doc(id).delete();
                    await db.collection('authorsPublic').doc(id).delete().catch(() => {});
                } else {
                    Storage.setCollection('users', users.filter((u) => u.id !== id));
                }
                await logActivityRemote({ type: 'user.delete', message: `${actor.name} đã xóa tài khoản ${target.name}`, actorId: actor.id, entityType: 'user', entityId: id });
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        async changeOwnPassword(oldPassword, newPassword) {
            try {
                await ensureReady();
                const actor = requireAuthenticatedUser();
                if (!newPassword || newPassword.length < 6) {
                    throw new AppError('VALIDATION_ERROR', 'Mật khẩu mới phải có ít nhất 6 ký tự.');
                }
                if (useFirebase()) {
                    const fbUser = Firebase.getAuth().currentUser;
                    if (!fbUser) throw new AppError('UNAUTHORIZED', 'Phiên đăng nhập hết hạn.');
                    const cred = globalScope.firebase.auth.EmailAuthProvider.credential(fbUser.email, oldPassword);
                    await fbUser.reauthenticateWithCredential(cred);
                    await fbUser.updatePassword(newPassword);
                    return true;
                }

                const users = Storage.getCollection('users');
                const idx = users.findIndex((u) => u.id === actor.id);
                if (idx === -1) throw new AppError('NOT_FOUND', 'Không tìm thấy tài khoản.');
                const currentHash = await Auth.hashPassword(users[idx].email, oldPassword);
                if (currentHash !== users[idx].passwordHash) throw new AppError('VALIDATION_ERROR', 'Mật khẩu hiện tại không chính xác.');
                users[idx] = { ...users[idx], passwordHash: await Auth.hashPassword(users[idx].email, newPassword) };
                Storage.setCollection('users', users);
                return true;
            } catch (err) {
                if (err && (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential')) {
                    throw new AppError('VALIDATION_ERROR', 'Mật khẩu hiện tại không chính xác.');
                }
                throw mapFirebaseError(err);
            }
        }
    };

    /* ==================== ROLE REPOSITORY ==================== */
    const DEFAULT_ROLES = [
        {
            id: 'admin', name: 'Quản trị viên',
            permissions: ['dashboard.view', 'stats.view_all', 'stats.view_own', 'posts.create', 'posts.edit_own', 'posts.edit_any', 'posts.delete_own', 'posts.delete_any', 'posts.publish', 'taxonomy.manage', 'media.upload', 'media.delete', 'comments.moderate', 'users.manage', 'settings.manage'],
            locked: true, description: 'Toàn quyền hệ thống.'
        },
        {
            id: 'editor', name: 'Biên tập viên',
            permissions: ['dashboard.view', 'stats.view_all', 'posts.create', 'posts.edit_own', 'posts.edit_any', 'posts.delete_own', 'posts.delete_any', 'posts.publish', 'taxonomy.manage', 'media.upload', 'media.delete', 'comments.moderate'],
            locked: false, description: 'Biên tập và duyệt nội dung của mọi tác giả.'
        },
        {
            id: 'author', name: 'Tác giả',
            permissions: ['dashboard.view', 'stats.view_own', 'posts.create', 'posts.edit_own', 'posts.delete_own', 'posts.publish', 'media.upload'],
            locked: false, description: 'Tự viết và xuất bản bài của mình.'
        },
        {
            id: 'contributor', name: 'Cộng tác viên',
            permissions: ['posts.create', 'posts.edit_own', 'posts.delete_own'],
            locked: false, description: 'Chỉ soạn bản nháp, chờ duyệt.'
        }
    ];

    const RoleRepo = {
        async list() {
            try {
                await ensureReady();
                requirePerm('users.manage');
                return useFirebase() ? mapSnap(await fbDb().collection('roles').get()) : Storage.getCollection('roles');
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },
        async get(id) {
            const roles = await RoleRepo.list();
            const found = roles.find((r) => r.id === id);
            if (!found) throw new AppError('NOT_FOUND', 'Không tìm thấy vai trò.');
            return found;
        },
        async update(id, patch) {
            try {
                await ensureReady();
                requirePerm('users.manage');
                const roles = useFirebase() ? mapSnap(await fbDb().collection('roles').get()) : Storage.getCollection('roles');
                const idx = roles.findIndex((r) => r.id === id);
                if (idx === -1) throw new AppError('NOT_FOUND', 'Không tìm thấy vai trò.');
                if (roles[idx].locked) throw new AppError('FORBIDDEN', 'Vai trò Quản trị viên (Admin) được khóa để bảo vệ hệ thống.');

                const nextPerms = Array.isArray(patch.permissions) ? Array.from(new Set(patch.permissions)) : roles[idx].permissions;
                const updated = { ...roles[idx], permissions: nextPerms };
                if (useFirebase()) await fbDb().collection('roles').doc(id).update({ permissions: nextPerms });
                else { roles[idx] = updated; Storage.setCollection('roles', roles); }
                return updated;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },
        async create() { throw new AppError('FORBIDDEN', 'Không hỗ trợ tạo thêm vai trò ngoài 4 vai trò chuẩn.'); },
        async remove() { throw new AppError('FORBIDDEN', 'Không thể xóa vai trò mặc định của hệ thống.'); },
        async resetDefaults() {
            try {
                await ensureReady();
                requirePerm('users.manage');
                if (useFirebase()) {
                    const db = fbDb();
                    const batch = db.batch();
                    DEFAULT_ROLES.forEach((r) => batch.set(db.collection('roles').doc(r.id), r));
                    await batch.commit();
                    return DEFAULT_ROLES;
                }
                Storage.setCollection('roles', JSON.parse(JSON.stringify(DEFAULT_ROLES)));
                return Storage.getCollection('roles');
            } catch (err) {
                throw mapFirebaseError(err);
            }
        }
    };

    /* ==================== SETTING REPOSITORY & SEED IMPORT ==================== */
    async function commitBatchedWrites(ops) {
        const db = fbDb();
        for (let i = 0; i < ops.length; i += 400) {
            const chunk = ops.slice(i, i + 400);
            const batch = db.batch();
            chunk.forEach(({ col, id, data }) => batch.set(db.collection(col).doc(id), data));
            await batch.commit();
        }
    }

    const SettingRepo = {
        async list() { return [await SettingRepo.get()]; },
        async get() {
            try {
                await ensureReady();
                if (useFirebase()) {
                    const snap = await fbDb().collection('settings').doc('global').get();
                    if (snap.exists) return snap.data();
                    return {
                        siteName: 'Edusoft Blog',
                        siteDescription: 'Khám phá những câu chuyện mới, lời khuyên từ chuyên gia và các diễn biến mới nhất trong lĩnh vực chuyển đổi số.',
                        postsPerPage: 9,
                        featuredCount: 5,
                        stats: { postsLabel: '300+', readersLabel: '100k+' },
                        allowComments: true,
                        moderateComments: true,
                        commentBlockedWords: ['abc-spam']
                    };
                }
                return Storage.getObject('settings', {});
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },
        async create(data) { return SettingRepo.update(data); },
        async update(patch) {
            try {
                await ensureReady();
                const actor = requirePerm('settings.manage');
                const current = await SettingRepo.get();
                const next = { ...current, ...patch, stats: { ...(current.stats || {}), ...(patch.stats || {}) } };
                if (useFirebase()) {
                    await fbDb().collection('settings').doc('global').set(next);
                } else {
                    Storage.setObject('settings', next);
                }
                await logActivityRemote({ type: 'settings.update', message: `${actor.name} đã cập nhật cài đặt hệ thống`, actorId: actor.id, entityType: 'settings', entityId: 'global' });
                return next;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },
        async remove() { throw new AppError('FORBIDDEN', 'Không thể xóa cấu hình hệ thống.'); },
        async resetToSeed(seedOverride) {
            try {
                await ensureReady();
                const actor = requirePerm('settings.manage');
                if (!useFirebase()) {
                    await Storage.resetToSeed(seedOverride);
                    return true;
                }

                const prefix = Utils.getBasePrefix();
                const seed = seedOverride || await fetch(`${prefix}assets/data/blog-seed.json`, { cache: 'no-cache' }).then((r) => r.json());
                const ops = [];

                (seed.categories || []).forEach((c) => ops.push({ col: 'categories', id: c.id, data: c }));
                (seed.tags || []).forEach((t) => ops.push({ col: 'tags', id: t.id, data: t }));
                (seed.media || []).forEach((m) => ops.push({ col: 'media', id: m.id, data: m }));
                (seed.roles || []).forEach((r) => ops.push({ col: 'roles', id: r.id, data: r }));
                (seed.posts || []).forEach((p) => ops.push({
                    col: 'posts',
                    id: p.id,
                    data: { ...p, authorId: actor.id }
                }));
                (seed.comments || []).forEach((c) => ops.push({ col: 'comments', id: c.id, data: c }));
                (seed.viewsDaily || []).forEach((v) => ops.push({ col: 'viewsDaily', id: v.date, data: v }));
                (seed.users || []).forEach((u) => {
                    ops.push({ col: 'authorsPublic', id: u.id, data: { id: u.id, name: u.name, avatar: u.avatar, bio: u.bio || '' } });
                });
                ops.push({ col: 'authorsPublic', id: actor.id, data: { id: actor.id, name: actor.name, avatar: actor.avatar, bio: actor.bio || '' } });
                ops.push({ col: 'settings', id: 'global', data: seed.settings || {} });

                await commitBatchedWrites(ops);
                await logActivityRemote({ type: 'settings.seed', message: `${actor.name} đã đẩy dữ liệu mẫu lên Firestore`, actorId: actor.id, entityType: 'settings', entityId: 'global' });
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },
        async exportData() {
            try {
                await ensureReady();
                requirePerm('settings.manage');
                if (!useFirebase()) return Storage.exportAll();

                const db = fbDb();
                const cols = ['categories', 'tags', 'media', 'roles', 'posts', 'comments', 'viewsDaily', 'users'];
                const snaps = await Promise.all(cols.map((c) => db.collection(c).get()));
                const data = {};
                cols.forEach((c, idx) => { data[c] = mapSnap(snaps[idx]); });
                data.settings = await SettingRepo.get();
                return { schemaVersion: 1, exportedAt: new Date().toISOString(), data };
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },
        async importData(payload) {
            try {
                await ensureReady();
                requirePerm('settings.manage');
                if (!useFirebase()) return Storage.importAll(payload);

                const src = payload && payload.data ? payload.data : payload;
                if (!src || !Array.isArray(src.posts) || !Array.isArray(src.categories)) {
                    throw new AppError('VALIDATION_ERROR', 'Tệp sao lưu không đúng định dạng EduSoft Blog.');
                }
                const ops = [];
                ['categories', 'tags', 'media', 'roles', 'posts', 'comments'].forEach((col) => {
                    (src[col] || []).forEach((item) => { if (item && item.id) ops.push({ col, id: item.id, data: item }); });
                });
                (src.viewsDaily || []).forEach((v) => { if (v && v.date) ops.push({ col: 'viewsDaily', id: v.date, data: v }); });
                if (src.settings) ops.push({ col: 'settings', id: 'global', data: src.settings });
                await commitBatchedWrites(ops);
                return true;
            } catch (err) {
                throw mapFirebaseError(err);
            }
        }
    };

    /* ==================== STATS REPOSITORY ==================== */
    const StatsRepo = {
        async getAnalytics({ days = 30 } = {}) {
            try {
                await ensureReady();
                const user = requirePerm(['dashboard.view', 'stats.view_all', 'stats.view_own']);
                const viewAll = Auth.hasPermission('stats.view_all', user) || Auth.hasPermission('dashboard.view', user);

                let posts, categories, users, comments, viewsDaily, activities;
                if (useFirebase()) {
                    const db = fbDb();
                    const [pSnap, cSnap, uSnap, cmSnap, vSnap, aSnap] = await Promise.all([
                        db.collection('posts').get(),
                        db.collection('categories').get(),
                        db.collection('authorsPublic').get(),
                        db.collection('comments').get(),
                        db.collection('viewsDaily').get(),
                        db.collection('activities').get()
                    ]);
                    posts = mapSnap(pSnap);
                    categories = mapSnap(cSnap);
                    users = mapSnap(uSnap);
                    comments = mapSnap(cmSnap);
                    viewsDaily = mapSnap(vSnap).sort((a, b) => String(a.date).localeCompare(String(b.date)));
                    activities = mapSnap(aSnap).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
                } else {
                    posts = Storage.getCollection('posts');
                    categories = Storage.getCollection('categories');
                    users = Storage.getCollection('users');
                    comments = Storage.getCollection('comments');
                    viewsDaily = Storage.getCollection('viewsDaily');
                    activities = Storage.getCollection('activities');
                }

                const relevantPosts = Auth.hasPermission('stats.view_all', user) || Auth.hasPermission('posts.edit_any', user)
                    ? posts
                    : posts.filter((p) => p.authorId === user.id);

                const summary = {
                    totalPosts: relevantPosts.length,
                    publishedPosts: relevantPosts.filter((p) => p.status === 'published').length,
                    draftPosts: relevantPosts.filter((p) => p.status === 'draft').length,
                    scheduledPosts: relevantPosts.filter((p) => p.status === 'scheduled').length,
                    pendingComments: comments.filter((c) => c.status === 'pending').length,
                    totalViews: relevantPosts.reduce((sum, p) => sum + (p.views || 0), 0)
                };

                const dailySeries = viewsDaily.slice(-(Number(days) || 30));
                const topPosts = relevantPosts.slice().sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5);
                const recentPosts = relevantPosts.slice().sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()).slice(0, 5);

                const byCategory = categories.map((cat) => {
                    const catPosts = relevantPosts.filter((p) => p.categoryId === cat.id);
                    return { id: cat.id, name: cat.name, color: cat.color || '#0072FF', postCount: catPosts.length, views: catPosts.reduce((s, p) => s + (p.views || 0), 0) };
                });

                const byAuthor = users
                    .filter((u) => viewAll || u.id === user.id)
                    .map((u) => {
                        const authorPosts = posts.filter((p) => p.authorId === u.id);
                        return { id: u.id, name: u.name, avatar: u.avatar, postCount: authorPosts.length, publishedCount: authorPosts.filter((p) => p.status === 'published').length, views: authorPosts.reduce((s, p) => s + (p.views || 0), 0) };
                    })
                    .sort((a, b) => b.views - a.views);

                return { summary, dailySeries, topPosts, recentPosts, byCategory, byAuthor, activities: activities.slice(0, 8) };
            } catch (err) {
                throw mapFirebaseError(err);
            }
        },

        exportCsv({ topPosts = [], dailySeries = [] }) {
            const lines = ['Ngay,Luot xem'];
            dailySeries.forEach((d) => lines.push(`${d.date},${d.total}`));
            lines.push('');
            lines.push('Tieu de bai viet,Trang thai,Luot xem');
            topPosts.forEach((p) => {
                const safeTitle = `"${String(p.title || '').replace(/"/g, '""')}"`;
                lines.push(`${safeTitle},${p.status},${p.views || 0}`);
            });
            return lines.join('\n');
        }
    };

    const api = {
        AppError,
        config,
        PostRepo,
        CategoryRepo,
        TagRepo,
        MediaRepo,
        CommentRepo,
        UserRepo,
        RoleRepo,
        SettingRepo,
        StatsRepo
    };

    globalScope.EduRepos = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : window);
