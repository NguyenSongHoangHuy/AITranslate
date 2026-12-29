import {load} from 'cheerio';
import ipaddr from 'ipaddr.js';
export class ReaderError extends Error {}

export function publicUrl(link) {
  let url;
  try { url = new URL(link); } catch { throw new ReaderError('Link không hợp lệ.'); }
  const host = url.hostname.replace(/\.$/, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.port || !host.includes('.') || /\.(local|internal|localhost|lan|home|arpa)$/.test(host) ||
      ipaddr.isValid(host) || host.startsWith('['))
    throw new ReaderError('Chỉ nhận link HTTP(S) có tên miền công khai.');
  url.hash = '';
  return url;
}


export function parsePage(html, metadata = {}) {
  if (!html || metadata.statusCode >= 400 || /just a moment|access denied|attention required/i.test(metadata.title || ''))
    throw new ReaderError('Trang không trả nội dung công khai.');
  const $ = load(html);
  $('script,style,nav,footer,aside,button,form,iframe,noscript,[hidden],.comments,.ads,.para-comment-count,.j_para_comment_count,.para-comment-num').remove();
  $('br').replaceWith('\n');
  const book = $('h1').first().text().trim();
  const chapters = [];
  $('.chapter_content').each((_,node)=>{
    const section = $(node);
    const label = section.find('.cha-tit').find('h1,h2,h3,h4').first().text().trim()
      || section.find('.cha-tit').first().text().trim()
      || section.find('h1,h2,h3,h4').first().text().trim();
    const paragraphs = section.find('p').toArray().map(p=>$(p).text().trim()).filter(Boolean);
    if (label && paragraphs.length) chapters.push({label,body:paragraphs.join('\n\n')});
  });
  if (chapters.length) {
    const label = chapters[0].label;
    const name = label.replace(/^(?:chương|chapter)\s*\d+\s*[:.\-–]?\s*/iu,'');
    const meta = (metadata.title || '').replace(/\s+-\s+WebNovel$/i,'');
    const series = meta.startsWith(name+' - ') ? meta.slice(name.length+3) :
      (book === label ? '' : book);
    return {reader:'firecrawl',title:[series,label].filter(Boolean).join(' - '),
      text:chapters.map(c=>c.label+'\n\n'+c.body).join('\n\n')};
  }
  $('div,section,article,p,h1,h2,h3,h4,li').prepend('\n').append('\n');
  const main = $('main,[role=main]').first();
  const text = (main.length ? main : $('body')).text().replace(/\n\s*\n/g,'\n\n').trim();
  if (!text || /performing security verification|verify you are human/i.test(text.slice(0,500)))
    throw new ReaderError('Không tìm thấy chương công khai.');
  return {reader:'firecrawl',title:metadata.title || book,text};
}

export async function readFirecrawl(link, request = fetch, key = process.env.FIRECRAWL_API_KEY) {
  const url = publicUrl(link);
  if (!key?.trim()) throw new ReaderError('Chưa cấu hình FIRECRAWL_API_KEY trong .env.');
  const response = await request('https://api.firecrawl.dev/v2/scrape',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(70000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({url:url.href,formats:['html'],onlyMainContent:false,timeout:60000})
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ReaderError('Firecrawl trả HTTP '+response.status+'. Kiểm tra khóa, hạn mức hoặc thử lại.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 6*1024*1024) throw new ReaderError('Phản hồi Firecrawl vượt quá 6 MB.');
    chunks.push(chunk);
  }
  const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  return parsePage(result.data?.html,result.data?.metadata);
}


