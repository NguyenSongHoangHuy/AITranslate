import {detectChapters} from '../chapter.js';
import {sample,translate,splitText,normalizeVietnamese} from './translate.js';
import {setupMerge,catalogEntries} from './merge.js';
import {asWord} from './word.js';

const get = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[role=tab]')];
const fields = [1,2,3].map(i=>get('url-'+i));
const output = get('output');
const status = get('status');
const resume = get('resume');
const sessions = new Map(tabs.map(tab=>[tab.getAttribute('aria-controls'),{
  jobs:[], limit:1, message:'', state:'idle', title:'truyen', count:''
}]));
let mode = 'catalog';
const active = () => sessions.get(mode);

const config = fetch('/api/config').then(r=>r.json()).then(data=>{
  get('connection').textContent = data.enabled ? 'Gemini · Đã kết nối' : 'Chế độ mẫu';
  return data.enabled;
}).catch(()=>{
  get('connection').textContent = 'Mất kết nối';
  return false;
});

function plain(session) {
  return session.jobs.map(job=>job.output).filter(Boolean).join('\n\n');
}

function renderText(session) {
  const fragment = document.createDocumentFragment();
  for (const job of session.jobs) {
    const text = job.output;
    if (!text) continue;
    if (fragment.childNodes.length) fragment.append('\n\n');
    let lineIndex = 0;
    const lines = text.split('\n');
    lines.forEach((line,i)=>{
      if (i) fragment.append('\n');
      if (!line.trim()) return;
      const heading = lineIndex < 2 && /^(?:chương|chapter|hồi|phần|quyển|ngoại truyện|lời mở đầu|mở đầu|lời kết|kết chương|prologue|epilogue)(?=\s|:|$)/iu.test(line.trim());
      if (heading || lineIndex === job.headingIndex) {
        const strong = document.createElement('strong');
        strong.textContent = line;
        fragment.append(strong);
      } else fragment.append(line);
      lineIndex++;
    });
  }
  output.replaceChildren(fragment);
}

function paint(session, redraw=false) {
  if (session !== active()) return;
  if (redraw) renderText(session);
  status.textContent = session.message;
  const warning = session.fallbackModel
    ? '⚠ Bản dịch dùng mô hình dự phòng '+session.fallbackModel+'. Chất lượng dịch có thể giảm.'
    : '';
  if (get('model-warning').textContent !== warning) get('model-warning').textContent = warning;
  status.classList.toggle('error',session.state==='error');
  status.classList.toggle('quota',session.state==='error' && !!session.quota);
  get('count').textContent = session.count || (mode==='urls' ? '0/3 URL' : '');
  const canPause = session.state === 'running';
  resume.textContent = canPause ? 'Tạm dừng' : ['paused','error'].includes(session.state) ? 'Tiếp tục' : 'Dịch';
  resume.disabled = !['ready','running','paused','error'].includes(session.state);
  get('copy').disabled = !session.jobs.some(j=>j.output);
  get('download').disabled = get('copy').disabled ||
    !!session.exporting || canPause;
}

function update(session,state,message) {
  session.state = state;
  session.message = message;
  paint(session);
}

function selectTab(tab) {
  mode = tab.getAttribute('aria-controls');
  for (const item of tabs) {
    const selected = item===tab;
    item.setAttribute('aria-selected',String(selected));
    item.tabIndex = selected ? 0 : -1;
    get(item.getAttribute('aria-controls')).hidden = !selected;
  }
  document.querySelector('.result').hidden = document.querySelector('.meta').hidden = mode==='merge';
  get('limit').value = String(active().limit);
  const remote = mode==='urls' || mode==='catalog';
  get('local-limit').hidden = remote;
  get('privacy').textContent = remote ? 'URL công khai · Firecrawl + Gemini' : 'Gemini';
  paint(active(),true);
}
tabs.forEach((tab,i)=>{
  tab.onclick = ()=>selectTab(tab);
  tab.onkeydown = event=>{
    const n = tabs.length;
    const index = {ArrowRight:(i+1)%n,ArrowLeft:(i+n-1)%n,Home:0,End:n-1}[event.key];
    if (index===undefined) return;
    event.preventDefault();
    selectTab(tabs[index]);
    tabs[index].focus();
  };
});

async function post(path,payload,signal) {
  const response = await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payload),signal});
  const data = await response.json();
  signal?.throwIfAborted();
  if (!response.ok) throw Object.assign(Error(data.error || 'Yêu cầu không thành công.'),{code:data.code});
  return data;
}

const newJob = source => ({source,output:'',next:0});
function stop(session) {

  session.controller?.abort();
}

function prepareJobs(session, jobs, warning='') {
  stop(session);
  session.jobs = jobs;
  session.fallbackModel = null;
  session.state = 'idle';
  session.message = warning;
  paint(session,true);
  if (warning || !jobs.length) return;
  if (jobs.every(job=>job.complete)) return update(session,'done','Đã dịch xong.');
  update(session,'ready','');

}

const catalog = sessions.get('catalog');
const book = get('book-url');
const select = get('chapter-select');
const loadButton = get('load-catalog');
function option(label,value) {
  const item = document.createElement('option');
  item.value = value;
  item.textContent = label;
  return item;
}
const merge = setupMerge();
const mergeUrl = get('merge-url');
const mergeButton = get('merge-form').querySelector('button[type=submit]');
let catalogRequest;
function setLoading(loading) {
  for (const button of [loadButton,mergeButton]) {
    button.disabled = loading;
    button.textContent = loading ? 'Đang tải…' : 'Lấy mục lục';
  }
}
const clearBook = get('clear-book');
const pasteHint = get('paste-hint');
let bookRevision = 0;
function syncBook(value) {
  bookRevision++;
  catalogRequest?.abort();
  book.value = value;
  merge.useCatalog(value,[]);
  clearBook.disabled = !book.value;
  pasteHint.textContent = '';
  catalog.count = '';
  catalog.glossary = [];
  prepareJobs(catalog,[]);
  setLoading(false);
  select.disabled = true;
  select.replaceChildren(option('Chọn chương sau khi lấy mục lục',''));
}
book.oninput = ()=>syncBook(book.value);
mergeUrl.oninput = ()=>syncBook(mergeUrl.value);
clearBook.onclick = ()=>{
  book.value = '';
  book.oninput();
  book.focus();
};
get('paste-book').onclick = async ()=>{
  const revision = ++bookRevision;
  const clipboard = document.defaultView.navigator.clipboard;
  let link;
  try {
    link = (await clipboard.readText()).trim();
  } catch {
    if (revision === bookRevision) {
      pasteHint.textContent = 'Không đọc được bộ nhớ tạm. Hãy dán trực tiếp vào ô link truyện.';
      book.focus();
    }
    return;
  }
  if (revision !== bookRevision) return;
  if (!/^https?:\/\/\S+$/i.test(link) || !URL.canParse(link)) {
    pasteHint.textContent = 'Hãy sao chép một link HTTP hoặc HTTPS hợp lệ.';
    return;
  }
  if (book.value !== link) {
    book.value = link;
    book.oninput();
  }
  pasteHint.textContent = '';
  book.focus();
};
get('merge-form').onsubmit = get('catalog-form').onsubmit = async event=>{
  event.preventDefault();
  if (loadButton.disabled) return;
  const input = event.currentTarget===get('merge-form') ? mergeUrl : book;
  if (book.value!==mergeUrl.value) syncBook(input.value);
  const controller = catalogRequest = new AbortController();
  setLoading(true);
  pasteHint.textContent = '';
  merge.catalogStatus('Đang lấy mục lục…',true);
  catalog.count = 'Đang lấy mục lục…';
  paint(catalog);
  try {
    const {chapters} = await post('/api/catalog',{url:book.value.trim()},controller.signal);
    const list = document.createDocumentFragment();
    list.append(option('Chọn chương muốn dịch',''));
    const entries = catalogEntries(chapters);
    chapters.forEach((chapter,i)=>{
      const item = option(chapter.label,chapter.url);
      item.dataset.number = entries[i].number;
      list.append(item);
    });
    const previous = select.value;
    select.replaceChildren(list);
    if (previous && chapters.some(c=>c.url===previous)) select.value = previous;
    merge.useCatalog(book.value,chapters);
    select.disabled = false;
    catalog.count = chapters.length.toLocaleString('vi')+' chương';
  } catch (error) {
    if (controller.signal.aborted) return;
    catalog.count = '';
    pasteHint.textContent = error.message;
    merge.catalogStatus(error.message,false);
  } finally {
    if (!controller.signal.aborted) {
      setLoading(false);
      paint(catalog);
    }
  }
};
select.onchange = ()=>prepareJobs(catalog,select.value ? [{
  ...newJob(),url:select.value,catalogNumber:Number(select.selectedOptions[0].dataset.number)
}] : []);

function updateLinks() {
  const session = sessions.get('urls');
  const urls = new Set();
  let warning = '';
  fields.forEach((field,i)=>{
    field.setAttribute('aria-invalid','false');
    const raw = field.value.trim();
    if (!raw) return;
    try {
      const url = new URL(raw);
      if (!/^https?:$/.test(url.protocol) || /\s/.test(raw) || url.username || url.password ||
          url.port || !url.hostname.includes('.') || /^[\d.]+$/.test(url.hostname)) throw Error();
      url.hash = '';
      if (urls.has(url.href)) throw Error('duplicate');
      urls.add(url.href);
    } catch (err) {
      field.setAttribute('aria-invalid','true');
      warning ||= 'URL ' + (i+1) + (err.message==='duplicate' ? ' bị trùng.' : ' không hợp lệ.');
    }
  });
  session.count = fields.filter(f=>f.value.trim()).length+'/3 URL';
  const jobs = [...urls].map((url,i)=>session.jobs[i]?.url===url ? session.jobs[i] : {...newJob(),url});
  prepareJobs(session,jobs,warning);
}

fields.forEach((field,index)=>{
  field.oninput = updateLinks;
  field.onpaste = event=>{
    const text = event.clipboardData?.getData('text/plain');
    if (!text || !/[\r\n]/.test(text)) return;
    event.preventDefault();
    const values = text.split(/[\r\n]+/).map(s=>s.trim()).filter(Boolean);
    if (values.length > fields.length-index) {
      update(active(),active().state,'Chỉ còn '+(fields.length-index)+' ô. Chưa dán danh sách.');
      return;
    }
    values.forEach((v,i)=>fields[index+i].value=v);
    updateLinks();
  };
});

function localSource(session,text,title,html=false) {
  session.title = title;
  session.count = text.length.toLocaleString('vi')+' ký tự';
  session.sources = text.trim() ? detectChapters(text,title) : [];
  session.html = html;
  prepareJobs(session,session.sources.slice(0,session.limit).map(newJob));
}
get('input').oninput = ()=>localSource(sessions.get('text'),get('input').value,'truyen');
get('limit').onchange = event=>{
  const s = active();
  s.limit = Number(event.target.value);
  if (s.sources?.length) prepareJobs(s,s.sources.slice(0,s.limit).map((source,i)=>s.jobs[i] || newJob(source)));
};
get('file').onchange = async event=>{
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  const s = sessions.get('files');
  s.sources = [];
  s.count = '';
  prepareJobs(s,[]);
  get('filename').textContent = file.name;
  const controller = s.controller = new AbortController();
  try {
    if (!/\.(txt|html?)$/i.test(file.name) || file.size>3*1024*1024)
      throw Error('Chọn tệp TXT hoặc HTML tối đa 3 MB.');
    const raw = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    controller.signal.throwIfAborted();
    const html = /\.html?$/i.test(file.name);
    const page = html ? await post('/api/html',{html:raw},controller.signal)
      : {title:file.name.slice(0,-4),text:raw};
    if (!page.text.trim()) throw Error('Tệp không có nội dung.');
    localSource(s,page.text,page.title || 'truyen',html);
  } catch (err) {
    if (!controller.signal.aborted) update(s,'idle',err instanceof TypeError ? 'Không đọc được tệp UTF-8.' : err.message);
  }
};

async function run(s) {
  const controller = s.controller = new AbortController();
  const signal = controller.signal;
  let index = 0;
  update(s,'running','Đang chuẩn bị…');
  try {
    const enabled = await config;
    signal.throwIfAborted();
    for (const job of s.jobs) {
      index++;
      if (job.complete) continue;
      const progress = index + '/' + s.jobs.length;
      if (job.url && !job.source) {
        if (!enabled) throw Error('Cần cấu hình Gemini để dịch URL.');
        update(s,'running','Đang đọc URL '+progress+'…');
        const story = await post('/api/story',{url:job.url},signal);
        if (!story.text?.trim()) throw Error('Không đọc được nội dung.');
        if (index===1) s.title = story.title || 'truyen';
        job.source = detectChapters(story.text,story.title,1)[0];
      }
      if (!job.parts) {
        const source = job.source;
        const canFilter = source.text.length<=60000 && source.text.split(/\r?\n/).filter(l=>l.trim()).length<=1800;
        let chapter = source;
        if (enabled && (job.url || s.html || (canFilter && source.text!==sample))) {
          update(s,'running','Đang lọc chương '+progress+'…');
          chapter = await post('/api/extract',source,signal);
          if (!chapter.text?.trim()) throw Error('Không tìm thấy nội dung chương.');
          job.uncertain = chapter.status!=='ok';
          job.book = chapter.book_title;
          if (index>1 && job.book && s.jobs[index-2].book===job.book && chapter.text.startsWith(job.book+'\n'))
            chapter.text = chapter.text.slice(job.book.length).trimStart();
        }
        job.hasBook = !!chapter.book_title && chapter.text.startsWith(chapter.book_title+'\n');
        if (chapter.chapter_title)
          job.headingIndex = job.hasBook && chapter.book_title!==chapter.chapter_title ? 1 : 0;
        job.parts = splitText(chapter.text);
      }
      while (job.next<job.parts.length) {
        const part = job.parts[job.next];
        const position = ' chương '+progress+' · phần '+(job.next+1)+'/'+job.parts.length;
        const memory = s===catalog ? catalog : job;
        const previous = job.output.slice(-800);
        update(s,'running','Đang dịch'+position);
        if (!part.draft) {
          const context = {previous,glossary:memory.glossary || []};
          const draft = enabled ? await post('/api/translate',{text:part.text,context},signal)
            : {text:await translate(part.text)};
          signal.throwIfAborted();
          s.fallbackModel = draft.fallback ? draft.model : null;
          part.draft = {text:normalizeVietnamese(draft.text),glossary:draft.glossary || context.glossary};
        }
        let text = part.draft.text;
        if (enabled) {
          const result = await post('/api/translate',{
            text:part.text,translation:text,context:{previous,glossary:part.draft.glossary}
          },signal);
          signal.throwIfAborted();
          if (!result.review?.best || result.review.error)
            throw Error('Chưa hoàn tất phần dịch này. Bấm Tiếp tục để thử lại từ bản dịch đã lưu.');
          text = normalizeVietnamese(result.text);
        }
        memory.glossary = part.draft.glossary;
        delete part.draft;
        job.output += text + part.separator;
        job.next++;
        paint(s,true);
      }
      job.complete = true;
    }
    update(s,'done',s.jobs.some(j=>j.uncertain) ? 'Một số chương có thể chưa đầy đủ.' : 'Đã dịch xong.');
  } catch (error) {
    if (!signal.aborted) {
      s.quota = error.code==='GEMINI_QUOTA';
      update(s,'error',(index && s.jobs.length>1 ? 'Mục '+index+' · ' : '')+error.message);
    }
  }
}

resume.onclick = ()=>{
  const s = active();
  if (s.state==='running') {
    stop(s);
    update(s,'paused','Đã tạm dừng.');
  } else if (!resume.disabled) return run(s);
};
get('download').onclick = downloadTranslation;
export function downloadJobs() {
  const s = active();
  return s.jobs.map(job=>({
    output:job.output,headingIndex:job.headingIndex,hasBook:job.hasBook,book:job.book,catalogNumber:job.catalogNumber
  })).filter(job=>job.output);
}

async function downloadTranslation() {
  const s = active();
  const jobs = downloadJobs();
  const name = s.title.replace(/[^\p{L}\p{N} _-]/gu,'_').slice(0,100)+'-vi.docx';
  s.exporting = true;
  paint(s);
  try {
    const blob = await asWord(jobs,await import('/docx.js'));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  } catch (error) {
    console.error(error);
    s.message = 'Không tạo được tệp Word. Hãy thử lại.';
  } finally {
    s.exporting = false;
    paint(s);
  }
};
get('copy').onclick = async ()=>{
  const s = active();
  try {
    await navigator.clipboard.writeText(plain(s));
    if (s===active()) status.textContent = 'Đã sao chép.';
  } catch {
    if (s!==active()) return;
    const range = document.createRange();
    range.selectNodeContents(output);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    status.textContent = 'Nhấn Ctrl+C để sao chép.';
  }
};

