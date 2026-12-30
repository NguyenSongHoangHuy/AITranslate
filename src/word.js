const chapterTitle = /^(?:(?:chương|chapter|hồi|phần|quyển)\s+\d+|ngoại truyện|lời mở đầu|mở đầu|lời kết|kết chương|prologue|epilogue)(?=\s|[.:–-]|$)/iu;

function paragraphs(jobs) {
  const children = [];
  const seen = new Set();
  for (const job of jobs) {
    const lines = job.output.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
    const chapter = job.headingIndex ?? (chapterTitle.test(lines[0]) ? 0 :
      chapterTitle.test(lines[1]) && lines[0].length<150 ? 1 : -1);
    let newPage = children.length>0;
    lines.forEach((text,i)=>{
      const book = i===0 && (job.hasBook || chapter===1);
      if (book) {
        const key = job.book || text;
        if (seen.has(key)) return;
        seen.add(key);
      }
      const heading = book || i===chapter;
      children.push({text,book,heading,newPage,catalogNumber:job.catalogNumber});
      newPage = false;
    });
  }
  return children;
}

export function asWord(jobs,docx,volume) {
  const {Document,Paragraph,TextRun,Footer,PageNumber,AlignmentType,HeadingLevel,Packer} = docx;
  const font = 'Times New Roman';
  const children = [];
  let index = 0;
  if (volume) {
    children.push(new Paragraph({heading:HeadingLevel.TITLE,text:volume.title,alignment:AlignmentType.CENTER}));
    children.push(new Paragraph({style:'Subtitle',text:'Tập '+volume.number+' · Mục lục',alignment:AlignmentType.CENTER}));
    jobs.forEach((job,i)=>children.push(new Paragraph({
      children:[new docx.InternalHyperlink({anchor:'chapter_'+i,children:[
        new TextRun({text:job.output.split('\n',1)[0],font,style:'Hyperlink'})
      ]})]
    })));
  }
  for (const {text,book,heading,newPage,catalogNumber} of paragraphs(jobs)) {
      const run = new TextRun({text,font,color:'000000',bold:heading,size:book ? 44 : heading ? 32 : 26});
      const anchor = heading && !book && (volume ? 'chapter_'+index++ : catalogNumber && 'catalog_'+catalogNumber);
      children.push(new Paragraph({
        pageBreakBefore:newPage || Boolean(volume && heading),
        heading:book ? HeadingLevel.TITLE : heading ? HeadingLevel.HEADING_1 : undefined,
        keepNext:heading,
        alignment:heading ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing:{before:0,after:heading ? 240 : 120,line:360},
        children:[anchor ? new docx.Bookmark({id:anchor,children:[run]}) : run]
      }));
  }
  const footer = new Footer({children:[new Paragraph({
    alignment:AlignmentType.CENTER,
    children:[new TextRun({font,size:22,children:[PageNumber.CURRENT]})]
  })]});
  return Packer.toBlob(new Document({sections:[{
    properties:{page:{size:{width:11906,height:16838}}},
    footers:{default:footer},children
  }]}));
}
