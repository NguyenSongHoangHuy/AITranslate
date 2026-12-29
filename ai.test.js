import test from 'node:test';
import assert from 'node:assert/strict';
import {createTranslator,translatePart} from './ai.js';
import {splitText} from './src/translate.js';

test('dịch có ngữ cảnh, cập nhật thuật ngữ và giữ riêng bản dịch',async()=>{
  const term = {source:'Count',target:'Bá tước'};
  const ai = createTranslator({key:'test',models:['mock'],request:async (_,options)=>{
    const body = JSON.parse(options.body);
    const rules = body.systemInstruction.parts[0].text;
    for (const heading of ['VĂN PHONG','XƯNG HÔ','RÀ SOÁT NỘI BỘ']) assert.ok(rules.includes(heading));
    const input = JSON.parse(body.contents[0].parts[0].text);
    assert.equal(input.previous.length,800);
    assert.equal(input.source,'The Count came.');
    assert.equal(input.glossary[0].source,'Count');
    const text = JSON.stringify({text:'Bá tước đã đến.',glossary:[term]});
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
  }});
  const result = await translatePart(ai,'The Count came.',{
    previous:'a'.repeat(900),glossary:[{source:'Count',target:'bá tước'}]
  });
  assert.equal(result.text,'Bá tước đã đến.');
  assert.deepEqual(result.glossary,[term]);
  assert.equal((await translatePart({run:async()=>({wait:5})},'test',{})).wait,5);
});

function mock(codes) {
  const calls = [];
  let clock = 0;
  const ai = createTranslator({models:['a','b'],key:'test',now:()=>clock,request:async (url, options)=>{
    calls.push([url.split('/').pop().split(':')[0],JSON.parse(options.body).contents[0].parts[0].text]);
    const status = codes.shift();
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'dịch'}]}}]},
      {status,headers:{'retry-after':'10'}});
  }});
  return {calls,run:ai.run,advance:()=>clock+=10001};
}
test('429 retries same chunk and sticks to next model',async()=>{
  const m = mock([200,429,200,200]);
  assert.equal((await m.run('1')).fallback,false);
  assert.deepEqual((await m.run('2')).skipped,['a']);
  assert.equal((await m.run('3')).fallback,true);
  assert.deepEqual(m.calls,[['a','1'],['a','2'],['b','2'],['b','3']]);
});
test('all limited, wait and resume',async()=>{
  const m = mock([429,429,200]);
  assert.equal((await m.run('1')).wait,10);
  assert.equal((await m.run('1')).wait,10);
  assert.equal(m.calls.length,2);
  m.advance();
  assert.equal((await m.run('1')).model,'a');
});
test('invalid key does not rotate',async()=>{
  const m = mock([403]);
  await assert.rejects(m.run('1'),/403/);
  assert.equal(m.calls.length,1);
});
test('split preserves paragraphs and Unicode',()=>{
  const text = 'a'.repeat(4999)+'🌿\n\n'+'b'.repeat(8000);
  const parts = splitText(text);
  assert.ok(parts.every(p=>p.text.length<=5000 && p.text.isWellFormed()));
  assert.equal(parts.map(p=>p.text+p.separator).join(''),text);
});
