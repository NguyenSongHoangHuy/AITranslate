import { chapterSource, formatChapter } from './chapter.js';
import { readFileSync } from 'node:fs';

const prompt = readFileSync(new URL('./prompts/story-extraction.txt', import.meta.url), 'utf8').replace(/^\uFEFF/, '');

const choices = {
  type:'ARRAY', items:{type:'OBJECT',properties:{
    id:{type:'INTEGER'}, fragments:{type:'ARRAY',items:{type:'STRING'}, minItems:1}
  },required:['id']}
};
const responseSchema = {
  type:'OBJECT',
  properties:{
    book_title:{type:'STRING',nullable:true}, chapter_title:{type:'STRING',nullable:true},
    story:choices, notes:choices, review_ids:{type:'ARRAY',items:{type:'INTEGER'}},
    status:{type:'STRING',enum:['ok','partial','ambiguous','blocked','not_found']}
  },
  required:['book_title','chapter_title','story','notes','review_ids','status']
};

export async function selectStory(ai, page) {
  const response = await ai.run(JSON.stringify(page), {prompt, json:true, responseSchema});
  if (response.error) throw new Error(response.error,{cause:response});
  return validateSelection(response, page);
}

function validateSelection(response, page) {
  const selection = JSON.parse(response.text);
  const {status, story, notes, review_ids} = selection;
  if (!['ok','blocked','not_found','partial','ambiguous'].includes(status) ||
      ![story,notes,review_ids].every(Array.isArray) ||
      (status === 'ok' && (!story.length || review_ids.length)) ||
      (['blocked','not_found'].includes(status) && story.length))
    throw Error('Trạng thái không hợp lệ');
  const positions = new Map(page.blocks.map((block,i) => [block.id,i]));
  if (review_ids.some(id => !positions.has(id))) throw Error('ID cần xem lại không tồn tại');
  const used = new Map();
  function restore(items) {
    let last = -1;
    return items.flatMap(({id,fragments}) => {
      const index = positions.get(id);
      if (index === undefined || index <= last) throw Error('ID sai, trùng hoặc đảo thứ tự');
      last = index;
      const source = page.blocks[index].text;
      const pieces = fragments === undefined ? [source] : fragments;
      if (!Array.isArray(pieces) || !pieces.length) throw Error('Danh sách trích đoạn trống');
      const ranges = used.get(id) || [];
      used.set(id,ranges);
      let offset = 0;
      return pieces.map(piece => {
        if (typeof piece !== 'string' || !piece.trim()) throw Error('Trích đoạn rỗng');
        const start = source.indexOf(piece, offset);
        offset = start + piece.length;
        if (start < 0 || ranges.some(([a,b]) => start < b && offset > a))
          throw Error('Trích đoạn sai hoặc trùng');
        ranges.push([start,offset]);
        return source.slice(start,offset);
      });
    }).join('\n\n');
  }
  const source = [page.page_title, ...page.blocks.map(block => block.text)];
  function heading(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 300 || /[\r\n]/.test(value)) return null;
    return source.some(line => line?.includes(value.trim())) ? value.trim() : null;
  }
  return {status, text:restore(story), notes:restore(notes), model:response.model,
    book_title:heading(selection.book_title), chapter_title:heading(selection.chapter_title)};
}

export async function filterChapter(ai, {text, title}) {
  if (typeof text !== 'string' || !text.trim() || text.length > 60000)
    throw Error('Mỗi lần lọc tối đa 60.000 ký tự. Hãy chọn từng chương.');
  const {content,headings} = chapterSource(text, typeof title === 'string' ? title : '');
  const blocks = content
    .map((line,id) => ({id, text:line}));
  if (blocks.length > 1800) throw Error('Hãy chia thành các phần dưới 1.800 dòng.');
  const page_title = typeof title === 'string' ? title.slice(0,300) : '';
  const page = {page_title, url:'', blocks};
  let result;
  try {
    result = await selectStory(ai, page);
  } catch (error) {
    if (!(error instanceof SyntaxError) && !/^(Trích đoạn|ID |Trạng thái|Danh sách trích)/.test(error.message)) throw error;
    const retry = await ai.run(JSON.stringify(page), {
      prompt:prompt + '\nLần chọn trước không khớp dữ liệu. Kiểm tra từng ID. Chỉ dùng fragments nếu có cả quảng cáo và truyện trên cùng dòng. Không chép văn bản từ ID khác.',
      json:true, responseSchema
    });
    if (retry.error) throw new Error(retry.error,{cause:retry});
    result = validateSelection(retry,page);
  }
  if (headings.length) [result.book_title,result.chapter_title] = headings;
  result.text = formatChapter(result);
  return result;
}



