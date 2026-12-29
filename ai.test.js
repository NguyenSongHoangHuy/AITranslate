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
  const calls = [], delays = [];
  let clock = 0;
  const ai = createTranslator({models:['a','b'],key:'test',now:()=>clock,delay:async ms=>{
    delays.push(ms);
    clock+=ms;
  },request:async (url, options)=>{
    calls.push([url.split('/').pop().split(':')[0],JSON.parse(options.body).contents[0].parts[0].text]);
    const status = codes.shift();
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'dịch'}]}}]},
      {status,headers:{'retry-after':'10'}});
  }});
  return {calls,delays,run:ai.run,advance:(ms=10001)=>clock+=ms};
}
test('503 retries the same part, switches models and restores priority after cooldown',async()=>{
  const m=mock([503,503,503,200,200,200]);
  assert.equal((await m.run('part')).fallback,true);
  assert.deepEqual(m.delays,[3000,6000]);
  assert.deepEqual(m.calls,[['a','part'],['a','part'],['a','part'],['b','part']]);
  assert.equal((await m.run('next')).model,'b');
  m.advance(30000);
  assert.equal((await m.run('last')).model,'a');
});
test('503 recovers without fallback',async()=>{
  const m=mock([503,200]);
  assert.equal((await m.run('part')).fallback,false);
  assert.deepEqual(m.delays,[3000]);
});
test('503 and quota errors are distinguished and resume at earliest retry',async()=>{
  for(const mixed of [true,false]){
    const m=mock([503,503,503,...(mixed?[429]:[503,503,503]),200]);
    const result=await m.run('part');
    assert.equal(result.code,'GEMINI_UNAVAILABLE');
    assert.equal(result.error.includes('429'),mixed);
    assert.equal(result.wait,mixed?10:21);
    m.advance(result.wait*1000);
    assert.equal((await m.run('part')).model,mixed?'b':'a');
  }
});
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
