import test from 'node:test';
import assert from 'node:assert/strict';
import {readCatalog, readFirecrawl, parsePage} from './reader.js';
test('WebNovel catalog uses the book ID and deduplicates links',async()=>{
  const html = '<li data-cid="7"><a href="/read/7"><i class="_num">1</i><strong>Prologue</strong></a></li>';
  for (const link of ['https://www.webnovel.com/vi/book/title_123',
    'https://m.webnovel.com/vi/book/暖风不及你情深_123?from=share',
    'https://m.webnovel.com/vi/book/title-%5Bcomplete%5D_123']) {
  const result = await readCatalog(link,(_,opts)=>{
    assert.equal(JSON.parse(opts.body).url,'https://www.webnovel.com/vi/book/123/catalog');
    return Response.json({data:{html:html+html}});
  },'test');
  assert.deepEqual(result.chapters,[{label:'Chương 1 · Prologue',url:'https://www.webnovel.com/read/7'}]);
  }
});
const url = 'https://example.org/story';
test('Read rendered HTML, deduplicate chapter heading and omit comments',async()=>{
  const html = '<div class="chapter_content"><div class="cha-tit"><h1>Chương 2: Rain</h1></div><p>One.</p><p>Two.</p></div><p>Comments</p>';
  const result = await readFirecrawl(url,async (endpoint,opts)=>{
    assert.equal(endpoint,'https://api.firecrawl.dev/v2/scrape');
    assert.equal(JSON.parse(opts.body).actions,undefined);
    return Response.json({data:{html,metadata:{title:'Rain - Moon - WebNovel'}}});
  },'mock');
  assert.equal(result.title,'Moon - Chương 2: Rain');
  assert.equal(result.text,'Chương 2: Rain\n\nOne.\n\nTwo.');
  assert.throws(()=>parsePage(html,{statusCode:403}));
});




test('Use chapter h1 instead of book h2 and exclude comment counters',()=>{
  const html = '<div class="chapter_content"><h2>Moon</h2><div class="cha-tit"><h1>Chương 1: Rain</h1><i class="j_para_comment_count">23</i></div><p>One.</p></div>';
  const result = parsePage(html,{title:'Rain - Moon - WebNovel'});
  assert.equal(result.title,'Moon - Chương 1: Rain');
  assert.equal(result.text,'Chương 1: Rain\n\nOne.');
});

test('Reject invalid URLs and missing Firecrawl key before making requests',async()=>{
  const send = ()=>assert.fail('Unexpected request');
  for (const link of ['http://localhost','http://127.0.0.1','https://u:p@example.com','file:///x'])
    await assert.rejects(readFirecrawl(link,send,'mock'),/công khai/);
  await assert.rejects(readFirecrawl(url,send,''),/FIRECRAWL_API_KEY/);
});
