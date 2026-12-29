import { cp, mkdir } from 'node:fs/promises';

await mkdir('public', { recursive: true });

await cp('index.html', 'public/index.html');
await cp('node_modules/docx/dist/index.mjs', 'public/docx.js');
for (const file of ['pdfmake.min.js','vfs_fonts.js'])
  await cp('node_modules/pdfmake/build/'+file,'public/'+file);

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
