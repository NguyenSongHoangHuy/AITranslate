import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewTranslation} from './review.js';

const grade = (accuracy,critical=false)=>JSON.stringify({
  accuracy,critical,issues:[],completeness:20,fluency:15,address:10,terms:10,tone:10,spelling:5
});
async function simulate(...answers) {
  const result = {text:'原文'};
  let calls = 0;
  await reviewTranslation({run:async()=>({text:answers[calls++],model:'mock'})},'原文',result);
  assert.equal(calls,answers.length);
  return result;
}

test('always edits even at 100 and accepts an equal grade',async()=>{
  const result = await simulate(grade(30),'Bản sửa',grade(30));
  assert.equal(result.review.best.score,100);
  assert.equal(result.text,'Bản sửa');
});
test('a weaker edit does not replace a passing translation',async()=>{
  const result = await simulate(grade(20),'Bản sửa',grade(18));
  assert.equal(result.review.best.score,90);
  assert.equal(result.text,'原文');
});
test('clean accidental escaped dialogue and spelling regressions before rescoring',async()=>{
  const result = {text:'"Hoang đàng."'};
  const answers = [grade(30),'\\"Hoang dàng!\\"',grade(30)];
  await reviewTranslation({run:async()=>({text:answers.shift()})},'Wasteful!',result);
  assert.equal(result.text,'"Hoang đàng!"');
});
test('rejects critical grades even above threshold and stops at 90',async()=>{
  const result = await simulate(grade(29,true),'Bản sửa',grade(20));
  assert.equal(result.text,'Bản sửa');
  assert.equal(result.review.original,'原文');
  assert.deepEqual(result.review.warnings,[]);
});
test('retains best version after two revisions',async()=>{
  const result = await simulate(grade(1),'A',grade(15),'B',grade(7));
  assert.equal(result.text,'A');
  assert.equal(result.review.best.score,85);
});
test('invalid grades never replace the translation',async()=>{
  const result = await simulate(grade(1),'A',grade(31));
  assert.ok(result.review.error);
  assert.equal(result.text,'原文');
});

