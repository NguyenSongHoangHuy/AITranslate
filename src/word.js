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
      children.push({text,book,heading,newPage});
      newPage = false;
    });
  }
  return children;
}

export async function asPdf(jobs) {
  await import('/pdfmake.min.js');
  await import('/vfs_fonts.js');
  return globalThis.pdfMake.createPdf(pdfLayout(jobs)).getBlob();
}

export function pdfLayout(jobs) {
  return {
    pageSize:'A4',pageMargins:[56,56,56,60],
    footer:page=>({text:String(page),alignment:'center',fontSize:11,marginTop:18}),
    content:paragraphs(jobs).map(({text,book,heading,newPage})=>({
      text, bold:heading, fontSize:book ? 22 : heading ? 16 : 13,
      alignment:heading ? 'center' : 'justify',
      leadingIndent:heading ? 0 : 28, lineHeight:1.3,
      marginBottom:heading ? 12 : 6, pageBreak:newPage ? 'before' : undefined
    }))
  };
}

export function asWord(jobs,docx) {
  const {Document,Paragraph,TextRun,Footer,PageNumber,AlignmentType,HeadingLevel,Packer} = docx;
  const font = 'Times New Roman';
  const children = [];
  for (const {text,book,heading,newPage} of paragraphs(jobs)) {
      children.push(new Paragraph({
        pageBreakBefore:newPage,
        heading:book ? HeadingLevel.TITLE : heading ? HeadingLevel.HEADING_1 : undefined,
        keepNext:heading,
        alignment:heading ? AlignmentType.CENTER : AlignmentType.BOTH,
        spacing:{before:0,after:heading ? 240 : 120,line:360},
        indent:heading ? undefined : {firstLine:567},
        children:[new TextRun({text,font,color:'000000',bold:heading,size:book ? 44 : heading ? 32 : 26})]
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
