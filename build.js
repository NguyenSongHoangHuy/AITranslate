import { cp, mkdir } from 'node:fs/promises';

await mkdir('public', { recursive: true });

await cp('index.html', 'public/index.html');
await cp('node_modules/docx/dist/index.mjs', 'public/docx.js');
await cp('node_modules/fflate/esm/browser.js','public/fflate.js');

await cp('src', 'public/src', {
    recursive: true
});

await cp(
    'reader-extension/chapters.js',
    'public/chapter.js'
);

await cp(
    'node_modules/@fontsource/be-vietnam-pro',
    'public/fonts',
    { recursive: true }
);

console.log('Build completed successfully.');
