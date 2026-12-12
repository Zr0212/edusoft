/**
 * EduSoft Blog & CMS - Authentication & Role Permission Service
 * Supports Firebase Authentication + Firestore RBAC when Firebase SDK is loaded,
 * and falls back automatically to localStorage + SHA-256 for Node.js tests/offline mode.
 */
(function initEduAuth(globalScope) {
    'use strict';

    const SESSION_KEY = 'edusoft.blog.session';
    const REMEMBER_KEY = 'edusoft.blog.rememberSession';
    const ATTEMPTS_KEY = 'edusoft.blog.loginAttempts';
    const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
    const MAX_FAILED_ATTEMPTS = 5;
    const LOCKOUT_MS = 30 * 1000;

    const Storage = (typeof module !== 'undefined' && module.exports)
        ? require('./storage.js')
        : globalScope.EduStorage;

    const Utils = (typeof module !== 'undefined' && module.exports)
        ? require('./utils.js')
        : globalScope.EduUtils;

    const Firebase = (typeof module !== 'undefined' && module.exports)
        ? require('./firebase-client.js')
        : globalScope.EduFirebase;

    const DEFAULT_ROLE_DEFS = {
        admin: {
            id: 'admin',
            name: 'Quản trị viên',
            permissions: [
                'dashboard.view', 'stats.view_all', 'stats.view_own',
                'posts.create', 'posts.edit_own', 'posts.edit_any', 'posts.delete_own', 'posts.delete_any', 'posts.publish',
                'taxonomy.manage', 'media.upload', 'media.delete', 'comments.moderate', 'users.manage', 'settings.manage'
            ],
            locked: true,
            description: 'Toàn quyền hệ thống.'
        },
        editor: {
            id: 'editor',
            name: 'Biên tập viên',
            permissions: [
                'dashboard.view', 'stats.view_all',
                'posts.create', 'posts.edit_own', 'posts.edit_any', 'posts.delete_own', 'posts.delete_any', 'posts.publish',
                'taxonomy.manage', 'media.upload', 'media.delete', 'comments.moderate'
            ],
            locked: false,
            description: 'Biên tập và duyệt nội dung của mọi tác giả.'
        },
        author: {
            id: 'author',
            name: 'Tác giả',
            permissions: ['dashboard.view', 'stats.view_own', 'posts.create', 'posts.edit_own', 'posts.delete_own', 'posts.publish', 'media.upload'],
            locked: false,
            description: 'Tự viết và xuất bản bài của mình.'
        },
        contributor: {
            id: 'contributor',
            name: 'Cộng tác viên',
            permissions: ['posts.create', 'posts.edit_own', 'posts.delete_own'],
            locked: false,
            description: 'Chỉ soạn bản nháp, chờ duyệt.'
        }
    };

    let memSession = new Map();
    let cachedFirebaseUser = null;

    function useFirebase() {
        return Boolean(Firebase && Firebase.isAvailable());
    }

    function getSessionDriver(persistent = false) {
        if (persistent) {
            try {
                if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
            } catch (_) { /* ignore */ }
        } else {
            try {
                if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
            } catch (_) { /* ignore */ }
        }
        return {
            getItem: (k) => (memSession.has(k) ? memSession.get(k) : null),
            setItem: (k, v) => { memSession.set(k, String(v)); },
            removeItem: (k) => { memSession.delete(k); }
        };
    }

    function sha256Sync(asciiStr) {
        const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
        const maxWord = Math.pow(2, 32);
        let result = '';
        const utf8 = unescape(encodeURIComponent(asciiStr));
        const words = [];
        const asciiBitLength = utf8.length * 8;
        const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
        const k = [
            0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
            0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
            0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
            0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
            0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
            0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
            0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
        ];
        const msg = utf8 + '\x80';
        for (let i = 0; i < msg.length; i++) words[i >> 2] |= msg.charCodeAt(i) << (((3 - i) % 4) * 8);
        while (words.length % 16 !== 14) words.push(0);
        words.push(Math.floor(asciiBitLength / maxWord));
        words.push(asciiBitLength | 0);
        for (let j = 0; j < words.length; j += 16) {
            const w = words.slice(j, j + 16);
            const oldHash = hash.slice(0);
            for (let i = 0; i < 64; i++) {
                const w15 = w[i - 15], w2 = w[i - 2];
                const s0 = i < 16 ? 0 : (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3));
                const s1 = i < 16 ? 0 : (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10));
                if (i >= 16) w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
                const a = hash[0], e = hash[4];
                const ch = (e & hash[5]) ^ (~e & hash[6]);
                const maj = (a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]);
                const temp1 = hash[7] + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) + ch + k[i] + w[i];
                const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) + maj;
                hash[7] = hash[6]; hash[6] = hash[5]; hash[5] = hash[4]; hash[4] = (hash[3] + temp1) | 0;
                hash[3] = hash[2]; hash[2] = hash[1]; hash[1] = hash[0]; hash[0] = (temp1 + temp2) | 0;
            }
            for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
        }
        for (let i = 0; i < 8; i++) {
            for (let j = 3; j >= 0; j--) {
                const b = (hash[i] >> (j * 8)) & 255;
                result += (b < 16 ? '0' : '') + b.toString(16);
            }
        }
        return result;
    }

    async function sha256(text) {
        if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle && typeof TextEncoder !== 'undefined') {
            try {
                const data = new TextEncoder().encode(text);
                const buf = await window.crypto.subtle.digest('SHA-256', data);
                return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
            } catch (_) {
                return sha256Sync(text);
            }
        }
        return sha256Sync(text);
    }

    async function hashPassword(email, password) {
        const normalizedEmail = String(email || '').trim().toLowerCase();
        return sha256(`${normalizedEmail}:${String(password || '')}`);
    }

    function sanitizeUser(user, role) {
        if (!user) return null;
        const { passwordHash, ...safeUser } = user;
        return {
            ...safeUser,
            roleName: role ? role.name : (DEFAULT_ROLE_DEFS[user.roleId]?.name || user.roleId),
            permissions: role && Array.isArray(role.permissions)
                ? role.permissions.slice()
                : (DEFAULT_ROLE_DEFS[user.roleId]?.permissions || [])
        };
    }

    /* ==================== FIREBASE AUTH FLOW ==================== */
    async function bootstrapRolesIfNeeded(db) {
        const adminRoleSnap = await db.collection('roles').doc('admin').get();
        if (adminRoleSnap.exists) return;
        const batch = db.batch();
        Object.values(DEFAULT_ROLE_DEFS).forEach((role) => {
            batch.set(db.collection('roles').doc(role.id), role);
        });
        await batch.commit();
    }

    async function hydrateFirebaseUser(fbUser, updateLastLogin = false) {
        if (!fbUser) {
            cachedFirebaseUser = null;
            return null;
        }
        const db = Firebase.getDb();
        const uid = fbUser.uid;
        const userRef = db.collection('users').doc(uid);
        let userSnap = await userRef.get();
        const nowIso = new Date().toISOString();

        // Auto-provision bootstrap Root Admin on first login
        if (!userSnap.exists) {
            if (uid === Firebase.Config.bootstrapAdminUid) {
                await bootstrapRolesIfNeeded(db);
                const adminDoc = {
                    id: uid,
                    name: fbUser.displayName || 'Quản trị viên Edusoft',
                    email: fbUser.email || 'admin@edusoft.vn',
                    roleId: 'admin',
                    status: 'active',
                    avatar: 'assets/images/blog/avatar-1.svg',
                    bio: 'Quản trị viên nội dung Edusoft Blog.',
                    lastLoginAt: nowIso,
                    createdAt: nowIso
                };
                await userRef.set(adminDoc);
                await db.collection('authorsPublic').doc(uid).set({
                    id: uid,
                    name: adminDoc.name,
                    avatar: adminDoc.avatar,
                    bio: adminDoc.bio
                });
                userSnap = await userRef.get();
            } else {
                await Firebase.getAuth().signOut();
                cachedFirebaseUser = null;
                const err = new Error('Tài khoản chưa được cấp quyền hồ sơ trong hệ thống CMS.');
                err.code = 'UNAUTHORIZED';
                throw err;
            }
        }

        const userData = { id: uid, ...userSnap.data() };
        if (userData.status === 'locked') {
            await Firebase.getAuth().signOut();
            cachedFirebaseUser = null;
            const err = new Error('Tài khoản của bạn đã bị khóa. Vui lòng liên hệ Quản trị viên.');
            err.code = 'ACCOUNT_LOCKED';
            throw err;
        }

        if (updateLastLogin) {
            userRef.update({ lastLoginAt: nowIso }).catch(() => {});
            userData.lastLoginAt = nowIso;
        }

        const roleSnap = await db.collection('roles').doc(userData.roleId || 'author').get();
        const roleData = roleSnap.exists ? { id: roleSnap.id, ...roleSnap.data() } : DEFAULT_ROLE_DEFS[userData.roleId];
        cachedFirebaseUser = sanitizeUser(userData, roleData);
        return cachedFirebaseUser;
    }

    function waitForFirebaseAuthUser() {
        const fbAuth = Firebase.getAuth();
        if (fbAuth.currentUser) return Promise.resolve(fbAuth.currentUser);
        return new Promise((resolve) => {
            const unsub = fbAuth.onAuthStateChanged((u) => {
                unsub();
                resolve(u || null);
            });
        });
    }

    async function initFirebaseSession() {
        if (!useFirebase()) return null;
        const fbUser = await waitForFirebaseAuthUser();
        if (!fbUser) {
            cachedFirebaseUser = null;
            return null;
        }
        return hydrateFirebaseUser(fbUser, false);
    }

    /* ==================== LOCAL FALLBACK ATTEMPTS & SESSION ==================== */
    function readAttemptsMap() {
        try { return JSON.parse(getSessionDriver(true).getItem(ATTEMPTS_KEY) || '{}'); } catch (_) { return {}; }
    }
    function writeAttemptsMap(map) {
        try { getSessionDriver(true).setItem(ATTEMPTS_KEY, JSON.stringify(map)); } catch (_) {}
    }
    function getLockoutRemaining(email) {
        const norm = String(email || '').trim().toLowerCase();
        const entry = readAttemptsMap()[norm];
        if (!entry || !entry.lockedUntil) return 0;
        const diff = entry.lockedUntil - Date.now();
        return diff > 0 ? Math.ceil(diff / 1000) : 0;
    }
    function recordFailedAttempt(email) {
        const norm = String(email || '').trim().toLowerCase();
        const map = readAttemptsMap();
        const current = map[norm] || { count: 0, lockedUntil: 0 };
        if (current.lockedUntil && current.lockedUntil <= Date.now()) {
            current.count = 0; current.lockedUntil = 0;
        }
        current.count += 1;
        if (current.count >= MAX_FAILED_ATTEMPTS) current.lockedUntil = Date.now() + LOCKOUT_MS;
        map[norm] = current;
        writeAttemptsMap(map);
        return current;
    }
    function clearFailedAttempts(email) {
        const norm = String(email || '').trim().toLowerCase();
        const map = readAttemptsMap();
        if (map[norm]) { delete map[norm]; writeAttemptsMap(map); }
    }
    function writeSessionPayload(payload, remember) {
        const serialized = JSON.stringify(payload);
        getSessionDriver(false).setItem(SESSION_KEY, serialized);
        if (remember) getSessionDriver(true).setItem(REMEMBER_KEY, serialized);
        else getSessionDriver(true).removeItem(REMEMBER_KEY);
    }
    function readSessionPayload() {
        const rawSession = getSessionDriver(false).getItem(SESSION_KEY);
        const rawRemember = getSessionDriver(true).getItem(REMEMBER_KEY);
        const raw = rawSession || rawRemember;
        if (!raw) return null;
        try {
            const parsed = JSON.parse(raw);
            if (!parsed || !parsed.userId || !parsed.expiresAt) return null;
            if (Date.now() > parsed.expiresAt) { logout(); return null; }
            if (!rawSession && rawRemember) getSessionDriver(false).setItem(SESSION_KEY, rawRemember);
            return parsed;
        } catch (_) { return null; }
    }

    async function login(email, password, remember = false) {
        const normalizedEmail = String(email || '').trim().toLowerCase();
        if (!normalizedEmail || !password) {
            const err = new Error('Vui lòng nhập đầy đủ email và mật khẩu.');
            err.code = 'VALIDATION_ERROR';
            throw err;
        }

        if (useFirebase()) {
            const fbAuth = Firebase.getAuth();
            try {
                const persist = remember
                    ? globalScope.firebase.auth.Auth.Persistence.LOCAL
                    : globalScope.firebase.auth.Auth.Persistence.SESSION;
                await fbAuth.setPersistence(persist);
                const cred = await fbAuth.signInWithEmailAndPassword(normalizedEmail, password);
                const safeUser = await hydrateFirebaseUser(cred.user, true);

                try {
                    await Firebase.getDb().collection('activities').add({
                        type: 'auth.login',
                        message: `${safeUser.name} đã đăng nhập hệ thống`,
                        actorId: safeUser.id,
                        entityType: 'user',
                        entityId: safeUser.id,
                        createdAt: new Date().toISOString()
                    });
                } catch (_) { /* ignore non-critical log */ }
                return safeUser;
            } catch (err) {
                if (err.code === 'ACCOUNT_LOCKED' || err.code === 'UNAUTHORIZED') throw err;
                let msg = 'Email hoặc mật khẩu không chính xác.';
                if (err.code === 'auth/too-many-requests') {
                    msg = 'Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau ít phút.';
                } else if (err.code === 'auth/user-disabled') {
                    msg = 'Tài khoản đã bị vô hiệu hóa trên Firebase Authentication.';
                } else if (err.code === 'auth/network-request-failed') {
                    msg = 'Lỗi kết nối mạng tới máy chủ Firebase.';
                }
                const out = new Error(msg);
                out.code = err.code || 'INVALID_CREDENTIALS';
                throw out;
            }
        }

        // LocalStorage fallback
        await Storage.init();
        const remainingSec = getLockoutRemaining(normalizedEmail);
        if (remainingSec > 0) {
            const err = new Error(`Bạn đã nhập sai quá 5 lần. Vui lòng thử lại sau ${remainingSec} giây.`);
            err.code = 'RATE_LIMITED';
            err.remainingSeconds = remainingSec;
            throw err;
        }

        const users = Storage.getCollection('users');
        const user = users.find((u) => String(u.email || '').toLowerCase() === normalizedEmail);
        const inputHash = await hashPassword(normalizedEmail, password);

        if (!user || user.passwordHash !== inputHash) {
            const state = recordFailedAttempt(normalizedEmail);
            if (state.lockedUntil > Date.now()) {
                const err = new Error('Bạn đã nhập sai 5 lần liên tiếp. Tài khoản tạm khóa trong 30 giây.');
                err.code = 'RATE_LIMITED';
                err.remainingSeconds = Math.ceil(LOCKOUT_MS / 1000);
                throw err;
            }
            const left = Math.max(0, MAX_FAILED_ATTEMPTS - state.count);
            const err = new Error(`Email hoặc mật khẩu không chính xác (còn ${left} lần thử).`);
            err.code = 'INVALID_CREDENTIALS';
            throw err;
        }

        if (user.status === 'locked') {
            const err = new Error('Tài khoản của bạn đã bị khóa. Vui lòng liên hệ Quản trị viên.');
            err.code = 'ACCOUNT_LOCKED';
            throw err;
        }

        clearFailedAttempts(normalizedEmail);
        const nowIso = new Date().toISOString();
        Storage.setCollection('users', users.map((u) => (u.id === user.id ? { ...u, lastLoginAt: nowIso } : u)));

        const roles = Storage.getCollection('roles');
        const role = roles.find((r) => r.id === user.roleId);
        const safeUser = sanitizeUser({ ...user, lastLoginAt: nowIso }, role);

        writeSessionPayload({
            userId: user.id,
            remember: Boolean(remember),
            createdAt: Date.now(),
            expiresAt: Date.now() + SESSION_TTL_MS
        }, remember);

        Storage.logActivity({
            type: 'auth.login',
            message: `${safeUser.name} đã đăng nhập hệ thống`,
            actorId: safeUser.id,
            entityType: 'user',
            entityId: safeUser.id
        });
        return safeUser;
    }

    function logout() {
        cachedFirebaseUser = null;
        if (useFirebase()) {
            try { Firebase.getAuth().signOut(); } catch (_) {}
        }
        getSessionDriver(false).removeItem(SESSION_KEY);
        getSessionDriver(true).removeItem(REMEMBER_KEY);
        memSession.clear();
    }

    function getCurrentUser() {
        if (useFirebase()) {
            return cachedFirebaseUser;
        }
        const session = readSessionPayload();
        if (!session) return null;
        const users = Storage.getCollection('users');
        const user = users.find((u) => u.id === session.userId);
        if (!user || user.status === 'locked') {
            logout();
            return null;
        }
        const roles = Storage.getCollection('roles');
        const role = roles.find((r) => r.id === user.roleId);
        return sanitizeUser(user, role);
    }

    function hasPermission(permission, contextUser) {
        const user = contextUser || getCurrentUser();
        if (!user || !Array.isArray(user.permissions)) return false;
        if (!permission) return true;
        if (Array.isArray(permission)) return permission.some((p) => user.permissions.includes(p));
        return user.permissions.includes(permission);
    }

    function canEditPost(post, contextUser) {
        const user = contextUser || getCurrentUser();
        if (!user || !post) return false;
        if (hasPermission('posts.edit_any', user)) return true;
        if (hasPermission('posts.edit_own', user) && post.authorId === user.id) {
            if (!hasPermission('posts.publish', user)) return post.status === 'draft';
            return true;
        }
        return false;
    }

    function canDeletePost(post, contextUser) {
        const user = contextUser || getCurrentUser();
        if (!user || !post) return false;
        if (hasPermission('posts.delete_any', user)) return true;
        if (hasPermission('posts.delete_own', user) && post.authorId === user.id) {
            if (!hasPermission('posts.publish', user)) return post.status === 'draft';
            return true;
        }
        return false;
    }

    async function requireAuth(permission = null, options = {}) {
        const { autoRedirect = true } = options;
        let user = null;

        if (useFirebase()) {
            user = await initFirebaseSession();
        } else {
            await Storage.init();
            user = getCurrentUser();
        }

        if (!user) {
            if (autoRedirect && typeof window !== 'undefined') {
                const current = encodeURIComponent(window.location.pathname + window.location.search);
                const prefix = Utils ? Utils.getBasePrefix() : '';
                window.location.replace(`${prefix}cms/dang-nhap.html?redirect=${current}`);
            }
            return null;
        }

        if (permission && !hasPermission(permission, user)) {
            const err = new Error('Bạn không có quyền truy cập chức năng này.');
            err.code = 'FORBIDDEN';
            throw err;
        }

        return user;
    }

    function validatePasswordStrength(password) {
        const val = String(password || '');
        const checks = {
            length: val.length >= 8,
            upper: /[A-Z]/.test(val),
            lower: /[a-z]/.test(val),
            digit: /\d/.test(val),
            special: /[^A-Za-z0-9]/.test(val)
        };
        const score = [checks.length, checks.upper && checks.lower, checks.digit, checks.special].filter(Boolean).length;
        const labels = ['Rất yếu', 'Yếu', 'Trung bình', 'Khá mạnh', 'Mạnh'];
        return { score, label: labels[score] || 'Yếu', valid: val.length >= 6, checks };
    }

    const api = {
        SESSION_TTL_MS,
        MAX_FAILED_ATTEMPTS,
        LOCKOUT_MS,
        useFirebase,
        initFirebaseSession,
        sha256,
        hashPassword,
        login,
        logout,
        getCurrentUser,
        hasPermission,
        canEditPost,
        canDeletePost,
        requireAuth,
        getLockoutRemaining,
        validatePasswordStrength
    };

    globalScope.EduAuth = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : window);
