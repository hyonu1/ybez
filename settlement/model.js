export {busReferenceFares} from "./reference.js";
import {tripFareLines,tripFareOptions} from "./reference.js";
export const modes = ["관용차", "자가용", "동승", "공동임차", "철도", "선박", "항공"];
export const proofOptions = {
    "관용차": [],
    "동승": [],
    "공동임차": ["개인별 분담내역이 표시된 이용료 영수증"],
    "자가용": ["주유영수증", "하이패스 이용내역", "주차영수증"],
    "철도": ["철도 승차권", "철도 승차확인증", "철도 결제영수증"],
    "선박": ["선박 승선권", "선박 결제영수증"],
    "항공": ["항공 탑승권", "항공 결제영수증"]
};
export const sponsorDefaults=["일비","식비"];
export const hotelSlip = "숙박비 매출전표";
export const trainingEvidence = "교육훈련 증빙 — 입교 안내문에서 교육기간, 제공 식수, 숙소 제공일과 교육생 부담액 확인";
export const needsRoadReference = mode => mode==="자가용" || mode==="공동임차";
export const selectedModes = leg => leg.picks ?? (leg.mode ? [leg.mode] : []);
export const hasMode = (leg,mode) => selectedModes(leg).includes(mode);
export const needsRoadFare = leg => selectedModes(leg).some(needsRoadReference);
export const money = value => Number(value).toLocaleString("ko-KR") + "원";
export function isoDate(date) {
    const pad = n => String(n).padStart(2, "0");
    return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
}
export function dateLabel(str) {
    return str ? str.split("-").map((v, i) => i ? Number(v) : v).join(". ") + "." : "";
}
// ISO dates sort chronologically. Only merge consecutive days in a selection.
function shortDate(date, previous = "") {
    const [year, month, day] = date.split("-").map(Number);
    const [prevYear, prevMonth] = previous.split("-").map(Number);
    if (year === prevYear && month === prevMonth) return day + ".";
    const nextYear = year === prevYear + 1 && month < prevMonth;
    const prefix = year === prevYear || nextYear ? "" : year + ".";
    return prefix + month + "." + day + ".";
}
function datePeriod(start, end) {
    if (!start) return end ? shortDate(end) : "";
    if (!end || start === end) return shortDate(start);
    return shortDate(start) + "~" + shortDate(end, start);
}
function selectedDates(values) {
    const days = [...new Set(values.filter(Boolean))].sort();
    const runs = [];
    let previous = "";
    for (let i = 0; i < days.length; i++) {
        const start = days[i];
        while (i + 1 < days.length && Date.parse(days[i + 1]) - Date.parse(days[i]) === 86400000) i++;
        const end = days[i];
        const range = end === start ? "" : "~" + shortDate(end, start);
        runs.push(shortDate(start, previous) + range);
        previous = end;
    }
    return runs.join("·");
}
function endAfterDays(start, days) {
    const date=new Date(start+"T12:00:00");
    date.setDate(date.getDate()+Math.max(1,Number(days)||1)-1);
    return isoDate(date);
}
export function overtimeMealEligible(d) {
    const org=d.org.trim();
    if (!org || !d.start || !d.end || d.end<d.start || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.endTime)) return false;
    const school=/(?:초등학교|중학교|고등학교|초|중|고)$/.test(org);
    return d.endTime >= (school ? "17:00" : "18:00");
}
export function driverApplicantKey(d) {
    const org=d.org.trim(), name=d.name.trim();
    return org && name ? JSON.stringify([org,name]) : "";
}
export function syncDriverChoice(d,previous,choices) {
    const key=driverApplicantKey(d), previousKey=previous && driverApplicantKey(previous);
    if(!previous || key!==previousKey){
        if(key && typeof choices[key]==="boolean")
            return {...d,driverChecked:choices[key],driverHint:false};
        if(previousKey) d={...d,driverChecked:null,driverHint:false};
    }
    if(d.driverChecked!=null)return d;
    const fields=[d.org,d.rank,d.name,d.purpose,d.tripPlace,d.reference,d.extras,d.memo,d.overReason,d.mealReason,
        ...(d.passengers || []),...d.legs.flatMap(l=>[l.from,l.to])];
    return fields.some(value=>value && /운전|운행/.test(value)) ? {...d,driverChecked:true,driverHint:true} : d;
}
export function newLeg(part, from = null, to = null) {
    return {id: crypto.randomUUID?.() || Math.random().toString(36).slice(2), part, from, to,
        date: "", mode: "", fare: null};
}
function preferredMode(chosen) {
    return chosen.includes("자가용") ? "자가용" : chosen[0] || "";
}
export function createDraft(seed) {
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const stops = [seed.from, ...(seed.via ? [seed.via] : []), seed.to];
    const legs = stops.slice(1).map((stop, i) => newLeg("out", stops[i] || "", stop || ""));
    legs.push(newLeg("back", seed.to || "", seed.from || ""));
    const selectedModes = seed.modes?.length ? [...seed.modes] : (seed.desktop ? ["자가용"] : []);
    if (seed.desktop) {
        for (const leg of legs) leg.mode = preferredMode(selectedModes);
    }
    const firstEntry = legs.length === 2 ? {
        origin: seed.from ? null : "",
        destination: seed.to ? null : ""
    } : null;
    const stay=seed.desktop && seed.lodging;
    const start=isoDate(yesterday), days=stay?.days || 1;
    const automaticLocal=stay && stay.automaticLocal && stay.localNights===Math.max(0,days-1-(seed.groupNights||0)-(seed.friends||0));
    return {
        org: seed.profile?.org || "", rank: "", name: "", passengers: [], purpose: "", reference: "",
        start, end:endAfterDays(start,days), dateTouched:days>1, startTime: "08:30", endTime: "16:30",
        signed: isoDate(today), claimClass: seed.claimClass, legs, firstEntry, blankRoute: !seed.from && !seed.to,
        modes: selectedModes, proofs: [], proofLegs: {}, extras: "",
        sameDay: false, intraDate: "", meals: Math.max(0, seed.meals || 0),
        overtimeProvided:false, overtimeMeals:1, driverChecked:null, driverHint:false,
        mealProvided: (seed.meals || 0) > 0, hotelProvided: stay?false:!!seed.hotelProvided,
        providedNights: seed.hotelProvided && !stay ? 0 : Math.max(0,Number(seed.groupNights)||0),
        hotelPaid: stay ? String(stay.localPaid || "") : seed.hotelPaid ? String(seed.hotelPaid) : "", hotelProof: !!seed.desktop || !!seed.hotelPaid,
        ...(seed.desktop && {firstStartDate:start,tripDays:days,includeWeekends:false,intraDates:[],commuteDays:0,localNights:(!stay || automaticLocal)?null:stay.localNights,
            travelNights:stay?.travelNights || 0,travelPaid:String(stay?.travelPaid || ""),actualPaid:null}),
        friends: seed.friends || 0, advance: "", overReason: "", extraClaim: "",
        mealAdvance: "", mealSpent: "", mealReason: "",
        sponsor: !!seed.sponsor, support: seed.sponsor ? [...sponsorDefaults] : [], memo: ""
    };
}
export function withDate(d, field, value) {
    const next={...d,[field]:value};
    if (Object.hasOwn(d,"firstStartDate")) {
        if (field==="start" && d.firstStartDate && value && value!==d.firstStartDate) {
            next.end=value;
            next.firstStartDate=null;
        }
    } else if (!d.dateTouched && value) {
        const other=field==="start"?"end":"start";
        next[other]=value;
        next.dateTouched=true;
    }
    return next;
}
// ISO dates are calendar days. A gap in travel days never adds an overnight stay.
const dayMs=86400000;
function tripCalendar(d) {
    const dates=[];
    const last=Date.parse(d.end);
    let nights=0,previous;
    for(let t=Date.parse(d.start);t<=last;t+=dayMs) {
        const date=new Date(t);
        const weekday=date.getUTCDay();
        if(!d.includeWeekends && (weekday===0 || weekday===6))continue;
        if(t-previous===dayMs)nights++;
        dates.push(date.toISOString().slice(0,10));
        previous=t;
    }
    return {dates,nights};
}
export function overlapDates(d) {
    if(!d.sameDay || !d.start || !d.end || d.start>d.end) return [];
    const days=Object.hasOwn(d,"tripDays")?tripCalendar(d).dates:null;
    if(d.start===d.end) return days ?? [d.start];
    return (d.intraDates ?? (d.intraDate?[d.intraDate]:[])).filter(day=>days?days.includes(day):day>=d.start && day<=d.end).sort();
}
export function finishPlace(d, id, field) {
    if (!d.firstEntry) return d;
    const owner = id + "." + field;
    const pair = Object.keys(d.firstEntry).find(k => d.firstEntry[k] === owner);
    if (!pair) return d;
    const row = d.legs.find(l => l.id === id);
    return {...d, firstEntry:{...d.firstEntry,[pair]: row?.[field] ? null : ""}};
}
export function updateLeg(d, id, field, value, fareDate) {
    const old = d.legs.find(l => l.id === id);
    if (!old) return d;
    const next = d.legs.map(l => {
        if(l.id!==id)return l;
        if(field==="fare" && fareDate)return {...l,dailyFares:{...l.dailyFares,[fareDate]:value}};
        if(field==="mode" && l.picks) {
            const rest=l.picks.filter(m=>m!==l.mode && m!==value);
            return {...l,mode:value,picks:[value,...rest]};
        }
        return {...l,[field]:value};
    });
    if (d.firstEntry && (field === "from" || field === "to")) {
        const i = next.findIndex(l => l.id === id);
        const pair = (i === 0) === (field === "from") ? "origin" : "destination";
        const partner = next[1-i], opposite = field === "from" ? "to" : "from";
        const owner = id + "." + field;
        if (d.firstEntry[pair] === owner || (d.firstEntry[pair] === "" && !partner[opposite] && value)) {
            next[1-i] = {...partner,[opposite]:value};
            d = {...d,firstEntry:{...d.firstEntry,[pair]:owner}};
        } else if (d.firstEntry[pair] && d.firstEntry[pair] !== owner) {
            d = {...d,firstEntry:{...d.firstEntry,[pair]:null}};
        }
        return reconcileLegs(d,next);
    }
    // Clear manual amounts only when their referenced segment has really changed.
    const routeChanged = ["from","to","mode"].includes(field) && old[field] !== value;
    if (!routeChanged) return {...d, legs: next};
    if(field==="to"){
        const i=next.findIndex(l=>l.id===id);
        if(next[i+1]?.from==="")next[i+1]={...next[i+1],from:null};
    }
    return reconcileLegs(d, next);
}
export function route(d) {
    const rows = [];
    for (const leg of d.legs) {
        const first = rows[0];
        rows.push({...leg, from: leg.from ?? rows.at(-1)?.to ?? "", to: leg.to ?? first?.from ?? "",
            date: Object.hasOwn(d,"tripDays") && d.start===d.end ? d.start : leg.date || (leg.part === "back" ? d.end : d.start),
            mode: leg.picks ? leg.mode : d.modes.length === 1 ? d.modes[0] : (d.modes.includes(leg.mode) ? leg.mode : "")});
    }
    return rows;
}
export function passengerUnits(legs) {
    return ["out","back"].reduce((total,part)=>{
        const direction=legs.filter(leg=>leg.part===part);
        return total+(direction.length && direction.every(leg=>leg.mode==="동승") ? 0.5 : 0);
    },0);
}
export function reconcileLegs(d, legs) {
    const old = new Map(route(d).map(l => [l.id, l]));
    const next = route({...d, legs});
    const changed = new Set(next.filter(l => {
        const p = old.get(l.id);
        return !p || p.from !== l.from || p.to !== l.to || p.mode !== l.mode;
    }).map(l => l.id));
    const kept = new Set(next.filter(l => !changed.has(l.id)).map(l => l.id));
    const proofLegs = Object.fromEntries(Object.entries(d.proofLegs).map(([name,ids])=>[name,ids.filter(id=>kept.has(id))]));
    const proofs = d.proofs.filter(name=>!Object.hasOwn(proofLegs,name)||proofLegs[name].length);
    for(const name of Object.keys(proofLegs))if(!proofs.includes(name))delete proofLegs[name];
    return {...d, proofs, proofLegs, legs: legs.map(l => changed.has(l.id) ? {...l, fare:null,dailyFares:undefined} : l)};
}
export function addStop(d, part) {
    const legs = [...d.legs];
    const index = legs.findLastIndex(l => l.part === part);
    const previous = legs[index];
    if (d.firstEntry && part === "out" && d.blankRoute && previous.to && legs[index+1]?.from === previous.to) {
        legs[index+1] = {...legs[index+1],from:null};
    }
    if(d.blankRoute && previous.to)legs.splice(index+1,0,newLeg(part,null,""));
    else legs.splice(index, 1, newLeg(part, previous.from, ""), {...previous, from: null});
    return reconcileLegs({...d,firstEntry:null}, legs);
}
export function insertWaypoint(d, id) {
    const index = d.legs.findIndex(leg => leg.id === id);
    if (index < 0) return d;
    const leg = d.legs[index];
    const mode = d.modes.includes(leg.mode) ? leg.mode : preferredMode(d.modes);
    const first = {...leg, mode, to:"", fare:null};
    const onward = {...newLeg(leg.part, null, leg.to), mode, date:leg.date, picks:leg.picks};
    const legs = [...d.legs];
    legs.splice(index, 1, first, onward);
    return reconcileLegs({...d, firstEntry:null}, legs);
}
export function resetRoute(d) {
    const mode = preferredMode(d.modes);
    const legs = ["out","back"].map(part => ({...newLeg(part, "", ""), mode}));
    return reconcileLegs({...d, blankRoute:true, firstEntry:{origin:"", destination:""}}, legs);
}
export function removeStop(d, id) {
    const index = d.legs.findIndex(l => l.id === id);
    const legs = [...d.legs];
    if (index < 0 || !legs[index + 1] || legs[index].part !== legs[index + 1].part) return d;
    legs[index + 1] = {...legs[index + 1], from:legs[index].from};
    legs.splice(index, 1);
    return reconcileLegs(d, legs);
}
// Keep the existing fare mode while it remains selected. Additional buttons are
// independent per leg and supply the printed transport, receipts and checklist.
function withPicks(leg,picks) {
    const mode=picks.includes(leg.mode) ? leg.mode : preferredMode(picks);
    if(mode===leg.mode)return {...leg,picks,mode};
    return {...leg,picks,mode,fare:null,dailyFares:undefined};
}
export function toggleLegMode(d,id,mode) {
    const legs=d.legs.map(l=>{
        if(l.id!==id)return l;
        const picks=selectedModes(l);
        return withPicks(l,picks.includes(mode)?picks.filter(m=>m!==mode):[...picks,mode]);
    });
    return {...d,legs};
}
export function changeModes(d, mode, selectFallback=false) {
    const adding=!d.modes.includes(mode);
    const chosen = adding ? [...d.modes,mode] : d.modes.filter(k => k !== mode);
    const allowed = new Set(chosen.flatMap(k => proofOptions[k]));
    const previous = new Map(route(d).map(l => [l.id,l.mode]));
    const fallback = selectFallback || chosen.length===1 ? preferredMode(chosen) : "";
    const legs = d.legs.map(l => {
        if (selectFallback || l.picks) {
            const picks=selectedModes(l).filter(m=>chosen.includes(m));
            if (adding && selectFallback && !picks.includes(mode)) picks.push(mode);
            return withPicks(l,chosen.length===1 ? chosen : picks);
        }
        const prior = previous.get(l.id);
        const next = chosen.includes(prior) ? prior : fallback;
        return next===prior ? {...l,mode:next} : {...l,mode:next,fare:null};
    });
    return {...d,modes:chosen,legs,autoModes:(d.autoModes||[]).filter(m=>chosen.includes(m)),
        proofs:d.proofs.filter(p=>allowed.has(p)),
        proofLegs:Object.fromEntries(Object.entries(d.proofLegs).filter(([p])=>allowed.has(p)))};
}
export function syncTrip(d,previous,seed,refresh=false) {
    if (!seed.desktop || (!refresh && d.legs===previous?.legs && d.modes===previous?.modes)) return d;
    const rows=route(d);
    // Until a re-opened route is resolved, retain the prior defaults for this exact pair.
    const paths=rows.map(l=>JSON.stringify([l.from,l.to]));
    const detected=rows.map((l,i)=>seed.edgeModes?.(l.from,l.to) ??
        (l.edgePath===paths[i] ? l.edgeDefaults : []));
    const automatic=d.autoModes || [];
    const manual=d.modes.filter(m=>!automatic.includes(m));
    const chosen=d.modes.filter(m=>manual.includes(m)||detected.some(list=>list.includes(m)));
    const legs=d.legs.map((l,i)=>{
        const edges=detected[i];
        let picks=selectedModes(l);
        if (l.edgePath!==paths[i] || String(l.edgeDefaults)!==String(edges)) {
            picks=picks.filter(m=>!automatic.includes(m) || edges.includes(m));
            for(const m of edges) {
                if (!chosen.includes(m)) chosen.push(m);
                if (!picks.includes(m)) picks=[...picks,m];
            }
        }
        return withPicks({...l,edgePath:paths[i],edgeDefaults:edges},picks);
    });
    if (chosen.length===1) {
        for (let i=0;i<legs.length;i++) if(!legs[i].picks.length)
            legs[i]=withPicks(legs[i],chosen);
    }
    const autoModes=chosen.filter(m=>!manual.includes(m));
    const allowed=new Set(chosen.flatMap(m=>proofOptions[m]));
    const proofs=d.proofs.filter(p=>allowed.has(p));
    for(const mode of chosen) {
        const proof=proofOptions[mode][0];
        if (proof && !previous?.modes.includes(mode) && !proofs.includes(proof)) proofs.push(proof);
    }
    return {...d,legs,modes:chosen,autoModes,proofs};
}
export function majority(history) {
    const places = (Array.isArray(history) ? history : []).map(h => h?.from?.trim()).filter(Boolean);
    if (places.length < 2) return "";
    const counts = new Map();
    for (const place of places) {
        const count = (counts.get(place) || 0) + 1;
        if (count > places.length / 2) return place;
        counts.set(place, count);
    }
    return "";
}
function asNumber(text) {
    return /^\d+$/.test(String(text)) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
}
function stayLimit(value, ceiling) {
    return Math.min(ceiling,Math.max(0,Math.trunc(Number(value)||0)));
}
const hasAmount=value=>value!=null && value!=="";
// Commuting days and overnight stays have separate limits. Travel nights sit outside the trip.
export const stayFields={local:"localNights",group:"providedNights",friends:"friends"};
const tripNights=d=>Math.max(0,(Date.parse(d.end)-Date.parse(d.start))/86400000)||0;
const fillOrder=["commute","local","group"];
const debitOrder=[...fillOrder].reverse();
function stayAllocation(d,calendar=tripCalendar(d)) {
    const {dates,nights}=calendar;
    const days=dates.length>1?dates.length:0;
    const full=d.wholeStay;
    const group=stayLimit(full==="group" || d.hotelProvided?nights:d.providedNights,nights);
    const friends=stayLimit(full==="friends"?nights:d.friends,nights-group);
    const available=nights-group-friends;
    const travel=stayLimit(d.travelNights,2);
    // Keep user-entered stays and receipts imported from the calculator.
    const defaultCommute=!d.stayEdited && !d.localNights && !group && !friends && !travel &&
        !hasAmount(d.hotelPaid) && !hasAmount(d.actualPaid);
    const commute=defaultCommute || d.commuteDays==="all"?days:stayLimit(d.commuteDays,days);
    const local=defaultCommute?0:d.localNights==null || full==="local"?available:stayLimit(d.localNights,available);
    const counts={commute,local,group,travel,friends};
    const limits={commute:days,local:nights-friends,group:nights-friends,travel:2,friends:nights-local-group};
    const selected=Object.keys(counts).filter(k=>counts[k]>0);
    return {counts,limits,selected,nights,daily:days>0 && commute===days};
}
function saveStay(d,counts,days,wholeStay=null) {
    return {...d,stayEdited:true,wholeStay,hotelProvided:false,
        commuteDays:days && counts.commute===days?"all":counts.commute,
        localNights:counts.local,providedNights:counts.group,friends:counts.friends,travelNights:counts.travel};
}
function remainingStay(counts,kind,days,nights) {
    if(kind==="commute")return Math.max(0,days-counts.commute);
    if(kind==="travel")return 2-counts.travel;
    return Math.max(0,nights-counts.local-counts.group-counts.friends);
}
// Redistribute only the changed quantity. Never undo the edit or re-enable a zero row.
function rebalance(counts,edited,delta,days,nights) {
    if(!delta || !fillOrder.includes(edited))return;
    let left=Math.abs(delta);
    for(const key of delta<0?fillOrder:debitOrder) {
        if(key===edited || !counts[key])continue;
        const move=Math.min(left,delta<0?remainingStay(counts,key,days,nights):counts[key]);
        counts[key]+=delta<0?move:-move;
        left-=move;
        if(!left)break;
    }
}
export function beginStay(d,kind) {
    const {counts,limits,selected,nights}=stayAllocation(d);
    const days=limits.commute;
    if(!days)return d;
    const removed=counts[kind];
    if(removed) {
        counts[kind]=0;
        selected.splice(selected.indexOf(kind),1);
        if(selected.length>1)rebalance(counts,kind,-removed,days,nights);
    } else if(selected.length>1) {
        // Adding a third option keeps both existing values, even if no nights remain.
        counts[kind]=remainingStay(counts,kind,days,nights);
        return saveStay(d,counts,days);
    } else {
        if(selected.length)counts[selected.pop()]=0;
        selected.push(kind);
    }
    // A single surviving or newly chosen option takes the full period.
    if(selected.length===1) {
        const only=selected[0];
        counts[only]+=remainingStay(counts,only,days,nights);
        return saveStay(d,counts,days,stayFields[only]?only:null);
    }
    return saveStay(d,counts,days);
}
export function setStayNights(d,kind,value,initialCounts) {
    const {counts,limits,nights}=stayAllocation(d);
    // Treat several digits typed in one field as a single adjustment.
    if(initialCounts)Object.assign(counts,initialCounts);
    const previous=counts[kind];
    counts[kind]=stayLimit(value,limits[kind]);
    rebalance(counts,kind,counts[kind]-previous,limits.commute,nights);
    return saveStay(d,counts,limits.commute);
}
export function setStayReceipt(d,key,value) {
    return {...d,[key]:value,actualPaid:null};
}
export function setActualPaid(d,stay,value) {
    if(stay.paidNights>0 && !stay.travelNights && (stay.commuteDays || d.stayEdited || !hasAmount(d.travelPaid)))return setStayReceipt(d,"hotelPaid",value);
    if(stay.travelNights>0 && !stay.paidNights && (stay.commuteDays || d.stayEdited || !hasAmount(d.hotelPaid)))return setStayReceipt(d,"travelPaid",value);
    return {...d,actualPaid:value};
}
export function restoreTripDays(d,days) {
    return d.start?{...d,tripDays:days,end:endAfterDays(d.start,days),dateTouched:days>1}:d;
}
function desktopLodging(d,seed,info,allocation) {
    const {counts:{commute:commuteDays,local:paidNights,travel:travelNights,friends},limits}=allocation;
    // Inactive receipt amounts remain in the draft, not in the current claim.
    if((commuteDays || d.stayEdited) && (!paidNights || !travelNights)) {
        d={...d,hotelPaid:paidNights?d.hotelPaid:"",travelPaid:travelNights?d.travelPaid:"",actualPaid:null};
    }
    const hasHotel=paidNights+travelNights>0;
    const cap=d.claimClass===2 && info && hasHotel ? info.perNight*(paidNights+travelNights) : null;
    const entered=[d.hotelPaid,d.travelPaid].filter(hasAmount).map(asNumber);
    const subtotal=entered.length && !entered.includes(null)?entered.reduce((a,b)=>a+b,0):"";
    const actualPaid=d.actualPaid??subtotal;
    // One receipt category can use the amount entered on the form directly.
    // For a mixed stay, keep the independently entered receipts and their separate caps.
    const localOnly=paidNights>0 && !travelNights && !hasAmount(d.travelPaid);
    const travelOnly=travelNights>0 && !paidNights && !hasAmount(d.hotelPaid);
    const localReceipt=(localOnly?d.actualPaid:null)??d.hotelPaid??"";
    const travelReceipt=(travelOnly?d.actualPaid:null)??d.travelPaid??"";
    const matches=d.actualPaid==null || !hasAmount(d.actualPaid) || localOnly || travelOnly || asNumber(d.actualPaid)===subtotal;
    const amounts=[[paidNights,asNumber(localReceipt)],[travelNights,asNumber(travelReceipt)]]
        .filter(([count,amount])=>count>0 && amount!=null);
    const friendAmount=friends*(seed.lodging?.friendRate || 0);
    let roomRecognized=null;
    if(matches && amounts.length && (d.claimClass===1 || info)){
        roomRecognized=amounts.reduce((sum,[count,amount])=>sum+(d.claimClass===1?amount:Math.min(amount,count*info.perNight)),0);
    }
    const recognized=roomRecognized==null ? friendAmount || null : roomRecognized+friendAmount;
    return {paidNights,travelNights,hasHotel,cap,paid:asNumber(actualPaid),actualPaid,recognized,roomRecognized,
        localReceipt,travelReceipt,limits,selectedStays:allocation.selected};
}
export function details(d, seed) {
    const calendar=seed.desktop?tripCalendar(d):null;
    const tripDates=calendar?.dates;
    const legs = route(d);
    if(tripDates && d.start && d.end && d.start<=d.end && !d.includeWeekends) {
        // Keep manual amounts attached to their actual date if an endpoint is excluded.
        for(const leg of legs) {
            if(leg.date<d.start || leg.date>d.end || tripDates.includes(leg.date))continue;
            leg.date=(leg.part==="back"?tripDates.at(-1):tripDates[0]) || "";
            leg.shiftedFareDate=leg.date;
            leg.fare=leg.dailyFares?.[leg.date] ?? null;
        }
    }
    const destination = legs.filter(l => l.part === "out").at(-1)?.to || "";
    const nights=calendar?.nights ?? tripNights(d);
    const allocation=calendar?stayAllocation(d,calendar):null;
    const commuteDays=allocation?.counts.commute ?? 0;
    const dailyCommute=allocation?.daily ?? false;
    const provided=allocation?.counts.group ?? (d.hotelProvided?nights:Math.min(nights,Math.max(0,Number(d.providedNights)||0)));
    const friends=allocation?.counts.friends ?? Math.min(nights-provided,Math.max(0,Number(d.friends)||0));
    const paidNights=allocation?.counts.local ?? (nights-provided-friends);
    const hasHotel = paidNights > 0;
    const info = destination && seed.cityList.includes(destination) ? seed.lodgingCap(destination) : null;
    const cap = d.claimClass === 2 && info && hasHotel ? info.perNight * paidNights : null;
    const paid = hasHotel ? asNumber(d.hotelPaid) : null;
    const recognized = paid == null ? null : d.claimClass === 1 ? paid : cap == null ? null : Math.min(cap,paid);
    const selectedProofs=seed.desktop || legs.some(l=>l.mode==="동승")
        ? d.proofs.filter(p=>legs.some(l=>selectedModes(l).some(m=>proofOptions[m].includes(p))))
        : d.proofs;
    const lodging=seed.desktop ? desktopLodging(d,seed,info,allocation) : {paidNights,hasHotel,cap,paid,recognized,roomRecognized:recognized};
    const receipts = [...selectedProofs, ...(lodging.hasHotel && d.hotelProof ? [hotelSlip] : []),
        ...d.extras.split(/\n/).map(s => s.trim()).filter(Boolean)];
    const fares = legs.map(l => {
        let amount = "";
        const tier = d.claimClass === 1 ? "1호" : "2호";
        if (l.mode === "관용차" || l.mode === "동승") amount = money(0);
        else if (["철도","선박","항공","공동임차"].includes(l.mode)) {
            amount = l.fare != null && asNumber(l.fare) !== null ? money(l.fare) : seed.desktop ? "" : "실비정산";
        } else if (l.mode === "자가용" && l.from && l.to && l.from !== l.to) {
            const selected = seed.fareFor(l.from,l.to);
            const v = l.fare === null ? selected?.amount : asNumber(l.fare);
            if (v != null && Number.isFinite(v)) amount = money(v);
        }
        const references=needsRoadFare(l) ? seed.fareReferences?.(l.from,l.to) : undefined;
        return {...l,tier,amount,references};
    });
    const visits=legs.at(-1)?.part==="back" ? legs.slice(0,-1) : legs;
    const visitCities=[...new Set(visits.map(leg=>leg.to.trim()).filter(Boolean))].join(", ");
    return {legs:fares,destination,visitCities,nights,tripDates,commuteDays,dailyCommute,friends,provided,info,...lodging,receipts:[...new Set(receipts)]};
}
// Project only for the document. The route editor, reference fares and proofs keep one itinerary.
export function documentLegs(d,v) {
    if(v.tripDates?.length===0)return [];
    if(!v.dailyCommute)return v.legs;
    const rows=[];
    for(const date of v.tripDates){
        for(const leg of v.legs){
            // Never duplicate a manually entered expense onto another day.
            const fare=date===leg.date ? leg.fare : leg.dailyFares?.[date];
            rows.push({...leg,sourceId:leg.id,id:leg.id+"@"+date,date,fare,
                amount:fare!=null && asNumber(fare)!=null ? money(fare) : ""});
        }
    }
    return rows;
}
export function validation(d, v) {
    if (!d.start || !d.end || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.endTime))
        return "출장 시작일·종료일과 시각을 입력해 주세요.";
    if (d.start + d.startTime > d.end + d.endTime) return "종료 일시를 시작 일시 이후로 입력해 주세요.";
    if (v.tripDates?.length===0) return "출장일이 주말뿐이면 ‘주말 포함’을 선택해 주세요.";
    for (const [i,l] of v.legs.entries()) {
        if (!l.from.trim() || !l.to.trim()) return (i+1)+"번째 구간의 출발지와 도착지를 입력해 주세요.";
        if (l.from.trim() === l.to.trim()) return (i+1)+"번째 구간의 출발지와 도착지가 같습니다.";
        if (!l.mode) return (i+1)+"번째 구간의 실제 교통수단을 선택해 주세요.";
        if (!v.dailyCommute && (l.date < d.start || l.date > d.end || (i && l.date < v.legs[i-1].date))) return (i+1)+"번째 구간의 이동일을 출장 일정에 맞춰 주세요.";
        if ((hasAmount(l.fare) && asNumber(l.fare)==null) || (v.dailyCommute && Object.entries(l.dailyFares || {})
            .some(([date,value])=>v.tripDates.includes(date) && hasAmount(value) && asNumber(value)==null))) return "운임을 원 단위 숫자로 입력해 주세요.";
    }
    if (d.sameDay && d.intraDate && (d.intraDate < d.start || d.intraDate > d.end)) return "관내출장 날짜를 출장 기간 안에서 선택해 주세요.";
    const amounts=v.commuteDays || d.stayEdited ? [v.localReceipt,v.travelReceipt,v.actualPaid] :
        v.limits?[d.hotelPaid,d.travelPaid,d.actualPaid]:v.hasHotel?[d.hotelPaid]:[];
    if (amounts.some(n=>hasAmount(n) && asNumber(n)==null)) return "숙박비 실제 결제액을 원 단위 숫자로 입력해 주세요.";
    if (!v.limits && v.hasHotel && d.extraClaim && (asNumber(d.extraClaim) == null || (v.cap != null && Number(d.extraClaim) > Math.min(Math.max(0,v.paid-v.cap),Math.floor(v.cap*0.3))))) return "추가 신청액은 실제 초과액과 숙박비 상한의 30% 중 작은 금액 이내로 입력해 주세요.";
    if (d.mealProvided && (!Number.isInteger(Number(d.meals)) || Number(d.meals) < 1)) return "제공받은 식사 횟수를 입력해 주세요.";
    if (overtimeMealEligible(d) && d.overtimeProvided && d.start!==d.end &&
        (!Number.isSafeInteger(Number(d.overtimeMeals)) || Number(d.overtimeMeals)<1)) return "특근매식비 제공 식수를 입력해 주세요.";
    return "";
}
function carEvidenceLegs(name,d,v) {
    const selected=d.proofLegs[name];
    return v.legs.filter(l=>hasMode(l,"자가용") && (!selected?.length || selected.includes(l.id)));
}
function routeLabel(legs) {
    const points=[];
    for (const leg of legs) {
        if (!leg.from || !leg.to) return "";
        if (points.at(-1)!==leg.from) points.push(leg.from);
        points.push(leg.to);
    }
    return points.join("→");
}
function completeReturn(out, back) {
    return out.length>0 && back.length>0 && out[0].from===back.at(-1).to && out.at(-1).to===back[0].from;
}
export function fuelExclusion(v) {
    return "출발지인 "+(v.legs[0]?.from || "출발지")+"에서 주유한 영수증은 제외";
}
function carProofHint(name,d,v) {
    const legs=carEvidenceLegs(name,d,v);
    const out=legs.filter(l=>l.part==="out"), back=legs.filter(l=>l.part==="back");
    const destination=v.destination || "출장지";
    const dates=name==="주차영수증" || legs.length===v.legs.length
        ? datePeriod(d.start,d.end) : selectedDates(legs.map(l=>l.date));
    const when=v.dailyCommute ? "출장일별" : (dates || "출장일")+(v.travelNights>0?"(전·후 이동일 포함)":"");
    const path=completeReturn(out,back) && out.length===1 && back.length===1
        ? out[0].from+"↔"+out[0].to : [routeLabel(out),routeLabel(back)].filter(Boolean).join(" · ");
    if (name==="주유영수증") {
        return when+" "+destination+" 또는 "+(path || "출장")+" 이동 경로에서 주유한 영수증 확인";
    }
    if (name==="하이패스 이용내역") {
        return when+" 통행 내역의 이용 시각과 진입·진출 나들목을 "+(path || "출장")+" 이동 경로와 대조";
    }
    const city=v.visitCities || destination;
    const institution=(d.tripPlace || "").trim();
    const place=institution ? institution+(institution.endsWith("("+city+")")?"":"("+city+")") : city+"의 출장 장소";
    return when+" "+place+" 건물 또는 인근 주차장에서 발행한 영수증인지 이용일·소재지 확인";
}
export function receiptHint(name,d,v) {
    if (proofOptions["자가용"].includes(name)) return carProofHint(name,d,v);
    if (name===hotelSlip) return "숙박일·박수·실제 결제액이 보이는 전표";
    return "이용일·구간과 실제 결제액을 확인할 수 있는 자료";
}
function airGrade(d) {
    if (d.claimClass!==1) return "일반석 기준 실비 정산";
    const rank=d.rank.trim();
    if (rank.endsWith("교육감") && !rank.endsWith("부교육감")) return "1등석(퍼스트클래스)까지 실비 정산";
    if (/교장$|교육장$/.test(rank)) return "중간석(비즈니스석)까지 실비 정산";
    if (rank.includes("장학관")) return "국장급 직위 해당 여부 확인 후 좌석등급 적용";
    return "직위에 따른 좌석등급 확인 후 실비 정산";
}
// The fare field is the traveler's claim. The road fare used for comparison comes from the calculator.
function roadReferenceLeg(leg,seed) {
    if (!needsRoadReference(leg.mode) || !leg.from || !leg.to || leg.from===leg.to) return leg;
    if (leg.references?.length) return {...leg,fare:null};
    const fare=seed.fareFor(leg.from,leg.to);
    if (fare && Number.isSafeInteger(fare.amount)) {
        return {...leg,fare:null,references:[[{label:fare.grade || "교통비",amount:fare.amount}]]};
    }
    return seed.desktop || leg.mode==="공동임차" ? {...leg,fare:null} : leg;
}
function referenceNote(legs,seed) {
    if (!legs.some(l=>l.mode && l.mode!=="동승" && l.mode!=="관용차")) return null;
    const allowed=l=>seed.eligibleForReference?.(l.from,l.to)!==false;
    if (!legs.every(allowed)) {
        // Do not label a partial sum as a complete return trip. Manual claims remain on the form.
        const lines=legs.filter(l=>allowed(l) && needsRoadReference(l.mode)).flatMap(l=>{
            const ref=roadReferenceLeg({...l,fare:null},seed);
            const prices=tripFareLines([ref],true);
            return prices.length ? [routeLabel([l])+" 〈편도〉 "+prices.join(" · ")] : [];
        });
        return lines.length ? {title:"참고 교통비",text:lines.join("\n"),fareReference:true} : null;
    }
    const road=legs.map(l=>roadReferenceLeg(l,seed));
    const out=road.filter(l=>l.part==="out"), back=road.filter(l=>l.part==="back");
    const lines=[];
    const outward=tripFareLines(out,true), round=completeReturn(out,back);
    if (outward.length) lines.push("〈편도〉 "+outward.join(" · "));
    const total=round && tripFareLines(road,true);
    if (total?.length) lines.push("〈왕복〉 "+total.join(" · "));
    else {
        const inward=tripFareLines(back,true);
        if (inward.length) lines.push(routeLabel(back)+" 〈편도〉 "+inward.join(" · "));
    }
    if (!lines.length) return null;
    return {title:"참고 교통비"+(outward.length?"　"+routeLabel(out):""),text:lines.join("\n"),fareReference:true};
}
// Join only consecutive shared-rental legs. Separate bookings in other parts of the trip have separate limits.
function rentalNotes(legs,seed) {
    const groups=[];
    let previous;
    for (const leg of legs) {
        if (leg.mode==="공동임차" && leg.from && leg.to) {
            if (previous?.mode==="공동임차" && previous.to===leg.from && previous.part===leg.part) groups.at(-1).push(leg);
            else groups.push([leg]);
        }
        previous=leg.from && leg.to ? leg : null;
    }
    function comparison(group) {
        if (group.some(l=>seed.eligibleForReference?.(l.from,l.to)===false)) return "";
        const estimates=group.map(l=>{
            const fare=seed.fareFor(l.from,l.to);
            const options=tripFareOptions([roadReferenceLeg(l,seed)]);
            if (fare && (l.from===seed.from && l.to===seed.to && !seed.via && seed.selectedFare!=null ||
                    !options.length || options.some(o=>o.amount===fare.amount))) return fare.amount;
            const grade=fare?.grade || seed.selectedGrade;
            const matching=grade ? options.filter(o=>o.label.includes(grade)) : [];
            const prices=[...new Set((matching.length?matching:options).map(o=>o.amount))];
            return prices.length===1 ? prices[0] : null;
        });
        if (estimates.every(n=>n!=null)) return money(estimates.reduce((a,b)=>a+b,0));
        return tripFareLines(group.map(l=>roadReferenceLeg(l,seed)),true).join(" · ");
    }
    function paymentText(oneWay,returnTrip) {
        const limits=[];
        if (oneWay) limits.push("편도는 "+oneWay+"까지");
        if (returnTrip) limits.push("왕복은 "+returnTrip+"까지");
        return "이용료 영수증을 확인하고 각자 낸 만큼 지급. "+
            (limits.length ? limits.join(", ")+"." : "산출 교통비가 없어 해당 구간 요금 확인 필요");
    }
    if (!groups.length) {
        const road=legs.map(l=>({...l,mode:"공동임차",fare:null}));
        const out=road.filter(l=>l.part==="out"),back=road.filter(l=>l.part==="back");
        const first=out.length ? out : back;
        const oneWay=first.length && first.every(l=>l.from && l.to) ? comparison(first) : "";
        const full=road.every(l=>l.from && l.to) && completeReturn(out,back);
        return [{title:"공동임차",text:paymentText(oneWay,full ? comparison(road) : "")}];
    }
    const round=groups.length===2 && groups[0][0].part==="out" && groups[1][0].part==="back" && completeReturn(...groups);
    if (round) {
        const out=groups[0];
        return [{title:"공동임차 · "+out[0].from+"↔"+out.at(-1).to+" 왕복",
            text:paymentText(comparison(out),comparison(groups.flat()))}];
    }
    return groups.map(group=>({title:"공동임차 · "+routeLabel(group)+" 편도",
        text:paymentText(comparison(group),"")}));
}
export function officeNotes(d,v,seed) {
    const notes=[];
    const add=(title,text,boldText)=>notes.push({title,text,boldText});
    const byMode=mode=>v.legs.filter(l=>hasMode(l,mode));
    const segments=legs=>{
        const paths=legs.filter(l=>l.from && l.to).map(l=>[!v.dailyCommute && l.date && shortDate(l.date),l.from+"→"+l.to].filter(Boolean).join(" ")).join(" · ");
        return v.dailyCommute && paths ? "출장일별 "+paths : paths;
    };
    const agency=segments(byMode("관용차"));
    add("일비 감액 확인",agency ? agency+" 관용차 이용, 해당일 일비 1/2 감액 여부 확인"
        : "관용차·기관 임차버스·통학차량의 실제 이용일 확인");
    const period=datePeriod(d.start,d.end);
    const meals=d.mealProvided && Number(d.meals)>0;
    const number=d.reference.trim();
    const doc=number ? "출장 공문 "+(/^「.*」$/.test(number)?number:"「"+number+"」") : "출장 공문";
    const mealLines=[doc+"에서 식사 제공 여부 확인, 품의·원인행위 내용과 목록에서 ‘교직원 식비’, ‘협의회비’ 등 조회"];
    if (overtimeMealEligible(d) && d.overtimeProvided) {
        const count=d.start===d.end?1:Number(d.overtimeMeals);
        if (Number.isSafeInteger(count) && count>0)
            mealLines.push(period+" 특근매식비 "+count+"식 — 출장 식비와 같은 끼니의 중복 지급 여부 확인");
    }
    if (d.sameDay) {
        const dates=selectedDates(overlapDates(d));
        if (dates) mealLines.push(dates+" 관내·관외출장 — 두 출장의 시작·종료 시각과 제공 식수를 대조해 식비 감액 여부 확인");
    }
    if (d.sponsor && d.support.includes("식비"))
        mealLines.push("주최기관 지급명세에서 식비 지급액 확인, 같은 식사의 중복 차감 여부 확인");
    add("식비 감액 확인"+(meals?" · "+d.meals+"식 제공":""),mealLines.join("\n"));

    const roadRows=v.legs.map(l=>hasMode(l,"공동임차") ? {...l,mode:"공동임차"} :
        hasMode(l,"자가용") ? {...l,mode:"자가용"} : l);
    const reference=referenceNote(roadRows,seed);
    if (reference) notes.push(reference);
    if (byMode("공동임차").length || (!seed.desktop && d.modes.includes("공동임차")))
        notes.push(...rentalNotes(roadRows,seed));
    for (const name of d.proofs.filter(s=>proofOptions["자가용"].includes(s))) {
        if (carEvidenceLegs(name,d,v).length)
            add(name,carProofHint(name,d,v), name==="주유영수증"?fuelExclusion(v):undefined);
    }
    const firstClass=d.claimClass===1;
    for (const mode of ["철도","선박","항공"]) {
        const legs=byMode(mode);
        if (!legs.length) continue;
        const grade=mode==="철도" ? (firstClass?"특실까지":"일반실 기준")+" 실비 정산" :
            mode==="선박" ? (firstClass?"1등급까지":"2등급 기준")+" 실비 정산" : airGrade(d);
        const ticket=mode==="철도"?"승차권":mode==="선박"?"승선권":"탑승권";
        add(mode+"운임 · 제"+d.claimClass+"호",[segments(legs),grade,
            ticket+"의 이용일·구간·등급과 영수증의 실제 결제액을 신청 내용과 대조",
            mode==="항공"?"공적 항공마일리지 우선 사용 가능 여부 확인. 별지 제5호 「국내·외 항공운임 지급 신청서」 확인":""].filter(Boolean).join("\n"));
    }
    if (v.hasHotel) {
        const nights=v.paidNights+(v.travelNights || 0);
        const place=(v.destination || "숙박지")+" "+nights+"야";
        const limit=v.cap!=null ? "숙박비 한도 "+money(v.cap) : firstClass ? "실비 정산" : "숙박지의 상한 확인";
        const lines=[place+" · "+limit];
        if (v.roomRecognized!=null && (v.roomRecognized!==v.cap || v.paid!==v.cap))
            lines.push("입력한 숙박비 인정금액 "+money(v.roomRecognized));
        add("숙박비",lines.join("\n"));
    }
    if (v.travelNights) add("이동일 숙박 · "+v.travelNights+"야","업무 시작·종료 시각과 교통편을 대조해 이동일 숙박 필요성 확인");
    if (v.provided) add("숙소 제공 · "+v.provided+"야","입교·행사 안내에서 무료 제공일과 본인 부담액 확인");
    if (v.friends) {
        add("친지숙박 · "+v.friends+"야","1야당 20,000원. 본인·배우자 집 등 자가 숙박일과 숙박비를 정액여비로 이미 지급받은 날은 제외");
        add("체류 사실 확인","참석확인증·왕복 승차권 등으로 출장 이행과 현지 체류 여부 확인. 자료가 부족한 날짜는 친지의 숙박 사실 확인 등으로 소명");
    }
    const otherSupport=d.support.filter(s=>s!=="식비");
    if (d.sponsor && (!d.support.length || otherSupport.length))
        add(["주최기관 여비 지급",...otherSupport].join(" · "),"주최기관 공문·지급명세에서 지급액을 확인하고 소속기관 신청액과 대조");
    if (/외부\s*강의|시험\s*감독|논문\s*심사/.test(d.purpose))
        add("수당 내 여비 확인","요청기관 지급명세에서 강의료·감독수당·심사비에 교통비나 식비가 포함됐는지 확인");
    if (seed.frequent && v.legs[0]?.from && v.legs[0].from!==seed.frequent)
        add("출발지 확인","이번 출발지 "+v.legs[0].from+". 거주지에서 직접 출발했다면 실제 출발지의 증빙을 확인하고 근무지 출발 운임과 비교");
    // Compare calendar dates independently of the browser time zone.
    const finish=new Date(d.end+"T00:00:00Z");
    const elapsed=(Date.parse(d.signed+"T00:00:00Z")-finish.getTime())/86400000;
    const showDeadline=!seed.desktop || elapsed>(finish.getUTCDay()===5?3:1);
    if (showDeadline && d.end && (v.hasHotel || v.legs.some(l=>["철도","선박","항공","공동임차"].some(m=>hasMode(l,m)))))
        notes.push({title:"정산기한",text:"종료 다음 날부터 2주일 이내 신청",
            citation:"「공무원 여비 규정」 제8조의2(여비의 결제와 정산 등)"});
    if (d.driverChecked===true) add("운전원 출장","출장명령에서 차량 운행 업무인지, 교육·회의 등 별도 용무인지 확인");
    if (d.memo.trim()) add("출장자 전달사항",d.memo.trim());
    return notes;
}
export function chosenFareLookup(seed, stored) {
    const from=seed.from, to=seed.to;
    const current = seed.selectedFare != null && !seed.via && from && to ? {amount:seed.selectedFare,grade:seed.selectedGrade} : null;
    return (a,b,tier) => {
        if(seed.eligibleForReference?.(a,b)===false) return null;
        const requested = tier ?? seed.selectedGrade;
        const applies = current && (tier == null || tier === current.grade);
        if(applies && a === from && b === to) return current;
        const own = stored(a,b,requested);
        if(own) return own;
        if(applies && a === to && b === from) return current;
        return stored(b,a,requested);
    };
}
