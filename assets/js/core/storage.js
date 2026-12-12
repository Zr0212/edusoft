/**
 * EduSoft Blog & CMS - LocalStorage Data Layer & Seed Manager
 * Handles schema versioning, initial seeding from assets/data/blog-seed.json,
 * quota tracking, backup export/import, and activity logging.
 */
(function initEduStorage(globalScope) {
    'use strict';

    const PREFIX = 'edusoft.blog.';
    const SCHEMA_VERSION = 1;
    const QUOTA_LIMIT_BYTES = 4 * 1024 * 1024; // 4 MB safe budget for localStorage
    const COLLECTIONS = [
        'categories',
        'tags',
        'media',
        'users',
        'roles',
        'posts',
        'comments',
        'viewsDaily',
        'activities'
    ];

    const Utils = (typeof module !== 'undefined' && module.exports)
        ? require('./utils.js')
        : globalScope.EduUtils;

    // Fallback in-memory storage for non-browser / test runtimes
    let memoryStore = new Map();
    let initPromise = null;

    function getDriver() {
        try {
            if (typeof window !== 'undefined' && window.localStorage) {
                const testKey = `${PREFIX}__probe__`;
                window.localStorage.setItem(testKey, '1');
                window.localStorage.removeItem(testKey);
                return {
                    getItem: (k) => window.localStorage.getItem(k),
                    setItem: (k, v) => window.localStorage.setItem(k, v),
                    removeItem: (k) => window.localStorage.removeItem(k),
                    keys: () => Object.keys(window.localStorage)
                };
            }
        } catch (_) {
            // Fall through to memory driver
        }
        return {
            getItem: (k) => (memoryStore.has(k) ? memoryStore.get(k) : null),
            setItem: (k, v) => { memoryStore.set(k, String(v)); },
            removeItem: (k) => { memoryStore.delete(k); },
            keys: () => Array.from(memoryStore.keys())
        };
    }

    function key(name) {
        return `${PREFIX}${name}`;
    }

    function readJson(name, fallback) {
        const driver = getDriver();
        const raw = driver.getItem(key(name));
        if (raw === null || raw === undefined) return fallback;
        try {
            return JSON.parse(raw);
        } catch (_) {
            return fallback;
        }
    }

    function writeJson(name, value) {
        const driver = getDriver();
        const serialized = JSON.stringify(value);
        try {
            driver.setItem(key(name), serialized);
        } catch (err) {
            const quotaErr = new Error('Dung lượng lưu trữ trình duyệt đã đầy (giới hạn ~4 MB). Vui lòng xóa bớt ảnh hoặc xuất sao lưu dữ liệu.');
            quotaErr.code = 'STORAGE_QUOTA_EXCEEDED';
            quotaErr.cause = err;
            throw quotaErr;
        }
    }

    function buildDefaultActivities(seed) {
        const posts = Array.isArray(seed.posts) ? seed.posts : [];
        const users = Array.isArray(seed.users) ? seed.users : [];
        const userMap = new Map(users.map((u) => [u.id, u]));
        return posts.slice(0, 6).map((p, idx) => {
            const actor = userMap.get(p.authorId);
            return {
                id: `act_seed_${idx + 1}`,
                type: p.status === 'published' ? 'post.publish' : 'post.save',
                message: `${actor ? actor.name : 'Biên tập viên'} ${p.status === 'published' ? 'đã xuất bản' : 'đã lưu'} "${p.title}"`,
                actorId: p.authorId || 'u1',
                entityType: 'post',
                entityId: p.id,
                createdAt: p.updatedAt || p.publishedAt || p.createdAt || new Date().toISOString()
            };
        });
    }

    function applySeedData(seed) {
        if (!seed || typeof seed !== 'object') {
            throw new Error('Dữ liệu mẫu không hợp lệ.');
        }
        COLLECTIONS.forEach((col) => {
            if (col === 'activities') {
                const acts = Array.isArray(seed.activities) ? seed.activities : buildDefaultActivities(seed);
                writeJson(col, acts);
            } else {
                writeJson(col, Array.isArray(seed[col]) ? seed[col] : []);
            }
        });
        writeJson('settings', seed.settings || {});
        writeJson('schemaVersion', Number(seed.schemaVersion || SCHEMA_VERSION));
    }

    async function loadSeedFromServer() {
        const prefix = Utils ? Utils.getBasePrefix() : '';
        const url = `${prefix}assets/data/blog-seed.json`;
        if (typeof fetch !== 'function') {
            throw new Error('Không thể tải dữ liệu mẫu trong môi trường hiện tại.');
        }
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) {
            throw new Error(`Không thể tải blog-seed.json (HTTP ${res.status}).`);
        }
        return res.json();
    }

    function migrateIfNeeded(currentVersion) {
        if (currentVersion >= SCHEMA_VERSION) return;
        writeJson('schemaVersion', SCHEMA_VERSION);
    }

    /**
     * Initialize storage with seed data if empty or migrate schema.
     * Optional `seedOverride` allows offline / unit test seeding.
     */
    async function init(seedOverride) {
        const existingVersion = readJson('schemaVersion', null);
        const existingPosts = readJson('posts', null);

        if (existingVersion !== null && Array.isArray(existingPosts)) {
            migrateIfNeeded(Number(existingVersion));
            return true;
        }

        if (seedOverride) {
            applySeedData(seedOverride);
            return true;
        }

        if (!initPromise) {
            initPromise = loadSeedFromServer()
                .then((seed) => {
                    applySeedData(seed);
                    return true;
                })
                .finally(() => {
                    initPromise = null;
                });
        }
        return initPromise;
    }

    function getCollection(name) {
        const data = readJson(name, []);
        return Array.isArray(data) ? data : [];
    }

    function setCollection(name, items) {
        writeJson(name, Array.isArray(items) ? items : []);
    }

    function getObject(name, fallback = {}) {
        const data = readJson(name, fallback);
        return data && typeof data === 'object' && !Array.isArray(data) ? data : fallback;
    }

    function setObject(name, obj) {
        writeJson(name, obj && typeof obj === 'object' ? obj : {});
    }

    /**
     * Estimate total bytes currently occupied by edusoft.blog.* keys.
     */
    function getQuotaUsage() {
        const driver = getDriver();
        let totalBytes = 0;
        driver.keys().forEach((k) => {
            if (k.startsWith(PREFIX)) {
                const val = driver.getItem(k) || '';
                totalBytes += (k.length + val.length) * 2; // UTF-16 chars
            }
        });
        return {
            usedBytes: totalBytes,
            limitBytes: QUOTA_LIMIT_BYTES,
            percent: Math.min(100, Math.round((totalBytes / QUOTA_LIMIT_BYTES) * 100)),
            nearLimit: totalBytes >= QUOTA_LIMIT_BYTES * 0.85,
            overLimit: totalBytes >= QUOTA_LIMIT_BYTES
        };
    }

    function clearAll() {
        const driver = getDriver();
        driver.keys().forEach((k) => {
            if (k.startsWith(PREFIX)) {
                driver.removeItem(k);
            }
        });
        initPromise = null;
    }

    async function resetToSeed(seedOverride) {
        clearAll();
        if (seedOverride) {
            applySeedData(seedOverride);
            return true;
        }
        const seed = await loadSeedFromServer();
        applySeedData(seed);
        return true;
    }

    function exportAll() {
        const data = {};
        COLLECTIONS.forEach((col) => {
            data[col] = getCollection(col);
        });
        data.settings = getObject('settings', {});
        return {
            schemaVersion: SCHEMA_VERSION,
            exportedAt: new Date().toISOString(),
            data
        };
    }

    function importAll(payload) {
        const source = payload && payload.data ? payload.data : payload;
        if (!source || !Array.isArray(source.posts) || !Array.isArray(source.categories)) {
            throw new Error('Tệp sao lưu không đúng định dạng EduSoft Blog.');
        }
        applySeedData({
            schemaVersion: SCHEMA_VERSION,
            ...source
        });
        return true;
    }

    function logActivity({ type, message, actorId = null, entityType = null, entityId = null }) {
        try {
            const list = getCollection('activities');
            list.unshift({
                id: Utils ? Utils.generateId('act') : `act_${Date.now()}`,
                type: type || 'system',
                message: String(message || ''),
                actorId,
                entityType,
                entityId,
                createdAt: new Date().toISOString()
            });
            setCollection('activities', list.slice(0, 100));
        } catch (_) {
            // Do not fail primary operations if activity log reaches quota
        }
    }

    function resetMemoryStore() {
        memoryStore = new Map();
        initPromise = null;
    }

    const api = {
        PREFIX,
        SCHEMA_VERSION,
        QUOTA_LIMIT_BYTES,
        COLLECTIONS,
        init,
        getCollection,
        setCollection,
        getObject,
        setObject,
        getQuotaUsage,
        clearAll,
        resetToSeed,
        exportAll,
        importAll,
        logActivity,
        resetMemoryStore
    };

    globalScope.EduStorage = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : window);
