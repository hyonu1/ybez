import {createDraft,details,withDate,updateLeg,finishPlace,addStop,insertWaypoint,removeStop,resetRoute,changeModes,validation,proofOptions,
    modes,reconcileLegs,hotelSlip,money,dateLabel,receiptHint,fuelExclusion,chosenFareLookup,majority,passengerUnits,
    sponsorDefaults,setStayNights,setStayReceipt,setActualPaid,restoreTripDays,overlapDates,needsRoadReference,
    overtimeMealEligible,driverApplicantKey,syncDriverChoice} from "./model.js";
import {documentPages,isFareAmount,fareCell,numberedChecks,frontPassengerLimit,signatureLayout} from "./form.js";
import {ReceiptArea,useReceipts,renderReceipts} from "./receipt-editor.js";
import layout from "./form-layout.js";

const {createElement:h,useState,useRef,useEffect}=window.React;
const button=(label,onClick,props={})=>h("button",{type:"button",onClick,...props},label);
const input=(value,onChange,label,props={})=>h("input",{type:"text",value:value??"","aria-label":label,
    onChange:e=>onChange(e.target.value),...props});
function ResetGlyph() {
    return h("svg",{width:"18",height:"18",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",
        strokeWidth:"2.2",strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":"true"},
        h("path",{d:"M4 4v6h6"}),h("path",{d:"M5.5 15a7.5 7.5 0 1 0 1.8-7.8L4 10"}));
}
function TripPlace({value="",city,change,label,placeholder}) {
    const suffix=city ? "("+city+")" : "";
    return h("label",{className:"st-trip-place"},
        input(value,change,label,{placeholder,onBlur:()=>{if(suffix && value.trimEnd().endsWith(suffix))change(value.trimEnd().slice(0,-suffix.length).trimEnd());}}),
        suffix && !value.trimEnd().endsWith(suffix) && h("span",null,suffix));
}
function RequiredTag() {
    return h("sup",{className:"st-required-tag"},"필수");
}
function Field({title,action,required=false,desktop=false,children,hint}) {
    return h("div",{className:"st-field"},h("div",{className:"st-label"},title,required&&(desktop?h(RequiredTag):h("span",{"aria-hidden":true}," *")),hint&&h("small",null,hint),action),h("div",{className:"st-control"},children));
}
function Check({label,on,change,title,describedBy,boxLast=false}) {
    const box=h("input",{type:"checkbox",checked:on,onChange:change,"aria-describedby":describedBy});
    return h("label",{className:"st-check",title},boxLast?label:box,boxLast?box:label);
}
function RentalHelp({children}) {
    const id=window.React.useId();
    const [open,setOpen]=useState("");
    return h("span",{className:"st-mode-with-help"},
        children,
        button("ⓘ",()=>setOpen(value=>value==="pinned"?"":"pinned"),{
            className:"st-mode-info","aria-label":"공동임차 설명","aria-expanded":!!open,"aria-controls":id,
            onPointerEnter:e=>{if(e.pointerType==="mouse")setOpen(value=>value || "hover");},
            onPointerLeave:()=>setOpen(value=>value==="hover"?"":value),
            onFocus:e=>{if(e.target.matches(":focus-visible"))setOpen("focus");},
            onBlur:()=>setOpen(""),
            onKeyDown:e=>{if(e.key==="Escape" && open){e.preventDefault();e.stopPropagation();setOpen("");}}
        }),
        h("small",{id,role:"tooltip",className:"st-mode-tip",hidden:!open},"출장자들이 함께 버스를 빌리고 각자 이용료를 부담"));
}
function Segments({labels,selected,choose,aria}) {
    return h("div",{className:"st-segment",role:"group","aria-label":aria},labels.map((s,i)=>button(s,()=>choose(i),{key:s,"aria-pressed":i===selected})));
}
function Numeric({value,onChange,label,...props}) {
    return input(value,onChange,label,{type:"number",min:0,step:1,inputMode:"numeric",...props});
}
const times=Array.from({length:20},(_,i)=>String(Math.floor((i+17)/2)).padStart(2,"0")+":"+((i+17)%2?"30":"00"));
function TimeBox({value,change,label}) {
    const [open,setOpen]=useState(false);
    return h("div",{className:"st-time",onBlur:e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}},
        input(value,change,label,{placeholder:"HH:MM",maxLength:5,onFocus:()=>setOpen(true),onClick:()=>setOpen(true),
            onKeyDown:e=>{if(e.key==="Escape"||e.key==="Enter"){e.preventDefault();setOpen(false);}}}),
        button("⌄",()=>setOpen(!open),{"aria-label":label+" 목록","aria-expanded":open}),
        open&&h("div",{className:"st-time-list"},times.map(t=>button(t,()=>{change(t);setOpen(false);},{key:t}))));
}
function ClaimClass({value,choose}) {
    return h(Segments,{aria:"여비 지급등급",labels:["2호","1호"],selected:value===1?1:0,choose:i=>choose(i===0?2:1)});
}
function Period({d,apply}) {
    return h("div",{className:"st-period"},["start","end"].map((k,i)=>h("div",{key:k,className:"st-instant"},
        i===1&&h("span",{"aria-hidden":true},"~"),
        input(d[k],v=>apply(s=>withDate(s,k,v)),i?"종료일":"시작일",{type:"date",required:true,onClick:e=>{try{e.currentTarget.showPicker?.();}catch{}}}),
        h(TimeBox,{value:d[k+"Time"],label:i?"종료 시각":"시작 시각",change:v=>apply(s=>({...s,[k+"Time"]:v}))}))));
}
function OverlapDays({d,apply}) {
    const dates=[];
    if(d.sameDay && d.start && d.end && d.start<d.end){
        const end=Date.parse(d.end);
        for(let time=Date.parse(d.start);time<=end;time+=86400000) dates.push(new Date(time).toISOString().split("T")[0]);
    }
    const selected=overlapDates(d);
    function toggle(day){
        apply(s=>{
            const active=overlapDates(s);
            return {...s,intraDates:active.includes(day)?active.filter(value=>value!==day):[...active,day]};
        });
    }
    return h("div",{className:"st-overlap-days"},
        h(Check,{label:h("strong",null,"같은 날 관내출장과 관외출장을 모두 다녀온 경우"),on:d.sameDay,
            change:()=>apply(s=>({...s,sameDay:!s.sameDay,intraDates:[],intraDate:""}))}),
        dates.map(day=>h(Check,{key:day,label:day.slice(5).split("-").map(Number).join("/"),on:selected.includes(day),change:()=>toggle(day)})));
}
function City({value,change,finish,focus,label,seed,regionLabelForName}) {
    return h("div",{className:"st-city",role:"group","aria-label":label,
        onBlur:finish,onFocus:focus,
        onClick:finish && (e=>{if (e.target.closest(".sug-item")) finish();}),
        onKeyUp:finish && (e=>{if (e.key==="Enter" && (!seed.desktop || (!e.nativeEvent.isComposing && e.nativeEvent.keyCode!==229))) finish();})},h(seed.CityInput,{
        value,onChange:change,onSelect:change,onClear:()=>change(""),placeholder:label,label:"",
        list:seed.cityList,mascotMap:seed.mascotMap,regionLabelForName}));
}
function patchPaid(s,value){
    return {...s,hotelPaid:value,hotelProof:!value?false:!s.hotelPaid?true:s.hotelProof};
}
function Evidence({d,v,apply,desktop}) {
    const groupId=window.React.useId();
    const list=d.modes.flatMap(mode=>proofOptions[mode].map(name=>[mode,name]));
    function toggle(name){
        apply(s=>{
            const proofs=s.proofs.includes(name)?s.proofs.filter(p=>p!==name):[...s.proofs,name];
            const proofLegs={...s.proofLegs};if(!proofs.includes(name))delete proofLegs[name];
            return {...s,proofs,proofLegs};
        });
    }
    return h("div",{className:"st-evidence-options"},list.map(([mode,name],i)=>{
        const selected=d.proofs.includes(name), legs=v.legs.filter(l=>l.mode===mode);
        const hintId=groupId+"-proof-"+i;
        return h("div",{key:name},h(Check,{label:name,on:selected,change:()=>toggle(name),describedBy:desktop&&proofOptions["자가용"].includes(name)?hintId:undefined}),
            (desktop?proofOptions["자가용"].includes(name):selected)&&h("small",{id:desktop?hintId:undefined},receiptHint(name,d,v,desktop),
                desktop&&name==="주유영수증"&&h("strong",{className:"st-proof-exclusion"},fuelExclusion(v))),
            !desktop&&selected&&legs.length>1&&h("details",null,h("summary",null,"해당 구간"),legs.map(l=>{
                const ids=d.proofLegs[name] ?? legs.map(row=>row.id);
                return h(Check,{key:l.id,label:(l.from||"출발지")+" → "+(l.to||"도착지"),on:ids.includes(l.id),
                    change:()=>{const next=ids.includes(l.id)?ids.filter(id=>id!==l.id):[...ids,l.id];
                        if(!next.length){toggle(name);return;}
                        apply(s=>({...s,proofLegs:{...s.proofLegs,[name]:next}}));}});
            })));
    }));
}
function LegMode({leg,options,choose,label}) {
    return h("div",{className:"st-leg-modes",role:"radiogroup","aria-label":label},options.map(mode=>
        h("label",{key:mode},h("input",{type:"radio",name:"st-mode-"+leg.id,value:mode,
            checked:leg.mode===mode,onChange:()=>choose(mode)}),h("span",null,mode))));
}
function RouteEditor({d,v,seed,apply}) {
    const [activeId,setActiveId]=useState(null);
    const container=useRef(null), focusAfterAdd=useRef(null);
    const legs=v.legs, desktop=seed.desktop;
    const hasWaypoint=i=>i>=0 && i+1<legs.length && legs[i].part===legs[i+1].part;
    const edited=legs.findIndex(l=>l.id===activeId);
    const anchor=edited<0 ? legs.findLastIndex((_,i)=>hasWaypoint(i))
        : !hasWaypoint(edited) && hasWaypoint(edited-1) ? edited-1 : edited;
    const splitRow=anchor<0 ? 0 : hasWaypoint(anchor) ? anchor+1 : anchor;
    const dated=desktop && d.start && d.end && d.start<d.end;
    const options=modes.filter(m=>d.modes.includes(m));
    const change=(id,k,val)=>apply(s=>updateLeg(s,id,k,val));
    const finish=(id,k)=>apply(s=>finishPlace(s,id,k));

    function insert() {
        const id=legs[splitRow].id;
        focusAfterAdd.current=id;
        setActiveId(id);
        apply(s=>insertWaypoint(s,id));
    }
    window.React.useLayoutEffect(()=>{
        if(focusAfterAdd.current) {
            const row=container.current?.querySelector('[data-leg-id="'+CSS.escape(focusAfterAdd.current)+'"]');
            row?.querySelector(".st-route-destination input.input-field")?.focus();
            focusAfterAdd.current=null;
        }
    },[d.legs]);

    return h("div",{className:"st-routes"+(dated?" st-dated-routes":""),ref:container},legs.map((l,i)=>{
        const via=hasWaypoint(i);
        const field=(key,name)=>h(City,{value:l[key],change:t=>change(l.id,key,t),finish:()=>finish(l.id,key),
            regionLabelForName:desktop?seed.regionLabelForName:undefined,
            focus:desktop?()=>setActiveId(l.id):undefined,label:(i+1)+"구간 "+name,seed});
        const destination=field("to","도착지");
        const modeLabel=(i+1)+"구간 교통수단";
        const legActions=desktop
            ? h("div",{className:"st-route-actions"},
                i===legs.length-1&&button("+",insert,{className:"d2-route-action st-search-symbol st-add-waypoint",
                    title:"경유지 추가","aria-label":"경유지 추가"}),
                i>0 && i<legs.length-1 && button("−",()=>apply(s=>removeStop(s,l.part==="out"?legs[i-1].id:l.id)),
                    {className:"d2-route-action st-search-symbol st-remove-waypoint",title:"경유지 삭제","aria-label":(i+1)+"구간 경유지 삭제"}),
                i===0&&button(h(ResetGlyph),()=>{setActiveId(null);apply(resetRoute);},
                    {className:"d2-route-action st-search-symbol st-reset-route",title:"리셋","aria-label":"리셋"}))
            : button(via?"−":"+",()=>apply(s=>via?removeStop(s,l.id):addStop(s,l.part)),
                {title:via?"경유지 삭제":"경유지 추가","aria-label":(l.part==="out"?"가는":"돌아오는")+" 경유지 "+(via?"삭제":"추가")});
        return h("div",{className:"st-leg",key:l.id,"data-leg-id":desktop?l.id:undefined},
            h("div",{className:"st-leg-places"},
                dated && h("label",{className:"st-route-day"},h("span",{"aria-hidden":true},l.date.slice(5).split("-").map(Number).join("/")),
                    input(l.date,t=>change(l.id,"date",t),(i+1)+"구간 이동일",{type:"date",min:d.start,max:d.end,
                        onClick:e=>{try{e.currentTarget.showPicker?.();}catch{}}})),
                field("from","출발지"),h("span",{"aria-hidden":true},"→"),
                desktop ? h("div",{className:"st-route-destination"},destination) : destination,
                legActions),
            (d.modes.length>1||(!desktop&&legs.length>2))&&h("div",{className:"st-leg-info"},
                d.modes.length>1&&(desktop
                    ? h(LegMode,{leg:l,options,choose:m=>change(l.id,"mode",m),label:modeLabel})
                    : h("select",{value:l.mode,"aria-label":modeLabel,onChange:e=>change(l.id,"mode",e.target.value)},
                        h("option",{value:""},"수단 선택"),d.modes.map(m=>h("option",{key:m},m)))),
                !desktop&&legs.length>2&&input(l.date,t=>change(l.id,"date",t),(i+1)+"구간 이동일",{type:"date",min:d.start,max:d.end})));
    }));
}
const stayOptions=[
    {kind:"local",name:"현지숙박",count:"paidNights",receipt:"hotelPaid"},
    {kind:"group",name:"합숙제공",count:"provided"},
    {kind:"travel",name:"이동일",count:"travelNights",receipt:"travelPaid"},
    {kind:"friends",name:"친지집",count:"friends"}
];
function DesktopLodging({v,open}) {
    return h("div",{className:"st-lodging-buttons",role:"group","aria-label":"숙박"},stayOptions.map(option=>{
        const count=v[option.count];
        return button(option.name+(count?" "+count+"박":""),e=>open(option,e.currentTarget),{
            key:option.kind,className:"st-quick-button","aria-haspopup":"dialog","data-stay":option.kind,"data-active":count>0?true:undefined});
    }));
}
function StayPopup({stay,v,apply,close}) {
    const ref=useRef(null), {option}=stay;
    const {kind,name,receipt}=option;
    const count=v[option.count],limit=v.limits[kind];
    window.React.useLayoutEffect(()=>{
        const panel=ref.current,trigger=stay.trigger;
        panel.showModal();
        const place=()=>{
            const anchor=trigger.getBoundingClientRect();
            const bounds=trigger.closest(".st-editor").getBoundingClientRect();
            const left=Math.min(bounds.right-panel.offsetWidth-8,Math.max(bounds.left+8,anchor.left+(anchor.width-panel.offsetWidth)/2));
            const below=anchor.bottom+6;
            panel.style.left=left+"px";
            panel.style.top=(below+panel.offsetHeight<=bounds.bottom-8?below:Math.max(bounds.top+6,anchor.top-panel.offsetHeight-6))+"px";
        };
        place();
        const scroll=trigger.closest(".st-editor-scroll");
        scroll.addEventListener("scroll",place,{passive:true});window.addEventListener("resize",place);
        return ()=>{scroll.removeEventListener("scroll",place);window.removeEventListener("resize",place);panel.close();trigger.focus({preventScroll:true});};
    },[stay]);
    function setCount(raw){
        apply(s=>setStayNights(s,kind,raw,limit));
    }
    return h("dialog",{ref,className:"st-stay-popup","aria-label":name,onCancel:e=>{e.preventDefault();e.stopPropagation();close();},
        onClick:e=>{if(e.target!==ref.current)return;const b=ref.current.getBoundingClientRect();
            if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close();}},
        h("div",{className:"st-stay-popup-head"},h("strong",null,name),button("확인",close,{className:"st-quick-button"})),
        h("div",{className:"st-stay-popup-row"},h("span",null,"박수"),h("span",{className:"st-popup-count"},
            button("−",()=>setCount(count-1),{"aria-label":name+" 1박 줄이기",disabled:count<=0}),
            h(Numeric,{label:name+" 박수",value:count,max:limit,onFocus:e=>e.target.select(),onChange:setCount}),
            button("+",()=>setCount(count+1),{"aria-label":name+" 1박 늘리기",disabled:count>=limit}))),
        receipt&&h("label",{className:"st-stay-popup-row"},h("span",null,"영수증 금액"),h("span",{className:"st-popup-money"},
            h(Numeric,{value:kind==="local"?v.localReceipt:v.travelReceipt,label:name+" 영수증 금액",
                onChange:t=>apply(s=>setStayReceipt(s,receipt,t))}),"원")));
}
function Lodging({d,v,apply}) {
    const patch=(k,val)=>apply(s=>({...s,[k]:val}));
    return h("div",{className:"st-stack"},
        h(Segments,{aria:"숙박",labels:["현지 "+v.nights+"박","숙박제공(합숙 "+v.nights+"박)"],
            selected:d.hotelProvided?1:0,choose:i=>patch("hotelProvided",!!i)}),
        !d.hotelProvided&&h("div",{className:"st-stay"},
            h("label",null,"실제 결제액 ",h(Numeric,{value:d.hotelPaid,onChange:val=>apply(s=>patchPaid(s,val)),label:"숙박비 실제 결제액",placeholder:"0"})," 원"),
            h("span",{className:"st-recognized"},(v.info?.officialName||v.destination)+" 인정금액 ",h("strong",null,v.recognized==null?"—":money(v.recognized)))),
        v.hasHotel&&h(Check,{label:hotelSlip+"(영수증)",on:d.hotelProof,change:()=>patch("hotelProof",!d.hotelProof)}),
        v.hasHotel&&v.cap!=null&&v.paid>v.cap&&h("details",{className:"st-details"},h("summary",null,"상한 초과 신청"),
            h(Numeric,{value:d.extraClaim,onChange:t=>patch("extraClaim",t),label:"초과 신청액",placeholder:"초과 신청액"}),
            input(d.overReason,t=>patch("overReason",t),"초과지출 사유",{placeholder:"초과지출 사유"})),
        !d.hotelProvided&&v.nights>1&&h("details",{className:"st-details"},h("summary",null,"일부 숙박 제공"+(d.providedNights?" · "+v.provided+"박":"")),h("label",null,h(Numeric,{value:v.provided,onChange:t=>patch("providedNights",Math.min(v.nights,Math.max(0,Number(t)||0))),max:v.nights,label:"제공 숙박 박수"})," 박")),
        !d.hotelProvided&&h("details",{className:"st-details"},h("summary",null,"친지 숙박"),
            h("label",null,h(Numeric,{value:d.friends,onChange:t=>patch("friends",Math.min(v.nights,Math.max(0,Number(t)||0))),max:v.nights,label:"친지 숙박 박수"})," 박")));
}
function MoneyText({value}) {
    const box=useRef(null), text=useRef(null);
    window.React.useLayoutEffect(()=>{
        const host=box.current, glyphs=text.current;
        function fit(){
            const available=host.clientWidth, natural=glyphs.offsetWidth;
            if(available && natural)glyphs.style.transform="scaleX("+Math.min(1,available/(natural+0.5))+")";
        }
        fit();
        const observer=new ResizeObserver(fit);
        observer.observe(host);observer.observe(glyphs);
        return ()=>observer.disconnect();
    },[value]);
    return h("span",{ref:box,className:"st-money-box"},h("span",{ref:text},value));
}
function amountContent(value,reference) {
    if(reference)return h("span",{className:"st-fare-list"},reference.split("\n").map(line=>h(MoneyText,{key:line,value:line})));
    return isFareAmount(value)?h(MoneyText,{value}):value||"\u00a0";
}
function signatureRow(name,applicant=false) {
    return [applicant?"신 청 인":"동 승 인",applicant?"성 명":"",name,"(인)"].map((s,i)=>h("span",{key:i},s));
}
function checkBody(note){
    const rows=numberedChecks(note.text);
    if(rows)return h("div",{className:"st-numbered-checks"},rows.map(({number,lines},i)=>
        h("div",{className:"st-check-row",key:i},h("span",null,number),
            h("div",null,lines.map((line,j)=>h("span",{key:j,className:line.startsWith("(Tip.")?"st-check-tip":undefined},line))))));
    return h("p",null,note.text,
        note.boldText && h("strong",null,note.boldText));
}
function BackSheet({page,edit,cellEditor,passengerCell,receipts,busy}) {
    if(page.kind==="signatures")return h("article",{className:"st-back-paper"},h("h3",null,page.title),
        page.passengers.map((name,i)=>h("div",{key:i,className:"st-sign-grid"},signatureRow(passengerCell(page.start+i,name)))));
    return h("article",{className:"st-back-paper"},h("h3",null,page.title),page.kind==="evidence"
        ?h("div",{className:"st-back-grid"},[["증빙 붙이는 곳",[]],["여비담당자 체크",page.right]].map(([title,notes])=>
            title==="증빙 붙이는 곳"&&receipts ? h(ReceiptArea,{key:title,title,receipts,busy,hint:page.evidenceHint}) :
            h("section",{key:title},h("h4",null,title),title==="증빙 붙이는 곳"&&page.evidenceHint&&h("p",{className:"st-evidence-hint"},page.evidenceHint),
                notes.map((note,i)=>h("div",{className:"st-check-note"+(note.fareReference?" st-office-fare":""),key:i},
                note.title && h("strong",null,(note.fareReference?"":"☐ ")+note.title),note.text && checkBody(note),
                note.citation && h("small",{className:"st-check-citation"},note.citation))))))
        :h("table",null,h("thead",null,h("tr",null,["일자","교통편","출발지","도착지","등급","금액"].map(c=>h("th",{key:c},c)))),
            h("tbody",null,page.rows.map((l,i)=>{
                const fare=fareCell(l);
                const cells=[["date","이동일",dateLabel(l.date)],["mode","교통편",l.mode],["from","출발지",l.from],
                    ["to","도착지",l.to],["grade","등급",l.tier],["fare","운임",fare.text]];
                return h("tr",{key:l.id},cells.map(([key,label,value])=>h("td",{key},cellEditor(l.id+"."+key) || button(
                    key==="fare"?amountContent(value,fare.reference):value||"\u00a0",
                    ()=>edit({id:l.id+"."+key,legId:l.id,key,label}),{"aria-label":label+" "+(page.start+i)+"구간","data-st-cell":l.id+"."+key,
                        className:key==="fare" && (fare.reference || isFareAmount(value))?"st-ref-fare":undefined}))));
            }))));
}
function FrontSheet({fields,passengers,name,edit,changeOrg,desktop,patch,cellEditor,passengerCell}) {
    const byCell=new Map(fields.map(f=>[f.row+","+f.col,f]));
    const byId=new Map(fields.map(f=>[f.id,f]));
    function control(f) {
        const label="정산서 "+f.label+(f.legId?" "+(f.row-5)+"구간":"");
        if(f.id==="org"){
            return input(f.text,changeOrg,label,{className:"st-cell-input",onFocus:()=>edit("")});
        }
        if(desktop && (f.id==="name" || f.id==="rank")){
            return input(f.text,t=>patch(f.id,t),label,{className:"st-cell-input",onFocus:()=>edit(""),
                list:f.id==="rank"?"st-rank-history":undefined,onBlur:f.id==="rank"?e=>rememberRank(e.target.value):undefined});
        }
        const content=f.entries?.length ? h("span",{className:"st-attachment-list"},
            h("span",null,"첨부  "),h("span",null,f.entries.join("\n"))) :
            f.amountCell ? amountContent(f.text,f.reference) : f.text || "\u00a0";
        return cellEditor(f.id) || button(content,()=>edit(f.id),{
            className:"st-sheet-cell"+(f.muted || f.reference?" st-ref-fare":"")+(f.left?" st-left":""),
            "aria-label":label,title:f.label,"data-st-cell":f.id
        });
    }
    const total=layout.columns.reduce((a,b)=>a+b,0);
    const applicant=desktop ? input(name,t=>patch("name",t),"정산서 신청인 성명",{className:"st-cell-input",onFocus:()=>edit("")}) : name;
    const signatures=signatureLayout(applicant,passengers.map((person,i)=>passengerCell(i,person)));
    const tracks=signatures.widths.map(w=>"minmax(0,"+w+"fr)").join(" ");
    return h("article",{className:"st-front-paper","aria-label":"여비 정산 신청서"},
        h("h3",null,layout.title),
        h("table",{className:"st-document-table"},
            h("colgroup",null,layout.columns.map((width,i)=>h("col",{key:i,style:{width:(100*width/total)+"%"}}))),
            h("tbody",null,layout.rows.map((row,r)=>h("tr",{key:r},row.map(cell=>{
                const f=byCell.get(r+","+cell.col);
                return h("td",{key:cell.col,rowSpan:cell.rowSpan,colSpan:cell.colSpan},
                    f?control(f):cell.label || "\u00a0");
            }))),
            h("tr",null,h("td",{colSpan:layout.columns.length,className:"st-signature"},
                h("p",null,layout.declaration),control(byId.get("attachments")),
                control(byId.get("signed")),desktop||passengers.length ?
                    h("div",{className:"st-sign-block",style:{"--st-sign-tracks":tracks}},signatures.rows.map((row,r)=>{
                        const cells=row.map((value,c)=>h("span",{key:c},value));
                        if(!desktop && r===0)return button(cells,()=>edit("signature"),{key:r,className:"st-sheet-cell st-sign-grid","aria-label":"정산서 신청인 성명"});
                        return h("div",{key:r,className:"st-sign-grid"},cells);
                    })) : control(byId.get("signature")))))),
        layout.footnotes.map((t,i)=>h("p",{key:i,className:"st-form-footnote"},t)));
}
function InlineEditor({field:f,d,v,seed,apply,patch,onClose}) {
    const box=useRef(null);
    useEffect(()=>{
        if(!seed.desktop)box.current?.querySelector("input,select,textarea")?.focus();
    },[f.id]);
    window.React.useLayoutEffect(()=>{
        if(!seed.desktop)return;
        const control=box.current?.querySelector("input:not(:disabled),select,textarea") ||
            box.current?.querySelector("button[aria-pressed=true],button");
        control?.focus({preventScroll:true});
    },[f.id]);
    let control;
    if(f.legId){
        const l=v.legs.find(l=>l.id===f.legId),change=val=>apply(s=>updateLeg(s,l.id,f.key,val));
        if(f.key==="from"||f.key==="to"){
            control=h(City,{value:l[f.key],change,finish:()=>apply(s=>finishPlace(s,l.id,f.key)),label:f.label,seed});
        }else if(f.key==="mode") control=h("select",{value:l.mode,onChange:e=>{
            const m=e.target.value;
            apply(s=>{const next=s.modes.includes(m)?s:{...s,modes:[...s.modes,m],legs:s.legs.map(leg=>({...leg,mode:s.modes.length===1?s.modes[0]:leg.mode}))};return updateLeg(next,l.id,"mode",m);});
        },"aria-label":"교통편"},h("option",{value:"",disabled:true},"선택"),modes.map(m=>h("option",{key:m},m)));
        else if(f.key==="date")control=input(l.date,change,"이동일",{type:"date",min:d.start,max:d.end});
        else if(f.key==="grade")control=h(ClaimClass,{value:d.claimClass,choose:i=>patch("claimClass",i)});
        else {
            const fixed=["관용차","동승"].includes(l.mode);
            const amount=h(Numeric,{value:l.fare??"",label:"구간 운임",onChange:t=>change(seed.desktop && t===""?null:t),disabled:fixed,
                placeholder:seed.desktop?undefined:"금액"});
            control=seed.desktop?amount:h("div",null,amount,!fixed&&button("기본값",()=>change(null),{className:"st-link"}));
        }
    }else if(f.id==="period")control=h(Period,{d,apply});
    else if(f.id==="destination" && seed.desktop){
        control=h(TripPlace,{value:d.tripPlace,city:v.visitCities,change:t=>patch("tripPlace",t),label:"정산서 출장(부임)지"});
    }else if(f.id==="destination"){
        const leg=v.legs.filter(l=>l.part==="out").at(-1);
        control=h(City,{seed,value:v.destination,change:t=>apply(s=>updateLeg(s,leg.id,"to",t)),finish:()=>apply(s=>finishPlace(s,leg.id,"to")),label:"출장지"});
    }else if(f.id==="attachments")control=h("div",null,h(Evidence,{d,v,apply,desktop:seed.desktop}),v.hasHotel&&h(Check,{label:hotelSlip,on:d.hotelProof,change:()=>patch("hotelProof",!d.hotelProof)}),
        h("textarea",{value:d.extras,"aria-label":"추가 첨부",placeholder:seed.desktop?undefined:"추가 첨부 (한 줄에 하나)",onChange:e=>patch("extras",e.target.value)}));
    else if(f.id==="signed")control=input(d.signed,t=>patch("signed",t),"신청일",{type:"date"});
    else if(f.id==="hotelPaid")control=seed.desktop||v.hasHotel
        ? h(Numeric,{label:f.label,value:seed.desktop?v.actualPaid:d.hotelPaid,onChange:t=>apply(s=>seed.desktop?setActualPaid(s,v,t):patchPaid(s,t))})
        : h("span",null,"숙박하는 날짜와 현지 숙박을 선택하면 입력할 수 있어요.");
    else if(["advance","mealAdvance","mealSpent"].includes(f.id))control=h(Numeric,{label:f.label,value:d[f.id],onChange:t=>patch(f.id,t),placeholder:seed.desktop?undefined:(f.text||"금액")});
    else{const k=f.id==="signature"?"name":f.id;control=input(d[k],t=>patch(k,t),f.label,k==="rank"?{list:"st-rank-history",onBlur:e=>rememberRank(e.target.value)}:{});}
    if(seed.desktop){
        function closeOnKey(e){
            if(e.nativeEvent.isComposing || e.nativeEvent.keyCode===229)return;
            const enter=e.key==="Enter" && !e.defaultPrevented && e.target.matches("input:not([type=checkbox]):not([type=radio])") && !e.target.closest(".st-city,.st-period");
            if(e.key!=="Escape" && !enter)return;
            e.preventDefault();e.stopPropagation();
            const cell=box.current.parentElement;
            if(f.legId && (f.key==="from" || f.key==="to"))apply(s=>finishPlace(s,f.legId,f.key));
            onClose();
            requestAnimationFrame(()=>cell.querySelector('[data-st-cell="'+CSS.escape(f.id)+'"]')?.focus({preventScroll:true}));
        }
        return h("div",{className:"st-in-cell",ref:box,onKeyDown:closeOnKey,
            onBlur:e=>{if(!e.currentTarget.contains(e.relatedTarget))onClose();}},control);
    }
    return h("div",{className:"st-inline",ref:box,onKeyDown:e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();onClose();}}},
        h("div",{className:"st-inline-head"},h("strong",null,f.label),button("닫기",onClose)),control);
}
const profileKey = "ybez.settlement.applicant";
function readProfile() {
    try {
        const saved=JSON.parse(localStorage.getItem(profileKey)) || {};
        return {org:typeof saved.org==="string"?saved.org:"",rank:typeof saved.rank==="string"?saved.rank:"",
            name:typeof saved.name==="string"?saved.name:"",
            ranks:Array.isArray(saved.ranks)?saved.ranks.filter(v=>typeof v==="string" && v.trim()):[],
            driverChoices:saved.driverChoices && typeof saved.driverChoices==="object" && !Array.isArray(saved.driverChoices)?saved.driverChoices:{}};
    } catch { return {org:"",rank:"",name:"",ranks:[],driverChoices:{}}; }
}
function persistProfile(profile) {
    try { localStorage.setItem(profileKey,JSON.stringify(profile)); } catch { /* Storage is optional. */ }
}
function rememberRank(value) {
    const rank=value.trim(), profile=readProfile();
    if (rank && !profile.ranks.includes(rank)) persistProfile({...profile,ranks:[rank,...profile.ranks]});
}
function rememberApplicant(key,value) {
    const text=value.trim(), profile=readProfile();
    if (text!==profile[key]) persistProfile({...profile,[key]:text});
}
function rememberDriver(d,choices) {
    const key=driverApplicantKey(d);
    if(!key || typeof d.driverChecked!=="boolean")return;
    choices[key]=d.driverChecked;
    const profile=readProfile();
    if(profile.driverChoices[key]!==d.driverChecked)
        persistProfile({...profile,driverChoices:{...profile.driverChoices,[key]:d.driverChecked}});
}
const applicantClass = rank => /교육감|교육장|교장|장학관/.test(rank) ? 1 : 2;

function normalizeNoticeInputs(d,previous,choices) {
    if (d.overtimeProvided && !overtimeMealEligible(d)) d={...d,overtimeProvided:false,overtimeMeals:1};
    if (d.overtimeProvided && d.start===d.end && d.overtimeMeals!==1) d={...d,overtimeMeals:1};
    return syncDriverChoice(d,previous,choices);
}

function Editor({initial,seed,remember,close,launchElement}) {
    const choices=seed.profile.driverChoices;
    const [d,apply]=window.React.useReducer((current,update)=>normalizeNoticeInputs(update(current),current,choices),
        initial,value=>normalizeNoticeInputs(value,null,choices));
    const rankId=window.React.useId(), driverHintId=rankId+"-driver";
    const [pageNo,setPage]=useState(0),[editId,edit]=useState(""),
        [busy,setBusy]=useState(false),[error,setError]=useState("");
    const receipts=useReceipts();
    const scrollBox=useRef(null), hint=useRef(null);
    window.React.useLayoutEffect(()=>{
        const box=scrollBox.current, label=hint.current;
        if(!box||!label)return;
        function update(){label.hidden=box.scrollHeight-box.clientHeight-box.scrollTop<=2;}
        const observer=new ResizeObserver(update);
        observer.observe(box);
        for(const card of box.children)observer.observe(card);
        box.addEventListener("scroll",update,{passive:true});
        update();
        return ()=>{observer.disconnect();box.removeEventListener("scroll",update);};
    },[]);
    const [clearing,setClearing]=useState(false);
    const running=useRef(false);
    const [stayEditor,setStayEditor]=useState(null);
    const openStay=(option,trigger)=>setStayEditor({option,trigger});
    const v=details(d,seed),pages=documentPages(d,v,seed,seed.desktop),pageIndex=Math.min(pageNo,pages.length-1),page=pages[pageIndex];
    const localStay=v.paidNights>0, travelStay=v.travelNights>0;
    const previousStay=useRef({localStay,travelStay});
    window.React.useLayoutEffect(()=>{
        const previous=previousStay.current;
        previousStay.current={localStay,travelStay};
        if(seed.desktop && ((localStay&&!previous.localStay)||(travelStay&&!previous.travelStay))){
            apply(current=>current.hotelProof?current:{...current,hotelProof:true});
        }
    },[seed.desktop,localStay,travelStay]);
    function chooseMode(mode) {
        apply(current=>{
            const next=changeModes(current,mode,seed.desktop);
            if(seed.desktop || mode!=="동승" || current.modes.includes(mode))return next;
            return reconcileLegs(next,next.legs.map(leg=>({...leg,mode:"동승",fare:null})));
        });
    }
    const units=passengerUnits(v.legs);
    const previousUnits=useRef(units);
    useEffect(()=>{
        if(previousUnits.current===units)return;
        previousUnits.current=units;
        seed.setPassengerUnits(Math.max(0,seed.passengerUnits-1)+units);
    },[units,seed]);
    const [,refreshFares]=window.React.useReducer(version=>version+1,0);
    const fareRoutes=JSON.stringify(v.legs.filter(l=>needsRoadReference(l.mode)).map(l=>[l.from,l.to]));
    useEffect(()=>{
        let active=true;
        seed.prepareFares(v.legs)?.then(()=>{if(active)refreshFares();});
        return ()=>{active=false;};
    },[fareRoutes,seed]);
    const field=page.kind==="form"?page.fields.find(f=>f.id===editId):typeof editId==="object"&&v.legs.some(l=>l.id===editId.legId)?editId:null;
    const patch=(key,value)=>{
        if(key==="org" || (seed.desktop && (key==="rank" || key==="name")))rememberApplicant(key,value);
        apply(current=>{
            if(seed.desktop && key==="rank" && current.rank!==value){
                return {...current,rank:value,claimClass:applicantClass(value)};
            }
            return {...current,[key]:value};
        });
    };
    const changePassenger=(index,value)=>apply(s=>({...s,passengers:s.passengers.map((name,i)=>i===index?value:name)}));
    const changeDriver=()=>{
        const checked=!d.driverChecked;
        rememberDriver({...d,driverChecked:checked},choices);
        apply(s=>({...s,driverChecked:checked,driverHint:false}));
    };
    const passengerCell=(index,name)=>seed.desktop ? input(name,t=>changePassenger(index,t),"정산서 동승인 "+(index+1)+" 성명",
        {className:"st-cell-input",onFocus:()=>edit("")}) : name;
    const changeOrg=value=>patch("org",value);
    const editor=field && h(InlineEditor,{key:field.id,field,d,v,seed,apply,patch,onClose:()=>edit("")});
    const cellEditor=id=>seed.desktop && field?.id===id ? editor : null;
    window.React.useLayoutEffect(()=>{remember(d);},[d]);
    useEffect(()=>{setError("");},[d]);
    useEffect(()=>{
        const cancel=e=>{if(e.target!==launchElement)return;e.preventDefault();if(field)edit("");else if(!running.current)close();};
        let beganOutside=false;
        const outside=e=>{
            if(e.target!==launchElement)return false;
            const r=launchElement.getBoundingClientRect();
            return e.clientX<r.left || e.clientX>=r.right || e.clientY<r.top || e.clientY>=r.bottom;
        };
        const down=e=>{beganOutside=e.button===0 && outside(e);};
        const click=e=>{if(beganOutside && outside(e) && !running.current)close();beganOutside=false;};
        launchElement.addEventListener("pointerdown",down);
        launchElement.addEventListener("click",click);
        launchElement.addEventListener("cancel",cancel);
        return ()=>{
            launchElement.removeEventListener("pointerdown",down);
            launchElement.removeEventListener("click",click);
            launchElement.removeEventListener("cancel",cancel);
        };
    },[field?.id]);
    async function output(printOnly=false) {
        if(running.current||receipts.editing)return;
        if(seed.desktop){
            const editor=launchElement.querySelector(".st-editor");
            const firstBlank=[...editor.querySelectorAll('.st-applicant input:not([type=checkbox]),.st-period input,.st-leg-places .st-city input.input-field')]
                .find(el=>!el.value.trim());
            if(firstBlank){firstBlank.focus();return;}
        }
        const problem=validation(d,v);
        if(problem){setError(problem);return;}
        running.current=true;setBusy(true);setError("");
        try {
            
            await seed.prepareFares(v.legs);
            const outputPages=documentPages(d,details(d,seed),seed);
            const withReceipts=seed.desktop && receipts.items.length>0;
            if(withReceipts)outputPages[1].evidencePng=await renderReceipts(receipts.items);
            if(printOnly){
                const {printPages}=await import("./print.js");
                await printPages(outputPages,(page,index)=>page.kind==="form"
                    ? h(FrontSheet,{...page,desktop:seed.desktop,cellEditor:()=>null,passengerCell:(_,name)=>name})
                    : h(BackSheet,{page,cellEditor:()=>null,passengerCell:(_,name)=>name}));
                return;
            }
            const {exportDocument}=await import("./hwpx.js");
            const blob=await exportDocument(outputPages);
            if(withReceipts){
                setClearing(true);
                await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                outputPages[1].evidencePng.fill(0);
                delete outputPages[1].evidencePng;
                // Keep the cleanup notice readable before the save dialog or download starts.
                await new Promise(resolve=>setTimeout(resolve,1200));
                setClearing(false);
            }
            const name=["여비정산서",d.start,d.name || v.destination].join("_").replace(/[<>:"/\\|?*\x00-\x1f]/g,"_")+".hwpx";
            const url=URL.createObjectURL(blob);
            const a=document.createElement("a");
            a.href=url;a.download=name;
            document.body.append(a);a.click();a.remove();
            setTimeout(()=>URL.revokeObjectURL(url),60000);
            // A download link cannot report whether the user saved or cancelled.
            if(!withReceipts)close("exported",d);
        }catch(e){setError((printOnly?"인쇄를 준비하지 못했어요. ":"HWPX를 만들지 못했어요. ")+e.message);}
        finally{running.current=false;setClearing(false);setBusy(false);}
    }
    const addPassenger=button(seed.desktop?"동승인+":"+",()=>apply(s=>({...s,passengers:[...(s.passengers || []),""]})),{
                        className:seed.desktop?"st-quick-button st-add-passenger":"st-link",
                        disabled:(d.passengers||[]).length>=frontPassengerLimit,
                        "aria-label":"동승인 추가",title:"동승인 최대 "+frontPassengerLimit+"명"});
    return h("div",{className:"st-shell"},receipts.dialog,clearing&&h("div",{className:"st-cache-status",role:"status"},"임시 메모리에서 증빙 캐시 삭제 중..."),h("header",{className:"st-header"},h("span",null,"여비이지"),h("h1",null,"여비정산서"),
            button("돌아가기",()=>close(),{disabled:busy})),
        h("div",{className:"st-columns"},h("section",{className:"st-preview"},
            h("nav",{"aria-label":"출력 미리보기"},pages.map((p,i)=>button(p.title,()=>{setPage(i);edit("");},{key:i,"aria-pressed":pageIndex===i}))),
            h("div",{className:"st-page-scroll"},page.kind==="form"?h(FrontSheet,{
                fields:page.fields,passengers:page.passengers,name:d.name,edit,changeOrg,desktop:seed.desktop,patch,cellEditor,passengerCell
            }):h(BackSheet,{page,edit,cellEditor,passengerCell,receipts:seed.desktop&&pageIndex===1?receipts:null,busy})),
            !seed.desktop&&editor),
        h("section",{className:"st-editor"},stayEditor&&h(StayPopup,{stay:stayEditor,v,apply,close:()=>setStayEditor(null)}),h("h2",null,"정산서 작성"),h("div",{className:"st-editor-scroll",ref:scrollBox},
            h(Field,{title:"신청인",action:seed.desktop&&addPassenger},h(window.React.Fragment,null,h("div",{className:"st-applicant"},[["org","소속","학교·기관명"],["rank","직급/직위","주무관, 교사, 행정실장, 교감, 교장 등"],["name","성명","이름"]].map(([k,label,placeholder])=>{
                const caption=seed.desktop?h("span",null,label,h(RequiredTag)):label;
                const control=input(d[k],t=>patch(k,t),label,{
                    placeholder,required:seed.desktop || undefined,id:k==="rank"?rankId:undefined,list:k==="rank"?"st-rank-history":undefined,
                    onBlur:k==="rank"?e=>rememberRank(e.target.value):undefined});
                if(k!=="rank")return h("label",{key:k},caption,control);
                return h("div",{key:k,className:"st-rank-field"},
                    h("div",{className:"st-rank-heading"},h("label",{htmlFor:rankId},caption),
                        d.driverChecked!=null && h(Check,{label:"운전직",boxLast:true,on:d.driverChecked,change:changeDriver,
                            describedBy:d.driverHint?driverHintId:undefined})),control);
            }),d.driverHint && h("small",{className:"st-driver-hint",id:driverHintId},"운전직이 아니면 체크를 해제하세요.")),
                h("datalist",{id:"st-rank-history"},seed.profile.ranks.map(rank=>h("option",{key:rank,value:rank}))),
                h("div",{className:"st-passengers"},(d.passengers || []).map((person,i)=>h("label",{key:i},"동승인",
                    input(person,val=>changePassenger(i,val),"동승인 "+(i+1)+" 성명",{placeholder:"성명"}),"(인)",
                    button("−",()=>apply(s=>({...s,passengers:s.passengers.filter((_,j)=>j!==i)})),{className:"st-link","aria-label":"동승인 "+(i+1)+" 삭제"}))),
                    !seed.desktop&&addPassenger))),
            h(Field,{title:"출장목적"},input(d.purpose,t=>patch("purpose",t),"출장목적",{placeholder:seed.desktop?"제○회 전남광주통합특별시 ☆☆☆ 참석":undefined})),
            seed.desktop&&h(Field,{title:"출장(부임)지"},h(TripPlace,{value:d.tripPlace,city:v.visitCities,
                change:t=>patch("tripPlace",t),label:"출장(부임)지",placeholder:"전남광주통합특별시교육청"})),
            h(Field,{title:"근거공문"},input(d.reference,t=>patch("reference",t),"근거공문",{placeholder:"예: 총무과-1207(2026. 12. 7.)"})),
            h(Field,{title:"출장일시",required:true,desktop:seed.desktop},h(Period,{d,apply}),
                seed.desktop?h(OverlapDays,{d,apply}):h(Check,{label:"같은 날 관내출장",on:d.sameDay,change:()=>patch("sameDay",!d.sameDay)}),
                !seed.desktop&&d.sameDay&&v.nights>0&&input(d.intraDate||d.start,t=>patch("intraDate",t),"관내출장일",{type:"date",min:d.start,max:d.end})),
            h(Field,{title:"출장경로",hint:seed.desktop?undefined:"운임",required:true,desktop:seed.desktop},h(RouteEditor,{d,v,seed,apply}),
                seed.frequent&&v.legs.every(l=>l.from&&l.to)&&seed.frequent!==v.legs[0].from&&h("small",null,"자주 검색한 출발지는 "+seed.frequent+"입니다. 실제 출발지를 확인해 주세요.")),
            h(Field,{title:"여비 지급등급"},h(ClaimClass,{value:d.claimClass,choose:i=>patch("claimClass",i)})),
            h(Field,{title:"교통수단"},h("div",{className:"st-modes",role:seed.desktop?"group":undefined,"aria-label":seed.desktop?"교통수단":undefined},modes.map(m=>{
                const title=m==="관용차"?"기관이 임차료를 부담한 전세버스 포함":m;
                const control=seed.desktop ? h(Check,{key:m,label:m,on:d.modes.includes(m),change:()=>chooseMode(m),title})
                    : button(m,()=>chooseMode(m),{key:m,"aria-pressed":d.modes.includes(m),title});
                return m==="공동임차" ? h(RentalHelp,{key:m},control) : control;
            })),h(Evidence,{d,v,apply,desktop:seed.desktop})),
            h(Field,{title:"식사"},h("div",{className:"st-row"},h(Segments,{aria:"식사 제공",labels:["미제공","제공"],selected:d.mealProvided?1:0,choose:i=>apply(s=>({...s,mealProvided:!!i,meals:i?(s.meals||1):0}))}),
                d.mealProvided&&h("label",null,h(Numeric,{value:d.meals,min:1,onChange:t=>patch("meals",t),label:"제공받은 식사 횟수"})," 식"),
                overtimeMealEligible(d)&&h("span",{className:"st-overtime-meal"},
                    h(Check,{label:"특근매식비 제공",boxLast:true,on:!!d.overtimeProvided,
                        change:()=>apply(s=>({...s,overtimeProvided:!s.overtimeProvided,overtimeMeals:1}))}),
                    d.overtimeProvided && d.start!==d.end && h("label",null,h(Numeric,{value:d.overtimeMeals,min:1,
                        onChange:t=>patch("overtimeMeals",t),label:"특근매식비 제공 식수"})," 식")))),
            seed.desktop?h(Field,{title:"숙박"},h(DesktopLodging,{v,open:openStay}),
                v.hasHotel&&h("div",{className:"st-receipt-total"},
                    h(Check,{label:hotelSlip+"(영수증)",on:d.hotelProof,change:()=>patch("hotelProof",!d.hotelProof)}),
                    h("label",{className:"st-popup-money"},"영수증 총액을 입력",
                        input(v.actualPaid,t=>apply(s=>setActualPaid(s,v,t.replace(/[^0-9]/g,""))),"숙박 영수증 총액을 입력",{type:"text",inputMode:"numeric"}),"원")))
                :v.nights>0&&h(Field,{title:"숙박"},h(Lodging,{d,v,apply})),
            h(window.React.Fragment,null,
                h(Field,{title:h(window.React.Fragment,null,"주최기관",h("span",{className:"st-sponsor-from"},"에서"))},h("div",{className:"st-sponsor-row"},
                    h(Check,{label:"여비지급",on:d.sponsor,change:()=>apply(s=>({...s,sponsor:!s.sponsor,
                        support:s.sponsor?[]:[...sponsorDefaults]}))}),
                    h("fieldset",{disabled:!d.sponsor,className:"st-sponsor-items",role:"group","aria-label":"주최기관 지급 항목"},
                        ["일비","식비","교통비","숙박비"].map(a=>
                            h(Check,{key:a,label:a==="숙박비"?"숙박비(합숙 포함)":a,on:d.support.includes(a),
                                change:()=>apply(s=>({...s,support:s.support.includes(a)?s.support.filter(x=>x!==a):[...s.support,a]}))})),h("span",{className:"st-sponsor-ending"},"를 지급받음.")))),
                h(Field,{title:"전달사항"},h("textarea",{value:d.memo,rows:1,placeholder:"행정실에 전달할 내용을 입력하세요.","aria-label":"출장자 전달사항",onChange:e=>patch("memo",e.target.value)})))),
            h("footer",null,h("span",{ref:hint,className:"st-scroll-hint",hidden:true},"★ 식비·숙박비·주최기관·전달사항 ↓↓↓↓"),error&&h("div",{role:"alert"},error),button("HWPX로 저장",()=>output(),{className:"st-output",disabled:busy||receipts.editing}),button("인쇄",()=>output(true),{className:"st-output st-print",disabled:busy||receipts.editing})))));
}
let active=null,lastDraft=null;
export function openSettlement(seed) {
    if(active?.open)return;
    if(!document.querySelector('link[data-settlement]')){
        const css=document.createElement("link");css.rel="stylesheet";css.href=new URL("editor.css",import.meta.url).href;
        css.dataset.settlement="";document.head.append(css);
    }
    seed.profile=readProfile();
    seed.fareFor=chosenFareLookup(seed,seed.storedFare);
    const referenceCache=new Map(), knownCities=new Set(seed.cityList);
    const keyFor=(from,to)=>JSON.stringify([from,to]);
    seed.fareReferences=(from,to)=>referenceCache.get(keyFor(from,to))?.value;
    seed.prepareFares=legs=>{
        const pending=[];
        for(const {mode,from,to} of legs){
            if(!needsRoadReference(mode) || from===to || !knownCities.has(from) || !knownCities.has(to)) continue;
            const key=keyFor(from,to);
            let entry=referenceCache.get(key);
            if(!entry){
                entry={value:[]};
                referenceCache.set(key,entry);
                entry.pending=Promise.resolve().then(()=>seed.readBusFares(from,to)).then(value=>{
                    entry.value=value || [];
                    entry.pending=null;
                }).catch(()=>referenceCache.delete(key));
            }
            if(entry.pending)pending.push(entry.pending);
        }
        return pending.length?Promise.all(pending):null;
    };
    seed.frequent=majority(seed.history);
    const tripKey=JSON.stringify([seed.from,seed.via,seed.to]);
    const initial=createDraft(seed);
    if(seed.desktop){
        initial.name=seed.profile.name;
        initial.rank=seed.profile.rank;
        initial.claimClass=applicantClass(initial.rank);
    }
    let draft=initial;
    if (lastDraft?.key===tripKey) {
        const previous=lastDraft.initial;
        draft={...lastDraft.value,claimClass:seed.claimClass,meals:initial.meals,mealProvided:initial.mealProvided};
        if (String(previous.modes)!==String(initial.modes)) {
            for (const mode of [...draft.modes]) if (!initial.modes.includes(mode)) draft=changeModes(draft,mode);
            for (const mode of initial.modes) if (!draft.modes.includes(mode)) draft=changeModes(draft,mode);
        }
        if(seed.desktop && initial.tripDays!==previous.tripDays)draft=restoreTripDays(draft,initial.tripDays);
        if(seed.desktop && (initial.hotelPaid!==previous.hotelPaid || initial.travelPaid!==previous.travelPaid)) {
            draft={...draft,actualPaid:null};
        }
        for (const key of ["hotelProvided","providedNights","hotelPaid","hotelProof","friends","sponsor","support","localNights","travelNights","travelPaid"]) {
            if (JSON.stringify(previous[key])!==JSON.stringify(initial[key])) draft[key]=initial[key];
        }
    }
    if(seed.desktop && draft!==initial){
        const before=details(lastDraft.value,seed), after=details(draft,seed);
        if((after.paidNights>0 && !before.paidNights)||(after.travelNights>0 && !before.travelNights)){
            draft={...draft,hotelProof:true};
        }
    }
    if(seed.desktop && Object.keys(draft.proofLegs || {}).length)draft={...draft,proofLegs:{}};
    // A half trip in the calculator has no direction. Preserve a direction chosen in this draft.
    const storedUnits=passengerUnits(details(draft,seed).legs);
    if(seed.passengerUnits>=1 && storedUnits!==1){
        draft=changeModes({...draft,modes:[],legs:draft.legs.map(l=>({...l,mode:"",fare:null}))},"동승");
    }else if(seed.passengerUnits===0 && storedUnits>0){
        draft=changeModes(draft,"동승");
        if(!draft.modes.length)for(const mode of seed.modes)draft=changeModes(draft,mode);
    }else if(seed.passengerUnits===0.5 && storedUnits!==0.5){
        const available=[...new Set([...draft.modes,...seed.modes,"동승"])];
        draft=reconcileLegs({...draft,modes:available},draft.legs.map(l=>({...l,mode:"",fare:null})));
    }
    const dialog=document.createElement("dialog");dialog.className=seed.desktop?"st-dialog st-desktop-form":"st-dialog";dialog.setAttribute("aria-label","여비정산서 작성");
    const trigger=document.activeElement;
    document.body.append(dialog);active=dialog;
    const root=ReactDOM.createRoot(dialog);
    let current=draft;
    const close=(reason,value=current)=>{
        if (!dialog.open) return;
        rememberDriver(value,seed.profile.driverChoices);
        if(value.driverHint)value={...value,driverHint:false};
        if(!seed.desktop)rememberApplicant("org",value.org);
        rememberRank(value.rank);
        if (reason==="exported") {
            lastDraft=null;
            seed.afterDownload(value.legs[0]?.from?.trim() || seed.from, value.legs.filter(l=>l.part==="out").at(-1)?.to);
        } else {
            if (value.firstEntry) {
                for (const leg of value.legs) {
                    value=finishPlace(finishPlace(value,leg.id,"from"),leg.id,"to");
                }
            }
            lastDraft={key:tripKey,initial,value};
            seed.applySettlement(value.claimClass,value.mealProvided ? Number(value.meals) : 0);
        }
        dialog.close();
    };
    dialog.addEventListener("close",()=>{root.unmount();dialog.remove();active=null;trigger?.focus();},{once:true});
    dialog.showModal();
    root.render(h(Editor,{initial:draft,seed,launchElement:dialog,close,remember:value=>{current=value;}}));
}
