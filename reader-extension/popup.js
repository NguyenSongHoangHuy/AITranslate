import {detectChapters} from './chapters.js';
const start = document.querySelector('#start');
const save = document.querySelector('#save');
const status = document.querySelector('[role=status]');
const limit = document.querySelector('#limit');
let running = false;

async function snapshot(tabId, scroll) {
  const [frame] = await chrome.scripting.executeScript({
    target:{tabId},args:[scroll],
    func:move=>{
      if (move) window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});
      return {title:document.title,text:document.body.innerText};
    }
  });
  return frame.result;
}

start.onclick = async () => {
  if (running) { running = false; start.disabled = true; return; }
  running = true;
  limit.disabled = true;
  start.textContent = 'Dừng';
  if (save.href) URL.revokeObjectURL(save.href);
  save.hidden = true;
  const max = Number(limit.value);
  try {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    const found = new Map();
    let initialTitle;
    let idle = 0;
    for (let step=0; running && step<14 && idle<3; step++) {
      const page = await snapshot(tab.id,false);
      initialTitle ??= page.title;
      const batch = detectChapters(page.text,initialTitle,max);
      let changed = false;
      for (const chapter of batch) {
        if (chapter.number === null) continue;
        const previous = found.get(chapter.number);
        if (previous && previous.length >= chapter.text.length) continue;
        if (!previous && found.size && chapter.number !== [...found.keys()].at(-1)+1) continue;
        if (!previous && found.size === max) break;
        found.set(chapter.number, chapter.text);
        changed = true;
      }
      idle = changed ? 0 : idle+1;
      status.textContent = 'Đã nhận diện ' + found.size + '/' + max + ' chương.';
      if (found.size === max && idle >= 1) break;
      if (found.size < max) await snapshot(tab.id,true);
      await new Promise(resolve=>setTimeout(resolve,1700));
    }
    if (!found.size) throw Error();
    save.href = URL.createObjectURL(new Blob(['\uFEFF',[...found.values()].join('\n\n')],{type:'text/plain;charset=utf-8'}));
    save.hidden = false;
    status.textContent = 'Đã lấy ' + found.size + '/' + max + ' chương. Kiểm tra phần cuối trước khi dịch.';
  } catch {
    status.textContent = 'Không đọc được chương đánh số. Kiểm tra tab truyện hoặc sao chép văn bản.';
  } finally {
    running = false;
    start.disabled = limit.disabled = false;
    start.textContent = 'Bắt đầu cuộn';
  }
};
