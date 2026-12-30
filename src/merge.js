import {asWord} from './word.js';

const prefix = /^(?:chương|chapter|chap\.?|hồi|phần)\s*([0-9]+)(?![0-9]|[.,][0-9])(?:\s*[.·:–—-]\s*|\s+|$)/iu;
const key = text=>text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const numberOf = text=>Number(prefix.exec(text)?.[1]) || 0;
const bookKey = title=>key(title.normalize('NFC').replace(/\[\s*hoàn\s+thành\s*\]\s*$/iu,' [Complete]'));
const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

export function readWord(bytes,unzipSync,Parser=DOMParser) {
  const path = 'word/document.xml';
  const files = unzipSync(bytes,{filter:f=>f.name===path && f.originalSize<=32*1024*1024});
  if (!files[path]) throw Error('Không đọc được nội dung Word hoặc XML vượt 32 MB.');
  const xml = new TextDecoder().decode(files[path]);
  if (/<!DOCTYPE/i.test(xml)) throw Error('Tệp Word không hợp lệ.');
  const doc = new Parser().parseFromString(xml,'application/xml');
  const paragraphs = [];
  for (const p of doc.getElementsByTagNameNS(ns,'p')) {
    if (p.getElementsByTagNameNS(ns,'hyperlink')[0]?.getAttributeNS(ns,'anchor')?.startsWith('chapter_')) continue;
    const style = p.getElementsByTagNameNS(ns,'pStyle')[0]?.getAttributeNS(ns,'val') || '';
    if (/^(TOC\d*|Subtitle)$/i.test(style)) continue;
    const text = Array.from(p.getElementsByTagNameNS(ns,'t'),t=>t.textContent).join('').trim();
    const anchor = p.getElementsByTagNameNS(ns,'bookmarkStart')[0]?.getAttributeNS(ns,'name');
    const catalogNumber = Number(/^catalog_(\d+)$/.exec(anchor)?.[1]) || 0;
    if (text) paragraphs.push({style,text,catalogNumber});
  }
  const structured = paragraphs.some(p=>p.style==='Heading1');
  const chapters = [];
  let title = '', current;
  for (const {style,text,catalogNumber} of paragraphs) {
    if (style==='Title') {
      if (title && bookKey(title)!==bookKey(text)) throw Error('Có nhiều tên truyện trong cùng tệp.');
      title ||= text;
    } else if (structured ? style==='Heading1' : numberOf(text) && text.length<=200) {
      if (current?.lines.length && title && bookKey(current.lines.at(-1))===bookKey(title)) current.lines.pop();
      current = {heading:text,lines:[],catalogNumber};
      chapters.push(current);
    } else if (current) current.lines.push(text);
    else if (!title) title = text;
    else if (bookKey(text)!==bookKey(title)) throw Error('Không xác định được phần mở đầu trước chương.');
  }
  if (!chapters.length || chapters.some(c=>!c.lines.length))
    throw Error('Thiếu tiêu đề chương hoặc nội dung. Kiểm tra kiểu Heading 1 trong Word.');
  return chapters.map(c=>({...c,title}));
}

export function catalogEntries(chapters) {
  return chapters.map(({label},i)=>({label,number:numberOf(label)||i+1}));
}

export function matchChapter(heading,entries) {
  const number = numberOf(heading);
  if (number) return number;
  const matches = entries.filter(e=>key(e.label.replace(prefix,''))===key(heading));
  return matches.length===1 ? matches[0].number : 0;
}

export function planVolumes(rows,entries) {
  const volumes = new Map(), seen = new Set(), errors = [];
  const allowed = new Set(entries.map(e=>e.number));
  const selected = rows.filter(r=>r.include).sort((a,b)=>a.number-b.number);
  for (const row of selected) {
    const n = row.number;
    if (!Number.isSafeInteger(n) || n<1 || n>999999 || (entries.length && !allowed.has(n))) {
      errors.push('Kiểm tra số chương của '+row.heading);
      continue;
    }
    if (seen.has(n)) {
      errors.push('Trùng chương '+n+'. Hãy chọn một bản.');
      continue;
    }
    seen.add(n);
    const volume = Math.ceil(n/50);
    if (!volumes.has(volume)) volumes.set(volume,[]);
    volumes.get(volume).push(row);
  }
  const gaps = [];
  let last;
  for (const n of seen) {
    if (last && n>last+1) gaps.push(n===last+2 ? String(last+1) : (last+1)+'–'+(n-1));
    last = n;
  }
  return {volumes,errors,gaps};
}

export function volumeJobs(rows) {
  if (!rows.length || rows.length>50) throw Error('Mỗi tập cần từ 1 đến 50 chương.');
  return rows.map(({heading,lines,number})=>{
    const name = numberOf(heading)===number ? heading :
      'Chương '+number+' · '+heading.replace(prefix,'');
    return {output:[name,...lines].join('\n'),headingIndex:0};
  });
}

export function setupMerge(loadZip=()=>import('/fflate.js'),loadWord=()=>import('/docx.js')) {
  const get = id=>document.getElementById('merge-'+id);
  const element = (tag,text)=>{
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  };
  const title = get('title'), url = get('url'), status = get('status');
  let rows = [], entries = [], loading = false, reading = false;

  function preview() {
    const out = get('volumes');
    out.replaceChildren();
    if (reading || loading) return;
    const {volumes,errors,gaps} = planVolumes(rows,entries);
    const books = new Set(rows.filter(r=>r.include && r.title).map(r=>bookKey(r.title)));
    if (books.size>1) errors.push('Tên truyện khác nhau. Bỏ chọn tệp không cùng truyện.');
    if (volumes.size && !title.value.trim()) errors.push('Nhập tên truyện trước khi tải.');
    if (url.value.trim() && !entries.length) errors.push('Hãy lấy mục lục hoặc xóa link để dùng số chương trong Word.');
    status.textContent = errors.join('\n') || (gaps.length ? 'Thiếu chương giữa các tệp: '+gaps.join(', ') : '');
    if (errors.length) return;
    for (const [number,group] of volumes) {
      const line = element('div','');
      const range = group[0].number+(group.length>1 ? '–'+group.at(-1).number : '');
      line.append(element('strong','Tập '+number+' · Chương '+range+' ('+group.length+'/50)'));
      const button = element('button','Tải Word');
      button.onclick = async ()=>{
        const book = title.value.trim();
        const jobs = volumeJobs(group);
        button.disabled = true;
        button.textContent = 'Đang tạo…';
        try {
          const blob = await asWord(jobs,await loadWord(),{title:book,number});
          const link = element('a','');
          link.download = book.replace(/[\\/:*?"<>|]/g,'_').slice(0,120)+' - Tập '+number+'.docx';
          link.href = URL.createObjectURL(blob);
          link.click();
          setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        } catch {
          status.textContent = 'Không tạo được Word cho tập '+number+'. Hãy thử lại.';
        } finally {
          button.disabled = false;
          button.textContent = 'Tải Word';
        }
      };
      line.append(button);
      out.append(line);
    }
  }

  function render() {
    get('clear').disabled = reading || (!rows.length && !get('errors').textContent);
    get('editor').hidden = !rows.length;
    const list = get('rows');
    list.replaceChildren();
    const labels = new Map(entries.map(e=>[e.number,e.label]));
    for (const row of rows) if (!row.manual) row.number = row.catalogNumber || matchChapter(row.heading,entries);
    rows.sort((a,b)=>a.number-b.number);
    for (const row of rows) {
      const line = element('div','');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = row.include;
      check.setAttribute('aria-label','Gộp '+row.heading);
      const n = document.createElement('input');
      n.type = 'number';
      n.min = '1';
      n.value = row.number || '';
      n.setAttribute('list','merge-options');
      n.setAttribute('aria-label','Số chương của '+row.heading);
      const info = element('div',row.heading);
      const match = element('small','');
      info.append(element('small',row.file+' · '+(row.title || 'Chưa có tên truyện')),match);
      const refresh = ()=>{
        match.textContent = labels.get(row.number) || (entries.length ? 'Chưa khớp mục lục' : '');
        n.setAttribute('aria-invalid',String(row.include && (!row.number || (entries.length>0 && !labels.has(row.number)))));
      };
      check.onchange = ()=>{ row.include = check.checked; refresh(); preview(); };
      n.oninput = ()=>{ row.manual = true; row.number = Number(n.value); refresh(); preview(); };
      refresh();
      line.append(check,info,n);
      list.append(line);
    }
    preview();
  }

  function useCatalog(link,chapters) {
    loading = false;
    url.value = link;
    entries = catalogEntries(chapters);
    get('source').textContent = entries.length ? entries.length+' chương trong mục lục' : 'Có thể bỏ trống nếu tệp đã ghi số chương.';
    get('options').replaceChildren(...entries.map(e=>{
      const option = element('option',e.label);
      option.value = e.number;
      return option;
    }));
    render();
  }
  function catalogStatus(message,pending) {
    loading = pending;
    get('source').textContent = message;
    preview();
  }
  title.oninput = preview;
  get('clear').onclick = ()=>{
    rows = [];
    get('files').value = '';
    title.value = '';
    get('errors').replaceChildren();
    status.textContent = '';
    render();
  };
  get('files').onchange = async event=>{
    const input = event.target, files = [...input.files];
    if (!files.length) return;
    reading = input.disabled = true;
    get('clear').disabled = true;
    preview();
    try {
      const {unzipSync} = await loadZip();
      for (const [i,file] of files.entries()) {
        status.textContent = 'Đang đọc '+(i+1)+'/'+files.length+'…';
        try {
          if (!/\.docx$/i.test(file.name)) throw Error('Chỉ hỗ trợ DOCX.');
          const chapters = readWord(new Uint8Array(await file.arrayBuffer()),unzipSync);
          for (const chapter of chapters) {
            if (!title.value && !rows.some(row=>row.title)) title.value = chapter.title;
            rows.push({...chapter,file:file.name,include:true});
          }
        } catch (error) {
          get('errors').append(element('div',file.name+' · '+error.message));
        }
      }
    } catch {
      get('errors').append(element('div','Không tải được bộ đọc Word.'));
    } finally {
      input.value = '';
      reading = input.disabled = false;
      status.textContent = '';
      render();
    }
  };
  useCatalog('',[]);
  return {useCatalog,catalogStatus};
}
