
import {readFileSync} from 'node:fs';

const rules = ['translation','glossary','proofreading'].map(name =>
  readFileSync(new URL('./prompts/story-'+name+'.txt',import.meta.url),'utf8').trim()
).join('\n\n');
const instruction = rules+'\nChỉ trả bản dịch tiếng Việt dạng văn bản thuần.';
const contextPrompt = rules+`
Đầu vào là JSON. Chỉ dịch trường source. previous là cuối bản dịch trước, glossary là bảng thuật ngữ tham khảo. Không chép lại ngữ cảnh vào bản dịch.
Trả JSON gồm text (chỉ bản dịch tiếng Việt đã rà soát) và glossary (tối đa 20 mục mới hoặc cần cập nhật, mỗi mục gồm source và target, mỗi trường tối đa 100 ký tự). Nếu không có mục mới, trả mảng rỗng.`;
const entry = {type:'OBJECT',properties:{source:{type:'STRING'},target:{type:'STRING'}},required:['source','target']};
const responseSchema = {type:'OBJECT',properties:{
  text:{type:'STRING'},glossary:{type:'ARRAY',items:entry,maxItems:20}
},required:['text','glossary']};

export function terms(items) {
  return Array.isArray(items) ? items.filter(item=>[item?.source,item?.target].every(
    value=>typeof value==='string' && value.trim() && value.length<=100
  )).map(({source,target})=>({source,target})) : [];
}

export async function translatePart(ai,source,context) {
  if (!context) return ai.run(source);
  const previous = typeof context.previous==='string' ? context.previous.slice(-800) : '';
  const glossary = terms(context.glossary).slice(-80);
  const result = await ai.run(JSON.stringify({source,previous,glossary}),
    {prompt:contextPrompt,json:true,responseSchema});
  if (result.wait) return result;
  let data;
  try { data = JSON.parse(result.text); } catch {}
  if (typeof data?.text!=='string' || !data.text.trim())
    throw Error('Gemini trả bản dịch không hợp lệ. Hãy thử lại.');
  const merged = new Map();
  for (const item of [...glossary,...terms(data.glossary).slice(0,20)]) {
    merged.delete(item.source);
    merged.set(item.source,item);
  }
  return {...result,text:data.text.trim(),glossary:[...merged.values()].slice(-80)};
}

function retryMs(response, data) {
  const header = response.headers.get('retry-after');
  const delay = data.error?.details?.find(d => d.retryDelay)?.retryDelay;
  const seconds = Number(header || delay?.replace(/s$/, ''));
  return seconds > 0 ? seconds * 1000 : Math.max(1000, Date.parse(header) - Date.now() || 60000);
}

const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms));

export function createTranslator({key, models, request = fetch, now = Date.now, delay = sleep}) {
  const order = [...new Set(models.map(s => s.trim()).filter(Boolean))];
  const blocked = new Map();
  const enabled = Boolean(key && order.length);
  async function run(text, {prompt = instruction, json = false, responseSchema} = {}) {
    if (!enabled) throw Error('Chưa cấu hình Gemini API.');
    const skipped = [];
    for (let index = 0; index < order.length; index++) {
      const model = order[index];
      if (blocked.get(model)?.until > now()) continue;
      const send = () => request(
        'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
        {
          method: 'POST', signal: AbortSignal.timeout(120000),
          headers: {'Content-Type':'application/json', 'x-goog-api-key':key},
          body: JSON.stringify({
            systemInstruction: {parts:[{text: prompt}]},
            ...(json ? {generationConfig:{responseMimeType:'application/json',responseSchema,temperature:0}} : {}),
            contents: [{role:'user', parts:[{text}]}]
          })
        });
      let response = await send();
      for (const ms of [3000,6000]) {
        if (response.status !== 503) break;
        await response.body?.cancel();
        await delay(ms);
        response = await send();
      }
      if (response.status === 503) {
        await response.body?.cancel();
        blocked.set(model,{until:now()+30000,unavailable:true});
        skipped.push(model);
        continue;
      }
      const data = await response.json().catch(() => ({}));
      if (response.status === 429) {
        const violations = data.error?.details?.flatMap(d=>d.violations || []) || [];
        const free = violations.some(v=>/free[_ -]?tier/i.test([v.quotaMetric,v.quotaId].join(' ')));
        blocked.set(model,{until:now()+retryMs(response,data),free});
        skipped.push(model);
        continue;
      }
      if (!response.ok) throw Error(model + ' trả lỗi HTTP ' + response.status + '. Kiểm tra cấu hình hoặc thử lại.');
      const candidate = data.candidates?.[0];
      const result = candidate?.content?.parts?.filter(p => !p.thought).map(p => p.text).join('').trim();
      if (!result || candidate.finishReason !== 'STOP')
        throw Error('Bản dịch chưa đầy đủ. Hãy thử lại hoặc chia nhỏ văn bản.');
      return {text:result, model, skipped, fallback:index!==0};
    }
    const limits = order.map(model=>blocked.get(model));
    const wait = Math.max(1,Math.ceil((Math.min(...limits.map(l=>l.until))-now())/1000));
    if (limits.some(l=>l.unavailable)) {
      const reason = limits.every(l=>l.unavailable)
        ? 'Tất cả mô hình Gemini đang tạm thời không khả dụng (503).'
        : 'Một số mô hình Gemini đang tạm thời không khả dụng (503), các mô hình còn lại bị giới hạn (429).';
      return {code:'GEMINI_UNAVAILABLE',wait,error:
        'Tạm dừng dịch. '+reason+' Sau '+wait+' giây, bấm “Tiếp tục” để thử lại.'};
    }
    const reason = limits.every(l=>l.free) ? 'đã hết hạn mức miễn phí' : 'đang bị giới hạn';
    return {code:'GEMINI_QUOTA',wait,error:
      'Tạm dừng dịch. Tất cả '+order.length+' mô hình Gemini đã cấu hình đều '+reason+
      '. Sau '+wait+' giây, bạn có thể bấm “Tiếp tục” để thử lại.'};
  }
  return {enabled, run};
}




