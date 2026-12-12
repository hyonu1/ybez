import layout from "./form-layout.js";
import {dateLabel, money, officeNotes, trainingEvidence,selectedModes,modes} from "./model.js";

// Logical row/column addresses come from form6.hwpx; rectangles are on its 724×1024 preview.
export function isFareAmount(value) { return /^[\d,]+원$/.test(value); }
export function fareCell(leg) {
    const automatic=leg.fare==null || leg.fare==="";
    return {text:automatic && isFareAmount(leg.amount)?"":leg.amount,reference:""};
}
const modeLabel=l=>modes.filter(m=>selectedModes(l).includes(m)).join("·");
export function formFields(d, v, desktop=false) {
    const fields = [];
    function field(id, label, row, col, rect, text, opts={}) {
        const amountCell = ["advance","hotelPaid","mealAdvance","mealSpent"].includes(id) || opts.key === "fare";
        fields.push({id,label,row,col,rect,text:String(text ?? ""),amountCell,...opts});
    }
    const m = s => s !== "" && s != null ? money(s) : "";
    field("org","소속",0,1,[125,136,234,43],d.org);
    field("rank","직급/직위",0,6,[411,136,110,43],d.rank);
    field("name","성명",0,10,[571,136,75,43],d.name);
    field("period","출장일시",1,2,[222,184,425,30],[dateLabel(d.start),d.startTime,"~",dateLabel(d.end),d.endTime].filter(Boolean).join(" "));
    const institution=desktop ? (d.tripPlace || "").trim() : "";
    const city=desktop ? v.visitCities : v.destination;
    const suffix=city ? "("+city+")" : "";
    const tripPlace=institution && city && !institution.endsWith(suffix) ? institution+suffix : institution || city;
    field("destination","출장지",2,2,[222,218,425,31],tripPlace);
    field("advance","숙박비 상한액 또는 선금",3,2,[222,253,65,55],d.advance ? m(d.advance) : v.hasHotel ? d.claimClass === 1 ? "실비" : m(v.cap) : "");
    field("hotelPaid","숙박비 실제소요액",3,4,[352,253,67,55],m(desktop ? v.actualPaid : v.paid));
    field("overReason","숙박비 초과지출 사유",3,8,[507,253,140,55],desktop || v.hasHotel ? d.overReason : "");
    field("mealAdvance","식비 지급받은 금액",4,2,[222,312,65,54],m(d.mealAdvance));
    field("mealSpent","식비 실제소요액",4,4,[352,312,67,54],m(d.mealSpent));
    field("mealReason","식비 초과지출 사유",4,8,[507,312,140,54],d.mealReason);
    v.legs.slice(0,4).forEach((l,i)=>{
        const y=405+41.8*i, fare=fareCell(l);
        const columns=[
            ["date","이동일",1,125,92, dateLabel(l.date)],["mode","교통편",2,222,65,modeLabel(l)],
            ["from","출발지",3,292,56,l.from],["to","도착지",4,352,67,l.to],
            ["grade","등급",7,424,79,l.tier],["fare","운임",8,507,140,fare.text]
        ];
        columns.forEach(([k,label,col,x,width,text]) => field(l.id+"."+k,label,6+i,col,[x,y,width,37],text,
            {legId:l.id,key:k,combined:k==="mode" && text!==l.mode,reference:k==="fare"?fare.reference:"",muted:k==="fare" && isFareAmount(text)}));
    });
    if(desktop){
        const numbered=v.receipts.length>1;
        const entries=v.receipts.map((s,i)=>(numbered?(i+1)+". ":"")+s+" 1부.");
        const attachment=entries.length?"첨부  "+entries.join("\n\u3000\u3000  "):"첨부";
        field("attachments","첨부",10,0,[76,666,565,48],attachment,{para:3,left:true,entries});
    }else{
        const all=v.receipts.map((s,i)=>(i+1)+". "+s).join("   ");
        let attachment="첨 부 : "+all;
        if(all.length>100) attachment="첨 부 : "+v.receipts[0]+" 외 "+(v.receipts.length-1)+"종";
        field("attachments","첨부",10,0,[76,666,565,48],attachment,{para:3,left:true});
    }
    field("signed","신청일",10,0,[215,744,293,36],dateLabel(d.signed),{para:6});
    const signature="신 청 인   성 명     "+d.name+"     (인)";
    field("signature","신청인 성명",10,0,[192,786,449,39],signature,{para:8});
    return fields;
}
export function wrapLines(text, limit) {
    const lines=[];
    const width = text => Array.from(text).reduce((n,ch)=>n+(ch.charCodeAt(0)<256?0.58:1),0);
    for(const paragraph of String(text).split("\n")){
        let line="";
        for(const word of paragraph.trim().split(/\s+/)){
            if(line && width(line+" "+word)>limit){lines.push(line);line="";}
            if(line)line+=" ";
            for(const ch of word){if(line && width(line+ch)>limit){lines.push(line);line="";}line+=ch;}
        }
        lines.push(line);
    }
    return lines;
}
// Keep each numbered check and its tip together in the preview and in HWPX.
export function numberedChecks(text){
    if(!text?.startsWith("① "))return null;
    const rows=[];
    for(const line of text.split("\n")){
        if(/^[①②③] /.test(line))rows.push({number:line[0],lines:[line.slice(2)]});
        else rows[rows.length-1].lines.push(line);
    }
    return rows;
}
// Body below the evidence header, in HWP units. Use the same space when paginating and exporting.
export const evidenceBodyHeight=66600;
function evidencePages(notes) {
    const pages=[[]];
    // 250 units of padding on both ends and 10 pt headings at 130% line spacing.
    const capacity=Math.floor((evidenceBodyHeight-2*250)/(1000*1.3))-1;
    let used=0;
    function next(){pages.push([]);used=0;}
    function append(note, cost){
        if(used && used+1+cost>capacity)next();
        pages.at(-1).push(note);
        used+=(used?1:0)+cost;
    }
    for(const note of notes){
        const title=note.title || "", body=note.text || "";
        const headingLines=title?wrapLines("☐ "+title,17).length:0;
        const content=[body,note.boldText,note.citation].filter(Boolean).join("\n");
        // Numbered checks use 8.5 pt condensed type, with a hanging indent.
        const bodyLines=content?wrapLines(content,numberedChecks(body)?20:17):[];

        if(headingLines+bodyLines.length<=capacity){
            append({...note,title,text:body},headingLines+bodyLines.length);
            continue;
        }
        // Split only entries that cannot fit on a full sheet. Ordinary notes retain the source wording.
        if(used)next();
        let offset=0;
        do {
            const first=offset===0, count=capacity-(first?headingLines:0);
            const chunk=bodyLines.slice(offset,offset+Math.max(1,count));
            append({...note,title:first?title:"",text:chunk.join("\n"),boldText:undefined,citation:undefined},(first?headingLines:0)+chunk.length);
            offset+=chunk.length;
            if(offset<bodyLines.length)next();
        } while(offset<bodyLines.length);
    }
    return pages;
}
export const frontPassengerLimit=9;
// Each signature row uses the same label cell. Fill a column top to bottom before opening the next.
export function signatureLayout(applicant, passengers, continuation=false) {
    const columns=continuation ? 1 : Math.max(1,Math.ceil(passengers.length/3));
    const widths=[
        [11200,5700,4000,8500,3900,11200],
        [11200,5700,4000,6750,2800,6750,2800,4500],
        [11200,5700,3600,5100,2300,5100,2300,5100,2300,1800]
    ][columns-1];
    const rows=[];
    function row(label,caption) {
        const cells=Array(widths.length).fill("");
        cells[1]=label;cells[2]=caption;
        rows.push(cells);
        return cells;
    }
    if(!continuation){const cells=row("신 청 인","성 명");cells[3]=applicant;cells[4]="(인)";}
    const height=continuation ? passengers.length : Math.min(3,passengers.length);
    for(let r=0;r<height;r++){
        const cells=row("동 승 인","");
        for(let c=0;c<columns;c++){
            const index=c*height+r;
            if(index<passengers.length){cells[3+2*c]=passengers[index];cells[4+2*c]="(인)";}
        }
    }
    return {widths,rows};
}
export function documentPages(d,v,seed,editPassengers=false) {
    const names=d.passengers || [];
    const passengers=editPassengers ? names : names.map(name=>name.trim()).filter(Boolean);
    const pages=[{kind:"form",title:"정산서",fields:formFields(d,v,seed.desktop),name:d.name,passengers:passengers.slice(0,frontPassengerLimit)}];
    for(const [i,notes] of evidencePages(officeNotes(d,v,seed)).entries()){
        pages.push({kind:"evidence",title:layout.backTitle+(i?" (계속)":""),right:notes,
            evidenceHint:!i && seed.training ? trainingEvidence : ""});
    }
    for(let i=4;i<v.legs.length;i+=12)pages.push({kind:"routes",title:i===4?"운임 계속":"운임 계속 ("+(1+(i-4)/12)+")",
        rows:v.legs.slice(i,i+12).map(l=>({...l,mode:modeLabel(l)})),start:i+1});
    // Keep all names when reopening an older draft with more passengers than the form now accepts.
    for(let i=frontPassengerLimit;i<passengers.length;i+=20)pages.push({kind:"signatures",title:"동승인 서명 (계속)"+(i>frontPassengerLimit?" "+(1+(i-frontPassengerLimit)/20):""),start:i,passengers:passengers.slice(i,i+20)});
    return pages;
}
export async function thumbnail({fields,name,passengers}) {
    const image=new Image();
    image.src=new URL("form6.png",import.meta.url).href;
    await Promise.all([image.decode(),document.fonts.load('16px "휴먼명조"').catch(()=>[])]);
    const c=document.createElement("canvas");
    c.width=image.naturalWidth;c.height=image.naturalHeight;
    const ctx=c.getContext("2d");
    ctx.drawImage(image,0,0);
    for(const f of fields){
        if(passengers.length && f.id==="signature")continue;
        const [x,y,w,h]=f.rect;
        ctx.fillStyle="#fff";ctx.fillRect(x,y,w,h);
        if(!f.text && !f.reference) continue;
        ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
        ctx.fillStyle=f.muted?"#808080":"#000000";
        ctx.font=(12*c.width/595.28)+'px "휴먼명조","HCR Batang","바탕",serif';
        ctx.textAlign=f.left?"left":"center";ctx.textBaseline="middle";
        if(f.entries?.length){
            const step=Math.min(16,h/f.entries.length);
            if(step<16)ctx.font=(step*0.9)+'px "휴먼명조","HCR Batang","바탕",serif';
            const prefix="첨부  ", indent=ctx.measureText(prefix).width;
            const firstY=y+h/2-(f.entries.length-1)*step/2;
            ctx.fillText(prefix,x+2,firstY);
            f.entries.forEach((entry,i)=>ctx.fillText(entry,x+2+indent,firstY+i*step,w-indent-3));
            ctx.restore();
            continue;
        }
        const lines=f.reference?f.reference.split("\n"):(f.amountCell || f.combined)?[f.text]:wrapLines(f.text,Math.max(5,Math.floor(w/14)));
        lines.forEach((line,i)=>{
            if(f.reference){
                ctx.font=(9*c.width/595.28)+'px "휴먼명조","HCR Batang","바탕",serif';
                ctx.fillStyle="#808080";
            }
            ctx.fillText(line,f.left?x+2:x+w/2,y+h/2+(i-(lines.length-1)/2)*16,w-3);
        });
        ctx.restore();
    }
    if(passengers.length){
        ctx.fillStyle="#fff";ctx.fillRect(120,782,485,67);
        ctx.fillStyle="#000";ctx.textAlign="center";ctx.textBaseline="middle";
        ctx.font='14px "휴먼명조","HCR Batang","바탕",serif';
        const {widths,rows}=signatureLayout(name,passengers);
        const total=widths.reduce((sum,w)=>sum+w,0);
        rows.forEach((cells,r)=>{
            let x=64;
            cells.forEach((value,c)=>{
                const width=widths[c]/total*572;
                if(value)ctx.fillText(value,x+width/2,790+r*16,width-2);
                x+=width;
            });
        });
    }
    return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error("미리보기 저장 실패")),"image/png"));
}
