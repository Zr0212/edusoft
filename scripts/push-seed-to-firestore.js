/**
 * EduSoft Blog - Push Seed Data to Cloud Firestore via Firebase Auth + Firestore REST API.
 * Usage:
 *   node scripts/push-seed-to-firestore.js --email admin@edusoft.vn
 *   node scripts/push-seed-to-firestore.js --email admin@edusoft.vn --file assets/data/blog-seed.json
 */
'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const FirebaseConfig = require('../assets/js/core/firebase-config.js');

function parseArgs(argv) {
    const out = { file: 'assets/data/blog-seed-3percat.json', email: '', password: '' };
    for (let i = 2; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--email' && argv[i + 1]) out.email = argv[++i];
        else if (arg === '--password' && argv[i + 1]) out.password = argv[++i];
        else if (arg === '--file' && argv[i + 1]) out.file = argv[++i];
    }
    return out;
}

function ask(question, mask = false) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        if (!mask) {
            rl.question(question, (ans) => { rl.close(); resolve(ans.trim()); });
            return;
        }
        const origWrite = rl._writeToOutput;
        rl._writeToOutput = function maskedWrite(str) {
            if (rl.stdoutMuted) rl.output.write('*');
            else origWrite.call(rl, str);
        };
        rl.stdoutMuted = false;
        rl.question(question, (ans) => {
            rl.close();
            process.stdout.write('\n');
            resolve(ans);
        });
        rl.stdoutMuted = true;
    });
}

function toFirestoreValue(val) {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
        return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
    }
    if (typeof val === 'string') return { stringValue: val };
    if (Array.isArray(val)) {
        return { arrayValue: { values: val.map(toFirestoreValue) } };
    }
    if (typeof val === 'object') {
        const fields = {};
        Object.keys(val).forEach((k) => {
            if (val[k] !== undefined) fields[k] = toFirestoreValue(val[k]);
        });
        return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
}

function toFirestoreFields(obj) {
    const fields = {};
    Object.keys(obj || {}).forEach((k) => {
        if (obj[k] !== undefined) fields[k] = toFirestoreValue(obj[k]);
    });
    return fields;
}

async function signInFirebase(apiKey, email, password) {
    const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true })
    });
    const data = await res.json();
    if (!res.ok) {
        throw new Error(`Firebase Auth failed (${res.status}): ${data?.error?.message || 'Unknown error'}`);
    }
    return data;
}

async function commitWrites(projectId, idToken, ops) {
    const dbBase = `projects/${projectId}/databases/(default)/documents`;
    const url = `https://firestore.googleapis.com/v1/${dbBase}:commit`;

    for (let i = 0; i < ops.length; i += 200) {
        const chunk = ops.slice(i, i + 200);
        const writes = chunk.map(({ col, id, data }) => ({
            update: {
                name: `${dbBase}/${col}/${id}`,
                fields: toFirestoreFields(data)
            }
        }));
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`
            },
            body: JSON.stringify({ writes })
        });
        const body = await res.json();
        if (!res.ok) {
            throw new Error(`Firestore commit failed (${res.status}): ${JSON.stringify(body)}`);
        }
    }
}

async function main() {
    const args = parseArgs(process.argv);
    const seedPath = path.resolve(process.cwd(), args.file);
    if (!fs.existsSync(seedPath)) {
        throw new Error(`Không tìm thấy file seed: ${seedPath}`);
    }

    const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
    const email = args.email || await ask('Firebase Admin Email: ');
    const password = args.password || await ask('Firebase Admin Password: ', true);

    const { apiKey, projectId } = FirebaseConfig.firebaseConfig;
    console.log(`Đang đăng nhập Firebase (${projectId}) với ${email}...`);
    const auth = await signInFirebase(apiKey, email, password);

    const ops = [];
    (seed.categories || []).forEach((c) => ops.push({ col: 'categories', id: c.id, data: c }));
    (seed.tags || []).forEach((t) => ops.push({ col: 'tags', id: t.id, data: t }));
    (seed.media || []).forEach((m) => ops.push({ col: 'media', id: m.id, data: m }));
    (seed.roles || []).forEach((r) => ops.push({ col: 'roles', id: r.id, data: r }));
    (seed.posts || []).forEach((p) => ops.push({
        col: 'posts',
        id: p.id,
        data: { ...p, authorId: auth.localId }
    }));
    (seed.comments || []).forEach((c) => ops.push({ col: 'comments', id: c.id, data: c }));
    (seed.viewsDaily || []).forEach((v) => ops.push({ col: 'viewsDaily', id: v.date, data: v }));
    (seed.users || []).forEach((u) => {
        ops.push({ col: 'authorsPublic', id: u.id, data: { id: u.id, name: u.name, avatar: u.avatar, bio: u.bio || '' } });
    });

    // Preserve signed-in admin profile in authorsPublic
    const profileRes = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${auth.localId}`, {
        headers: { Authorization: `Bearer ${auth.idToken}` }
    });
    let adminName = 'Quản trị viên Edusoft';
    let adminAvatar = 'assets/images/blog/avatar-1.svg';
    let adminBio = 'Quản trị viên nội dung Edusoft Blog.';
    if (profileRes.ok) {
        const pJson = await profileRes.json();
        adminName = pJson?.fields?.name?.stringValue || adminName;
        adminAvatar = pJson?.fields?.avatar?.stringValue || adminAvatar;
        adminBio = pJson?.fields?.bio?.stringValue || adminBio;
    }
    ops.push({
        col: 'authorsPublic',
        id: auth.localId,
        data: { id: auth.localId, name: adminName, avatar: adminAvatar, bio: adminBio }
    });
    ops.push({ col: 'settings', id: 'global', data: seed.settings || {} });

    console.log(`Đang đẩy ${ops.length} documents (${(seed.categories || []).length} danh mục, ${(seed.posts || []).length} bài viết)...`);
    await commitWrites(projectId, auth.idToken, ops);
    console.log('Hoàn tất đẩy dữ liệu mẫu lên Cloud Firestore!');
}

main().catch((err) => {
    console.error('Lỗi:', err.message);
    process.exit(1);
});
