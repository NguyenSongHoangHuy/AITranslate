import test from 'node:test';
import assert from 'node:assert/strict';
import pdfMake from 'pdfmake/build/pdfmake.min.js';
import fonts from 'pdfmake/build/vfs_fonts.js';
import {pdfLayout} from './src/word.js';

test('PDF giữ tên truyện một lần và ngắt trang giữa hai chương',async()=>{
  pdfMake.addVirtualFileSystem(fonts);
  const layout = pdfLayout([1,2].map(n=>({output:'Truyện Việt\nChương '+n+'\nTuyết rơi.'})));
  assert.deepEqual(layout.content.map(p=>p.fontSize),[22,16,13,16,13]);
  assert.equal(layout.content[3].pageBreak,'before');
  assert.equal(layout.content[2].alignment,'left');
  assert.equal(layout.content[2].leadingIndent ?? 0,0);
  assert.equal(layout.content[4].text,'Tuyết rơi.');
  const pdf = await pdfMake.createPdf(layout).getBlob();
  const bytes = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
  assert.ok(bytes.startsWith('%PDF-'));
  assert.equal(bytes.match(/\/Type \/Page\b/g).length,2);
});
