const examples = new Map([
  ['Hello', 'Xin chào'],
  ['Thank you', 'Cảm ơn'],
  ['Have a nice day!', 'Chúc bạn một ngày tốt lành!'],
]);
export const sample = [...examples.keys()].join('\n\n');

export async function translate(text) {
  const lines = text.split(/\r?\n/);
  const dictionary = new Map([...examples].map(([key, value]) => [key.toLowerCase(), value]));
  if (lines.some(line => line.trim() && !dictionary.has(line.trim().toLowerCase())))
    throw Error('Chưa kết nối AI để dịch truyện. Thử dán Hello để dịch mẫu.');
  return lines.map(line => dictionary.get(line.trim().toLowerCase()) || '').join('\n');
}

export function asTxt(text) {
  return new Blob(['\uFEFF', text], {type: 'text/plain;charset=utf-8'});
}

export function splitText(text, limit = 5000) {
  const parts = [];
  const source = text.trim();
  let start = 0;
  while (start < source.length) {
    let end = Math.min(start + limit, source.length);
    if (end < source.length) {
      const section = source.slice(start, end);
      const boundary = section.lastIndexOf('\n');
      const cut = boundary > limit / 2 ? boundary : section.lastIndexOf(' ');
      if (cut > limit / 2) end = start + cut;
      else if (/[\uD800-\uDBFF]/.test(source[end - 1])) end--;
    }
    const chunk = source.slice(start, end);
    const next = end + (/^\s*/.exec(source.slice(end))[0].length);
    if (chunk.trim()) parts.push({text:chunk.trimEnd(), separator:source.slice(start + chunk.trimEnd().length, next)});
    start = next;
  }
  return parts;
}


// Reattach a separated combining mark only when it belongs to a vowel.
export function normalizeVietnamese(text) {
  return text.normalize('NFD')
    .replace(/([aeiouy][\u0300-\u0303\u0306\u0309\u031b\u0323]*)[ \t\u00a0\u200b]+(?=[\u0300-\u0303\u0306\u0309\u031b\u0323])/giu,'$1')
    .normalize('NFC');
}
