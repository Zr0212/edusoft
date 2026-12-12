/**
 * EduSoft Blog & CMS - Firebase Compat SDK Client Bridge
 * Initializes primary Firebase App (Auth + Firestore + optional Storage)
 * and Secondary App (for creating staff users without signing out Admin).
 */
(function initFirebaseClient(globalScope) {
    'use strict';

    const Config = (typeof module !== 'undefined' && module.exports)
        ? require('./firebase-config.js')
        : globalScope.EduFirebaseConfig;

    let primaryApp = null;
    let secondaryApp = null;

    function isAvailable() {
        return Boolean(
            Config &&
            Config.enabled &&
            typeof window !== 'undefined' &&
            globalScope.firebase &&
            typeof globalScope.firebase.initializeApp === 'function'
        );
    }

    function ensurePrimary() {
        if (!isAvailable()) return null;
        if (primaryApp) return primaryApp;
        const fb = globalScope.firebase;
        const existing = fb.apps.find((a) => a.name === '[DEFAULT]');
        primaryApp = existing || fb.initializeApp(Config.firebaseConfig);
        return primaryApp;
    }

    function getAuth() {
        const app = ensurePrimary();
        return app ? app.auth() : null;
    }

    function getDb() {
        const app = ensurePrimary();
        return app ? app.firestore() : null;
    }

    function getStorage() {
        if (!Config || !Config.useStorage) return null;
        const app = ensurePrimary();
        if (!app || typeof app.storage !== 'function') return null;
        return app.storage();
    }

    function getSecondaryAuth() {
        if (!isAvailable()) return null;
        const fb = globalScope.firebase;
        if (!secondaryApp) {
            const existing = fb.apps.find((a) => a.name === 'EduSoftSecondary');
            secondaryApp = existing || fb.initializeApp(Config.firebaseConfig, 'EduSoftSecondary');
        }
        return secondaryApp.auth();
    }

    function increment(n = 1) {
        return globalScope.firebase.firestore.FieldValue.increment(n);
    }

    const api = {
        Config,
        isAvailable,
        getAuth,
        getDb,
        getStorage,
        getSecondaryAuth,
        increment
    };

    globalScope.EduFirebase = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : window);
