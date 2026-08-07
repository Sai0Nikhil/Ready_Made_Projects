// Mirror the built SPA at dist/get-in-touch/ so the public /get-in-touch page
// resolves as a real file on static hosts (Render static site) even without
// the '/* -> /index.html' SPA rewrite rule. The original index.html stays at
// the dist root, so the Docker/nginx deployment (try_files SPA fallback) is
// unaffected. Same pattern as frontend-admin/scripts/postbuild.js.
import { copyFileSync, mkdirSync } from 'node:fs';

const distIndex = new URL('../dist/index.html', import.meta.url);
const contactDir = new URL('../dist/get-in-touch/', import.meta.url);

mkdirSync(contactDir, { recursive: true });
copyFileSync(distIndex, new URL('../dist/get-in-touch/index.html', import.meta.url));

console.log('postbuild: mirrored index.html under dist/get-in-touch/');
