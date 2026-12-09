import {createDraft,details,withDate,updateLeg,addStop,removeStop,changeModes,validation,proofOptions,
    modes,reconcileLegs,hotelSlip,money,dateLabel,receiptHint,chosenFareLookup,majority,passengerUnits} from "./model.js";
import {documentPages,isFareAmount,fareCell} from "./form.js";
import layout from "./form-layout.js";

const {createElement:h,useState,useRef,useEffect}=window.React;
const button=(label,onClick,props={})=>h("button",{type:"button",onClick,...props},label);
const input=(value,onChange,label,props={})=>h("input",{type:"text",value:value??"","aria-label":label,
    onChange:e=>onChange(e.target.value),...props});
function Field({title,required=false,children,hint}) {
    return h("div",{className:"st-field"},h("div",{className:"st-label"},title,required&&h("span",{"aria-hidden":true}," *"),hint&&h("small",null,hint)),h("div",{className:"st-control"},children));
}
function Check({label,on,change,title}) {
    return h("label",{className:"st-check",title},h("input",{type:"checkbox",checked:on,onChange:change}),label);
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
function City({value,change,label,seed}) {
    return h("div",{className:"st-city",role:"group","aria-label":label},h(seed.CityInput,{
        value,onChange:change,onSelect:change,onClear:()=>change(""),placeholder:label,label:"",
        list:seed.cityList,mascotMap:seed.mascotMap}));
}
function patchPaid(s,value){
    return {...s,hotelPaid:value,hotelProof:!value?false:!s.hotelPaid?true:s.hotelProof};
}
function Evidence({d,v,apply}) {
    const list=d.modes.flatMap(mode=>proofOptions[mode].map(name=>[mode,name]));
    function toggle(name){
        apply(s=>{
            const proofs=s.proofs.includes(name)?s.proofs.filter(p=>p!==name):[...s.proofs,name];
            const proofLegs={...s.proofLegs};if(!proofs.includes(name))delete proofLegs[name];
            return {...s,proofs,proofLegs};
        });
    }
    return h("div",{className:"st-evidence-options"},list.map(([mode,name])=>{
        const selected=d.proofs.includes(name), legs=v.legs.filter(l=>l.mode===mode);
        return h("div",{key:name},h(Check,{label:name,on:selected,change:()=>toggle(name)}),
            selected&&h("small",null,receiptHint(name,d,v)),
            selected&&legs.length>1&&h("details",null,h("summary",null,"해당 구간"),legs.map(l=>{
                const ids=d.proofLegs[name] ?? legs.map(row=>row.id);
                return h(Check,{key:l.id,label:(l.from||"출발지")+" → "+(l.to||"도착지"),on:ids.includes(l.id),
                    change:()=>{const next=ids.includes(l.id)?ids.filter(id=>id!==l.id):[...ids,l.id];
                        if(!next.length){toggle(name);return;}
                        apply(s=>({...s,proofLegs:{...s.proofLegs,[name]:next}}));}});
            })));
    }));
}
function RouteEditor({d,v,seed,apply}) {
    const change=(id,k,val)=>apply(s=>updateLeg(s,id,k,val));
    return h("div",{className:"st-routes"},v.legs.map((l,i)=>{
        const lastInPart=v.legs[i+1]?.part!==l.part;
        return h("div",{className:"st-leg",key:l.id},
            h("div",{className:"st-leg-places"},
                h(City,{value:l.from,change:t=>change(l.id,"from",i && t===v.legs[i-1].to?null:t),label:(i+1)+"구간 출발지",seed}),
                h("span",{"aria-hidden":true},"→"),
                h(City,{value:l.to,change:t=>change(l.id,"to",i===v.legs.length-1 && t===v.legs[0].from?null:t),label:(i+1)+"구간 도착지",seed}),
                button(lastInPart?"+":"−",()=>apply(s=>lastInPart?addStop(s,l.part):removeStop(s,l.id)),
                    {title:lastInPart?"경유지 추가":"경유지 삭제","aria-label":(l.part==="out"?"가는":"돌아오는")+" 경유지 "+(lastInPart?"추가":"삭제")})),
            (d.modes.length>1||d.legs.length>2)&&h("div",{className:"st-leg-info"},
                d.modes.length>1&&h("select",{value:l.mode,"aria-label":(i+1)+"구간 교통수단",onChange:e=>change(l.id,"mode",e.target.value)},
                    h("option",{value:""},"수단 선택"),d.modes.map(m=>h("option",{key:m},m))),
                d.legs.length>2&&input(l.date,t=>change(l.id,"date",t),(i+1)+"구간 이동일",{type:"date",min:d.start,max:d.end})));
    }));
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
function BackSheet({page,edit}) {
    if(page.kind==="signatures")return h("article",{className:"st-back-paper"},h("h3",null,page.title),
        page.passengers.map((name,i)=>h("div",{key:i,className:"st-sign-grid"},signatureRow(name))));
    return h("article",{className:"st-back-paper"},h("h3",null,page.title),page.kind==="evidence"
        ?h("div",{className:"st-back-grid"},[["증빙 붙이는 곳",[]],["여비담당자 체크",page.right]].map(([title,notes])=>
            h("section",{key:title},h("h4",null,title),notes.map((note,i)=>h("div",{className:"st-check-note",key:i},
                note.title && h("strong",null,"☐ "+note.title),note.text && h("p",null,note.text,note.boldText && h("strong",null," "+note.boldText)))))))
        :h("table",null,h("thead",null,h("tr",null,["일자","교통편","출발지","도착지","등급","금액"].map(c=>h("th",{key:c},c)))),
            h("tbody",null,page.rows.map((l,i)=>{
                const fare=fareCell(l);
                const cells=[["date","이동일",dateLabel(l.date)],["mode","교통편",l.mode],["from","출발지",l.from],
                    ["to","도착지",l.to],["grade","등급",l.tier],["fare","운임",fare.text]];
                return h("tr",{key:l.id},cells.map(([key,label,value])=>h("td",{key},button(
                    key==="fare"?amountContent(value,fare.reference):value||"\u00a0",
                    ()=>edit({id:l.id+"."+key,legId:l.id,key,label}),{"aria-label":label+" "+(page.start+i)+"구간",
                        className:key==="fare" && (fare.reference || isFareAmount(value))?"st-ref-fare":undefined}))));
            }))));
}
function FrontSheet({fields,passengers,name,edit,changeOrg}) {
    const byCell=new Map(fields.map(f=>[f.row+","+f.col,f]));
    const byId=new Map(fields.map(f=>[f.id,f]));
    function control(f) {
        const label="정산서 "+f.label+(f.legId?" "+(f.row-5)+"구간":"");
        if(f.id==="org"){
            return input(f.text,changeOrg,label,{className:"st-cell-input",onFocus:()=>edit("")});
        }
        return button(f.amountCell?amountContent(f.text,f.reference):f.text || "\u00a0",()=>edit(f.id),{
            className:"st-sheet-cell"+(f.muted || f.reference?" st-ref-fare":"")+(f.left?" st-left":""),
            "aria-label":label,title:f.label
        });
    }
    const total=layout.columns.reduce((a,b)=>a+b,0);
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
                control(byId.get("signed")),passengers.length?[
                    button(signatureRow(name,true),()=>edit("signature"),{key:"applicant",className:"st-sheet-cell st-sign-grid","aria-label":"정산서 신청인 성명"}),
                    ...passengers.map((person,i)=>h("div",{key:i,className:"st-sign-grid"},signatureRow(person)))
                ]:control(byId.get("signature")))))),
        layout.footnotes.map((t,i)=>h("p",{key:i,className:"st-form-footnote"},t)));
}
function InlineEditor({field:f,d,v,seed,apply,onClose}) {
    const box=useRef(null);
    useEffect(()=>{box.current?.querySelector("input,select,textarea")?.focus();},[f.id]);
    const patch=(k,val)=>apply(s=>({...s,[k]:val}));
    let control;
    if(f.legId){
        const l=v.legs.find(l=>l.id===f.legId),change=val=>apply(s=>updateLeg(s,l.id,f.key,val));
        if(f.key==="from"||f.key==="to"){
            const row=v.legs.indexOf(l);
            control=h(City,{value:l[f.key],change:t=>change(f.key==="from" && row>0 && t===v.legs[row-1].to || f.key==="to" && row===v.legs.length-1 && t===v.legs[0].from ? null:t),label:f.label,seed});
        }else if(f.key==="mode") control=h("select",{value:l.mode,onChange:e=>{
            const m=e.target.value;
            apply(s=>{const next=s.modes.includes(m)?s:{...s,modes:[...s.modes,m],legs:s.legs.map(leg=>({...leg,mode:s.modes.length===1?s.modes[0]:leg.mode}))};return updateLeg(next,l.id,"mode",m);});
        },"aria-label":"교통편"},h("option",{value:"",disabled:true},"선택"),modes.map(m=>h("option",{key:m},m)));
        else if(f.key==="date")control=input(l.date,change,"이동일",{type:"date",min:d.start,max:d.end});
        else if(f.key==="grade")control=h(ClaimClass,{value:d.claimClass,choose:i=>patch("claimClass",i)});
        else control=h("div",null,h(Numeric,{value:l.fare??l.amount.replace(/[^0-9]/g,""),label:"구간 운임",onChange:change,disabled:["관용차","동승"].includes(l.mode),placeholder:"금액"}),
            !["관용차","동승"].includes(l.mode)&&button("기본값",()=>change(null),{className:"st-link"}));
    }else if(f.id==="period")control=h(Period,{d,apply});
    else if(f.id==="destination"){
        const leg=v.legs.filter(l=>l.part==="out").at(-1);
        control=h(City,{seed,value:v.destination,change:t=>apply(s=>updateLeg(s,leg.id,"to",t)),label:"출장지"});
    }else if(f.id==="attachments")control=h("div",null,h(Evidence,{d,v,apply}),v.hasHotel&&h(Check,{label:hotelSlip,on:d.hotelProof,change:()=>patch("hotelProof",!d.hotelProof)}),
        h("textarea",{value:d.extras,"aria-label":"추가 첨부",placeholder:"추가 첨부 (한 줄에 하나)",onChange:e=>patch("extras",e.target.value)}));
    else if(f.id==="signed")control=input(d.signed,t=>patch("signed",t),"신청일",{type:"date"});
    else if(f.id==="hotelPaid")control=v.hasHotel?h(Numeric,{label:f.label,value:d.hotelPaid,onChange:t=>apply(s=>patchPaid(s,t))}):h("span",null,"숙박하는 날짜와 현지 숙박을 선택하면 입력할 수 있어요.");
    else if(["advance","mealAdvance","mealSpent"].includes(f.id))control=h(Numeric,{label:f.label,value:d[f.id],onChange:t=>patch(f.id,t),placeholder:f.text||"금액"});
    else{const k=f.id==="signature"?"name":f.id;control=input(d[k],t=>patch(k,t),f.label);}
    return h("div",{className:"st-inline",ref:box,onKeyDown:e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();onClose();}}},
        h("div",{className:"st-inline-head"},h("strong",null,f.label),button("닫기",onClose)),control);
}
function Editor({initial,seed,remember,close,launchElement}) {
    const [d,apply]=useState(initial),[pageNo,setPage]=useState(0),[editId,edit]=useState(""),
        [busy,setBusy]=useState(false),[error,setError]=useState("");
    const running=useRef(false);
    const v=details(d,seed),pages=documentPages(d,v,seed),pageIndex=Math.min(pageNo,pages.length-1),page=pages[pageIndex];
    function chooseMode(mode) {
        apply(current=>{
            const next=changeModes(current,mode);
            if(mode!=="동승" || current.modes.includes(mode))return next;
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
    const fareRoutes=JSON.stringify(v.legs.filter(l=>l.mode==="자가용").map(l=>[l.from,l.to]));
    useEffect(()=>{
        let active=true;
        seed.prepareFares(v.legs)?.then(()=>{if(active)refreshFares();});
        return ()=>{active=false;};
    },[fareRoutes,seed]);
    const field=page.kind==="form"?page.fields.find(f=>f.id===editId):typeof editId==="object"&&v.legs.some(l=>l.id===editId.legId)?editId:null;
    const patch=(k,val)=>apply(s=>({...s,[k]:val}));
    useEffect(()=>{remember(d);setError("");},[d]);
    useEffect(()=>{
        const cancel=e=>{e.preventDefault();if(field)edit("");else if(!running.current)close();};
        launchElement.addEventListener("cancel",cancel);
        return ()=>launchElement.removeEventListener("cancel",cancel);
    },[field?.id]);
    async function output() {
        if(running.current)return;
        const problem=validation(d,v);
        if(problem){setError(problem);return;}
        running.current=true;setBusy(true);setError("");
        try {
            const {exportDocument}=await import("./hwpx.js");
            await seed.prepareFares(v.legs);
            const blob=await exportDocument(documentPages(d,details(d,seed),seed));
            const url=URL.createObjectURL(blob);
            const a=document.createElement("a");
            a.href=url;a.download=["여비정산서",d.start,d.name || v.destination].join("_").replace(/[<>:"/\\|?*\x00-\x1f]/g,"_")+".hwpx";
            document.body.append(a);a.click();a.remove();
            setTimeout(()=>URL.revokeObjectURL(url),60000);
        }catch(e){setError("HWPX를 만들지 못했어요. "+e.message);}
        finally{running.current=false;setBusy(false);}
    }
    return h("div",{className:"st-shell"},h("header",{className:"st-header"},h("span",null,"여비이지"),h("h1",null,"여비정산서"),
            button("여비이지로",close,{disabled:busy})),
        h("div",{className:"st-columns"},h("section",{className:"st-preview"},
            h("nav",{"aria-label":"출력 미리보기"},pages.map((p,i)=>button(p.title,()=>{setPage(i);edit("");},{key:i,"aria-pressed":pageIndex===i}))),
            h("div",{className:"st-page-scroll"},page.kind==="form"?h(FrontSheet,{fields:page.fields,passengers:page.passengers,name:d.name,edit,changeOrg:value=>patch("org",value)}):h(BackSheet,{page,edit})),
            field&&h(InlineEditor,{field,d,v,seed,apply,onClose:()=>edit("")})),
        h("section",{className:"st-editor"},h("h2",null,"정산서 작성"),h("div",{className:"st-editor-scroll"},
            h(Field,{title:"신청인"},h(window.React.Fragment,null,h("div",{className:"st-applicant"},[["org","소속","학교·기관명"],["rank","직급/직위","주무관, 교사, 행정실장, 교감, 교장 등"],["name","성명","이름"]].map(([k,label,placeholder])=>h("label",{key:k},label,input(d[k],t=>patch(k,t),label,{placeholder})))),
                h("div",{className:"st-passengers"},(d.passengers || []).map((person,i)=>h("label",{key:i},"동승인",
                    input(person,val=>apply(s=>({...s,passengers:s.passengers.map((v,j)=>j===i?val:v)})),"동승인 "+(i+1)+" 성명",{placeholder:"성명"}),"(인)",
                    button("−",()=>apply(s=>({...s,passengers:s.passengers.filter((_,j)=>j!==i)})),{className:"st-link","aria-label":"동승인 "+(i+1)+" 삭제"}))),
                    button("+",()=>apply(s=>({...s,passengers:[...(s.passengers || []),""]})),{className:"st-link","aria-label":"동승인 추가",title:"동승인 추가"})))),
            h(Field,{title:"출장목적"},input(d.purpose,t=>patch("purpose",t),"출장목적")),
            h(Field,{title:"근거공문"},input(d.reference,t=>patch("reference",t),"근거공문",{placeholder:"예: 총무과-1207(2026. 12. 7.)"})),
            h(Field,{title:"출장일시",required:true},h(Period,{d,apply}),
                h(Check,{label:"같은 날 관내출장",on:d.sameDay,change:()=>patch("sameDay",!d.sameDay)}),
                d.sameDay&&v.nights>0&&input(d.intraDate||d.start,t=>patch("intraDate",t),"관내출장일",{type:"date",min:d.start,max:d.end})),
            h(Field,{title:"출장경로",hint:"운임",required:true},h(RouteEditor,{d,v,seed,apply}),
                seed.frequent&&v.legs[0].from&&seed.frequent!==v.legs[0].from&&h("small",null,"자주 검색한 출발지는 "+seed.frequent+"입니다. 실제 출발지를 확인해 주세요.")),
            h(Field,{title:"여비 지급등급"},h(ClaimClass,{value:d.claimClass,choose:i=>patch("claimClass",i)})),
            h(Field,{title:"교통수단"},h("div",{className:"st-modes"},modes.map(m=>button(m,()=>chooseMode(m),{key:m,"aria-pressed":d.modes.includes(m),
                title:m==="관용차"?"기관 임차차량·전세버스 포함":m}))),h(Evidence,{d,v,apply})),
            v.nights>0&&h(Field,{title:"숙박"},h(Lodging,{d,v,apply})),
            h(Field,{title:"식사"},h("div",{className:"st-row"},h(Segments,{aria:"식사 제공",labels:["미제공","제공"],selected:d.mealProvided?1:0,choose:i=>apply(s=>({...s,mealProvided:!!i,meals:i?(s.meals||1):0}))}),
                d.mealProvided&&h("label",null,h(Numeric,{value:d.meals,min:1,onChange:t=>patch("meals",t),label:"제공받은 식사 횟수"})," 식"))),
            h("details",{className:"st-extra"},h("summary",null,"추가 사항"),
                h(Field,{title:"주최기관"},h(Check,{label:"여비 지원",on:d.sponsor,change:()=>patch("sponsor",!d.sponsor)}),
                    d.sponsor&&h("div",{className:"st-row"},["교통비","식비","숙박비"].map(a=>h(Check,{key:a,label:a,on:d.support.includes(a),change:()=>patch("support",d.support.includes(a)?d.support.filter(x=>x!==a):[...d.support,a])})))),
                h(Field,{title:"전달사항"},h("textarea",{value:d.memo,"aria-label":"출장자 전달사항",onChange:e=>patch("memo",e.target.value)})))),
            h("footer",null,error&&h("div",{role:"alert"},error),button(busy?"HWPX 작성 중…":"HWPX 출력",output,{className:"st-output",disabled:busy})))));
}
let active=null,lastDraft=null;
export function openSettlement(seed) {
    if(active?.open)return;
    if(!document.querySelector('link[data-settlement]')){
        const css=document.createElement("link");css.rel="stylesheet";css.href=new URL("editor.css",import.meta.url).href;
        css.dataset.settlement="";document.head.append(css);
    }
    seed.fareFor=chosenFareLookup(seed,seed.storedFare);
    const referenceCache=new Map(), knownCities=new Set(seed.cityList);
    const keyFor=(from,to)=>JSON.stringify([from,to]);
    seed.fareReferences=(from,to)=>referenceCache.get(keyFor(from,to))?.value;
    seed.prepareFares=legs=>{
        const pending=[];
        for(const {mode,from,to} of legs){
            if(mode!=="자가용" || from===to || !knownCities.has(from) || !knownCities.has(to)) continue;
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
    const fingerprint=JSON.stringify([seed.from,seed.via,seed.to,seed.claimClass,seed.selectedFare,seed.selectedGrade,
        seed.meals,seed.modes,seed.sponsor,seed.hotelPaid,seed.hotelProvided,seed.groupNights,seed.friends]);
    let draft=lastDraft?.key===fingerprint?lastDraft.value:createDraft(seed);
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
    const dialog=document.createElement("dialog");dialog.className="st-dialog";dialog.setAttribute("aria-label","여비정산서 작성");
    const trigger=document.activeElement;
    document.body.append(dialog);active=dialog;
    const root=ReactDOM.createRoot(dialog);
    const close=()=>dialog.close();
    dialog.addEventListener("close",()=>{root.unmount();dialog.remove();active=null;trigger?.focus();},{once:true});
    dialog.showModal();
    root.render(h(Editor,{initial:draft,seed,launchElement:dialog,close,remember:value=>{lastDraft={key:fingerprint,value};}}));
}
