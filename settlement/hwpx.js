import {thumbnail,isFareAmount,fareCell,numberedChecks,signatureLayout,evidenceBodyHeight} from "./form.js";
import {attachEvidence,inlinePicture,addPictureFile} from "./evidence-image.js";
import layout,{paper,pageMargins,mmUnits,formTracks,receiptHeading,officerHeading,glueIcon} from "./form-layout.js";
import {dateLabel} from "./model.js";

const HP="http://www.hancom.co.kr/hwpml/2011/paragraph";
const templateHash="bb85c2f1e55bd5ced4c782e06e5753a8a5ffcd0abacd6178c85a63b71b4142c7";
const children=(parent,tag)=>Array.from(parent.children).filter(n=>n.localName===tag);
const first=(parent,tag)=>children(parent,tag)[0];
function attrs(node, values) {
    for(const [name,value] of Object.entries(values))node.setAttribute(name,String(value));
    return node;
}
function hp(doc,name,attributes={}) {return attrs(doc.createElementNS(HP,"hp:"+name),attributes);}
function xml(source){
    const doc=new DOMParser().parseFromString(source,"application/xml");
    if(doc.getElementsByTagName("parsererror").length)throw Error("서식 XML을 읽을 수 없습니다.");
    return doc;
}
const serialize=doc=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+new XMLSerializer().serializeToString(doc.documentElement);
function clean(value){
    return Array.from(String(value)).filter(ch=>{
        const n=ch.codePointAt(0);
        return n===9||n===10||n===13||(n>=32&&n<=0xd7ff)||(n>=0xe000&&n<=0xfffd)||n>=0x10000;
    }).join("");
}
function removeLayout(p){children(p,"linesegarray").forEach(node=>node.remove());}
function textRun(sample,text,charStyle){
    const run=sample.cloneNode(false);
    if(charStyle!=null)run.setAttribute("charPrIDRef",String(charStyle));
    const doc=run.ownerDocument,t=hp(doc,"t");
    clean(text).replace(/\r\n?/g,"\n").split("\n").forEach((line,i)=>{
        if(i)t.append(hp(doc,"lineBreak"));
        if(line)t.append(doc.createTextNode(line));
    });
    run.append(t);
    return run;
}
function put(p,text,charStyle){
    const run=first(p,"run");
    if(!run)throw Error("서식의 텍스트 문단을 찾을 수 없습니다.");
    p.replaceChildren(textRun(run,text,charStyle));
}
function cellsByAddress(table){
    const cells=new Map();
    for(const row of children(table,"tr"))for(const cell of children(row,"tc")){
        const a=first(cell,"cellAddr");
        cells.set(a.getAttribute("rowAddr")+","+a.getAttribute("colAddr"),cell);
    }
    return cells;
}
function styleApplicationBorders(header,table){
    const fills=header.getElementsByTagNameNS("*","borderFills")[0];
    const originals=children(fills,"borderFill");
    const base=originals.find(fill=>fill.getAttribute("id")===table.getAttribute("borderFillIDRef"));
    const variants=new Map();
    let nextId=1+Math.max(...originals.map(fill=>Number(fill.getAttribute("id"))));
    function borderId(edges){
        const key=edges.join(",");
        if(!variants.has(key)){
            const fill=base.cloneNode(true);
            fill.setAttribute("id",String(nextId++));
            for(const side of ["left","right","top","bottom"]){
                attrs(first(fill,side+"Border"),{type:"SOLID",color:"#666666",width:edges.includes(side)?"0.6 mm":"0.2 mm"});
            }
            fills.append(fill);
            variants.set(key,fill.getAttribute("id"));
        }
        return variants.get(key);
    }
    const columns=Number(table.getAttribute("colCnt")), rows=Number(table.getAttribute("rowCnt"));
    table.setAttribute("borderFillIDRef",borderId([]));
    for(const cell of cellsByAddress(table).values()){
        const address=first(cell,"cellAddr"), span=first(cell,"cellSpan");
        const col=Number(address.getAttribute("colAddr")), row=Number(address.getAttribute("rowAddr"));
        const edges=[];
        if(col===0)edges.push("left");
        if(col+Number(span.getAttribute("colSpan"))===columns)edges.push("right");
        if(row===0)edges.push("top");
        if(row+Number(span.getAttribute("rowSpan"))===rows)edges.push("bottom");
        cell.setAttribute("borderFillIDRef",borderId(edges));
    }
    fills.setAttribute("itemCnt",String(originals.length+variants.size));
}
function addFareStyle(header,sourceId,small=false){
    const props=header.getElementsByTagNameNS("*","charProperties")[0];
    const all=children(props,"charPr");
    const style=all.find(p=>p.getAttribute("id")===sourceId).cloneNode(true);
    const id=1+Math.max(...all.map(p=>Number(p.getAttribute("id"))));
    props.append(attrs(style,{id,textColor:"#808080"}));
    if(small)style.setAttribute("height","900");
    props.setAttribute("itemCnt",String(all.length+1));
    return id;
}
function addCheckStyle(header,sourceId,widthPercent=92){
    const props=header.getElementsByTagNameNS("*","charProperties")[0],all=children(props,"charPr");
    const id=1+Math.max(...all.map(p=>Number(p.getAttribute("id"))));
    const style=all.find(p=>p.getAttribute("id")===sourceId).cloneNode(true);
    attrs(style,{id,height:850});
    const ratio=first(style,"ratio");
    for(const name of ratio.getAttributeNames())ratio.setAttribute(name,String(widthPercent));
    props.append(style);props.setAttribute("itemCnt",String(all.length+1));return id;
}
function putAmount(p,value,style,reference,styles) {
    put(p,reference || value,reference?styles.reference:style);
}
function fillFront(table,fields,styles){
    const cells=cellsByAddress(table);
    for(const f of fields){
        const cell=cells.get(f.row+","+f.col);
        if(!cell)throw Error("서식 칸을 찾을 수 없습니다: "+f.label);
        const list=first(cell,"subList");
        if(f.amountCell || f.combined)list.setAttribute("lineWrap","SQUEEZE");
        const p=children(list,"p")[f.para??0];
        if(!p)throw Error("서식 문단을 찾을 수 없습니다: "+f.label);
        if(p.textContent===f.text && !f.muted && !f.reference)continue;
        if(f.legId && (f.text || f.reference))p.setAttribute("paraPrIDRef",styles.dataPara);
        putAmount(p,f.text,f.muted?styles.fare:undefined,f.reference,styles);
    }
    removeLayout(table.parentNode.parentNode);
}
// The signature grid shares column widths for the applicant and every passenger.
function signatureGrid(front,layout,styles,id){
    const doc=front.ownerDocument, tbl=front.cloneNode(false);
    const {widths,rows}=layout;
    const proto=cellsByAddress(front).get("6,8"), rowHeight=1640;
    const width=widths.reduce((a,b)=>a+b);
    attrs(tbl,{id,rowCnt:rows.length,colCnt:widths.length,borderFillIDRef:1});
    for(const c of front.children)if(c.localName!=="tr" && c.localName!=="cellzoneList")tbl.append(c.cloneNode(true));
    attrs(first(tbl,"sz"),{width,height:rows.length*rowHeight});
    attrs(first(tbl,"pos"),{treatAsChar:1,vertOffset:0,horzOffset:0});
    for(const tag of ["inMargin","outMargin"])if(first(tbl,tag))attrs(first(tbl,tag),{left:0,right:0,top:0,bottom:0});
    rows.forEach((values,r)=>{
        const row=hp(doc,"tr");
        values.forEach((value,c)=>{
            const cell=proto.cloneNode(true),list=first(cell,"subList"),p=first(list,"p");
            attrs(cell,{borderFillIDRef:1,hasMargin:1});
            attrs(first(cell,"cellAddr"),{colAddr:c,rowAddr:r});
            attrs(first(cell,"cellSpan"),{colSpan:1,rowSpan:1});
            attrs(first(cell,"cellSz"),{width:widths[c],height:rowHeight});
            attrs(first(cell,"cellMargin"),{left:0,right:0,top:0,bottom:0});
            attrs(list,{lineWrap:"SQUEEZE",vertAlign:"CENTER"});
            p.setAttribute("paraPrIDRef",styles.dataPara);
            put(p,value,styles.form);list.replaceChildren(p);row.append(cell);
        });tbl.append(row);
    });
    return tbl;
}
function fillSignatures(front,page,styles){
    if(!page.passengers.length)return;
    const list=first(cellsByAddress(front).get("10,0"),"subList");
    const paragraphs=children(list,"p"),p=paragraphs[8],run=first(p,"run");
    const layout=signatureLayout(page.name,page.passengers);
    const grid=signatureGrid(front,layout,styles,1700000000);
    // Reuse the space between declaration, date and applicant for the additional signatures.
    const passengerRows=layout.rows.length-1;
    for(const index of [0,4,5,7,9].slice(0,passengerRows+2))paragraphs[index].remove();
    run.replaceChildren(grid,hp(front.ownerDocument,"t"));p.replaceChildren(run);
}
function fillChecklist(table,notes,styles){
    const [header,bodyRow]=children(table,"tr");
    const headerHeight=1700;
    for(const [i,cell] of children(header,"tc").entries()){
        attrs(first(cell,"cellSz"),{height:headerHeight});
        const p=first(first(cell,"subList"),"p");
        put(p,i===0?receiptHeading:officerHeading);
    }
    attrs(first(table,"sz"),{height:headerHeight+evidenceBodyHeight});
    for(const cell of children(bodyRow,"tc"))attrs(first(cell,"cellSz"),{height:evidenceBodyHeight});
    const cell=cellsByAddress(table).get("1,1");
    const list=first(cell,"subList"),sample=first(list,"p"),[heading,body]=children(sample,"run");
    list.replaceChildren();
    for(const [i,note] of (notes.length?notes:[{}]).entries()){
        if(i){
            const space=sample.cloneNode(false);space.append(textRun(body,""));list.append(space);
        }
        const p=sample.cloneNode(false);
        const rows=numberedChecks(note.text);
        if(rows){
            if(note.title){p.append(textRun(heading,"☐ "+note.title));list.append(p);}
            for(const {number,lines} of rows){
                // The source paragraph already carries the template's hanging indent.
                const entry=sample.cloneNode(false);
                entry.append(textRun(body,number+" "+lines.join("\n"),styles.checkBody));
                list.append(entry);
            }
            continue;
        }
        const style=note.fareReference?styles.reference:undefined;
        if(note.title)p.append(textRun(heading,(note.fareReference?"":"☐ ")+note.title+(note.text?"\n":""),style));
        if(note.text||!note.title)p.append(textRun(body,note.text||"",style));
        if(note.boldText)p.append(textRun(heading,"\n"+note.boldText));
        list.append(p);
        if(note.citation){
            const citation=sample.cloneNode(false);
            citation.append(textRun(body,note.citation,styles.citation));
            list.append(citation);
        }
    }
    removeLayout(table.parentNode.parentNode);
}
// Evidence pages start at the compact column headings. Other continuations retain their titles.
function fillBackPages(section,front,back,pages,styles){
    const wrap=back.parentNode.parentNode,spacer=wrap.previousElementSibling,title=spacer.previousElementSibling;
    const prototype=[title,spacer,wrap].map(n=>n.cloneNode(true));
    title.remove();spacer.remove();wrap.setAttribute("pageBreak","1");
    fillChecklist(back,pages[0].right,styles);
    if(pages[0].evidenceHint){
        const list=first(cellsByAddress(back).get("1,0"),"subList");
        const hint=first(list,"p").cloneNode(true);
        put(hint,pages[0].evidenceHint);
        list.prepend(hint);
    }
    for(const [i,page] of pages.slice(1).entries()){
        const id=Number(back.getAttribute("id"))+i+1;
        if(page.kind==="signatures"){
            const [t,gap,p]=prototype.map(n=>n.cloneNode(true));
            put(t,page.title);
            p.getElementsByTagNameNS(HP,"tbl")[0].replaceWith(signatureGrid(front,signatureLayout("",page.passengers,true),styles,id));
            removeLayout(p);section.append(t,gap,p);
        }else if(page.kind==="routes"){
            appendRoutes(section,front,prototype[0],page,id,styles);
        }else{
            const p=prototype[2].cloneNode(true);
            p.setAttribute("pageBreak","1");
            const table=p.getElementsByTagNameNS(HP,"tbl")[0];
            table.setAttribute("id",String(id));fillChecklist(table,page.right,styles);
            section.append(p);
        }
    }
}
function appendRoutes(section,front,titleSample,page,id,styles){
    const title=titleSample.cloneNode(true);
    put(title,page.title);section.append(title);
    const parent=front.parentNode.parentNode.cloneNode(false),run=front.parentNode.cloneNode(false);
    const table=front.cloneNode(false),sampleCell=children(children(front,"tr")[6],"tc")[0];
    const widths=[7800,6200,8300,8300,6900,10383],heights=[3100,...page.rows.map(()=>3430)];
    const rows=[["일자","교통편","출발지","도착지","등급","금액"],
        ...page.rows.map(l=>[dateLabel(l.date),l.mode,l.from,l.to,l.tier,fareCell(l).text])];
    attrs(table,{id,colCnt:widths.length,rowCnt:rows.length});
    for(const c of front.children)if(c.localName!=="tr")table.append(c.cloneNode(true));
    attrs(first(table,"sz"),{width:widths.reduce((a,b)=>a+b),height:heights.reduce((a,b)=>a+b)});
    for(const [r,row] of rows.entries()){
        const tr=hp(section.ownerDocument,"tr");
        row.forEach((value,c)=>{
            const cell=sampleCell.cloneNode(true);
            attrs(cell,{borderFillIDRef:3,hasMargin:1});
            attrs(first(cell,"cellAddr"),{colAddr:c,rowAddr:r});
            attrs(first(cell,"cellSpan"),{colSpan:1,rowSpan:1});
            attrs(first(cell,"cellSz"),{width:widths[c],height:heights[r]});
            attrs(first(cell,"cellMargin"),{left:350,right:350,top:250,bottom:250});
            const list=first(cell,"subList"),p=first(list,"p");
            attrs(list,{vertAlign:"CENTER",lineWrap:r>0 && (c===5 || (c===1 && page.rows[r-1].mode.includes("·")))?"SQUEEZE":"BREAK"});p.setAttribute("paraPrIDRef",styles.dataPara);
            const reference=r>0 && c===5?fareCell(page.rows[r-1]).reference:"";
            putAmount(p,value,r===0?styles.heading:c===5&&isFareAmount(value)?styles.fare:styles.form,reference,styles);
            list.replaceChildren(p);tr.append(cell);
        });
        table.append(tr);
    }
    run.append(table,hp(section.ownerDocument,"t"));parent.append(run);section.append(parent);
}
// Expand the original application table before both native save and printing.
// Addresses and merged-cell sizes are local to each physical face.
function fillApplication(section,header,front,forms,styles){
    const doc=front.ownerDocument,wrap=front.parentNode.parentNode;
    const [title,space,tableWrap,...notes]=Array.from(section.children).slice(0,5);
    if(!title || tableWrap!==wrap || notes.length!==2)throw Error("신청서 제목과 주석을 확인할 수 없습니다.");
    const paraSet=header.getElementsByTagNameNS("*","paraProperties")[0];
    const charSet=header.getElementsByTagNameNS("*","charProperties")[0];
    const cache=new Map();
    function style(set,tag,base,key,modify){
        const name=[tag,base,key].join("/");
        if(cache.has(name))return cache.get(name);
        const list=children(set,tag);
        const id=1+Math.max(...list.map(n=>Number(n.getAttribute("id"))));
        const entry=list.find(n=>n.getAttribute("id")===String(base)).cloneNode(true);
        modify(entry);
        set.append(attrs(entry,{id}));set.setAttribute("itemCnt",String(list.length+1));
        cache.set(name,id);
        return id;
    }
    function format(p,height,align,size){
        const units=mmUnits(height);
        const id=style(paraSet,"paraPr",p.getAttribute("paraPrIDRef"),units+"-"+align,entry=>{
            attrs(first(entry,"align"),{horizontal:align});
            for(const line of entry.getElementsByTagNameNS("*","lineSpacing"))attrs(line,{type:"FIXED",value:units,unit:"HWPUNIT"});
            for(const margin of entry.getElementsByTagNameNS("*","margin"))
                for(const edge of Array.from(margin.children))if(edge.hasAttribute("value"))attrs(edge,{value:0});
        });
        attrs(p,{paraPrIDRef:id,pageBreak:0,columnBreak:0});
        removeLayout(p);
        if(size)for(const run of children(p,"run")){
            const font=style(charSet,"charPr",run.getAttribute("charPrIDRef"),size,
                entry=>attrs(entry,{height:Math.round(size*100)}));
            attrs(run,{charPrIDRef:font});
        }
        return p;
    }
    function blank(mm){
        const spacer=space.cloneNode(true);
        put(spacer,"",styles.form);
        return format(spacer,mm,"LEFT",Math.min(8,mm*2));
    }
    const sampleRows=children(front,"tr");
    const totalWidth=formTracks.reduce((a,b)=>a+b,0);
    function resizeRow(row,r,sheet,footer){
        for(const cell of children(row,"tc")){
            const addr=first(cell,"cellAddr"),span=first(cell,"cellSpan");
            const c=Number(addr.getAttribute("colAddr")),count=Number(span.getAttribute("colSpan"));
            if(!footer && r===sheet.headingRows && c===0)attrs(span,{rowSpan:sheet.dataRows+1});
            if(!sheet.tableRows)attrs(span,{colSpan:1});
            const width=footer?totalWidth:formTracks.slice(c,c+count).reduce((a,b)=>a+b,0);
            const height=footer?mmUnits(sheet.footer):mmUnits(sheet.rowHeight)*Number(span.getAttribute("rowSpan"));
            attrs(addr,{rowAddr:r});
            attrs(first(cell,"cellSz"),{width,height});
            attrs(cell,{hasMargin:1});
            const pad=mmUnits(footer?2.5:.5);
            attrs(first(cell,"cellMargin"),{left:pad,right:pad,top:0,bottom:0});
            attrs(first(cell,"subList"),{vertAlign:"CENTER",lineWrap:footer?"BREAK":"SQUEEZE"});
        }
    }
    function footerContent(cell,page){
        const list=first(cell,"subList"),ps=children(list,"p");
        const {line,font,gaps}=page.sheet;
        const signature=ps[8];
        const content=[format(ps[1],line,"LEFT",font),blank(gaps[0]),
            format(ps[3],line,"LEFT",font),blank(gaps[1]),format(ps[6],line,"CENTER",font),
            blank(gaps[2])];
        if(page.passengers.length){
            const grid=signatureGrid(front,signatureLayout(page.name,page.passengers),styles,1700000000);
            const rowHeight=mmUnits(line);
            attrs(first(grid,"sz"),{height:rowHeight*Number(grid.getAttribute("rowCnt"))});
            for(const cell of cellsByAddress(grid).values()){
                attrs(first(cell,"cellSz"),{height:rowHeight});
                format(first(first(cell,"subList"),"p"),line*.95,"CENTER",font);
            }
            const run=first(signature,"run");
            run.replaceChildren(grid,hp(doc,"t"));signature.replaceChildren(run);
            format(signature,line*Number(grid.getAttribute("rowCnt")),"CENTER");
        }else format(signature,line,"CENTER",font);
        content.push(signature);list.replaceChildren(...content);
    }
    const output=[];
    for(const [i,page] of forms.entries()){
        const {sheet}=page;
        if(sheet.first)output.push(format(title.cloneNode(true),sheet.heading-4,"CENTER",16),blank(4));
        const p=wrap.cloneNode(true),table=p.getElementsByTagNameNS(HP,"tbl")[0];
        removeLayout(p);
        attrs(p,{pageBreak:i?1:0});
        children(table,"tr").forEach(n=>n.remove());
        const templates=sheet.first ? sampleRows.slice(0,5) : [];
        if(sheet.dataRows){
            templates.push(sampleRows[5]);
            for(let j=0;j<sheet.dataRows;j++)templates.push(sampleRows[6]);
        }
        if(sheet.last)templates.push(sampleRows[10]);
        attrs(table,{id:i?1700100000+i:front.getAttribute("id"),rowCnt:templates.length,
            colCnt:sheet.tableRows?formTracks.length:1,pageBreak:"NONE"});
        attrs(first(table,"sz"),{width:totalWidth,height:mmUnits(sheet.rowHeight)*sheet.tableRows+mmUnits(sheet.footer)});
        attrs(first(table,"outMargin"),{left:0,right:0,top:0,bottom:0});
        templates.forEach((source,r)=>{
            const row=source.cloneNode(true);
            resizeRow(row,r,sheet,r===sheet.tableRows);
            table.append(row);
        });
        fillFront(table,page.fields,styles);
        for(const [key,cell] of cellsByAddress(table)){
            const [r,c]=key.split(",").map(Number);
            if(r===sheet.tableRows){footerContent(cell,page);continue;}
            const list=first(cell,"subList");
            if(sheet.first && r===3 && c===1){
                const text=first(list,"p");
                put(text,"상한액 또는\n지급받은 선금");
                list.replaceChildren(text);
            }
            for(const para of children(list,"p"))format(para,4.54,"CENTER");
        }
        styleApplicationBorders(header,table);
        output.push(p);
        if(sheet.last)for(const [j,text] of layout.footnotes.entries()){
            const para=notes[j].cloneNode(true);
            put(para,text);
            output.push(format(para,sheet.notes/layout.footnotes.length,"LEFT",9));
        }
    }
    for(const p of [title,space,...notes])p.remove();
    wrap.replaceWith(...output);
}

let templatePromise;
function template(){
    if(!templatePromise)templatePromise=(async()=>{
        await import("./jszip.min.js");
        const response=await fetch(new URL("form6.hwpx",import.meta.url));
        if(!response.ok)throw Error("정산서 서식을 불러오지 못했습니다.");
        const data=await response.arrayBuffer();
        if(data.byteLength!==45771)throw Error("정산서 서식의 크기가 다릅니다.");
        if(globalThis.crypto?.subtle){
            const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
            if(hash!==templateHash)throw Error("정산서 서식이 다릅니다.");
        }
        return data;
    })().catch(e=>{templatePromise=null;throw e;});
    return templatePromise;
}
export async function prepareDocument(pages){
    const bytes=await template();
    const zip=await window.JSZip.loadAsync(bytes,{checkCRC32:true});
    const header=xml(await zip.file("Contents/header.xml").async("string"));
    const body=xml(await zip.file("Contents/section0.xml").async("string"));
    const [front,back]=body.getElementsByTagNameNS(HP,"tbl");
    const data=first(first(cellsByAddress(front).get("6,8"),"subList"),"p");
    const form=first(data,"run").getAttribute("charPrIDRef");
    const check=first(first(cellsByAddress(back).get("1,1"),"subList"),"p");
    const checkBody=children(check,"run")[1].getAttribute("charPrIDRef");
    const styles={form,dataPara:data.getAttribute("paraPrIDRef"),fare:addFareStyle(header,form),reference:addFareStyle(header,form,true),
        checkBody:addCheckStyle(header,checkBody),citation:addCheckStyle(header,checkBody,82),
        heading:first(check,"run").getAttribute("charPrIDRef")};
    const section=body.documentElement,intro=section.firstElementChild;
    const sectionRun=first(intro,"run").cloneNode(true);
    intro.remove();
    if(pages[0].sheet){
        const forms=pages.filter(page=>page.kind==="form");
        const evidence=pages.filter(page=>page.kind==="evidence");
        const signatures=pages.filter(page=>page.kind==="signatures");
        fillBackPages(section,front,back,[...evidence,...signatures],styles);
        fillApplication(section,header,front,forms,styles);
        if(signatures.length){
            const wraps=Array.from(section.children).slice(-3*signatures.length);
            back.parentNode.parentNode.before(...wraps);
        }
    }else{
        fillFront(front,pages[0].fields,styles);
        fillSignatures(front,pages[0],styles);
        fillBackPages(section,front,back,pages.slice(1),styles);
        styleApplicationBorders(header,front);
    }
    return {zip,header,body,back,sectionRun};
}
// Store one section per physical side so extra pages also alternate the binding margin.
function pageSections(body,sectionRun,manifest){
    const item=manifest.querySelector('[id="section0"]'),spine=manifest.querySelector('[idref="section0"]');
    const sections=[];
    const units=mm=>Math.round(mm*7200/25.4);
    for(const p of Array.from(body.documentElement.children)){
        const begins=!sections.length || p.getAttribute("pageBreak")==="1";
        if(begins){
            const index=sections.length;
            const root=body.documentElement.cloneNode(false);
            const control=sectionRun.cloneNode(true);
            const pr=control.getElementsByTagNameNS(HP,"pagePr")[0], edges=pageMargins(index);
            attrs(pr,{gutterType:"TOP_BOTTOM"});
            attrs(first(pr,"margin"),{left:units(paper.side),right:units(paper.side),top:units(edges.top-paper.header),
                bottom:units(edges.bottom-paper.footer),header:units(paper.header),footer:units(paper.footer),gutter:0});
            p.prepend(control);p.setAttribute("pageBreak","0");removeLayout(p);
            sections.push(root);
            if(index){
                item.parentNode.append(attrs(item.cloneNode(false),{id:"section"+index,href:"Contents/section"+index+".xml"}));
                spine.parentNode.append(attrs(spine.cloneNode(false),{idref:"section"+index}));
            }
        }
        sections.at(-1).append(p);
    }
    return sections;
}
export async function exportDocument(pages){
    const {zip,header,body,back,sectionRun}=await prepareDocument(pages);
    const thumb=await thumbnail(pages[0]);
    const paragraphs=Array.from(body.getElementsByTagNameNS(HP,"p")).filter(p=>!p.getElementsByTagNameNS(HP,"tbl").length);
    const bodyText=paragraphs.map(p=>Array.from(p.getElementsByTagNameNS(HP,"t")).map(t=>
        Array.from(t.childNodes,n=>n.localName==="lineBreak"?"\r\n":n.textContent).join("")).join("")).join("\r\n");
    const manifest=xml(await zip.file("Contents/content.hpf").async("string"));
    const glue=await fetch(glueIcon);
    if(!glue.ok)throw Error("증빙 제목의 딱풀 그림을 불러오지 못했습니다.");
    addPictureFile(manifest,zip,"glueStick",await glue.arrayBuffer());
    const evidenceTables=Array.from(body.getElementsByTagNameNS(HP,"tbl")).filter(table=>
        first(first(first(table,"tr"),"tc"),"subList")?.textContent===receiptHeading);
    for(const [i,table] of evidenceTables.entries()){
        const p=first(first(cellsByAddress(table).get("0,0"),"subList"),"p");
        const run=first(p,"run");
        first(run,"t").append(" ");
        inlinePicture(run,"glueStick",1700200000+2*i,1250,1250);
    }
    const image=pages.find(p=>p.kind==="evidence")?.evidencePng;
    if(image)attachEvidence(cellsByAddress(back).get("1,0"),manifest,zip,image);
    const sections=pageSections(body,sectionRun,manifest);
    header.documentElement.setAttribute("secCnt",String(sections.length));
    const replacements=new Map([["Contents/header.xml",serialize(header)],["Contents/content.hpf",serialize(manifest)],
        ["Preview/PrvText.txt",bodyText],["Preview/PrvImage.png",await thumb.arrayBuffer()]]);
    sections.forEach((root,i)=>replacements.set("Contents/section"+i+".xml",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+new XMLSerializer().serializeToString(root)));
    for(const [name,value] of replacements)zip.file(name,value,{createFolders:false,
        compression:name.endsWith(".png")?"STORE":"DEFLATE",date:zip.file(name)?.date || zip.file("Contents/section0.xml").date});
    return zip.generateAsync({type:"blob",mimeType:"application/hwp+zip",compression:"STORE"});
}
