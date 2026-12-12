/**
 * EduSoft Blog & CMS - Firebase Configuration
 * Project: edusoft-55764
 */
(function initFirebaseConfig(globalScope) {
    'use strict';

    const config = {
        enabled: true,
        useStorage: false, // False = luu anh nen truc tiep tren Firestore (mien phi 100% goi Spark); dat true neu da bat Firebase Storage
        bootstrapAdminUid: 'ay1uP7BaE0NyagnuRfdw1JzWNoq1',
        firebaseConfig: {
            apiKey: 'AIzaSyAUnYDDgTzeCEbtweocirU6Wsj3GHLOmHk',
            authDomain: 'edusoft-55764.firebaseapp.com',
            projectId: 'edusoft-55764',
            storageBucket: 'edusoft-55764.firebasestorage.app',
            messagingSenderId: '1089736235969',
            appId: '1:1089736235969:web:98b71f7e9fe8708d10ed40',
            measurementId: 'G-9Z0XJF6F0S'
        }
    };

    globalScope.EduFirebaseConfig = config;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = config;
    }
})(typeof globalThis !== 'undefined' ? globalThis : window);
