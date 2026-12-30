import test from 'node:test';
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {buildServer,createGeminiClients} from './server.js';
import vercelHandler from './api/config.js';
import {createTranslator} from './ai.js';
import {asTxt} from './src/translate.js';

test('Gemini clients isolate cooldowns and use the optional review key',async()=>{
  const env = {GEMINI_API_KEY:'one',GEMINI_API_KEY_2:'two',GEMINI_MODELS:'a,b'};
  const calls = [];
  const request = async (url,opts)=>{
    calls.push([opts.headers['x-goog-api-key'],url.split('/').at(-1).split(':')[0]]);
    if (calls.length===1) return Response.json({error:{}},{status:429,headers:{'retry-after':'60'}});
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'ok'}]}}]});
  };
  const clients = createGeminiClients(env,request);
  await clients.ai.run('test');
  await clients.reviewer.run('test');
  await createGeminiClients({...env,REVIEW_MODEL:'c'},request).reviewer.run('test');
  assert.deepEqual(calls,[['one','a'],['one','b'],['two','a'],['two','c']]);
  const single = createGeminiClients({...env,GEMINI_API_KEY_2:' '},request);
  assert.equal(single.ai,single.reviewer);
});

test('exports an HTTP server for Vercel API routes',()=>{
  assert.equal(typeof vercelHandler.emit,'function');
});

for (const status of [429,503]) test('Gemini '+status+' applies to extraction and translation',async t=>{
  let calls=0;
  const ai=createTranslator({key:'mock',models:['a','b'],now:()=>0,delay:async()=>{},request:async()=>{
    calls++;
    return Response.json({error:{details:[{violations:[{quotaMetric:'generate_content_free_tier_requests'}]}]}},
      {status,headers:{'retry-after':'30'}});
  }});
  const server=buildServer(ai);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  for(const path of ['extract','translate']){
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'Snow fell.'})
    });
    const data=await r.json();
    assert.equal(r.status,status,JSON.stringify(data));
    assert.equal(r.headers.get('retry-after'),'30');
    assert.equal(data.code,status===429?'GEMINI_QUOTA':'GEMINI_UNAVAILABLE');
    assert.match(data.error,status===429?/2 mô hình.*miễn phí/:/503/);
    assert.equal(calls,status===429?2:6);
  }
});

test('HTML -> extraction -> translation -> UTF-8',async t=>{
  const ai = createTranslator({key:'mock',models:['fake'],request: async (_,options)=>{
    const body = JSON.parse(options.body);
    const input = body.contents[0].parts[0].text;
    let text;
    if (body.generationConfig) {
      assert.equal(JSON.parse(input).blocks[1].text,'Snow fell.');
      text = JSON.stringify({status:'ok',story:[{id:1}],notes:[],review_ids:[]});
    } else {
      assert.equal(input,'Snow fell.');
      text = 'Tuyết rơi.';
    }
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
  }});
  const server = buildServer(ai, async url => ({title:url,text:'Sample',reader:'firecrawl'}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const root = 'http://127.0.0.1:'+server.address().port;
  async function post(path,data) {
    const r = await fetch(root+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:root},body:JSON.stringify(data)});
    assert.equal(r.status,200);
    return r.json();
  }
  assert.match(await (await fetch(root)).text(),/id="tab-urls"/);
  assert.equal((await fetch(root+'/.env')).status,404);
  for (const weight of [400,700]) {
    const css = await (await fetch(root+'/fonts/'+weight+'.css')).text();
    assert.match(css,/be-vietnam-pro-vietnamese/);
    for (const [,file] of css.matchAll(/url\(\.\/(.+?\.woff2)\)/g)) {
      const font = await fetch(root+'/fonts/'+file);
      assert.equal(font.headers.get('content-type'),'font/woff2');
      assert.equal(Buffer.from(await font.arrayBuffer()).toString('ascii',0,4),'wOF2');
    }
  }
  const link = await post('story',{url:'https://example.org/chapter'});
  assert.equal(link.reader,'firecrawl');
  assert.equal(link.title,'https://example.org/chapter');
  const page = await post('html',{html:'<article><p>Menu</p><p>Snow fell.</p><script>bad()</script></article>'});
  assert.equal(page.text,'Menu\n\nSnow fell.');
  const selection = await post('extract',page);
  const translation = await post('translate',selection);
  assert.equal(await asTxt(translation.text).text(),'Tuyết rơi.');
});

test('Vercel API accepts same-origin HTTPS requests only',async t=>{
  const previousVercel = process.env.VERCEL;
  process.env.VERCEL = '1';
  t.after(()=>{
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
  });
  const server = buildServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const root = 'http://127.0.0.1:'+server.address().port;
  const request = origin => new Promise((resolve,reject)=>{
    const req = httpRequest(root+'/api/html',{
      method:'POST',
      headers:{
        'Content-Type':'application/json',
        Host:'aitranslate.vercel.app',
        Origin:origin
      }
    },res=>{
      res.resume();
      res.on('end',()=>resolve(res.statusCode));
    });
    req.on('error',reject);
    req.end(JSON.stringify({html:'<p>Xin chào</p>'}));
  });
  assert.equal(await request('https://aitranslate.vercel.app'),200);
  assert.equal(await request('https://attacker.example'),403);
});




