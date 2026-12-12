import {glueIcon} from "./form-layout.js";
import {boardWidth,boardHeight,initialPlace,bounds,move,resize,rotate} from "./receipt-layout.js";
const {createElement:h,useEffect,useLayoutEffect,useRef,useState}=window.React;
const btn=(name,action,props={})=>h("button",{type:"button",onClick:action,...props},name);
const full={x:0,y:0,w:1,h:1};
const clamp=n=>Math.max(0,Math.min(1,n));
const pdfAssets=new URL("./pdfjs/",import.meta.url).href;
const makeCanvas=(w,h)=>{
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(w));
    canvas.height=Math.max(1,Math.round(h));
    return canvas;
};
function clear(canvas){if(canvas){canvas.width=0;canvas.height=0;}}
function png(canvas){
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error("그림을 만들 수 없습니다.")),"image/png"));
}
async function decodeImage(file){
    if(typeof createImageBitmap==="function"){
        try{return await createImageBitmap(file);}
        catch{/* Some formats, including SVG, use the browser image element. */}
    }
    const url=URL.createObjectURL(file),image=new Image();
    try{image.src=url;await image.decode();return image;}
    finally{URL.revokeObjectURL(url);}
}
function releaseImage(image){if(image.close)image.close();else image.removeAttribute("src");}
async function loadSource(file){
    if(file.type==="application/pdf" || /\.pdf$/i.test(file.name)){
        const pdf=await import("./pdfjs/pdf.min.mjs");
        pdf.GlobalWorkerOptions.workerSrc=pdfAssets+"pdf.worker.min.mjs";
        const task=pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
            cMapUrl:pdfAssets+"cmaps/",cMapPacked:true,standardFontDataUrl:pdfAssets+"standard_fonts/",
            wasmUrl:pdfAssets+"wasm/",iccUrl:pdfAssets+"iccs/",useSystemFonts:true});
        try{
            const doc=await task.promise;
            return {pages:doc.numPages,dispose:()=>task.destroy(),async draw(number,canvas){
                const page=await doc.getPage(number),base=page.getViewport({scale:1});
                const viewport=page.getViewport({scale:Math.min(3,2600/Math.max(base.width,base.height))});
                canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
                await page.render({canvas,viewport}).promise;
            }};
        }catch(error){await task.destroy();throw error;}
    }
    const image=await decodeImage(file);
    const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
    return {pages:1,dispose:()=>releaseImage(image),async draw(_,canvas){
        const scale=Math.min(1,3000/Math.max(width,height));
        canvas.width=Math.max(1,Math.round(width*scale));
        canvas.height=Math.max(1,Math.round(height*scale));
        canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
    }};
}

function CropDialog({file,position,total,next,cancel}){
    const dialog=useRef(null),preview=useRef(null),anchor=useRef(null),lock=useRef(false),alive=useRef(true);
    const [source,setSource]=useState(null),[page,setPage]=useState(1),[ready,setReady]=useState(false);
    const [rect,setRect]=useState(full),[error,setError]=useState(""),[saving,setSaving]=useState(false);
    useLayoutEffect(()=>{
        const el=dialog.current;el.showModal();alive.current=true;
        return ()=>{alive.current=false;el.close();};
    },[]);
    useEffect(()=>{
        let active=true,resource;
        loadSource(file).then(value=>{
            resource=value;if(active)setSource(value);else value.dispose();
        }).catch(()=>{if(active)setError("파일을 열 수 없습니다. 잠금 여부와 파일 형식을 확인해 주세요.");});
        return ()=>{active=false;resource?.dispose();};
    },[file]);
    useEffect(()=>{
        if(!source)return;
        let active=true;
        const frame=makeCanvas(1,1);
        setReady(false);setRect(full);
        source.draw(page,frame).then(()=>{
            if(!active)return;
            const c=preview.current;c.width=frame.width;c.height=frame.height;c.getContext("2d").drawImage(frame,0,0);setReady(true);
        }).catch(()=>{if(active)setError("이 페이지를 읽을 수 없습니다.");}).finally(()=>clear(frame));
        return ()=>{active=false;};
    },[source,page]);
    function point(e){
        const b=e.currentTarget.getBoundingClientRect();
        return {x:clamp((e.clientX-b.left)/b.width),y:clamp((e.clientY-b.top)/b.height)};
    }
    function select(e){
        if(!anchor.current)return;
        const end=point(e),start=anchor.current;
        setRect({x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),w:Math.abs(end.x-start.x),h:Math.abs(end.y-start.y)});
    }
    async function apply(){
        if(lock.current||!ready||!rect.w||!rect.h)return;
        lock.current=true;setSaving(true);
        const c=preview.current,cut=makeCanvas(c.width*rect.w,c.height*rect.h);
        try{
            cut.getContext("2d").drawImage(c,c.width*rect.x,c.height*rect.y,c.width*rect.w,c.height*rect.h,0,0,cut.width,cut.height);
            const blob=await png(cut);
            if(alive.current)next({blob,w:cut.width,h:cut.height,name:file.name});
        }catch{if(alive.current)setError("그림을 자르지 못했습니다.");}
        finally{clear(cut);lock.current=false;if(alive.current)setSaving(false);}
    }
    return h("dialog",{ref:dialog,className:"st-crop-dialog","aria-label":"증빙 자르기",onCancel:e=>{e.preventDefault();if(!lock.current)cancel();}},
        h("header",null,h("strong",null,file.name),h("span",null,position+" / "+total)),
        h("main",null,error?h("p",{role:"alert"},error):null,
            !ready&&!error&&h("p",{role:"status"},"미리보기 준비 중…"),
            h("div",{className:"st-crop-frame",style:{visibility:ready?"visible":"hidden"},
                onPointerDown:e=>{if(!ready||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);anchor.current=point(e);},
                onPointerMove:select,onPointerCancel:()=>{anchor.current=null;},
                onPointerUp:e=>{if(anchor.current){const a=anchor.current,b=point(e);if(Math.abs(b.x-a.x)<0.005||Math.abs(b.y-a.y)<0.005)setRect(full);else select(e);anchor.current=null;}}},
                h("canvas",{ref:preview,"aria-label":"자를 영역을 드래그하세요"}),
                ready&&h("i",{style:{left:rect.x*100+"%",top:rect.y*100+"%",width:rect.w*100+"%",height:rect.h*100+"%"}}))),
        h("footer",null,source?.pages>1&&h("label",null,"PDF 쪽 ",h("select",{value:page,disabled:saving,onChange:e=>{setReady(false);setError("");setPage(Number(e.target.value));}},
            Array.from({length:source.pages},(_,i)=>h("option",{key:i,value:i+1},(i+1)+" / "+source.pages)))),
            h("span",{className:"st-crop-help"},"증빙에 넣을 부분만 드래그하세요."),
            btn("전체선택",()=>setRect(full),{disabled:!ready||saving}),btn("모두 취소",cancel,{disabled:saving}),
            btn("확인",apply,{className:"st-receipt-primary",disabled:!ready||saving||!rect.w||!rect.h})));
}

// Keep only cropped blobs in the live editor. Browser storage is never used for receipts.
export function useReceipts(){
    const [items,setItems]=useState([]),[batch,setBatch]=useState(null),urls=useRef(new Set());
    useEffect(()=>()=>{for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();},[]);
    function open(files){
        const list=Array.from(files);if(list.length&&!batch)setBatch({files:list,index:0,total:list.length,original:items});
    }
    function next(crop){
        if(crop){
            const url=URL.createObjectURL(crop.blob);urls.current.add(url);
            setItems(prev=>[...prev,{...crop,url,place:initialPlace(crop,prev,batch.files.length)}]);
        }
        setBatch(b=>b&&b.files.length>1?{...b,files:b.files.slice(1),index:b.index+1}:null);
    }
    function cancel(){
        for(const item of items.slice(batch.original.length)){
            URL.revokeObjectURL(item.url);
            urls.current.delete(item.url);
        }
        setItems(batch.original);
        setBatch(null);
    }
    function place(url,value){setItems(prev=>prev.map(item=>item.url===url?{...item,place:value}:item));}
    return {items,open,place,editing:!!batch,dialog:batch&&h(CropDialog,{key:batch.index,file:batch.files[0],
        position:batch.index+1,total:batch.total,next,cancel})};
}

function ReceiptBoard({receipts,busy}){
    const board=useRef(null),gesture=useRef(null);
    const [selected,select]=useState(null);
    const corners={nw:"왼쪽 위",ne:"오른쪽 위",sw:"왼쪽 아래",se:"오른쪽 아래"};
    function position(event){
        const rect=board.current.getBoundingClientRect();
        return {x:(event.clientX-rect.left)*boardWidth/rect.width,y:(event.clientY-rect.top)*boardHeight/rect.height};
    }
    function start(event,item,corner){
        if(busy||gesture.current||event.button!==0)return;
        event.preventDefault();event.stopPropagation();
        select(item.url);
        event.currentTarget.closest(".st-receipt-piece").focus({preventScroll:true});
        board.current.setPointerCapture(event.pointerId);
        gesture.current={id:event.pointerId,item,corner,start:position(event)};
    }
    function update(event){
        const drag=gesture.current;
        if(!drag||event.pointerId!==drag.id||busy)return;
        const p=position(event),dx=p.x-drag.start.x,dy=p.y-drag.start.y;
        receipts.place(drag.item.url,drag.corner?resize(drag.item,drag.corner,dx,dy):move(drag.item,dx,dy));
    }
    function finish(event){
        if(gesture.current?.id!==event.pointerId)return;
        if(event.type==="pointerup")update(event);
        gesture.current=null;
    }
    const pct=n=>n*100+"%";
    return h("div",{className:"st-receipt-board",ref:board,"aria-label":"증빙 배치",
        onPointerDown:()=>select(null),onPointerMove:update,onPointerUp:finish,onPointerCancel:finish,onLostPointerCapture:finish},
        receipts.items.map(item=>{
            const r=bounds(item),active=selected===item.url;
            return h("div",{key:item.url,className:"st-receipt-piece"+(active?" is-selected":""),tabIndex:0,
                role:"group","aria-label":item.name,onFocus:()=>select(item.url),
                onPointerDown:e=>start(e,item,null),
                onKeyDown:e=>{
                    if(busy||e.target!==e.currentTarget)return;
                    const step=e.shiftKey?10:1,delta={ArrowUp:[0,-step],ArrowDown:[0,step],ArrowLeft:[-step,0],ArrowRight:[step,0]}[e.key];
                    if(delta){e.preventDefault();receipts.place(item.url,move(item,...delta));}
                },
                style:{left:pct(r.x/boardWidth),top:pct(r.y/boardHeight),width:pct(r.w/boardWidth),height:pct(r.h/boardHeight)}},
                h("img",{src:item.url,alt:item.name,draggable:false,style:{width:pct(item.w*r.scale/r.w),height:pct(item.h*r.scale/r.h),
                    transform:"translate(-50%,-50%) rotate("+item.place.turn*90+"deg)"}}),
                active&&!busy&&Object.entries(corners).map(([corner,label])=>
                    h("span",{key:corner,className:"st-size-handle "+corner,title:label+" 크기 조절",onPointerDown:e=>start(e,item,corner)})),
                active&&!busy&&btn("↻",()=>receipts.place(item.url,rotate(item)),{className:"st-turn-receipt",
                    "aria-label":"시계방향으로 90도 회전",title:"시계방향으로 90도 회전",
                    onPointerDown:e=>e.stopPropagation()}));
        }));
}

function isEvidence(file){
    return file.type.startsWith("image/") || file.type==="application/pdf" || /\.pdf$/i.test(file.name);
}

export function ReceiptArea({receipts,busy,title,hint}){
    const picker=useRef(null),area=useRef(null);
    const [over,setOver]=useState(false),[message,setMessage]=useState("");
    const unavailable=busy||receipts.editing;
    function add(files){
        const accepted=Array.from(files).filter(isEvidence);
        if(!accepted.length){
            setMessage("그림이나 PDF를 선택해 주세요.");
            return;
        }
        setMessage("");
        receipts.open(accepted);
    }
    function paste(e){
        if(unavailable||!e.clipboardData.files.length)return;
        e.preventDefault();
        add(e.clipboardData.files);
    }
    return h("section",{className:"st-receipt-cell",onPaste:paste},
        h("div",{className:"st-receipt-heading"},
            h("h4",null,title,h("img",{className:"st-glue-icon",src:glueIcon,alt:""})),
            btn("증빙 파일 열기",()=>picker.current.click(),{disabled:unavailable,className:"st-quick-button st-receipt-open",title:"그림 또는 PDF 열기"}),
            h("input",{type:"file",ref:picker,multiple:true,hidden:true,accept:"image/*,application/pdf,.pdf",
                onChange:e=>{if(e.target.files.length)add(e.target.files);e.target.value="";}})),
        hint && h("p",{className:"st-evidence-hint"},hint),
        h("div",{ref:area,tabIndex:0,role:"group","aria-label":"증빙 붙여넣기 또는 파일 놓기",
            className:"st-receipt-area"+(over?" is-over":""),
            onPointerDownCapture:e=>{if(!e.target.closest("button,.st-receipt-piece"))area.current.focus({preventScroll:true});},
            onDragOver:e=>{if(e.dataTransfer.types.includes("Files")){e.preventDefault();setOver(!unavailable);}},
            onDragLeave:e=>{if(!e.currentTarget.contains(e.relatedTarget))setOver(false);},
            onDrop:e=>{e.preventDefault();setOver(false);if(!unavailable&&e.dataTransfer.files.length)add(e.dataTransfer.files);}},
            message&&h("p",{role:"status",className:"st-receipt-error"},message),
            receipts.items.length?h(ReceiptBoard,{receipts,busy}):
                h("div",{className:"st-receipt-tools"},
                    h("div",{className:"st-drop-guide"},
                        h("strong",null,"그림파일이나 PDF를 여기에 올려 놓거나,"),
                        h("div",null,h("span",{className:"st-keys"},
                            h("kbd",null,h("svg",{width:16,height:16,viewBox:"0 0 16 16",role:"img","aria-label":"Windows"},
                                h("path",{fill:"currentColor",d:"M0 0h7v7H0z M9 0h7v7H9z M0 9h7v7H0z M9 9h7v7H9z"}))),
                            " + ",h("kbd",null,"Shift")," + ",h("kbd",null,"S")),"로 화면을 캡처한 후"),
                        h("div",null,h("span",{className:"st-keys"},h("kbd",null,"Ctrl")," + ",h("kbd",null,"V")),"로 이 영역에 붙여넣으세요.")),
                    h("small",null,"증빙 파일은 이 컴퓨터에서만 처리됩니다.\n인터넷에 업로드되지 않습니다."),
                    h("aside",{className:"st-receipt-notice"},h("strong",null,"원본 증빙 안내"),
                        h("p",null,"여비 정산 등 회계서류에는 원본 증빙을 첨부하는 것이 원칙입니다.\n원본 매출전표(영수증), 표 등이 있으시면 이 기능을 활용하지 마십시오."),
                        h("p",null,"하이패스 이용내역처럼 출력해 제출하는 자료를 첨부하거나,\n인터넷에서 출력하는 매출전표(영수증) 등에 활용하실 것을\n강력히 권해드립니다."),
                        h("p",null,"제출한 증빙으로 여비가 지급된 후\n사후 입증할 책임은 출장자 본인에게 있습니다.")),
                    h("small",{className:"st-receipt-print-hint"},"[증빙 파일 열기] 버튼과 이 안내 영역은 출력되지 않습니다."))));
}
export async function renderReceipts(items){
    const canvas=makeCanvas(boardWidth,boardHeight),ctx=canvas.getContext("2d");
    try{
        ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
        for(const item of items){
            const image=await decodeImage(item.blob);
            try{
                const r=bounds(item),w=item.w*r.scale,h=item.h*r.scale;
                ctx.save();
                ctx.translate(r.x+r.w/2,r.y+r.h/2);ctx.rotate(item.place.turn*Math.PI/2);
                ctx.drawImage(image,-w/2,-h/2,w,h);ctx.restore();
            }finally{releaseImage(image);}
        }
        return new Uint8Array(await (await png(canvas)).arrayBuffer());
    }finally{clear(canvas);}
}
