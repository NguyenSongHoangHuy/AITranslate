import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

test('Manual translation across tabs, three links, partial failure, resume and safe chapter display',async t=>{
  const dom = new JSDOM(readFileSync('index.html','utf8'));
  const original = globalThis.fetch;
  globalThis.document = dom.window.document;
  t.after(()=>{dom.window.close(); delete globalThis.document;globalThis.fetch=original;});
  const get = id=>document.getElementById(id);
  const reads = [];
  const catalogCalls = [];
  const translations = [];
  let fail = true, reviews = 0;
  globalThis.fetch = async (path,opts)=>{
    if(path==='/api/config') return Response.json({enabled:true});
    const {url,text,translation}=JSON.parse(opts.body);
    if(path==='/api/catalog') {
      catalogCalls.push(url);
      return Response.json({chapters:[1,2].map(n=>({label:'Chapter '+n,url:'https://example.org/'+n}))});
    }
    if(path==='/api/story'){
      reads.push(url);
      const n=url.split('/').at(-1);
      return Response.json({title:'Moon - Chapter '+n,text:'Chapter '+n+'\nBody '+n+'\nChapter 99\nExtra'});
    }
    if(path==='/api/extract') return Response.json({text,status:'ok'});
    if (translation) {
      reviews++;
      if (reviews===1) return Response.json({review:{error:'interrupted'}});
      const best = {score:85,criteria:{},issues:[],model:'test'};
      return Response.json({text:reviews===2?'Đã sửa':translation,
        review:{best,history:[best],warnings:[]}});
    }
    translations.push(text);
    if(text.includes('Body 3') && fail){
      fail=false;
      return Response.json({error:'wait',code:'GEMINI_QUOTA'},{status:429});
    }
    return Response.json({text:text.replace('Chapter','Chương'),model:'backup',fallback:translations.length===1,
      review:{history:[],warnings:[]}});
  };
  const {downloadJobs} = await import('./src/main.js');
  const wait = async expected=>{
    for(let i=0;i<120 && !get('status').textContent.includes(expected);i++)
      await new Promise(resolve=>setTimeout(resolve,20));
    assert.ok(get('status').textContent.includes(expected),get('status').textContent);
  };
  assert.equal(document.querySelectorAll('[role=tab]').length,5);
  assert.equal(document.querySelectorAll('[role=tab]')[1].id,'tab-merge');
  get('tab-merge').click();
  assert.equal(document.querySelector('.result').hidden,true);
  get('merge-url').value='https://example.org/first';
  get('merge-url').oninput();
  assert.equal(get('book-url').value,get('merge-url').value);
  get('merge-form').querySelector('button').click();
  assert.equal(get('load-catalog').disabled,true);
  await get('catalog-form').onsubmit({preventDefault(){}});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(catalogCalls,['https://example.org/first']);
  assert.equal(get('chapter-select').options.length,3);
  assert.equal(get('chapter-select').disabled,false);
  assert.equal(get('merge-source').textContent,'2 chương trong mục lục');
  assert.equal(get('merge-options').children.length,2);
  get('tab-catalog').click();
  assert.equal(document.querySelectorAll('#urls input[type=url]').length,3);
  assert.equal(get('catalog').hidden,false);
  const clipboard = {readText:async()=> ' https://example.org/book '};
  Object.defineProperty(dom.window.navigator,'clipboard',{value:clipboard});
  await get('paste-book').onclick();
  assert.equal(get('book-url').value,'https://example.org/book');
  assert.equal(get('merge-url').value,get('book-url').value);
  assert.equal(get('merge-options').children.length,0);
  clipboard.readText = async()=>{throw Error('denied')};
  await get('paste-book').onclick();
  assert.ok(get('paste-hint').textContent);
  assert.equal(get('book-url').value,'https://example.org/book');
  await get('catalog-form').onsubmit({preventDefault(){}});
  assert.deepEqual(catalogCalls,['https://example.org/first','https://example.org/book']);
  assert.equal(get('merge-options').children.length,2);
  assert.equal(get('resume').disabled,true);
  get('chapter-select').selectedIndex=2;
  get('chapter-select').onchange();
  assert.deepEqual(reads,[]);
  assert.equal(get('quality'),null);
  await get('resume').onclick();
  assert.equal(get('resume').textContent,'Tiếp tục');
  assert.equal(get('output').textContent,'');
  assert.equal(get('download').disabled,true);
  await get('resume').onclick();
  assert.deepEqual(reads,['https://example.org/2']);
  assert.match(get('model-warning').textContent,/dự phòng backup/);
  assert.equal(get('output').textContent,'Đã sửa');
  assert.equal(get('download-pdf'),null);
  assert.equal(downloadJobs()[0].output,get('output').textContent);
  assert.equal(reviews,2);
  assert.equal(get('reviews'),null);
  assert.doesNotMatch(get('status').textContent,/đánh giá/i);
  assert.equal(translations.length,1);
  assert.equal(get('download').disabled,false);
  get('clear-book').click();
  assert.equal(get('merge-url').value,'');
  assert.equal(get('merge-options').children.length,0);
  get('merge-url').value='https://example.org/old';
  get('merge-url').oninput();
  const pending = get('merge-form').onsubmit({preventDefault(){}});
  get('merge-url').value='';
  get('merge-url').oninput();
  await pending;
  assert.equal(get('merge-options').children.length,0);
  assert.equal(get('load-catalog').disabled,false);
  assert.equal(get('model-warning').textContent,'');
  assert.equal(get('book-url').value,'');
  assert.equal(get('chapter-select').disabled,true);
  assert.equal(get('output').textContent,'');
  assert.equal(get('resume').disabled,true);
  reads.length=translations.length=0;
  get('tab-urls').click();
  assert.equal(get('output').tagName,'ARTICLE');
  assert.equal(get('output').hasAttribute('contenteditable'),false);
  assert.equal(get('start'),null);
  const urls=[1,3,2].map(n=>'https://example.org/'+n);
  const paste=values=>get('url-1').onpaste({clipboardData:{getData:()=>values.join('\n')},preventDefault(){}});
  paste([...urls,'https://example.org/4']);
  assert.equal(get('url-1').value,'');
  paste([urls[0],urls[0]+'#duplicate']);
  assert.match(get('status').textContent,/trùng/);
  assert.equal(reads.length,0);
  paste(urls);
  assert.equal(get('resume').textContent,'Dịch');
  await new Promise(resolve=>setTimeout(resolve,1300));
  assert.equal(reads.length,0);
  get('resume').click();
  await wait('wait');
  assert.ok(get('status').classList.contains('quota'));
  assert.equal(get('resume').textContent,'Tiếp tục');
  assert.equal(get('download').disabled,false);
  assert.equal(get('download-pdf'),null);
  await get('resume').onclick();
  assert.deepEqual(reads,urls);
  assert.ok(!get('status').classList.contains('quota'));
  assert.deepEqual([...get('output').querySelectorAll('strong')].map(el=>el.textContent),['Chương 1','Chương 3','Chương 2']);
  const saved = get('output').textContent;
  assert.doesNotMatch(saved,/Extra/);
  get('tab-text').click();
  assert.equal(get('output').textContent,'');
  get('input').value='Previous';
  get('input').oninput();
  get('input').value='<img src=x>';
  get('input').oninput();
  assert.equal(get('resume').textContent,'Dịch');
  assert.ok(!translations.includes('<img src=x>'));
  get('resume').click();
  await wait('Đã dịch xong');
  assert.ok(!translations.includes('Previous'));
  assert.equal(get('output').textContent,'<img src=x>');
  assert.equal(get('output').querySelector('img'),null);
  get('tab-files').click();
  await get('file').onchange({target:{files:[new File(['Story'],'story.txt')]}});
  assert.equal(get('resume').textContent,'Dịch');
  assert.ok(!translations.includes('Story'));
  get('resume').click();
  assert.equal(get('resume').textContent,'Tạm dừng');
  get('resume').click();
  assert.equal(get('resume').textContent,'Tiếp tục');
  await get('resume').onclick();
  assert.equal(get('output').textContent,'Story');
  get('tab-urls').click();
  assert.equal(get('output').textContent,saved);
});


test('Vietnamese combining marks render and export as composed characters', async ()=>{
  const {normalizeVietnamese,asTxt}=await import('./src/translate.js');
  const expected = '"Ta từng thấy thứ gì đó tương tự rồi."';
  const broken = expected.normalize('NFD').replace('a\u0302\u0301','â \u0301').replace('o\u0302\u0300','ô\u200b\u0300');
  assert.equal(normalizeVietnamese(broken),expected);
  assert.equal(await asTxt(normalizeVietnamese(broken)).text(),expected);
  assert.equal(normalizeVietnamese('a  b\n\nChương 1'),'a  b\n\nChương 1');
});
