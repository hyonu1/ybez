export {busReferenceFares} from "./reference.js";
import {tripFareLines} from "./reference.js";
export const modes = ["관용차", "자가용", "동승", "철도", "선박", "항공"];
export const proofOptions = {
    "관용차": [],
    "동승": [],
    "자가용": ["주유영수증", "하이패스 이용내역", "주차영수증"],
    "철도": ["철도 승차권", "철도 승차확인증", "철도 결제영수증"],
    "선박": ["선박 승선권", "선박 결제영수증"],
    "항공": ["항공 탑승권", "항공 결제영수증"]
};
export const hotelSlip = "숙박비 매출전표";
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
        mealProvided: (seed.meals || 0) > 0, hotelProvided: stay?false:!!seed.hotelProvided,
        providedNights: seed.hotelProvided && !stay ? 0 : Math.max(0,Number(seed.groupNights)||0),
        hotelPaid: stay ? String(stay.localPaid || "") : seed.hotelPaid ? String(seed.hotelPaid) : "", hotelProof: !!seed.hotelPaid,
        ...(seed.desktop && {firstStartDate:start,tripDays:days,intraDates:[],localNights:(!stay || automaticLocal)?null:stay.localNights,
            travelNights:stay?.travelNights || 0,travelPaid:String(stay?.travelPaid || ""),actualPaid:null}),
        friends: seed.friends || 0, advance: "", overReason: "", extraClaim: "",
        mealAdvance: "", mealSpent: "", mealReason: "",
        sponsor: !!seed.sponsor, support: seed.sponsor ? ["교통비"] : [], memo: ""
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
export function overlapDates(d) {
    if(!d.sameDay || !d.start || !d.end || d.start>d.end) return [];
    if(d.start===d.end) return [d.start];
    return (d.intraDates ?? (d.intraDate?[d.intraDate]:[])).filter(day=>day>=d.start && day<=d.end).sort();
}
export function finishPlace(d, id, field) {
    if (!d.firstEntry) return d;
    const owner = id + "." + field;
    const pair = Object.keys(d.firstEntry).find(k => d.firstEntry[k] === owner);
    if (!pair) return d;
    const row = d.legs.find(l => l.id === id);
    return {...d, firstEntry:{...d.firstEntry,[pair]: row?.[field] ? null : ""}};
}
export function updateLeg(d, id, field, value) {
    const old = d.legs.find(l => l.id === id);
    if (!old) return d;
    const next = d.legs.map(l => l.id === id ? {...l, [field]: value} : l);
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
            mode: d.modes.length === 1 ? d.modes[0] : (d.modes.includes(leg.mode) ? leg.mode : "")});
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
    return {...d, proofs, proofLegs, legs: legs.map(l => changed.has(l.id) ? {...l, fare:null} : l)};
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
    const onward = {...newLeg(leg.part, null, leg.to), mode, date:leg.date};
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
export function changeModes(d, mode, selectFallback=false) {
    const chosen = d.modes.includes(mode) ? d.modes.filter(k => k !== mode) : [...d.modes,mode];
    const allowed = new Set(chosen.flatMap(k => proofOptions[k]));
    const previous = new Map(route(d).map(l => [l.id,l.mode]));
    const fallback = selectFallback || chosen.length === 1 ? preferredMode(chosen) : "";
    const legs = d.legs.map(l => {
        const prior = previous.get(l.id);
        const mode = chosen.includes(prior) ? prior : fallback;
        return mode === prior ? {...l,mode} : {...l,mode,fare:null};
    });
    return {...d,modes:chosen,legs,proofs:d.proofs.filter(p=>allowed.has(p)),
        proofLegs:Object.fromEntries(Object.entries(d.proofLegs).filter(([p])=>allowed.has(p)))};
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
export function setStayNights(d,kind,value,max) {
    const count=stayLimit(value,max);
    if(kind==="group")return {...d,hotelProvided:false,providedNights:count};
    return {...d,[{local:"localNights",travel:"travelNights",friends:"friends"}[kind]]:count};
}
export function setStayReceipt(d,key,value) {
    const next={...d,[key]:value,actualPaid:null};
    const present=hasAmount(next.hotelPaid)||hasAmount(next.travelPaid);
    const wasPresent=hasAmount(d.hotelPaid)||hasAmount(d.travelPaid)||hasAmount(d.actualPaid);
    return {...next,hotelProof:present && (!wasPresent || d.hotelProof)};
}
export function setActualPaid(d,stay,value) {
    if(stay.paidNights>0 && !stay.travelNights && !hasAmount(d.travelPaid))return setStayReceipt(d,"hotelPaid",value);
    if(stay.travelNights>0 && !stay.paidNights && !hasAmount(d.hotelPaid))return setStayReceipt(d,"travelPaid",value);
    return {...d,actualPaid:value,hotelProof:hasAmount(value) && (!hasAmount(stay.actualPaid) || d.hotelProof)};
}
export function restoreTripDays(d,days) {
    return d.start?{...d,tripDays:days,end:endAfterDays(d.start,days),dateTouched:days>1}:d;
}
function desktopLodging(d,seed,info,nights,provided,friends) {
    const available=nights-provided-friends;
    const paidNights=d.localNights==null ? available : stayLimit(d.localNights,available);
    const travelNights=stayLimit(d.travelNights,2);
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
    let recognized=friendAmount || null;
    if(matches && amounts.length && (d.claimClass===1 || info)){
        recognized=amounts.reduce((sum,[count,amount])=>sum+(d.claimClass===1?amount:Math.min(amount,count*info.perNight)),friendAmount);
    }
    const reservedLocal=d.localNights==null?0:paidNights;
    return {paidNights,travelNights,hasHotel,cap,paid:asNumber(actualPaid),actualPaid,recognized,
        localReceipt,travelReceipt,limits:{local:available,group:nights-friends-reservedLocal,
            friends:nights-provided-reservedLocal,travel:2}};
}
export function details(d, seed) {
    const legs = route(d);
    const destination = legs.filter(l => l.part === "out").at(-1)?.to || "";
    const nights = Math.max(0, (Date.parse(d.end) - Date.parse(d.start)) / 86400000) || 0;
    const provided = d.hotelProvided ? nights : Math.min(nights,Math.max(0, Number(d.providedNights)||0));
    const friends = Math.min(nights-provided, Math.max(0, Number(d.friends)||0));
    const paidNights = nights - provided - friends;
    const hasHotel = paidNights > 0;
    const info = destination && seed.cityList.includes(destination) ? seed.lodgingCap(destination) : null;
    const cap = d.claimClass === 2 && info && hasHotel ? info.perNight * paidNights : null;
    const paid = hasHotel ? asNumber(d.hotelPaid) : null;
    const recognized = paid == null ? null : d.claimClass === 1 ? paid : cap == null ? null : Math.min(cap,paid);
    const selectedProofs=legs.some(l=>l.mode==="동승")
        ? d.proofs.filter(proof=>legs.some(l=>proofOptions[l.mode]?.includes(proof)))
        : d.proofs;
    const lodging=seed.desktop ? desktopLodging(d,seed,info,nights,provided,friends) : {paidNights,hasHotel,cap,paid,recognized};
    const receipts = [...selectedProofs, ...(lodging.hasHotel && d.hotelProof ? [hotelSlip] : []),
        ...d.extras.split(/\n/).map(s => s.trim()).filter(Boolean)];
    const fares = legs.map(l => {
        let amount = "";
        const tier = d.claimClass === 1 ? "1호" : "2호";
        if (l.mode === "관용차" || l.mode === "동승") amount = money(0);
        else if (["철도","선박","항공"].includes(l.mode)) {
            amount = l.fare != null && asNumber(l.fare) !== null ? money(l.fare) : seed.desktop ? "" : "실비정산";
        } else if (l.mode === "자가용" && l.from && l.to && l.from !== l.to) {
            const selected = seed.fareFor(l.from,l.to);
            const v = l.fare === null ? selected?.amount : asNumber(l.fare);
            if (v != null && Number.isFinite(v)) amount = money(v);
        }
        const references=l.mode==="자가용" ? seed.fareReferences?.(l.from,l.to) : undefined;
        return {...l,tier,amount,references};
    });
    const visits=legs.at(-1)?.part==="back" ? legs.slice(0,-1) : legs;
    const visitCities=[...new Set(visits.map(leg=>leg.to.trim()).filter(Boolean))].join(", ");
    return {legs:fares,destination,visitCities,nights,friends,provided,info,...lodging,receipts:[...new Set(receipts)]};
}
export function validation(d, v) {
    if (!d.start || !d.end || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.endTime))
        return "출장 시작일·종료일과 시각을 입력해 주세요.";
    if (d.start + d.startTime > d.end + d.endTime) return "종료 일시를 시작 일시 이후로 입력해 주세요.";
    for (const [i,l] of v.legs.entries()) {
        if (!l.from.trim() || !l.to.trim()) return (i+1)+"번째 구간의 출발지와 도착지를 입력해 주세요.";
        if (l.from.trim() === l.to.trim()) return (i+1)+"번째 구간의 출발지와 도착지가 같습니다.";
        if (!l.mode) return (i+1)+"번째 구간의 실제 교통수단을 선택해 주세요.";
        if (l.date < d.start || l.date > d.end || (i && l.date < v.legs[i-1].date)) return (i+1)+"번째 구간의 이동일을 출장 일정에 맞춰 주세요.";
        if (l.fare != null && l.fare !== "" && asNumber(l.fare) == null) return "운임을 원 단위 숫자로 입력해 주세요.";
    }
    if (d.sameDay && d.intraDate && (d.intraDate < d.start || d.intraDate > d.end)) return "관내출장 날짜를 출장 기간 안에서 선택해 주세요.";
    const amounts=v.limits?[d.hotelPaid,d.travelPaid,d.actualPaid]:v.hasHotel?[d.hotelPaid]:[];
    if (amounts.some(n=>hasAmount(n) && asNumber(n)==null)) return "숙박비 실제 결제액을 원 단위 숫자로 입력해 주세요.";
    if (!v.limits && v.hasHotel && d.extraClaim && (asNumber(d.extraClaim) == null || (v.cap != null && Number(d.extraClaim) > Math.min(Math.max(0,v.paid-v.cap),Math.floor(v.cap*0.3))))) return "추가 신청액은 실제 초과액과 숙박비 상한의 30% 중 작은 금액 이내로 입력해 주세요.";
    if (d.mealProvided && (!Number.isInteger(Number(d.meals)) || Number(d.meals) < 1)) return "제공받은 식사 횟수를 입력해 주세요.";
    return "";
}
function carEvidenceLegs(name,d,v) {
    const selected=d.proofLegs[name];
    return v.legs.filter(l=>l.mode==="자가용" && (!selected?.length || selected.includes(l.id)));
}
function fuelNote(legs, destination) {
    const dates=selectedDates(legs.map(l=>l.date));
    return (dates || "출장일에")+" "+(destination || "출장지")+"에서 주유했는지 확인.";
}
export function fuelExclusion(v) {
    return "※ "+(v.legs[0]?.from || "출발지")+"에서 주유한 영수증 ×";
}
function airGrade(d) {
    if(d.claimClass!==1) return "일반석";
    if(d.rank.includes("교육감")) return "교육감(제1호 가목) 1등석";
    if(/교육장|교장/.test(d.rank)) return "제1호 라목 중간석";
    if(d.rank.includes("장학관")) return "국장급 3급 상당은 중간석, 그 밖의 직위는 해당 지급구분 확인";
    return "제1호 가목 1등석, 나~라목 중간석(3급 상당은 국장급)";
}
export function receiptHint(name,d,v,desktop=false) {
    if (desktop && proofOptions["자가용"].includes(name)) {
        const legs = carEvidenceLegs(name,d,v);
        const legDates = legs.map(leg => leg.date).filter(Boolean);
        const parking = name==="주차영수증";
        const wholeTrip = parking || !legDates.length || (!d.proofLegs[name]?.length && legs.length === v.legs.length);
        const dates = wholeTrip ? datePeriod(d.start, d.end) : selectedDates(legDates);
        const day = (dates || "출장일")
            +(v.travelNights>0 ? "(전·후 이동일 포함)" : "");
        const place = v.destination || "출장지";
        const via = [...new Set(legs.flatMap(leg => [leg.from,leg.to]))]
            .filter(city => city && city!==v.legs[0]?.from && city!==v.destination);
        const path = via.length ? via.join("·")+" 경유" : "";
        if (name === "주유영수증") {
            return day+"에 "+place+"(또는 "+(via.length ? via.join("·")+" 등 " : "")+"이동 경로 상)\n에서 주유한 영수증";
        }
        if (name === "하이패스 이용내역") {
            return day+" "+place+"까지 도착했음을 소명하는 하이패스 영수증"+(path ? " ("+path+")" : "");
        }
        const institution = (d.tripPlace || "").trim();
        const suffix = v.visitCities ? "("+v.visitCities+")" : "";
        const building = institution
            ? (institution.endsWith(suffix) ? institution : institution+suffix)
            : (v.visitCities ? v.visitCities+"의 출장 장소" : "출장 장소");
        return day+"에 "+building+" 건물 주차장 또는 인근 주차장에서 발행한 영수증";
    }
    if (name === "주유영수증") return fuelNote(carEvidenceLegs(name,d,v),v.destination);
    if (name === "하이패스 이용내역") return "출장일과 통행 구간이 보이는 내역";
    if (name === "주차영수증") return "출장지와 이용일이 보이는 영수증";
    if (name === hotelSlip) return "숙박일·박수·실제 결제액이 보이는 전표";
    return "이용일·구간과 실제 결제액을 확인할 수 있는 자료";
}
export function officeNotes(d,v,seed) {
    const list = [];
    const lines=tripFareLines(v.legs);
    if(lines.length)list.push({title:seed.desktop ? "※ 참고 왕복 교통비" : "총 교통비(참고)",text:lines.join("\n"),fareReference:true});
    const trip=datePeriod(d.start,d.end);
    const period=trip+(!seed.desktop || v.travelNights>0 ? "(전·후 이동일 포함)" : "");
    const purpose = d.purpose.trim(), number = d.reference.trim();
    const documentLabel = (purpose ? purpose+" 관련 공문" : "출장근거 공문") + (number ? "("+number+")" : "");
    if (!seed.desktop && (purpose || number) && !(d.mealProvided && Number(d.meals)>0)) list.push({text:documentLabel});
    const reference = documentLabel;
    const add = (title,text,boldText) => list.push({title,text,boldText});
    function modeDates(mode) {
        if (!seed.desktop) return "";
        const routes=v.legs.filter(l=>l.mode===mode && l.from && l.to)
            .map(l=>(l.date ? shortDate(l.date) : "")+" "+l.from+" → "+l.to);
        return routes.length ? routes.join("\n")+"\n" : "";
    }
    const providedMeals=d.mealProvided && Number(d.meals)>0;
    if (seed.desktop || providedMeals) add(providedMeals?"식사 제공 "+d.meals+"식":"식비 감액 확인","① "+reference+"에서 식사 제공 여부를 확인하세요.\n② 품의접수목록에서 해당 출장의 지출품의를 확인하세요.\n(Tip. 교직원 식비로 품의가 되어있는지 찾으세요.)\n③ "+trip+" 실제 결제된 식대를 확인하세요. (Tip. 주로 협의회비 등 업무추진비로 식사가 제공되는 경우가 많음)");
    if (d.sameDay) {
        const days=seed.desktop?selectedDates(overlapDates(d)):"";
        add("관내·관외출장 중복",(days?days+" ":"")+"일비와 교통비는 지급하고, 식비는 출장시간에 따라 감액하세요. (식비의 절반 이상 감액을 권장합니다.)");
    }
    if (v.legs.some(l=>l.mode==="관용차")) add("관용차 이용",modeDates("관용차")+"기관 임차차량을 포함해 실제 이용일의 일비가 절반으로 감액됐는지 확인하세요.");
    for (const name of d.proofs.filter(s=>proofOptions["자가용"].includes(s))) {
        const legs=carEvidenceLegs(name,d,v);
        if (!legs.length) continue;
        if (seed.desktop) {
            add(name,receiptHint(name,d,v,true),name==="주유영수증" ? fuelExclusion(v) : undefined);
            continue;
        }
        if (name==="주유영수증") add(name,period+"에 도착지 또는 중간 경유지에서 주유한 영수증인지 확인하세요.","※ 출발지에서 주유한 영수증 인정하지 않음.");
        else if(name==="주차영수증") add(name,"주차영수증에서 이용일이 "+period+"에 해당하는지, 주차장 소재지가 도착지인지 확인하세요.");
        else add(name,"출장일 이용 내역에 도착지나 경로상 톨게이트가 나오는지 확인하세요.");
    }
    const tier = d.claimClass === 1;
    for (const m of ["철도","선박","항공"]) if(v.legs.some(l=>l.mode===m)){
        if(seed.desktop){
            const grade=m==="철도"?(tier?"특실":"일반실"):m==="선박"?(tier?"1등급":"2등급"):airGrade(d);
            add(m+" 운임 · 제"+d.claimClass+"호",modeDates(m)+"실비정산 · "+grade+"\n이용 구간과 영수증의 실제 결제액을 확인하세요."+(m==="항공"?" 항공운임 정산 서식은 별지 제5호입니다.":""));
            continue;
        }
        if(m==="철도" && !tier){
            add("철도 운임 · 제2호",seed.desktop
                ? modeDates(m)+"승차권에서 이용일과 해당 구간의 노선을 확인하세요."
                : "승차권에서 이용일이 "+period+"에 해당하는지, 도착지 또는 그곳까지의 노선이 표시되는지 확인하세요.");
            continue;
        }
        const grade = m==="철도"?(tier?"특실":"일반실"):m==="선박"?(tier?"1등급":"2등급"):(tier?"해당 직위의 항공 좌석 기준":"일반석");
        add(m+" 운임 · 제"+d.claimClass+"호",modeDates(m)+"승차·탑승일과 출장 구간을 맞춰 보고, "+grade+" 기준에서 실제 결제액을 확인하세요."+(m==="항공"?" 항공운임 정산 서식은 별지 제5호입니다.":""));
    }
    if (v.provided) add("숙박 제공 "+v.provided+"박",period+" 중 실제 숙박한 날짜와 해당 날짜의 세부 지출내역을 확인하세요.");
    if(v.recognized!=null) add([v.info?.officialName||v.destination,seed.desktop?"숙박비 인정금액":"인정금액",money(v.recognized)].filter(Boolean).join(" "));
    if(!seed.desktop && v.hasHotel && v.cap!=null && v.paid>v.cap && d.extraClaim) add("상한 초과 신청 "+money(d.extraClaim),"출장 종료 다음 날부터 1주일 안에 신청했는지, 부득이한 사유와 매출전표가 있는지 확인하세요. 추가 지급 한도는 숙박비 상한의 30%입니다.");
    if(d.sponsor) add((seed.desktop?"주최기관 여비지급":"주최기관 여비 지원")+(d.support.length?" · "+d.support.join("·"):""),"공문과 지급 내역을 대조해 다른 기관이 부담한 금액을 같은 항목에서 빼세요.");
    const work=seed.frequent;
    if(work && v.legs[0].from && v.legs[0].from!==work){
        const last=work.charCodeAt(work.length-1), finalConsonant=(last-0xac00)%28;
        const particle=last>=0xac00 && last<=0xd7a3 && finalConsonant!==0 && finalConsonant!==8 ? "으로":"로";
        add("출발지 확인",(seed.desktop ? "이번 출발지 "+v.legs[0].from+". " : "")+"근무지는 "+work+particle+" 추정됩니다. 거주지에서 출발했다면 근무지 출발 운임과 거주지 출발 운임을 비교한 뒤 지급하세요.");
    }
    if(d.memo.trim()) add("출장자 전달사항", d.memo.trim());
    return list;
}
export function chosenFareLookup(seed, stored) {
    const from=seed.from, to=seed.to;
    const current = seed.selectedFare != null && !seed.via && from && to ? {amount:seed.selectedFare,grade:seed.selectedGrade} : null;
    return (a,b,tier) => {
        const requested = tier ?? seed.selectedGrade;
        const applies = current && (tier == null || tier === current.grade);
        if(applies && a === from && b === to) return current;
        const own = stored(a,b,requested);
        if(own) return own;
        if(applies && a === to && b === from) return current;
        return stored(b,a,requested);
    };
}
