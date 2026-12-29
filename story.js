import { loadBuffer } from 'cheerio';
import ipaddr from 'ipaddr.js';
import { lookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';

export function extract(buffer) {
  const $ = loadBuffer(buffer, { encoding: { defaultEncoding: 'utf-8' } });
  const title = $('h1').first().text().trim() || $('title').text().trim();
  $('script,style,nav,footer,header,aside,form,button,iframe,noscript,[hidden],.ads,.comments,#comments,.pagination,.chapter-nav').remove();
  $('br').replaceWith('\n');
  $('p,div,li,h1,h2,h3,section').append('\n\n');
  for (const selector of ['#chapter-c,.chapter-c,#chapter-content,.chapter-content,.chapter-text,.reading-content,#content_chap,.entry-content,[itemprop=articleBody]', 'article,main,[role=main]', '#content,.content,body']) {
    const options = $(selector).toArray().map(el => $(el).text()
      .split(/\r?\n/).map(line => line.trim()).filter(Boolean).join('\n\n'));
    const text = options.sort((a,b) => b.length - a.length)[0];
    if (text) {
      if (/^(just a moment\.{0,3}|attention required!)/i.test(title))
        throw Error('Trang đang yêu cầu xác minh.');
      return { title, text };
    }
  }
  throw Error('Không tìm thấy nội dung. Hãy thử dùng tệp TXT.');
}

export function readStory(link, redirects = 0, signal = AbortSignal.timeout(15000)) {
  const url = new URL(link);
  const host = url.hostname;
  if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password ||
      host.startsWith('[') || ipaddr.isValid(host) || redirects > 4)
    throw Error('Cần đường dẫn HTTP hoặc HTTPS tới tên miền công khai.');
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.get(url, {
      signal, agent: false, family: 4, autoSelectFamily: false,
      lookup(name, opts, done) {
        lookup(name, {family: 4}, (err, ip) => {
          if (err || ipaddr.parse(ip).range() !== 'unicast' || ip.startsWith('168.63.129.'))
            return done(Error('Địa chỉ không khả dụng.'));
          done(null, ip, 4);
        });
      }
    }, async res => {
      try {
        if ([301,302,303,307,308].includes(res.statusCode) && res.headers.location) {
          res.destroy();
          return resolve(readStory(new URL(res.headers.location, url), redirects + 1, signal));
        }
        if (res.statusCode !== 200 || !/^text\/html\b/i.test(res.headers['content-type'] || ''))
          throw Error('Không đọc được trang HTML công khai.');
        const chunks = [];
        let size = 0;
        for await (const chunk of res) {
          size += chunk.length;
          if (size > 3 * 1024 * 1024) throw Error('Trang vượt quá 3 MB.');
          chunks.push(chunk);
        }
        resolve(extract(Buffer.concat(chunks)));
      } catch (error) { res.destroy(); reject(error); }
    });
    req.on('error', reject);
  });
}

