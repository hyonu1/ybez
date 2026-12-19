// The mobile form uses the PC payment fields and the existing settlement model.
// Nothing in this module writes back to the search or desktop calculator.
import {createDraft, details, validation, sponsorDefaults, overtimeMealEligible, hotelSlip,
        beginStay, stayFields, setStayNights, setStayReceipt, setActualPaid} from "./model.js";

const {createElement:h, Fragment, useRef, useLayoutEffect, useState}=window.React;
const categories=[
    {kind:"commute",name:"출퇴근",count:"commuteDays"},
    {kind:"local",name:"현지숙박",count:"paidNights",receipt:"hotelPaid"},
    {kind:"group",name:"합숙제공",count:"provided"},
    {kind:"travel",name:"이동일",count:"travelNights",receipt:"travelPaid"},
    {kind:"friends",name:"친지집",count:"friends"}
];
const supported=["일비","식비","교통비","숙박비"];

export function initialPayment() {
    const {legs,modes,proofs,proofLegs,...defaults}=createDraft({desktop:true});
    return defaults;
}

function schedule(d) {
    return {...d,startTime:d.begin,endTime:d.finish,reference:d.doc||"",claimClass:d.grade==="1호"?1:2,
        includeWeekends:!!d["주말 포함"],sameDay:!!d["관내·관외 혼합"]};
}

// Project the existing mobile selections for details(). The fare columns are
// deliberately left to the transport editor. The last row is the return trip.
export function paymentView(d,transport,options,lookup) {
    const legs=transport.pairs.map(([from,to],i)=>{
        const picks=transport.assigned[i];
        return {id:String(i),part:i===transport.pairs.length-1?"back":"out",
            from,to,picks,mode:picks[0]||"",fare:null};
    });
    const draft={...schedule(d),legs,modes:transport.chosen,proofs:transport.proofs,proofLegs:{}};
    const view=details(draft,{desktop:true,cityList:options,lodgingCap:lookup.lodgingCap,
        lodging:lookup.lodging,fareFor:()=>null});
    return {draft,view,error:validation(draft,view)};
}

function Check({label,checked,change}) {
    return h("label",{className:"tick"+(checked?" on":"")},
        h("input",{type:"checkbox",checked,onChange:change}),label);
}

const enterBlur=e=>{if(e.key==="Enter"){e.preventDefault();e.currentTarget.blur();}};
function Count({label,unit,count,min=0,max=Number.MAX_SAFE_INTEGER,change,baseline,kind}) {
    // Keep an empty field while replacing a value. Use one allocation snapshot
    // per edit, so typing 12 does not first redistribute a stay of 1.
    const [text,write]=useState(null);
    const start=useRef(null);
    const n=Number(count)||0;
    const key=(symbol,delta,disabled)=>h("button",{type:"button",disabled,
        "aria-label":label+(delta<0?" 줄이기":" 늘리기"),
        onClick:()=>change(Math.min(max,Math.max(min,n+delta)))},symbol);
    return h("div",{className:"payCounter",role:"group","aria-label":label},
        key("−",-1,n<=min),
        h("label",{className:"payValue"},
            h("input",{type:"text",inputMode:"numeric",autoComplete:"off",enterKeyHint:"done",
                "data-count":kind,"aria-label":label,value:text??String(count),
                onFocus:e=>{start.current=baseline;e.target.select();},
                onChange:e=>{
                    const value=e.target.value;
                    if(!/^\d*$/.test(value))return;
                    if(!value){write("");return;}
                    const bounded=Math.max(min,Math.min(max,Number(value)));
                    write(String(bounded));
                    change(bounded,start.current);
                },
                onBlur:()=>{write(null);start.current=null;},onKeyDown:enterBlur}),
            h("span",{"aria-hidden":true},unit)),
        key("+",1,n>=max));
}

function Amount({label,value,change,placeholder}) {
    // Format in place, retaining selection and caret across thousands separators.
    const digits=String(value??"").replace(/\D/g,"");
    const display=digits.replace(/\B(?=(\d{3})+(?!\d))/g,",");
    const field=useRef(null), caret=useRef(null);
    useLayoutEffect(()=>{
        if(caret.current===null)return;
        const el=field.current;
        let pos=0, remaining=caret.current;
        while(pos<el.value.length && remaining>0){
            if(el.value[pos++]!==",")remaining--;
        }
        el.setSelectionRange(pos,pos);
        caret.current=null;
    });
    function update(raw,left){
        caret.current=left.replace(/\D/g,"").length;
        change(raw.replace(/\D/g,""));
    }
    const fieldInput=h("input",{type:"text",inputMode:"numeric",ref:field,value:display,enterKeyHint:"done",autoComplete:"off",onFocus:e=>e.target.select(),"aria-label":label,placeholder,
        onChange:e=>{const el=e.currentTarget;update(el.value,el.value.slice(0,el.selectionStart));},
        onKeyDown:e=>{
            if(e.key==="Enter")return enterBlur(e);
            const {selectionStart:a,selectionEnd:b}=e.currentTarget;
            if(a!==b || e.ctrlKey || e.altKey || e.metaKey)return;
            const back=e.key==="Backspace" && display[a-1]===",";
            const forward=e.key==="Delete" && display[a]===",";
            if(!back&&!forward)return;
            e.preventDefault();
            const start=back?a-2:a;
            const left=display.slice(0,start);
            update(left+display.slice(start+2),left);
        }});
    return h("label",{className:"payAmount"},fieldInput,h("span",null,"원"));
}

function StaySheet({editor,v,apply,close}) {
    const panel=useRef(null);
    const mixed=editor.mixed;
    const title=mixed?"숙박":editor.option.name;
    const baseline=Object.fromEntries(categories.map(o=>[o.kind,v[o.count]]));
    useLayoutEffect(()=>{
        const dialog=panel.current;
        dialog.showModal();
        return ()=>{dialog.close();editor.trigger.focus({preventScroll:true});};
    },[editor]);
    return h("dialog",{ref:panel,className:"staySheet","aria-label":title,
        onCancel:e=>{e.preventDefault();close();},
        onClick:e=>{
            if(e.target!==panel.current)return;
            const r=panel.current.getBoundingClientRect();
            if(e.clientY<r.top||e.clientX<r.left||e.clientX>r.right||e.clientY>r.bottom)close();
        }},
        h("header",null,h("h2",null,title),h("span",null,"출장기간 ",h("b",null,v.nights+"박 "+v.tripDates.length+"일"))),
        h("div",{className:"stayList"},(mixed?categories:[editor.option]).map(({name,kind,count:key,receipt})=>{
            const count=v[key],unit=kind==="commute"?"일":mixed?"야":"박";
            const showReceipt=receipt&&(mixed?count>0:!v.dailyCommute||kind==="travel");
            return h("div",{key:kind,className:"stayItem"+(count?" allocated":""),role:"group","aria-label":name},
                h("div",{className:"payLine"},h("strong",null,mixed?name:unit+"수"),
                    h(Count,{count,unit,max:v.limits[kind],kind,baseline:mixed?baseline:null,
                        label:name+(kind==="commute"?" 일수":" 숙박 수"),
                        change:(value,initial)=>apply(s=>setStayNights(s,kind,value,initial))})),
                showReceipt&&h("div",{className:"payLine receiptLine"},h("span",null,"영수증 금액"),
                    h(Amount,{label:name+" 영수증 금액",placeholder:"금액 입력",
                        value:kind==="local"?v.localReceipt:v.travelReceipt,
                        change:value=>apply(s=>setStayReceipt(s,receipt,value))})));
        })),
        h("footer",null,h("button",{type:"button",className:"primary",onClick:close},"확인")));
}

// Match the desktop's single-edit, second press to remove, and mixed edits.
function useStayEditor(d,v,apply) {
    const [editor,setEditor]=useState(null);
    const removeNext=useRef(null);
    const active=v.selectedStays;
    const single=active.length===1?active[0]:null;
    useLayoutEffect(()=>{removeNext.current=null;},[single,d.start,d.end,d.includeWeekends]);
    const open=(option,trigger)=>{
        const kind=option.kind;
        const remove=single===kind&&removeNext.current===kind;
        removeNext.current=null;
        if(single===kind) {
            if(remove)apply(s=>setStayNights(s,kind,0));
            else setEditor({option,trigger,singleEdit:true});
            return;
        }
        if(!v.limits.commute||(!v.nights&&stayFields[kind])) {
            setEditor({option,trigger});
            return;
        }
        apply(s=>beginStay(s,kind));
        if(active.includes(kind)?active.length>=3:active.length>=1)setEditor({option,trigger,mixed:true});
    };
    const close=()=>{
        removeNext.current=editor.singleEdit&&editor.option.kind===single?single:null;
        setEditor(null);
    };
    const local=v.paidNights>0,travel=v.travelNights>0;
    const before=useRef({local,travel,commute:v.commuteDays});
    useLayoutEffect(()=>{
        const last=before.current;
        before.current={local,travel,commute:v.commuteDays};
        if(!last.commute&&((local&&!last.local)||(travel&&!last.travel)))apply(s=>s.hotelProof?s:{...s,hotelProof:true});
    },[local,travel,v.commuteDays]);
    return {open,sheet:editor&&h(StaySheet,{editor,v,apply,close})};
}

function Meal({d,apply,eligible}) {
    return h(Fragment,null,
        h("div",{className:"switchrow meal"},h("span",null,"식사"),
            d.mealProvided&&h(Count,{label:"제공받은 식사 횟수",count:d.meals,unit:"식",min:1,
                change:value=>apply(s=>({...s,meals:value}))}),
            h("div",{className:"twoway",role:"group","aria-label":"식사 제공"},
                ["미제공","제공"].map((name,i)=>h("button",{type:"button",key:name,
                    "aria-pressed":d.mealProvided===!!i,onClick:()=>apply(s=>({...s,mealProvided:!!i,meals:i?(s.meals||1):0}))},name)))),
        eligible&&h("div",{className:"payLine overtime"},
            h(Check,{label:"특근매식비 제공",checked:d.overtimeProvided,
                change:()=>apply(s=>({...s,overtimeProvided:!s.overtimeProvided,overtimeMeals:1}))}),
            d.overtimeProvided&&d.start!==d.end&&h(Count,{count:d.overtimeMeals,min:1,unit:"식",
                label:"특근매식비 제공 식수",change:value=>apply(s=>({...s,overtimeMeals:value}))})));
}

function Sponsor({d,apply}) {
    return h("div",{className:"part"},h("h3",null,"주최기관"),
        h(Check,{label:"여비지급",checked:d.sponsor,change:()=>apply(s=>({...s,sponsor:!s.sponsor,
            support:s.sponsor?[]:[...sponsorDefaults]}))}),
        d.sponsor&&h("div",{className:"tickset",style:{"--n":2},role:"group","aria-label":"주최기관 지급 항목"},
            supported.map(item=>h(Check,{key:item,label:item,checked:d.support.includes(item),
                change:()=>apply(s=>({...s,support:s.support.includes(item)?s.support.filter(x=>x!==item):[...s.support,item]}))}))));
}

function Stays({d,v,open,apply}) {
    return h("div",{className:"part"},h("h3",null,"숙박"),
        h("div",{className:"tickset stayChoices",style:{"--n":2}},categories.map(o=>{
            if(o.kind==="commute"&&!v.limits.commute)return null;
            const count=v[o.count];
            return h("button",{type:"button",key:o.kind,className:"tick"+(count?" on":""),"data-stay":o.kind,
                "aria-pressed":count>0,"aria-haspopup":"dialog",onClick:e=>open(o,e.currentTarget)},
                h("i",{"aria-hidden":true}),o.name,count>0&&h("b",null,count+(o.kind==="commute"?"일":"박")));
        })),
        v.hasHotel&&h(Fragment,null,
            h(Check,{label:hotelSlip+"(영수증)",checked:d.hotelProof,change:()=>apply(s=>({...s,hotelProof:!s.hotelProof}))}),
            h("div",{className:"payLine"},h("strong",null,"영수증 총액"),
                h(Amount,{value:v.actualPaid,label:"숙박 영수증 총액을 입력",placeholder:"총액 입력",
                    change:value=>apply(s=>setActualPaid(s,v,value))}))));
}

export function usePayment(state,set,transport,options,lookup) {
    const {draft:d,view:v,error}=paymentView(state,transport,options,lookup);
    const apply=fn=>set(current=>fn(schedule(current)));
    const eligible=overtimeMealEligible(d);
    useLayoutEffect(()=>{
        if(d.overtimeProvided&&(!eligible||(d.start===d.end&&d.overtimeMeals!==1)))
            set(s=>({...s,overtimeProvided:eligible,overtimeMeals:1}));
    },[eligible,d.start,d.end,d.overtimeProvided,d.overtimeMeals]);
    const {open,sheet}=useStayEditor(d,v,apply);
    const message=/^(숙박비|제공받은 식사|특근매식비|출장일이 주말)/.test(error)?error:"";
    return {
        body:h(Fragment,null,h(Meal,{d,apply,eligible}),h(Stays,{d,v,apply,open}),h(Sponsor,{d,apply}),
            message&&h("small",{className:"payWarning",role:"alert"},message)),
        sheet,receipts:v.receipts,
        complete:!message&&(!d.mealProvided||d.meals>0)&&(!v.nights||v.selectedStays.length>0)&&(!d.sponsor||d.support.length>0),
        mealText:[d.mealProvided?d.meals+"식":"미제공",eligible&&d.overtimeProvided?"특근매식비 "+d.overtimeMeals+"식":""].filter(Boolean).join(" · "),
        stayText:categories.filter(o=>v[o.count]).map(o=>o.name+" "+v[o.count]+(o.kind==="commute"?"일":"박")).join(" · "),
        supportText:d.sponsor?supported.filter(k=>d.support.includes(k)).join(" · "):""
    };
}
