// Serialize the laid-out print sheets locally, using the browser's line breaks,
// font fallback, character spacing, table borders and scaled page positions.
import {paper} from "./form-layout.js";
const dpi=216;
const width=Math.round(paper.width*dpi/25.4),height=Math.round(paper.height*dpi/25.4);
const pageW=(paper.width*72/25.4).toFixed(4),pageH=(paper.height*72/25.4).toFixed(4);

async function raster(section){
    const doc=section.ownerDocument,win=doc.defaultView;
    const canvas=doc.createElement("canvas");
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext("2d",{alpha:false});
    if(!ctx)throw Error("PDF를 만들 메모리가 부족해요.");
    try{
        ctx.fillStyle="white";ctx.fillRect(0,0,width,height);
        const box=section.getBoundingClientRect();
        ctx.scale(width/box.width,height/box.height);ctx.translate(-box.x,-box.y);
        const article=section.firstElementChild;
        const scale=article.getBoundingClientRect().width/parseFloat(win.getComputedStyle(article).width);
        for(const cell of section.querySelectorAll("td")){
            const {left:x,right:r,top:y,bottom:b}=cell.getBoundingClientRect(),css=win.getComputedStyle(cell);
            for(const [edge,x1,y1,x2,y2] of [["Top",x,y,r,y],["Right",r,y,r,b],["Bottom",x,b,r,b],["Left",x,y,x,b]]){
                const style=css["border"+edge+"Style"],size=parseFloat(css["border"+edge+"Width"])*scale;
                if(!size||style==="none")continue;
                ctx.lineWidth=size;ctx.strokeStyle=css["border"+edge+"Color"];
                ctx.setLineDash(style==="dashed"?[3*size,2*size]:[]);
                ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
            }
        }
        for(const img of section.querySelectorAll("img")){
            const rect=img.getBoundingClientRect();
            const factor=Math.min(rect.width/img.naturalWidth,rect.height/img.naturalHeight);
            const w=factor*img.naturalWidth,h=factor*img.naturalHeight;
            ctx.drawImage(img,rect.x+(rect.width-w)/2,rect.y+(rect.height-h)/2,w,h);
        }
        const range=doc.createRange();
        for(const span of section.querySelectorAll(".paragraph span")){
            const style=win.getComputedStyle(span);
            ctx.font=style.fontWeight+" "+parseFloat(style.fontSize)*scale+"px "+style.fontFamily;
            ctx.fillStyle=style.color;ctx.textBaseline="alphabetic";
            const m=ctx.measureText("한Ag");
            const baseline=((m.fontBoundingBoxAscent??m.actualBoundingBoxAscent)-(m.fontBoundingBoxDescent??m.actualBoundingBoxDescent))/2;
            for(const text of span.childNodes){
                if(text.nodeType!==3||!text.length)continue;
                let offset=0;
                for(const ch of text.data){
                    const start=offset;offset+=ch.length;
                    if(!ch.trim())continue;
                    range.setStart(text,start);range.setEnd(text,offset);
                    const rect=range.getBoundingClientRect();
                    if(!rect.width||!rect.height)continue;
                    const advance=ctx.measureText(ch).width;
                    const shrink=Math.min(1,rect.width/Math.max(advance,.01));
                    ctx.fillText(ch,rect.left,rect.top+rect.height/2+baseline,Math.max(.01,advance*shrink));
                }
            }
        }
        return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error("PDF 변환 오류")),"image/jpeg",.96));
    }finally{canvas.width=canvas.height=0;}
}

export async function pdfFromSheets(sheets){
    if(!sheets.length)throw Error("출력할 쪽이 없어요.");
    // All structural records are ASCII. Stream lengths and xref entries count bytes.
    const parts=[],offsets=[0];
    let position=0;
    function emit(value){
        position+=typeof value==="string"?value.length:value.size;
        parts.push(value);
    }
    function object(id,body){
        offsets[id]=position;emit(id+" 0 obj\n"+body+"\n");
    }
    emit("%PDF-1.4\n");
    object(1,"<< /Type /Catalog /Pages 2 0 R >>\nendobj");
    object(2,"<< /Type /Pages /Count "+sheets.length+" /Kids ["+sheets.map((_,i)=>(3+i*3)+" 0 R").join(" ")+"] >>\nendobj");
    for(const [i,sheet] of sheets.entries()){
        const id=3+i*3,image=await raster(sheet);
        object(id,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+pageW+" "+pageH+"] /Resources << /XObject << /P "+(id+2)+" 0 R >> >> /Contents "+(id+1)+" 0 R >>\nendobj");
        const draw="q "+pageW+" 0 0 "+pageH+" 0 0 cm /P Do Q\n";
        object(id+1,"<< /Length "+draw.length+" >>\nstream\n"+draw+"endstream\nendobj");
        object(id+2,"<< /Type /XObject /Subtype /Image /Width "+width+" /Height "+height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+image.size+" >>\nstream");
        emit(image);emit("\nendstream\nendobj\n");
    }
    const xref=position;
    emit("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
    for(const offset of offsets.slice(1))emit(String(offset).padStart(10,"0")+" 00000 n \n");
    emit("trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
    return new Blob(parts,{type:"application/pdf"});
}
