import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import * as docx from 'docx';
import {unzipSync} from 'fflate';
import {asWord} from './src/word.js';
import {catalogEntries,matchChapter,planVolumes,volumeJobs,readWord,setupMerge} from './src/merge.js';

const entries = catalogEntries(Array.from({length:112},(_,i)=>({label:'Chương '+(i+1)+' · Title '+(i+1)})));
const row = number=>({number,include:true,heading:'Chương '+number+': Mùa đông',lines:['Tuyết rơi.']});
test('volume numbers are stable for partial, unordered and non-contiguous selections',()=>{
  const rows = Array.from({length:51},(_,i)=>row(51-i));
  const plan = planVolumes([row(101),...rows],entries);
  assert.deepEqual([...plan.volumes.keys()],[1,2,3]);
  assert.equal(plan.volumes.get(1).length,50);
  assert.equal(plan.volumes.get(1)[0].number,1);
  assert.deepEqual(plan.gaps,['52–100']);
  assert.throws(()=>volumeJobs(rows));
  assert.equal(planVolumes([row(51),row(51),row(113)],entries).errors.length,2);
  assert.equal(matchChapter('Title 51',entries),51);
  assert.equal(matchChapter('Không rõ',entries),0);
});

test('Word round trip keeps one title, linked contents and 50 chapters',async t=>{
  const dom = new JSDOM();
  t.after(()=>dom.window.close());
  const jobs = volumeJobs(Array.from({length:50},(_,i)=>row(i+1)));
  const blob = await asWord(jobs,docx,{title:'Truyện Việt',number:1});
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const xml = new TextDecoder().decode(unzipSync(bytes)['word/document.xml']);
  assert.equal(xml.match(/Truyện Việt/g).length,1);
  assert.equal(xml.match(/w:anchor="chapter_/g).length,50);
  assert.equal(xml.match(/<w:bookmarkStart /g).length,50);
  const chapters = readWord(bytes,unzipSync,dom.window.DOMParser);
  const translated = await asWord([{output:'Tên sách\nĐêm đông\nTuyết rơi.',headingIndex:1,catalogNumber:51}],docx);
  const [untitled] = readWord(new Uint8Array(await translated.arrayBuffer()),unzipSync,dom.window.DOMParser);
  assert.equal(untitled.catalogNumber,51);
  assert.equal(chapters.length,50);
  assert.equal(chapters[0].title,'Truyện Việt');
  assert.equal(chapters[49].heading,row(50).heading);
  assert.deepEqual(chapters[0].lines,['Tuyết rơi.']);
});

test('merge panel reads multiple Word files, blocks duplicates and downloads correct volume',async t=>{
  const dom = new JSDOM(readFileSync('index.html','utf8'));
  globalThis.document = dom.window.document;
  globalThis.DOMParser = dom.window.DOMParser;
  t.after(()=>{delete globalThis.document;delete globalThis.DOMParser;dom.window.close();});
  const get = id=>document.getElementById('merge-'+id);
  const merge = setupMerge(async()=>({unzipSync}),async()=>docx);
  merge.useCatalog('https://example.org',entries);
  const files = [];
  for (const numbers of [[51,50],[51]]) {
    const blob = await asWord(numbers.map(n=>({output:'Tên sách\nChương '+n+': Đông\nThân bài.'})),docx);
    files.push(new File([blob],numbers.join('-')+'.docx'));
  }
  await get('files').onchange({target:{files}});
  assert.match(get('status').textContent,/Trùng chương 51/);
  assert.equal(get('volumes').children.length,0);
  get('rows').querySelectorAll('input[type=checkbox]')[2].click();
  assert.equal(get('volumes').children.length,2);
  let filename;
  dom.window.HTMLAnchorElement.prototype.click = function(){filename=this.download;};
  t.mock.method(globalThis,'setTimeout',fn=>{fn();});
  await get('volumes').querySelectorAll('button')[1].onclick();
  assert.equal(filename,'Tên sách - Tập 2.docx');
  get('title').value = 'Tên đã sửa';
  const number = get('rows').querySelector('input[type=number]');
  number.value = '49';
  number.oninput();
  await get('files').onchange({target:{files:[await chapter('Tên sách',52)]}});
  assert.equal(get('rows').children.length,4);
  assert.equal(get('rows').querySelector('input[type=number]').value,'49');
  assert.equal(get('rows').querySelectorAll('input:checked').length,3);
  assert.equal(get('title').value,'Tên đã sửa');
  get('clear').click();
  assert.equal(get('rows').children.length,0);
  assert.equal(get('volumes').children.length,0);
  assert.equal(get('title').value,'');
  assert.equal(get('status').textContent,'');
  assert.equal(get('url').value,'https://example.org');
  assert.equal(get('options').children.length,entries.length);

  const story = "Trash of the Count's Family";
  async function chapter(title,n) {
    const blob = await asWord([{output:title+'\nChương '+n+': Đông\nThân bài.'}],docx);
    return new File([blob],n+'.docx');
  }
  const first = await chapter(story+' [Complete]',1);
  const second = await chapter(story+' [Hoàn thành]',2);
  await get('files').onchange({target:{files:[first]}});
  await get('files').onchange({target:{files:[second]}});
  assert.equal(get('status').textContent,'');
  assert.match(get('volumes').textContent,/2\/50/);
  await get('volumes').querySelector('button').onclick();
  assert.equal(filename,story+' [Complete] - Tập 1.docx');
  get('clear').click();
  await get('files').onchange({target:{files:[first,await chapter('Truyện khác [Hoàn thành]',2)]}});
  assert.match(get('status').textContent,/Tên truyện khác nhau/);
  assert.equal(get('volumes').children.length,0);
});
