export function chapterSource(text, title = '') {
  const raw = text.split(/\r?\n/);
  const paragraphCounters = raw.some(s => /^Webnovel\.com$/i.test(s.trim())) &&
    raw.some(s => /^(?:bình luận đoạn văn|paragraph comments)$/i.test(s.trim()));
  const lines = raw.filter(s => !paragraphCounters || !/^ \d{1,4}$/.test(s))
    .map(s => s.trim()).filter(Boolean);
  const chapter = /^(?:chương|chapter|chap\.?|capítulo)\s*\d+\b|^第[零一二三四五六七八九十百千万\d]+[章話回]/iu;
  const heading = title.match(/^(.+?)\s+[-–—|/]\s+((?:chapter|chương|chap\.?)\s*\d+\b.*)$/iu);
  const number = heading?.[2].match(/\d+/)?.[0];
  const first = lines.findIndex(line => chapter.test(line) && line.length < 200 &&
    (!number || line.match(/\d+/)?.[0] === number));
  const footer = /^(?:bình luận|comments?|reader comments|phản hồi|đánh giá|评论|評論|コメント)(?:\s*(?:của\s*)?[:(（]?\s*\d+\s*[)）]?)?$/iu;
  const end = lines.findIndex((line,i) => {
    if (i <= Math.max(first,0)) return false;
    if (first >= 0 && chapter.test(line) && line.length < 200 && i > first + 1) return true;
    if (!footer.test(line)) return false;
    return first >= 0 || lines.slice(i+1,i+5).some(s=>footer.test(s) || /^(?:reply|trả lời|bình chọn|like|thích|\d+ (?:giờ|phút|ngày) trước)$/iu.test(s));
  });
  const content = lines.slice(first >= 0 && heading ? first+1 : 0,end < 0 ? undefined : end);
  return {headings:heading ? heading.slice(1) : [], content};
}

export function formatChapter(result) {
  if (!result.text) return '';
  const headings = [...new Set([result.book_title,result.chapter_title].filter(Boolean))];
  const lines = result.text.split('\n');
  while (lines.length && (!lines[0].trim() || headings.includes(lines[0].trim()))) lines.shift();
  return [...headings,lines.join('\n')].filter(Boolean).join('\n\n');
}


const numbered = /^(?:(?:chương|chapter|chap\.?|capítulo)\s*(\d+)\b|第(\d+)[章話回])/iu;
const numberOf = line => {
  const match = line.match(numbered);
  return match ? Number(match[1] ?? match[2]) : null;
};

export function detectChapters(text, title = '', limit = 5) {
  const max = Math.min(5, Math.max(1, Math.floor(Number(limit)) || 1));
  const page = title.match(/^(.+?)\s+[-–—|/]\s+((?:chapter|chương|chap\.?|capítulo)\s*\d+\b.*|第\d+[章話回].*)$/iu);
  const target = page ? numberOf(page[2]) : null;
  const lines = text.split(/\r?\n/);
  const webnovel = lines.some(s => /^Webnovel\.com$/i.test(s.trim())) &&
    lines.some(s => /^(?:bình luận đoạn văn|paragraph comments)$/i.test(s.trim()));
  const starts = [];
  for (let i=0; i<lines.length; i++) {
    const label = lines[i].trim();
    if (!label || label.length >= 200) continue;
    const n = numberOf(label);
    if (n !== null) starts.push({i,n,label});
  }
  const chapters = [];
  for (let j=0; j<starts.length && chapters.length<max; j++) {
    const {i,n,label} = starts[j];
    if (!chapters.length && target !== null && n !== target) continue;
    if (chapters.length && n <= chapters.at(-1).number) continue;
    if (chapters.length && n !== chapters.at(-1).number + 1) break;
    const end = starts[j+1]?.i ?? lines.length;
    const block = lines.slice(i,end).filter(s => !webnovel || !/^ \d{1,4}$/.test(s));
    const body = chapterSource(block.join('\n')).content.slice(1);
    if (!body.length) continue;
    const heading = target === n ? page[2] : label;
    const preamble = lines.slice(0,starts[0].i).map(s=>s.trim()).filter(Boolean);
    const book = target !== null ? page[1] :
      (preamble.length === 1 && preamble[0].length < 200 ? preamble[0] : '');
    chapters.push({number:n, title:book ? book+' - '+heading : heading,
      text:[...(!chapters.length && book ? [book] : []),heading,...body].join('\n\n')});
  }
  return chapters.length ? chapters : [{title,text,number:null}];
}

