// Mirror the built SPA under dist/admin/ so the /admin/-prefixed URLs the
// HTML references (base: '/admin/' in vite.config.js) resolve as real files
// on static hosts that serve dist/ from the domain root (Render static site)
// without any rewrite rules. The originals stay in place, so the Docker/nginx
// deployment (which strips the /admin/ prefix before serving) is unaffected.
import { cpSync, copyFileSync, mkdirSync } from 'node:fs';

const distIndex = new URL('../dist/index.html', import.meta.url);
const distAssets = new URL('../dist/assets/', import.meta.url);
const adminDir = new URL('../dist/admin/', import.meta.url);
const adminCallbackDir = new URL('../dist/admin/auth-callback/', import.meta.url);

mkdirSync(adminDir, { recursive: true });
cpSync(distAssets, new URL('../dist/admin/assets/', import.meta.url), { recursive: true });
copyFileSync(distIndex, new URL('../dist/admin/index.html', import.meta.url));

// Google sign-in lands on /admin/auth-callback#token=... — serve the SPA there
// even if the host's SPA-fallback rewrite is ever removed.
mkdirSync(adminCallbackDir, { recursive: true });
copyFileSync(distIndex, new URL('../dist/admin/auth-callback/index.html', import.meta.url));

console.log('postbuild: mirrored index.html + assets/ under dist/admin/');
