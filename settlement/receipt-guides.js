import {evidenceWidth,evidenceHeight} from "./evidence-image.js";
import {boardWidth,boardHeight,bounds} from "./receipt-layout.js";
const {createElement:h,useLayoutEffect,useRef}=window.React;
const cm=n=>n*2.54/7200;
const width=cm(evidenceWidth),height=cm(evidenceHeight);

// Select the newest item only when the entire import commits. A cancelled batch
// restores the earlier array and must not change the user's selection.
export function useNewReceipt({items,editing},select){
    const count=useRef(0);
    useLayoutEffect(()=>{
        if(editing)return;
        if(items.length>count.current)select(items.at(-1).url);
        count.current=items.length;
    },[items,editing,select]);
}

function marks(length,vertical){
    const lines=[];
    for(let i=5;i<length;i+=5){
        const pos=100*i/length+"%";
        lines.push(h("span",{key:(vertical?"x":"y")+i,className:vertical?"cm-x":"cm-y",
            style:vertical?{left:pos}:{top:pos},"aria-hidden":true},
            h("span",null,i+" cm")));
    }
    return lines;
}
const grid=[...marks(width,true),...marks(height,false)];
export function ReceiptGuides({item}){
    if(!item)return null;
    const r=bounds(item);
    const label="폭 "+(r.w*width/boardWidth).toFixed(1)+"cm × 높이 "+(r.h*height/boardHeight).toFixed(1)+"cm";
    const above=r.y>boardHeight-r.y-r.h;
    return h("div",{className:"receipt-measures"},
        h("style",null,styles),grid,
        h("span",{className:"cm-size",style:above?{top:"5%"}:{bottom:"4%"}},label));
}
const styles=`
.receipt-measures{position:absolute;inset:0;pointer-events:none;user-select:none;z-index:5;container-type:inline-size}
.receipt-measures .cm-x,.receipt-measures .cm-y{position:absolute;display:block;color:#748699;font:500 10px/1.2 Arial,sans-serif;white-space:nowrap}
.receipt-measures .cm-x{top:0;bottom:0;border-left:1px dashed rgba(46,81,119,.19)}
.receipt-measures .cm-y{left:0;right:0;border-top:1px dashed rgba(46,81,119,.19)}
.receipt-measures .cm-x span,.receipt-measures .cm-y span{position:absolute;background:#ffffffce;padding:1px 2px;border-radius:3px}
.receipt-measures .cm-x span{top:2px;right:3px}
.receipt-measures .cm-x:first-of-type span{left:12px;right:auto}
.receipt-measures .cm-y span{right:3px;bottom:2px}
.receipt-measures .cm-size{position:absolute;left:50%;transform:translateX(-50%);background:#f0f6fff5;color:#183e68;
  border:1px solid #c8dbf3;border-radius:7px;font-size:clamp(10px,5.2cqw,14px);line-height:1.4;font-weight:600;
  font-variant-numeric:tabular-nums;text-align:center;white-space:nowrap;padding:4px 3cqw;letter-spacing:-.025em}
@container (max-width:145px){.receipt-measures .cm-size{white-space:normal;width:95%;padding:2px}}
@media print{.receipt-measures{display:none!important}}
`;
