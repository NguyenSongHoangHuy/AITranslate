import test from 'node:test';
import assert from 'node:assert/strict';
import { extract, readStory } from './story.js';
import { sample, translate, asTxt } from './src/translate.js';

test('Tách chương, bỏ điều hướng và bình luận', () => {
  const html = '<h1>Chương 1</h1><main>Menu<div class="chapter-content"><p>Trời mưa.</p><p>Đêm xuống.</p><nav>Next</nav><div class="comments">Spam</div></div></main>';
  assert.deepEqual(extract(Buffer.from(html)), {title:'Chương 1', text:'Trời mưa.\n\nĐêm xuống.'});
});
test('Không nhận địa chỉ IP hoặc file cục bộ', () => {
  for (const link of ['http://127.0.0.1','file:///abc','http://[::1]']) assert.throws(() => readStory(link));
});
test('Tải mẫu UTF-8 và giữ đoạn', async () => {
  assert.equal(await asTxt(await translate(sample)).text(), 'Xin chào\n\nCảm ơn\n\nChúc bạn một ngày tốt lành!');
  await assert.rejects(translate('Hello\nUnknown'));
});
