import {documentFont,documentFontCss} from "./form.js";
import {prepareDocument} from "./hwpx.js?printLayout=2";
import layout,{paper,pageMargins,formTracks,receiptHeading,glueIcon} from "./form-layout.js";
import {evidenceWidth,evidenceHeight} from "./evidence-image.js";

const hpChildren=(node,name)=>Array.from(node.children).filter(child=>child.localName===name);
const child=(node,name)=>hpChildren(node,name)[0];
const number=(node,attr)=>Number(node?.getAttribute(attr) || 0);
const pt=units=>units/100+"pt";

function styleMap(header,name){
    return new Map(Array.from(header.getElementsByTagNameNS("*",name),n=>[n.getAttribute("id"),n]));
}

// The XML below is the filled document used by HWPX save, including its merged cells,
// blank paragraphs, section breaks and passenger tables.
function printSheets(doc,prepared,evidenceUrl){
    const chars=styleMap(prepared.header,"charPr");
    const paras=styleMap(prepared.header,"paraPr");
    const borders=styleMap(prepared.header,"borderFill");
    const sheets=[],layoutSide=paper.side;
    function table(source){
        const el=doc.createElement("table"), rows=hpChildren(source,"tr");
        const size=child(source,"sz"), width=number(size,"width");
        el.style.width=pt(width);
        const columns=doc.createElement("colgroup");
        const widths=number(source,"colCnt")===layout.columns.length && width===formTracks.reduce((a,b)=>a+b,0)
            ? formTracks : number(source,"colCnt")===layout.columns.length && number(source,"rowCnt")===11 ? layout.columns : hpChildren(rows[0],"tc").map(cell=>number(child(cell,"cellSz"),"width"));
        for(const w of widths){
            const col=doc.createElement("col");col.style.width=(100*w/width)+"%";columns.append(col);
        }
        el.append(columns);
        const tbody=el.createTBody();
        for(const [rowIndex,row] of rows.entries()){
            const tr=tbody.insertRow(), cells=hpChildren(row,"tc");
            const single=cells.find(cell=>number(child(cell,"cellSpan"),"rowSpan")===1);
            if(single)tr.style.height=pt(number(child(single,"cellSz"),"height"));
            for(const [columnIndex,cell] of cells.entries()){
                const td=tr.insertCell(), span=child(cell,"cellSpan"), list=child(cell,"subList");
                td.rowSpan=number(span,"rowSpan");td.colSpan=number(span,"colSpan");
                td.style.verticalAlign=({CENTER:"middle",TOP:"top",BOTTOM:"bottom"})[list.getAttribute("vertAlign")]||"middle";
                const margin=number(cell,"hasMargin")?child(cell,"cellMargin"):child(source,"inMargin");
                const style=borders.get(cell.getAttribute("borderFillIDRef"));
                for(const side of ["top","right","bottom","left"]){
                    td.style.setProperty("padding-"+side,pt(number(margin,side)));
                    const border=child(style,side+"Border");
                    const type=border.getAttribute("type");
                    td.style.setProperty("border-"+side,type==="NONE"?"none":
                        parseFloat(border.getAttribute("width"))+"mm "+(type==="DASH"?"dashed":"solid")+" "+border.getAttribute("color"));
                }
                for(const p of hpChildren(list,"p"))td.append(paragraph(p,list.getAttribute("lineWrap")==="SQUEEZE"));
                if(rowIndex===0 && columnIndex===0 && list.textContent===receiptHeading){
                    const icon=doc.createElement("img");
                    icon.src=glueIcon;icon.alt="";icon.className="glue-icon";
                    td.querySelector(".paragraph>div").append(" ",icon);
                }
                if(evidenceUrl && source===prepared.back && rowIndex===1 && columnIndex===0){
                    const img=doc.createElement("img");img.src=evidenceUrl;img.alt="출장 증빙";
                    img.style.width=pt(evidenceWidth);img.style.height=pt(evidenceHeight);
                    td.lastElementChild.replaceWith(img);
                }
            }
        }
        return el;
    }
    function paragraph(p,squeeze=false){
        const runs=hpChildren(p,"run");
        const nested=runs.flatMap(r=>hpChildren(r,"tbl"))[0];
        if(nested)return table(nested);
        const block=doc.createElement("div"), line=doc.createElement("div");
        block.className="paragraph";block.append(line);
        const para=paras.get(p.getAttribute("paraPrIDRef"));
        const align=child(para,"align").getAttribute("horizontal");
        block.style.textAlign=({CENTER:"center",RIGHT:"right",LEFT:"left",JUSTIFY:"justify"})[align] || "left";
        const firstDesc=name=>para.getElementsByTagNameNS("*",name)[0];
        const indent=number(firstDesc("intent"),"value")/2;
        if(align!=="CENTER"){
            block.style.marginLeft=pt(number(firstDesc("left"),"value")/2+Math.max(0,-indent));
            block.style.marginRight=pt(number(firstDesc("right"),"value")/2);
            line.style.textIndent=pt(indent);
        }
        const spacing=firstDesc("lineSpacing");
        block.style.lineHeight=spacing?.getAttribute("type")==="FIXED" ? pt(number(spacing,"value")) :
            String(number(spacing,"value")/100 || 1);
        let ratio=1;
        for(const [i,run] of runs.entries()){
            const cs=chars.get(run.getAttribute("charPrIDRef"));
            const span=doc.createElement("span");
            span.style.fontSize=pt(number(cs,"height"));
            span.style.color=cs.getAttribute("textColor");
            if(child(cs,"bold"))span.style.fontWeight="bold";
            span.style.letterSpacing=(number(child(cs,"spacing"),"hangul")/100)+"em";
            if(i===0){
                block.style.fontSize=span.style.fontSize;
                ratio=number(child(cs,"ratio"),"hangul")/100 || 1;
            }
            for(const t of hpChildren(run,"t"))for(const part of t.childNodes){
                if(part.nodeType===3)span.append(part.textContent);
                else if(part.localName==="lineBreak")span.append(doc.createElement("br"));
                else if(part.localName==="tab")span.append("\t");
            }
            line.append(span);
        }
        if(!line.textContent && !line.querySelector("br"))line.append("\u00a0");
        line.style.width=(100/ratio)+"%";line.style.transform="scaleX("+ratio+")";
        if(squeeze || p.getAttribute("paraPrIDRef")==="22")line.className="fit-line";
        return block;
    }
    for(const p of hpChildren(prepared.body.documentElement,"p")){
        if(!sheets.length || number(p,"pageBreak")){
            const section=doc.createElement("section"),paper=doc.createElement("article");
            const edges=pageMargins(sheets.length);
            section.style.padding=edges.top+"mm "+layoutSide+"mm "+edges.bottom+"mm";
            section.append(paper);sheets.push(section);doc.body.append(section);
        }
        sheets.at(-1).firstElementChild.append(paragraph(p));
    }
    return sheets;
}

async function layoutPages(pages,consume){
    const prepared=await prepareDocument(pages);
    const frame=document.createElement("iframe");
    frame.title="정산서 인쇄";
    frame.style.cssText="position:fixed;left:-3000px;top:0;width:210mm;height:297mm;border:0;pointer-events:none";
    document.body.append(frame);
    const doc=frame.contentDocument,win=frame.contentWindow;
    let imageUrl;
    function remove(){
        if(imageUrl)URL.revokeObjectURL(imageUrl);
        frame.remove();
    }
    try{
        doc.documentElement.lang="ko";
        const css=doc.createElement("style");
        css.textContent=`
        ${documentFontCss}
        @page{size:A4 portrait;margin:0}
        *{box-sizing:border-box}
        html,body{margin:0;padding:0;background:white;color:#000;font-family:${documentFont}}
        section{position:relative;width:${paper.width}mm;height:calc(${paper.height}mm - .04mm);break-inside:avoid}
        section+section{break-before:page}
        article{position:absolute;transform-origin:top left}
        table{border-spacing:0;border-collapse:collapse;table-layout:fixed;margin-inline:auto}
        td{white-space:normal;overflow-wrap:anywhere}
        td img{display:block;object-fit:contain;max-width:100%}
        td .glue-icon{display:inline-block;width:12.5pt;height:12.5pt;vertical-align:-.18em}
        .paragraph>div{transform-origin:top left;white-space:pre-wrap}
        .paragraph>.fit-line{white-space:pre}
        `;
        doc.head.append(css);
        const evidence=pages.find(p=>p.kind==="evidence");
        if(evidence?.evidencePng)imageUrl=URL.createObjectURL(new Blob([evidence.evidencePng],{type:"image/png"}));
        const sheets=printSheets(doc,prepared,imageUrl);
        for(const section of sheets){
            const paper=section.firstElementChild;
            paper.style.width=paper.querySelector("table").style.width;
        }
        doc.body.getBoundingClientRect();
        await Promise.all([doc.fonts.ready,...Array.from(doc.images,img=>img.decode())]);
        for(const section of sheets){
            const paper=section.firstElementChild;
            for(const line of paper.querySelectorAll(".fit-line")){
                if(line.scrollWidth>line.clientWidth+1){
                    line.style.transform="scaleX("+line.parentElement.clientWidth/line.scrollWidth+")";
                }
            }
            // Scale once for the complete sheet. Relative row heights, columns and type stay together.
            const css=win.getComputedStyle(section),box=section.getBoundingClientRect();
            const left=parseFloat(css.paddingLeft),top=parseFloat(css.paddingTop);
            const width=box.width-left-parseFloat(css.paddingRight);
            const height=box.height-top-parseFloat(css.paddingBottom);
            const size=paper.getBoundingClientRect();
            const scale=Math.min(width/size.width,height/size.height);
            paper.style.transform="scale("+scale+")";
            paper.style.left=(left+(width-size.width*scale)/2)+"px";
            paper.style.top=top+"px";
        }
        if(consume){
            try{return await consume(sheets);}
            finally{remove();}
        }
        win.addEventListener("afterprint",()=>setTimeout(remove,0),{once:true});
        win.focus();win.print();
    }catch(err){remove();throw err;}
}

export function printPages(pages){return layoutPages(pages);}
export async function exportPdf(pages){
    const {pdfFromSheets}=await import("./pdf-output.js");
    return layoutPages(pages,pdfFromSheets);
}
