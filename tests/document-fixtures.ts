import {zipSync,strToU8} from "fflate";
export const docxXml=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Field visit notes</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Device &amp; </w:t></w:r><w:r><w:t>uplink verified.</w:t><w:br/><w:t>Second line.</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Verify fiber.</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Port 1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Active</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:hyperlink r:id="rId1"><w:r><w:t>Manual link text</w:t></w:r></w:hyperlink><w:r><w:instrText>NOT_A_VISIBLE_FIELD</w:instrText></w:r></w:p>
<w:sectPr/>
</w:body></w:document>`;
export function wordPackage(xml=docxXml,options:{macro?:boolean;stored?:boolean}={}){
  const data:Record<string,Uint8Array>={
    "[Content_Types].xml":strToU8(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    "_rels/.rels":strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    "word/document.xml":strToU8(xml),
    "word/_rels/document.xml.rels":strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.invalid/private-reference" TargetMode="External"/></Relationships>`),
  };
  if(options.macro)data["word/vbaProject.bin"]=strToU8("inert marker");
  return zipSync(data,{level:options.stored?0:6});
}
