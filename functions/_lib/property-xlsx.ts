import {Zip,ZipDeflate,strToU8} from 'fflate';
type Cell=string|number|null|undefined;
type Row=Cell[];
const xml=(s:unknown)=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const column=(i:number)=>{let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s};
export function excelRow(row:Row,n:number){return '<row r="'+n+'">'+row.map((v,i)=>{const ref=column(i)+n;return typeof v==='number'&&Number.isFinite(v)?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(String(v??'').slice(0,32767))+'</t></is></c>'}).join('')+'</row>'}
export type Sheet={name:string;headers:Row;rows:()=>AsyncIterable<Row>};
export async function writeWorkbook(sheets:Sheet[],emit:(data:Uint8Array)=>void){
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
 const zip=new Zip((err,data)=>{if(err)throw err;if(data.length)emit(data)});
 function file(name:string,body:string){const z=new ZipDeflate(name,{level:3});zip.add(z);z.push(strToU8(body),true)}
 file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>');
 file('_rels/.rels','<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
 file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>');
 file('xl/_rels/workbook.xml.rels','<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>');
 for(let i=0;i<sheets.length;i++){const s=sheets[i],z=new ZipDeflate('xl/worksheets/sheet'+(i+1)+'.xml',{level:3});zip.add(z);let n=1,buf='<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'+excelRow(s.headers,n);for await(const r of s.rows()){if(++n>1048576)throw Error('excel_row_limit');buf+=excelRow(r,n);if(buf.length>65536){z.push(strToU8(buf));buf=''}}z.push(strToU8(buf+'</sheetData><autoFilter ref="A1:'+column(s.headers.length-1)+n+'"/></worksheet>'),true)}
 zip.end();
}

