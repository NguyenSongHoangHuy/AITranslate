import test from 'node:test';
import assert from 'node:assert/strict';
import {filterChapter} from './extraction.js';
import {chapterSource, formatChapter} from './chapter.js';

test('Only current chapter with both headings, no comments or counters',async()=>{
  const title = 'Nightfall - Chapter 1 Prologue';
  const text = 'Webnovel.com\nNightfall\nChương 1: Prologue 23\nRain.\n 1\nWind.\nBÌNH LUẬN\nbình luận của 6\nGreat!\nChương 2: Dawn\nDaylight.\nbình luận đoạn văn';
  const ai = {run:async raw=>{
    const {blocks} = JSON.parse(raw);
    assert.deepEqual(blocks.map(b=>b.text),['Rain.','Wind.']);
    return {text:JSON.stringify({status:'ok',story:[{id:0},{id:1}],notes:[],review_ids:[]})};
  }};
  const result = await filterChapter(ai,{title,text});
  assert.equal(result.text,'Nightfall\n\nChapter 1 Prologue\n\nRain.\n\nWind.');
});
test('Preserve fictional comments and standalone numbers',()=>{
  assert.deepEqual(chapterSource('She read the comments.\n 1\n[System: Comments enabled]').content,
    ['She read the comments.','1','[System: Comments enabled]']);
});
test('Never duplicate headings or include notes',()=>{
  assert.equal(formatChapter({book_title:'A',chapter_title:'B',text:'A\n\nB\n\nC',notes:'D'}),'A\n\nB\n\nC');
  assert.equal(formatChapter({book_title:'A',text:''}),'');
});

import {detectChapters} from './chapter.js';
test('Limit, comment boundaries, consecutive chapters and missing chapter',()=>{
  const input = Array.from({length:7},(_,i)=>'Chương '+(i+1)+': Tên\nĐoạn '+i+'\nBÌNH LUẬN\nSpam').join('\n');
  const all = detectChapters(input,'Book - Chapter 2 Title',12);
  assert.deepEqual(all.map(c=>c.number),[2,3,4,5,6]);
  assert.ok(all.every(c=>!c.text.includes('Spam')));
  assert.equal(detectChapters(input,'',2).length,2);
  assert.equal(detectChapters(input.replace('Chương 3','Chương 9')).length,2);
  assert.equal(detectChapters('Chapter 1\nHello\nChapter 1\nHello\nChapter 2\nWorld').length,2);
});
test('Chapter list round trips through plain text',()=>{
  const text = 'Book\nChapter 1\nOne\nChapter 2\nTwo';
  const chapters = detectChapters(text);
  assert.equal(chapters[0].text,'Book\n\nChapter 1\n\nOne');
  assert.equal(chapters[1].text,'Chapter 2\n\nTwo');
  assert.equal(detectChapters('Sample')[0].text,'Sample');
});
