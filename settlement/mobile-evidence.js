import {ReceiptGuides,useNewReceipt} from "./receipt-guides.js";
// Share the desktop file queue, PDF renderer, crop dialog and object URL lifetime.
// A board position is always expressed in the same coordinates as the output bitmap.
export {useReceipts} from "./receipt-editor.js";
import {boardWidth,boardHeight,bounds,move,resize,rotate} from "./receipt-layout.js";
const {createElement:h,useState,useRef,useEffect,useLayoutEffect,Fragment}=window.React;
const paths={
    camera:"M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM16 13a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z",
    files:"M3 18V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v2M3 19l3-8h16l-3 9H4q-1 0-1-1Z",
    photo:"M13 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8M3 17l5-5 4 4 3-3 6 6M16 5h6m-3-3v6M10 8a1.5 1.5 0 1 0-3 0 1.5 1.5 0 1 0 3 0Z",
    zoom:"M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 1 0 15 0ZM16 16l5 5M7 10.5h7M10.5 7v7",
    rotate:"M20 10a8.5 8.5 0 1 0-.6 6M20 4v6h-6",
    remove:"M3 6h18M9 6V3h6v3M5 6l1 13q0 2 2 2h8q2 0 2-2l1-13M10 10v7m4-7v7",
    close:"M5 5l14 14M5 19 19 5"
};
function icon(name){
    return h("svg",{"aria-hidden":true,viewBox:"0 0 24 24",stroke:"currentColor",strokeWidth:1.85,
        fill:"none",strokeLinecap:"round",strokeLinejoin:"round"},h("path",{d:paths[name]}));
}
function tool(name,label,click,text){
    return h("button",{type:"button",className:"m9-"+name,onClick:click,"aria-label":label,title:label},icon(name),text);
}
const pct=n=>100*n+"%";
const corners={nw:"왼쪽 위",ne:"오른쪽 위",sw:"왼쪽 아래",se:"오른쪽 아래"};

function PhotoView({item,close}){
    const ref=useRef(null);
    useLayoutEffect(()=>{
        const el=ref.current;
        el.showModal();
        return ()=>el.close();
    },[]);
    const sideways=item.place.turn%2;
    return h("dialog",{className:"m9-view",ref,"aria-label":"증빙 크게 보기",
        onCancel:e=>{e.preventDefault();close();},onClick:e=>{if(e.target===ref.current)close();}},
        h("header",null,h("strong",null,item.name),tool("close","닫기",close)),
        h("div",null,h("img",{alt:item.name,src:item.url,draggable:false,style:{
            width:sideways?"100cqh":"100cqw",height:sideways?"100cqw":"100cqh",objectFit:"contain",
            transform:"translate(-50%,-50%) rotate("+item.place.turn*90+"deg)"}})));
}

function Board({photos,selected,select,discard,pick,pc}){
    const ref=useRef(null),drag=useRef(null);
    function start(e,item,corner){
        if(e.button!==0||!e.isPrimary||drag.current||photos.editing)return;
        e.stopPropagation();
        e.preventDefault();
        const board=ref.current,rect=board.getBoundingClientRect();
        const piece=e.currentTarget.closest(".m9-piece");
        piece.focus({preventScroll:true});
        select(item.url);
        board.setPointerCapture(e.pointerId);
        drag.current={id:e.pointerId,item,corner,x:e.clientX,y:e.clientY,sx:boardWidth/rect.width,sy:boardHeight/rect.height};
    }
    function track(e){
        const d=drag.current;
        if(!d||e.pointerId!==d.id)return;
        const dx=(e.clientX-d.x)*d.sx,dy=(e.clientY-d.y)*d.sy;
        if(dx||dy||d.changed){
            d.changed=true;
            photos.place(d.item.url,d.corner?resize(d.item,d.corner,dx,dy):move(d.item,dx,dy));
        }
    }
    function finish(e){
        if(e.pointerId!==drag.current?.id)return;
        if(e.type==="pointerup")track(e);
        drag.current=null;
    }
    function key(e,item){
        if(photos.editing||drag.current||item.url!==selected||e.isComposing)return;
        if(e.key==="Delete"&&!e.repeat){e.preventDefault();discard();return;}
        const n=e.shiftKey?10:1;
        const delta={ArrowLeft:[-n,0],ArrowRight:[n,0],ArrowUp:[0,-n],ArrowDown:[0,n]}[e.key];
        if(delta){e.preventDefault();photos.place(item.url,move(item,...delta));}
    }
    return h("div",{ref,className:"m9-board"+(photos.items.length?"":" empty"),role:"group","aria-label":"증빙 부착 영역",
        onPointerDown:()=>select(null),onPointerMove:track,onPointerUp:finish,onPointerCancel:finish,onLostPointerCapture:finish},
        !photos.items.length&&h("button",{type:"button",className:"m9-empty",onClick:pick},
            h("span",null,icon("photo")),h("strong",null,pc?"여기에 파일을 놓으세요":"사진이나 PDF를 추가하세요"),
            h("small",null,pc?"이미지 · PDF 여러 개 선택 가능":"여러 장을 한 번에 선택할 수 있어요")),
        h(ReceiptGuides,{item:photos.items.find(i=>i.url===selected)}),
        photos.items.map(item=>{
            const active=item.url===selected,r=bounds(item);
            return h("div",{key:item.url,className:"m9-piece"+(active?" selected":""),role:"group",tabIndex:0,
                "aria-label":item.name,onFocus:()=>select(item.url),onKeyDown:e=>key(e,item),
                onPointerDown:e=>start(e,item),style:{
                    left:pct(r.x/boardWidth),top:pct(r.y/boardHeight),width:pct(r.w/boardWidth),height:pct(r.h/boardHeight)}},
                h("img",{src:item.url,alt:item.name,draggable:false,style:{
                    width:pct(item.w*r.scale/r.w),height:pct(item.h*r.scale/r.h),
                    transform:"translate(-50%,-50%) rotate("+item.place.turn*90+"deg)"}}),
                active&&Object.entries(corners).map(([c,n])=>h("span",{className:"m9-handle "+c,key:c,
                    title:n+" 크기 조절",onPointerDown:e=>start(e,item,c)})));
        }));
}

export function MobileEvidence({photos,labels,active}){
    const picker=useRef(null),camera=useRef(null);
    const [selected,select]=useState(null),[zoom,show]=useState(false);
    const [error,warn]=useState(""),[hover,over]=useState(false);
    const pc=new URLSearchParams(location.search).has("ybez_mobile_test")||matchMedia("(pointer:fine)").matches;
    useNewReceipt(photos,select);
    const current=photos.items.find(item=>item.url===selected);
    const pick=()=>picker.current.click();
    function add(list){
        if(!active||photos.editing||zoom)return;
        const files=Array.from(list);
        if(!files.length)return;
        const valid=files.filter(f=>f.type.startsWith("image/")||f.type==="application/pdf"||/\.pdf$/i.test(f.name));
        warn(valid.length===files.length?"":valid.length?"이미지와 PDF만 추가했어요.":"이미지나 PDF 파일을 선택해 주세요.");
        if(valid.length)photos.open(valid);
    }
    function chosen(e){
        add(e.target.files);
        e.target.value="";
    }
    function discard(){
        if(!current||photos.editing)return;
        photos.remove(current.url);
        select(null);
        warn("");
    }
    useEffect(()=>{if(!active){over(false);show(false);}},[active]);
    // A fast crop or resize belongs to the editor, never to viewport momentum scrolling.
    const panel=useRef(null);
    useEffect(()=>{
        if(!active)return;
        const host=panel.current.parentElement;
        const ownDrag=e=>{
            if(e.cancelable&&e.target.closest(".st-crop-frame,.m9-piece,.m10-overlay"))e.preventDefault();
        };
        host.addEventListener("touchmove",ownDrag,{passive:false});
        return ()=>host.removeEventListener("touchmove",ownDrag);
    },[active]);
    // A missed drop in the small PiP window must not navigate away from the form.
    useEffect(()=>{
        if(!active)return;
        function prevent(e){
            if(e.dataTransfer?.types.includes("Files"))e.preventDefault();
            if(e.type==="drop")over(false);
        }
        window.addEventListener("dragover",prevent);
        window.addEventListener("drop",prevent);
        return ()=>{window.removeEventListener("dragover",prevent);window.removeEventListener("drop",prevent);};
    },[active]);
    return h(Fragment,null,h("style",null,styles),
        h("section",{ref:panel,className:"m9"+(hover?" is-over":""),"aria-label":"증빙",
            onDragOver:e=>{if(e.dataTransfer.types.includes("Files")){e.preventDefault();e.dataTransfer.dropEffect="copy";over(true);}},
            onDragLeave:e=>{if(!e.currentTarget.contains(e.relatedTarget))over(false);},
            onDrop:e=>{e.preventDefault();over(false);add(e.dataTransfer.files);}},
            h("input",{type:"file",hidden:true,multiple:true,ref:picker,accept:"image/*,application/pdf,.pdf",onChange:chosen}),
            !pc&&h("input",{type:"file",hidden:true,ref:camera,accept:"image/*",capture:"environment",onChange:chosen}),
            h("div",{className:"m9-bar"},
                !pc&&tool("camera","촬영",()=>camera.current.click(),"촬영"),
                pc?tool("files","파일 열기",pick,"파일 열기"):tool("photo","사진 선택",pick,"사진 선택"),
                current?h("div",{className:"m9-actions"},
                    tool("zoom","크게 보기",()=>show(true)),
                    tool("rotate","시계방향으로 90도 회전",()=>photos.place(selected,rotate(current))),
                    tool("remove","증빙 삭제",discard)):
                    h("span",{className:"m9-count","aria-live":"polite"},"증빙 ",h("b",null,photos.items.length),"장")),
            error&&h("div",{className:"m9-error",role:"alert"},error),
            h("div",{className:"m9-stage",onPointerDown:e=>{if(e.target===e.currentTarget)select(null);}},h(Board,{photos,selected,select,discard,pick,pc})),
            labels.length>0&&h("div",{className:"m9-labels"},labels.map(name=>h("span",{key:name},name)))),
        photos.dialog,
        zoom&&current&&h(PhotoView,{item:current,close:()=>show(false)}));
}

const styles=`
.dscroll.m9-scroll{padding:0}
.m9{min-height:100%;display:flex;flex-direction:column;position:relative}
.m9-bar,.m9-actions,.m9-bar button,.m9-labels,.m9-view header{display:flex;align-items:center}
.m9-bar{position:sticky;top:0;z-index:4;flex:none;gap:6px;padding:9px 3.3cqw 4px;background:#eff4fc}
.m9-bar button,.m9-view button{display:flex;align-items:center;justify-content:center;gap:5px;border-radius:12px;
    min-height:44px;padding:0 clamp(8px,3cqw,15px);font-weight:700;font-size:clamp(13px,3.65cqw,16px);
    background:white;color:#154ab8;box-shadow:inset 0 0 0 1px #d9e4f6,0 2px 4px #163b7306}
.m9-bar .m9-photo,.m9-bar .m9-files{background:#1756df;color:white;box-shadow:0 2px 4px #1648ad1c}
.m9-actions{margin-left:auto;gap:4px}
.m9-actions button,.m9-view button{width:44px;padding:0}
.m9-actions .m9-remove{color:#b52a38;margin-left:6px}
.m9-bar button:active,.m9-view button:active{filter:brightness(.92)}
.m9-count{margin-left:auto;color:#4d6381;font-weight:600;font-size:14px;white-space:nowrap;padding-right:4px}
.m9-count b{color:#1654d9;font-size:16px;font-variant-numeric:tabular-nums}
@container phone (max-width:357px){
 .m9 .m9-bar{padding-inline:8px;gap:4px}
 .m9-bar>button{gap:3px;padding-inline:7px}
 .m9-actions{gap:2px}
 .m9-actions button{width:42px}
 .m9-bar>button svg:not(.yb){width:16px}
}
.m9-error{font-size:13px;padding:4px 12px;text-align:center;color:#ac3545}
.m9-stage{flex:1 0 297px;container-type:size;display:grid;place-items:center;grid-template:100% / 100%;isolation:isolate}
/* Short windows use the keyboard layout on the form. The attachment panel has no text fields. */
@container phone (max-height:470px){
 .draft:has(.m9-scroll.live) .dtop{display:block}
 .draft:has(.m9-scroll.live) .dtop .brand{display:none}
 .draft:has(.m9-scroll.live) .dfoot{display:grid;padding-block:5px}
 .m9{display:grid;grid-template-columns:clamp(118px,36cqw,155px) 1fr;
     grid-template-rows:1fr auto;height:100%;min-height:215px}
 .m9 .m9-bar{grid-area:1/1;position:static;flex-direction:column;justify-content:center;gap:7px;padding:6px}
 .m9-bar>button{width:100%;white-space:nowrap}
 .m9-count,.m9-actions{margin:0}
 .m9 .m9-actions{width:100%;gap:2px}
 .m9 .m9-actions .m9-remove{margin-left:2px}
 .m9 .m9-actions button{flex:1;min-width:0}
 .m9-stage{grid-area:1/2;min-height:195px}
 .m9-labels,.m9-error{grid-area:2/1/3/3;padding:0 6px 4px}
 .m9-error{background:#eff4fc;z-index:1}
 .m9:has(.m9-error) .m9-labels{display:none}
 .m9 .m9-board.empty .m9-empty small{display:none}
 .m9 .m9-board.empty .m9-empty span{width:40px;height:40px;border-radius:13px}
}
.m9-board{background:white;width:min(100cqw - 28px,(100cqh - 24px)*.57);aspect-ratio:855/1500;position:relative;
    border-radius:3px;box-shadow:0 1px 2px #183b651a,0 4px 12px #183b6510,0 0 0 1px #dce6f4}
.m9-board.empty:before,.m9.is-over .m9-board:before{content:"";position:absolute;inset:8px;border:1.5px dashed #b3c8eb;border-radius:7px;pointer-events:none}
.m9.is-over .m9-board:before{background:#e0edff99;z-index:3;border-color:#1756df}
.m9-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;width:100%;height:100%;color:#1e4278;
    font-size:clamp(13px,5cqw,17px);letter-spacing:-.035em;padding-inline:14px}
.m9-empty span{display:grid;place-items:center;color:#2a61d2;background:#edf4ff;width:62px;height:62px;border-radius:20px;margin-bottom:7px}
.draft .m9-empty svg:not(.yb){width:32px;height:32px}
.m9-board{container-type:inline-size}
.m9-empty small{color:#546b85;font-size:clamp(11px,4cqw,14px);font-weight:500}
.m9-labels{flex:none;gap:6px;justify-content:center;flex-wrap:wrap;padding:0 8px 9px}
.m9-labels span{display:block;font-size:13px;line-height:18px;color:#526785;overflow-wrap:anywhere}
.m9-labels span+span:before{content:"·";margin-right:6px}
.m9-piece{position:absolute;cursor:move;user-select:none;-webkit-user-select:none;touch-action:none;outline:none;container:piece / size}
.m9-piece img{position:absolute;left:50%;top:50%;max-width:none;max-height:none;pointer-events:none}
.m9-piece.selected:after{content:"";position:absolute;inset:0;outline:2px solid #1756df;pointer-events:none;z-index:1}
.m9-handle{position:absolute;display:grid;place-items:center;width:30px;height:30px;z-index:2;touch-action:none}
.m9-handle:after{content:"";width:10px;height:10px;background:white;border:2px solid #1756df;border-radius:50%;box-shadow:0 1px 4px #183b6550}
.m9-handle.nw,.m9-handle.sw{left:-15px}.m9-handle.ne,.m9-handle.se{right:-15px}
.m9-handle.nw,.m9-handle.ne{top:-15px}.m9-handle.sw,.m9-handle.se{bottom:-15px}
.m9-handle.nw,.m9-handle.se{cursor:nwse-resize}.m9-handle.ne,.m9-handle.sw{cursor:nesw-resize}
/* Keep the artwork, handles and document coordinates centered. Do not cover neighbouring pieces. */
@container piece (min-width:64px) and (min-height:64px){
 .m9-board:not(:has(.m9-piece ~ .m9-piece)) .m9-piece .m9-handle{width:44px;height:44px}
 .m9-board:not(:has(.m9-piece ~ .m9-piece)) .m9-piece .m9-handle:is(.nw,.sw){left:-22px}
 .m9-board:not(:has(.m9-piece ~ .m9-piece)) .m9-piece .m9-handle:is(.ne,.se){right:-22px}
 .m9-board:not(:has(.m9-piece ~ .m9-piece)) .m9-piece .m9-handle:is(.nw,.ne){top:-22px}
 .m9-board:not(:has(.m9-piece ~ .m9-piece)) .m9-piece .m9-handle:is(.sw,.se){bottom:-22px}
}
@container piece (max-width:46px) or (max-height:46px){
 .m9-piece .m9-handle{width:18px;height:18px}
 .m9-piece .m9-handle.nw,.m9-piece .m9-handle.sw{left:-10px}
 .m9-piece .m9-handle.ne,.m9-piece .m9-handle.se{right:-10px}
 .m9-piece .m9-handle.nw,.m9-piece .m9-handle.ne{top:-10px}
 .m9-piece .m9-handle.sw,.m9-piece .m9-handle.se{bottom:-10px}
 .m9-handle:after{width:7px;height:7px}
}
.draft .st-crop-dialog,.draft .m9-view{color:#123359;background:white;inset:0;margin:auto;box-sizing:border-box;
    width:min(96vw,560px);max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);overflow:auto;overscroll-behavior:contain;
    padding:0;border:0;border-radius:18px;box-shadow:0 14px 50px #0a234a3d;font:inherit}
.st-crop-dialog::backdrop,.m9-view::backdrop{background:#0d23436e}
.st-crop-dialog header,.m9-view header{display:flex;align-items:center;gap:12px;padding:12px 14px;color:#1a3966}
.st-crop-dialog header strong,.m9-view header strong{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;outline:none}
.st-crop-dialog header span{font-size:14px;color:#1756df;font-weight:700}
.st-crop-dialog main{background:#eff4fc;text-align:center;padding:10px}
.st-crop-dialog p{margin:8px}
.st-crop-dialog p[role=alert]{color:#ac3545}
.st-crop-frame{display:inline-block;max-width:100%;user-select:none;-webkit-user-select:none;position:relative;
    vertical-align:middle;touch-action:none;cursor:crosshair;line-height:0;overflow:hidden}
.st-crop-frame canvas{display:block;max-width:100%;max-height:max(80px,calc(100dvh - 254px));width:auto;height:auto}
.st-crop-shade,.st-crop-frame i{position:absolute;inset:0;pointer-events:none}
.st-crop-frame i{border:2px dashed #1756df;box-shadow:inset 0 0 0 1px #ffffffed,0 0 0 9999px #0d23435c}
.st-crop-dialog footer{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 6px;padding:10px}
.st-crop-dialog footer label,.st-crop-help{grid-column:1/-1;text-align:center;font-size:14px;color:#476385}
.st-crop-dialog footer select{font:inherit;color:#173866;background:white;border:1px solid #bcd0ee;
    margin-left:6px;min-height:38px;border-radius:9px;padding-inline:9px}
.st-crop-dialog footer button{min-height:44px;background:#edf3ff;color:#164ab7;font-size:14px;font-weight:700}
.st-crop-dialog footer button.st-receipt-primary{color:white;background:#1756df}
.st-crop-dialog footer button:disabled{opacity:.48}
.m9-view header{padding:6px 10px 6px 16px}
.m9-view>div{position:relative;width:100%;height:calc(100dvh - 88px);container-type:size;background:#f3f6fb;overflow:hidden}
.m9-view img{position:absolute;left:50%;top:50%;width:auto;height:auto}
@media (max-height:440px){
 .st-crop-dialog header{padding:7px 10px}.st-crop-dialog main{padding:5px}
 .st-crop-dialog footer{padding:6px;gap:5px}.st-crop-help{display:none}
 .st-crop-frame canvas{max-height:max(60px,calc(100dvh - 176px))}
}
`;
