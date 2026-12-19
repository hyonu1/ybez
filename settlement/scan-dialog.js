import {initialCorners,validCorners,rectify} from "./perspective.js";
const {createElement:h,useState,useRef,useLayoutEffect}=window.React;
const pct=n=>100*n+"%";

async function readPhoto(file){
    if(typeof createImageBitmap==="function"){
        try{return await createImageBitmap(file);}catch{/* Try the browser image decoder below. */}
    }
    const src=URL.createObjectURL(file),img=new Image();
    try{img.src=src;await img.decode();return img;}
    finally{URL.revokeObjectURL(src);}
}

const cornerNames=["왼쪽 위","오른쪽 위","오른쪽 아래","왼쪽 아래"];
// Normalize subpixel pointer noise consistently across touch and mouse.
// One millionth of the image is at most 0.003 pixel on the working canvas.
const clampPoint=n=>Math.round(Math.min(1,Math.max(0,n))*1e6)/1e6;
function CornerEditor({points,change}){
    const drag=useRef(null);
    const update=(i,x,y)=>{
        const next=points.slice();
        next[i]=[clampPoint(x),clampPoint(y)];
        if(validCorners(next))change(next);
    };
    function start(e){
        if(!e.isPrimary||e.button!==0||drag.current)return;
        const button=e.target.closest(".m10-point");
        if(!button)return;
        e.stopPropagation();e.preventDefault();
        const box=e.currentTarget.getBoundingClientRect(),i=Number(button.dataset.point);
        button.focus({preventScroll:true});
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current={id:e.pointerId,i,box,from:points,dx:e.clientX,dy:e.clientY};
    }
    function track(e){
        const state=drag.current;
        if(!state||state.id!==e.pointerId)return;
        const {i,box,from,dx,dy}=state;
        update(i,from[i][0]+(e.clientX-dx)/box.width,from[i][1]+(e.clientY-dy)/box.height);
    }
    function end(e){
        const state=drag.current;
        if(state?.id!==e.pointerId)return;
        if(e.type==="pointerup")track(e);
        else change(state.from);
        drag.current=null;
    }
    function key(e,i){
        const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if(!delta||drag.current)return;
        e.preventDefault();e.stopPropagation();
        const box=e.currentTarget.parentElement.getBoundingClientRect(),step=e.shiftKey?5:1;
        update(i,points[i][0]+delta[0]*step/box.width,points[i][1]+delta[1]*step/box.height);
    }
    const poly=points.map(([x,y])=>x*100+","+y*100).join(" ");
    return h("div",{className:"m10-overlay",onPointerDown:start,onPointerMove:track,
        onPointerUp:end,onPointerCancel:end,onLostPointerCapture:end},
        h("svg",{viewBox:"0 0 100 100",preserveAspectRatio:"none","aria-hidden":true},
            h("path",{fill:"rgba(8,22,46,.57)",fillRule:"evenodd",d:"M0 0H100V100H0Z M"+poly+"Z"}),
            h("polygon",{points:poly,fill:"none",stroke:"#1463f3",strokeWidth:2.4,
                strokeLinejoin:"round",vectorEffect:"non-scaling-stroke"})),
        points.map(([x,y],i)=>h("button",{key:i,type:"button","aria-label":cornerNames[i]+" 모서리",
            "data-point":i,onKeyDown:e=>key(e,i),className:"m10-point",style:{left:pct(x),top:pct(y)}})));
}

// Run the detector on a scaled copy. Analysis never changes the original canvas.
function detect(source,signal){
    const scale=Math.min(1,720/Math.max(source.width,source.height));
    const small=document.createElement("canvas");
    small.width=Math.max(1,Math.round(source.width*scale));
    small.height=Math.max(1,Math.round(source.height*scale));
    const ctx=small.getContext("2d",{willReadFrequently:true});
    ctx.fillStyle="white";ctx.fillRect(0,0,small.width,small.height);
    ctx.imageSmoothingQuality="high";
    ctx.drawImage(source,0,0,small.width,small.height);
    const input=ctx.getImageData(0,0,small.width,small.height);
    small.width=small.height=0;
    return new Promise(resolve=>{
        let worker,finished=false;
        function finish(result){
            if(finished)return;
            finished=true;
            clearTimeout(limit);
            signal.removeEventListener("abort",abort);
            worker?.terminate();
            resolve(validCorners(result)?result:initialCorners());
        }
        const abort=()=>finish(null);
        const limit=setTimeout(abort,3500);
        signal.addEventListener("abort",abort,{once:true});
        // Module workers are unavailable in some embedded browsers.
        async function local(){
            if(finished)return;
            worker?.terminate();
            try{
                const {findReceipt}=await import("./receipt-detect.js");
                if(!finished)finish(findReceipt(input));
            }catch{abort();}
        }
        try{
            worker=new Worker(new URL("./receipt-detect.js",import.meta.url),{type:"module"});
            worker.onmessage=e=>finish(e.data);
            worker.onerror=e=>{e.preventDefault();local();};
            worker.onmessageerror=local;
            worker.postMessage(input);
        }catch{local();}
    });
}

function useBackdropClose(box,close){
    const outside=useRef(null);
    function isOutside(e){
        const r=box.current.getBoundingClientRect();
        return e.target===box.current&&(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom);
    }
    function onDown(e){
        if(!e.isPrimary)return;
        outside.current=e.button===0&&isOutside(e)?{x:e.clientX,y:e.clientY,id:e.pointerId}:null;
    }
    function onUp(e){
        const press=outside.current;
        if(!press||press.id!==e.pointerId)return;
        if(!isOutside(e)||Math.hypot(e.clientX-press.x,e.clientY-press.y)>12)outside.current=null;
        else press.ended=true;
    }
    function backdrop(e){
        const press=outside.current;
        outside.current=null;
        if(press?.ended&&isOutside(e)){e.preventDefault();e.stopPropagation();close();}
    }
    return {
        onPointerDownCapture:onDown,onPointerUpCapture:onUp,onPointerCancelCapture:()=>{outside.current=null;},
        onClick:backdrop
    };
}

function whole(){return [[0,0],[1,0],[1,1],[0,1]];}
export function ScanDialog({file,position,total,next,cancel,openPdf}){
    const box=useRef(null),space=useRef(null),surface=useRef(null);
    const source=useRef(null),job=useRef(null);
    const [ready,loaded]=useState(false),[points,change]=useState(null);
    const [busy,working]=useState(false),[error,warn]=useState("");
    const pdf=useRef(null);
    const [pages,setPages]=useState(0),[page,selectPage]=useState(1);
    useLayoutEffect(()=>{
        const el=box.current;
        el.showModal();
        const resource=openPdf?.(file);
        pdf.current=resource;
        return ()=>{
            job.current?.abort();
            el.close();
            resource?.then(doc=>doc.dispose()).catch(()=>{});
        };
    },[file,openPdf]);
    useLayoutEffect(()=>{
        const controller=new AbortController(),photo=source.current;
        const {signal}=controller;
        job.current=controller;
        if(openPdf){
            pdf.current.then(async doc=>{
                if(signal.aborted)return;
                setPages(doc.pages);
                await doc.draw(page,photo,signal);
                if(!signal.aborted)loaded(true);
            }).catch(()=>{if(!signal.aborted)warn("PDF를 열 수 없어요. 잠금 여부와 파일을 확인해 주세요.");});
        }else readPhoto(file).then(img=>{
            try{
                if(signal.aborted)return;
                const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
                if(!w||!h)throw new Error("Empty photo");
                const factor=Math.min(1,3000/Math.max(w,h));
                photo.width=Math.max(1,Math.round(w*factor));
                photo.height=Math.max(1,Math.round(h*factor));
                const ctx=photo.getContext("2d",{willReadFrequently:true});
                ctx.imageSmoothingQuality="high";
                ctx.drawImage(img,0,0,photo.width,photo.height);
                loaded(true);
            }finally{if(img.close)img.close();else img.removeAttribute("src");}
        }).catch(()=>{if(!signal.aborted)warn("사진을 열 수 없어요. 파일 형식을 확인해 주세요.");});
        return ()=>{controller.abort();photo.width=photo.height=0;};
    },[file,openPdf,page]);

    useLayoutEffect(()=>{
        if(!ready)return;
        const stage=space.current,frame=surface.current,canvas=source.current;
        const fit=()=>{
            const ratio=Math.min(stage.clientWidth/canvas.width,stage.clientHeight/canvas.height);
            frame.style.width=canvas.width*ratio+"px";
            frame.style.height=canvas.height*ratio+"px";
        };
        fit();
        const observer=new ResizeObserver(fit);
        observer.observe(stage);
        const {signal}=job.current;
        let live=true;
        const line=frame.querySelector(".m10-line");
        // Keep the motion independent of processing time. Never repeat on resize or drag.
        const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const sweep=reduced?null:line.animate([{transform:"translateY(0)"},{transform:"translateY(100%)"}],
            {duration:800,easing:"ease-in-out",iterations:1,fill:"forwards"});
        const end=sweep?sweep.finished.catch(()=>{}):Promise.resolve();
        Promise.all([end,Promise.resolve().then(()=>detect(canvas,signal)).catch(()=>initialCorners())])
            .then(([,q])=>{if(live&&!signal.aborted)change(q);});
        return ()=>{live=false;sweep?.cancel();observer.disconnect();};
    },[ready]);
    function changePage(e){
        const number=Number(e.target.value);
        if(number===page||job.current.locked||busy)return;
        // Never allow the previous render, worker or animation to populate this page.
        job.current.abort();
        loaded(false);change(null);warn("");selectPage(number);
    }
    function close(){
        if(job.current.signal.aborted)return;
        job.current.abort();
        cancel();
    }
    async function apply(){
        const controller=job.current;
        if(!ready||controller.locked||controller.signal.aborted||!validCorners(points))return;
        controller.locked=true;working(true);warn("");
        const photo=source.current;
        const all=whole().every(([x,y],i)=>points[i][0]===x&&points[i][1]===y);
        const canvas=all?photo:document.createElement("canvas");
        try{
            await new Promise(resolve=>requestAnimationFrame(resolve));
            if(controller.signal.aborted)return;
            if(!all&&!await rectify(photo,canvas,points,controller.signal))return;
            if(controller.signal.aborted)return;
            const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error()),"image/png"));
            if(!controller.signal.aborted)next({blob,w:canvas.width,h:canvas.height,name:file.name});
        }catch{
            if(!controller.signal.aborted){
                controller.locked=false;working(false);
                warn("보정하지 못했어요. 네 점을 다시 맞춰 주세요.");
            }
        }finally{if(!all)canvas.width=canvas.height=0;}
    }
    const backdropProps=useBackdropClose(box,close);
    const enabled=!!points&&!busy;
    return h("dialog",{className:"m10-dialog",ref:box,"aria-label":"영수증 보정",
        onCancel:e=>{e.preventDefault();e.stopPropagation();close();},
        ...backdropProps},
        h("style",null,scanStyles),
        h("header",null,h("h2",{tabIndex:-1},"영수증 보정",total>1&&h("span",null,position+" / "+total)),
            h("small",{title:file.name},file.name)),
        h("div",{className:"m10-tools"},
            h("p",{className:"m10-hint",role:error?"alert":"status"},error||"점을 네 모서리에 맞추세요."),
            h("button",{type:"button",className:"m10-close","aria-label":"닫기",onClick:close},"×")),
        h("div",{className:"m10-mat"},
            h("div",{className:"m10-space",ref:space},
                h("div",{className:"m10-frame",hidden:!ready,ref:surface},
                    h("canvas",{ref:source,"aria-label":"원본 사진"}),
                    ready&&!points&&h("div",{className:"m10-pass","aria-hidden":true},h("div",{className:"m10-line"})),
                    enabled&&h(CornerEditor,{points,change}))),
            (busy||!ready&&!error)&&h("div",{className:"m10-wait",role:"status"},busy?"보정 중…":openPdf?"PDF를 여는 중…":"사진을 여는 중…")),
        h("footer",null,
            pages>1&&h("label",{className:"scan-page"},"PDF 쪽",
                h("select",{value:page,onChange:changePage,disabled:busy,"aria-label":"PDF 쪽"},
                    Array.from({length:pages},(_,i)=>h("option",{key:i+1,value:i+1},(i+1)+" / "+pages)))),

            h("button",{type:"button",className:"m10-all",disabled:!enabled,onClick:()=>{warn("");change(whole());}},"전체선택"),
            h("button",{type:"button",className:"m10-primary",disabled:!enabled,onClick:apply},"확인")));
}

const scanStyles=`
dialog.m10-dialog,dialog.m10-dialog *{box-sizing:border-box}
dialog.m10-dialog{inset:0;margin:auto;padding:0;border:0;border-radius:18px;color:#122f57;background:white;
    width:min(680px,calc(100vw - 28px));max-width:none;height:min(900px,calc(100dvh - 32px));
    max-height:calc(100dvh - 20px);box-shadow:0 18px 64px #0a234a40;overflow:hidden;font:inherit;overscroll-behavior:contain}
dialog.m10-dialog[open]{display:flex;flex-direction:column}
dialog.m10-dialog::backdrop{background:#0d234373}
dialog.m10-dialog header,dialog.m10-dialog h2,dialog.m10-dialog .m10-tools{display:flex;align-items:center;gap:9px}
dialog.m10-dialog header{flex:none;padding:14px 18px;background:#17385e;color:white}
dialog.m10-dialog h2{flex:none;font:inherit;font-size:18px;line-height:24px;font-weight:750;margin:0;color:inherit;outline:none}
dialog.m10-dialog h2 span{font-size:13px;line-height:21px;color:#f6faff;background:#ffffff20;padding:0 8px;border-radius:8px}
dialog.m10-dialog small{margin-left:auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#d5e4f7;font-size:13px;line-height:19px}
dialog.m10-dialog button{appearance:none;border:0;background:none;box-shadow:none;font:inherit;cursor:pointer;margin:0;touch-action:manipulation}
dialog.m10-dialog .m10-tools{flex:none;padding:0 4px 0 18px}
dialog.m10-dialog .m10-hint{flex:1;font-size:clamp(13px,3.6vw,15px);line-height:1.4;color:#344f70;letter-spacing:-.025em;margin:0;text-align:left}
dialog.m10-dialog [role=alert]{color:#ad3345}
dialog.m10-dialog button.m10-close{display:grid;place-items:center;flex:0 0 44px;height:44px;padding:0;color:#183b5d;
    font:400 22px/1 Arial,sans-serif;background:none;border:none;border-radius:0;box-shadow:none;-webkit-tap-highlight-color:transparent}
dialog.m10-dialog button.m10-close:focus:not(:focus-visible){outline:none}
dialog.m10-dialog .m10-mat{position:relative;display:flex;min-height:0;flex:1;background:#eaf1fb;border-block:1px solid #dbe5f4;padding:21px 16px}
.m10-space{flex:1;min-width:0;position:relative;display:grid;place-items:center;grid-template:100% / 100%}
.m10-frame{position:relative;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;box-shadow:0 3px 12px #142f581a}
dialog.m10-dialog .m10-frame canvas{display:block;width:100%;height:100%}
.m10-pass,.m10-line{position:absolute;inset:0;pointer-events:none}
.m10-pass{overflow:hidden}
@media(prefers-reduced-motion:reduce){.m10-pass{visibility:hidden}}
.m10-line:before,.m10-line:after{content:"";position:absolute;left:0;right:0}
.m10-line:before{top:0;height:3px;background:#0b80ff;box-shadow:0 0 10px 2px #0084ffac}
.m10-line:after{bottom:100%;height:48px;background:linear-gradient(transparent,#168eff59)}
.m10-overlay,dialog.m10-dialog .m10-overlay svg:not(.yb){position:absolute;inset:0;width:100%;height:100%;touch-action:none}
.m10-overlay svg{pointer-events:none}
dialog.m10-dialog .m10-overlay .m10-point{position:absolute;display:grid;place-items:center;transform:translate(-50%,-50%);
    width:44px;height:44px;border-radius:50%;touch-action:none;cursor:grab;outline:none;padding:0;background:none;border:none;box-shadow:none}
.m10-point:after{content:"";display:block;width:16px;height:16px;border:2.5px solid white;box-sizing:content-box;
    background:#1463f3;border-radius:50%;box-shadow:0 1px 5px #0a295b70,0 0 0 1px #1756df40}
.m10-point:focus-visible:after,.m10-point:active:after{box-shadow:0 0 0 6px #1463f345,0 1px 6px #0c316c66}
.m10-wait{position:absolute;inset:0;background:#eaf1fbe6;display:grid;place-items:center;padding:20px;text-align:center;font-weight:600}
dialog.m10-dialog footer{display:grid;flex:none;grid-template-columns:1fr 1.18fr;gap:10px;padding:12px 16px max(12px,env(safe-area-inset-bottom))}
dialog.m10-dialog footer:has(.scan-page){grid-template-columns:auto 1fr 1.18fr}
dialog.m10-dialog .scan-page{display:flex;align-items:center;gap:8px;color:#344f70;font-size:14px;white-space:nowrap}
dialog.m10-dialog .scan-page select{margin:0;min-height:44px;border:1px solid #bcd0ee;border-radius:9px;color:#173866;background:white;font:inherit;padding:0 8px}
@media(max-width:540px){
 dialog.m10-dialog footer:has(.scan-page){padding-inline:9px;gap:6px}
 dialog.m10-dialog .scan-page{font-size:12px;gap:4px}
 dialog.m10-dialog .scan-page select{padding:0 3px;max-width:21vw}
}
dialog.m10-dialog footer button{min-height:48px;padding:0 4px;color:#1751c4;font-size:clamp(14px,4vw,16px);font-weight:700;background:#edf3ff;border-radius:12px}
dialog.m10-dialog footer .m10-primary{background:#1756df;color:white;box-shadow:0 2px 4px #1648ad1c}
dialog.m10-dialog footer button:disabled{opacity:.46;cursor:default}
dialog.m10-dialog footer button:enabled{transition:box-shadow .14s ease-out,filter .14s ease-out,transform .14s ease-out}
@media(hover:hover){dialog.m10-dialog footer button:enabled:hover{filter:brightness(.965)}}
dialog.m10-dialog footer button:enabled:active{filter:brightness(.94);transform:translateY(1px);box-shadow:inset 0 2px 3px #0a2d6526;transition-duration:50ms}
@media(prefers-reduced-motion:reduce){dialog.m10-dialog footer button:enabled{transition:none}dialog.m10-dialog footer button:enabled:active{transform:none}}
@media (max-height:540px){
 dialog.m10-dialog{height:calc(100dvh - 20px);border-radius:14px}
 dialog.m10-dialog header{padding:5px 10px 5px 14px}
 dialog.m10-dialog small{display:none}
 dialog.m10-dialog .m10-mat{padding-block:14px}
 dialog.m10-dialog footer{padding:7px 9px}
 dialog.m10-dialog footer button{min-height:42px}
}
`;
