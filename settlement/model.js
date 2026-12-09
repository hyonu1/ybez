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
export function newLeg(part, from = null, to = null) {
    return {id: crypto.randomUUID?.() || Math.random().toString(36).slice(2), part, from, to,
        date: "", mode: "", fare: null};
}
export function createDraft(seed) {
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const stops = [seed.from, ...(seed.via ? [seed.via] : []), seed.to];
    const legs = stops.slice(1).map((stop, i) => newLeg("out", i === 0 ? seed.from : null, stop));
    legs.push(newLeg("back"));
    return {
        org: "", rank: "", name: "", passengers: [], purpose: "", reference: "",
        start: isoDate(yesterday), end: isoDate(yesterday), startTime: "09:00", endTime: "18:00",
        signed: isoDate(today), claimClass: seed.claimClass, legs,
        modes: [...seed.modes], proofs: [], proofLegs: {}, extras: "",
        sameDay: false, intraDate: "", meals: Math.max(0, seed.meals || 0),
        mealProvided: (seed.meals || 0) > 0, hotelProvided: !!seed.hotelProvided,
        providedNights: seed.hotelProvided ? 0 : Math.max(0,Number(seed.groupNights)||0),
        hotelPaid: seed.hotelPaid ? String(seed.hotelPaid) : "", hotelProof: !!seed.hotelPaid,
        friends: seed.friends || 0, advance: "", overReason: "", extraClaim: "",
        mealAdvance: "", mealSpent: "", mealReason: "",
        sponsor: !!seed.sponsor, support: seed.sponsor ? ["교통비"] : [], memo: ""
    };
}
export function withDate(d, field, value) {
    const next={...d,[field]:value};
    if (!d.dateTouched && value) {
        const other=field==="start"?"end":"start";
        next[other]=value;
        next.dateTouched=true;
    }
    return next;
}
export function updateLeg(d, id, field, value) {
    const old = d.legs.find(l => l.id === id);
    if (!old) return d;
    const next = d.legs.map(l => l.id === id ? {...l, [field]: value} : l);
    // Clear manual amounts only when their referenced segment has really changed.
    const routeChanged = ["from","to","mode"].includes(field) && old[field] !== value;
    if (!routeChanged) return {...d, legs: next};
    return reconcileLegs(d, next);
}
export function route(d) {
    const rows = [];
    for (const leg of d.legs) {
        const first = rows[0];
        rows.push({...leg, from: leg.from ?? rows.at(-1)?.to ?? "", to: leg.to ?? first?.from ?? "",
            date: leg.date || (leg.part === "back" ? d.end : d.start),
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
    legs.splice(index, 1, newLeg(part, previous.from, ""), {...previous, from: null});
    return reconcileLegs(d, legs);
}
export function removeStop(d, id) {
    const index = d.legs.findIndex(l => l.id === id);
    const legs = [...d.legs];
    if (index < 0 || !legs[index + 1] || legs[index].part !== legs[index + 1].part) return d;
    legs[index + 1] = {...legs[index + 1], from:legs[index].from};
    legs.splice(index, 1);
    return reconcileLegs(d, legs);
}
export function changeModes(d, mode) {
    const chosen = d.modes.includes(mode) ? d.modes.filter(k => k !== mode) : [...d.modes,mode];
    const allowed = new Set(chosen.flatMap(k => proofOptions[k]));
    const previous = new Map(route(d).map(l => [l.id,l.mode]));
    const legs = d.legs.map(l => {
        const prior = previous.get(l.id);
        const mode = chosen.length === 1 ? chosen[0] : chosen.includes(prior) ? prior : "";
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
    const receipts = [...selectedProofs, ...(hasHotel && d.hotelProof ? [hotelSlip] : []),
        ...d.extras.split(/\n/).map(s => s.trim()).filter(Boolean)];
    const fares = legs.map(l => {
        let amount = "";
        const tier = d.claimClass === 1 ? "1호" : "2호";
        if (l.mode === "관용차" || l.mode === "동승") amount = money(0);
        else if (["철도","선박","항공"].includes(l.mode)) {
            amount = l.fare != null && asNumber(l.fare) !== null ? money(l.fare) : "실비정산";
        } else if (l.mode === "자가용" && l.from && l.to && l.from !== l.to) {
            const selected = seed.fareFor(l.from,l.to);
            const v = l.fare === null ? selected?.amount : asNumber(l.fare);
            if (v != null && Number.isFinite(v)) amount = money(v);
        }
        const references=l.mode==="자가용" ? seed.fareReferences?.(l.from,l.to) : undefined;
        return {...l,tier,amount,references};
    });
    return {legs:fares, destination, nights, friends, provided, paidNights, hasHotel, info, cap, paid, recognized, receipts:[...new Set(receipts)]};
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
    if (v.hasHotel && d.hotelPaid && asNumber(d.hotelPaid) == null) return "숙박비 실제 결제액을 원 단위 숫자로 입력해 주세요.";
    if (v.hasHotel && d.extraClaim && (asNumber(d.extraClaim) == null || (v.cap != null && Number(d.extraClaim) > Math.min(Math.max(0,v.paid-v.cap),Math.floor(v.cap*0.3))))) return "추가 신청액은 실제 초과액과 숙박비 상한의 30% 중 작은 금액 이내로 입력해 주세요.";
    if (d.mealProvided && (!Number.isInteger(Number(d.meals)) || Number(d.meals) < 1)) return "제공받은 식사 횟수를 입력해 주세요.";
    return "";
}
function carEvidenceLegs(name,d,v) {
    const selected=d.proofLegs[name];
    return v.legs.filter(l=>l.mode==="자가용" && (!selected?.length || selected.includes(l.id)));
}
function fuelNote(legs, destination) {
    const dates=[...new Set(legs.map(l=>l.date).filter(Boolean))].map(dateLabel);
    return (dates.join(" · ") || "출장일에")+" "+(destination || "출장지")+"에서 주유했는지 확인.";
}
export function receiptHint(name,d,v) {
    if (name === "주유영수증") return fuelNote(carEvidenceLegs(name,d,v),v.destination);
    if (name === "하이패스 이용내역") return "출장일과 통행 구간이 보이는 내역";
    if (name === "주차영수증") return "출장지와 이용일이 보이는 영수증";
    if (name === hotelSlip) return "숙박일·박수·실제 결제액이 보이는 전표";
    return "이용일·구간과 실제 결제액을 확인할 수 있는 자료";
}
export function officeNotes(d,v,seed) {
    const list = [];
    const trip=[...new Set([d.start,d.end].filter(Boolean))].map(dateLabel).join(" ~ ");
    const period=trip+"(전·후 이동일 포함)";
    const reference=d.reference.trim() ? "「"+d.reference.trim()+"」" : "출장근거 공문";
    const add = (title,text,boldText) => list.push({title,text,boldText});
    if (d.mealProvided && Number(d.meals)>0) add("식사 제공 "+d.meals+"식","① "+reference+"에서 식사 제공 여부를 확인하세요.\n② 품의접수목록에서 해당 출장의 지출품의를 확인하세요.\n③ "+trip+" 당일과 전후 원인행위 목록에서 실제 결제된 식대를 확인하세요.");
    if (d.sameDay) add("관내·관외출장 중복", "일비와 교통비는 지급하고, 식비는 출장시간에 따라 감액하세요. (식비의 절반 이상 감액을 권장합니다.)");
    if (v.legs.some(l=>l.mode==="관용차")) add("관용차 이용","기관 임차차량을 포함해 실제 이용일의 일비가 절반으로 감액됐는지 확인하세요.");
    for (const name of d.proofs.filter(s=>proofOptions["자가용"].includes(s))) {
        const legs=carEvidenceLegs(name,d,v);
        if (!legs.length) continue;
        if (name==="주유영수증") add(name,period+"에 도착지 또는 중간 경유지에서 주유한 영수증인지 확인하세요.","※ 출발지에서 주유한 영수증 인정하지 않음.");
        else if(name==="주차영수증") add(name,"주차영수증에서 이용일이 "+period+"에 해당하는지, 주차장 소재지가 도착지인지 확인하세요.");
        else add(name,"출장일 이용 내역에 도착지나 경로상 톨게이트가 나오는지 확인하세요.");
    }
    const tier = d.claimClass === 1;
    for (const m of ["철도","선박","항공"]) if(v.legs.some(l=>l.mode===m)){
        if(m==="철도" && !tier){
            add("철도 운임 · 제2호","승차권에서 이용일이 "+period+"에 해당하는지, 도착지 또는 그곳까지의 노선이 표시되는지 확인하세요.");
            continue;
        }
        const grade = m==="철도"?(tier?"특실":"일반실"):m==="선박"?(tier?"1등급":"2등급"):(tier?"해당 직위의 항공 좌석 기준":"일반석");
        add(m+" 운임 · 제"+d.claimClass+"호","승차·탑승일과 출장 구간을 맞춰 보고, "+grade+" 기준에서 실제 결제액을 확인하세요."+(m==="항공"?" 항공운임 정산 서식은 별지 제5호입니다.":""));
    }
    if (v.provided) add("숙박 제공 "+v.provided+"박",period+" 중 실제 숙박한 날짜와 해당 날짜의 세부 지출내역을 확인하세요.");
    if(v.recognized!=null) add((v.info?.officialName||v.destination)+" 인정금액 "+money(v.recognized));
    if(v.hasHotel && v.cap!=null && v.paid>v.cap && d.extraClaim) add("상한 초과 신청 "+money(d.extraClaim),"출장 종료 다음 날부터 1주일 안에 신청했는지, 부득이한 사유와 매출전표가 있는지 확인하세요. 추가 지급 한도는 숙박비 상한의 30%입니다.");
    if(d.sponsor) add("주최기관 여비 지원"+(d.support.length?" · "+d.support.join("·"):""),"공문과 지급 내역을 대조해 다른 기관이 부담한 금액을 같은 항목에서 빼세요.");
    const work=seed.frequent;
    if(work && v.legs[0].from && v.legs[0].from!==work){
        const last=work.charCodeAt(work.length-1), finalConsonant=(last-0xac00)%28;
        const particle=last>=0xac00 && last<=0xd7a3 && finalConsonant!==0 && finalConsonant!==8 ? "으로":"로";
        add("출발지 확인","근무지는 "+work+particle+" 추정됩니다. 거주지에서 출발했다면 근무지 출발 운임과 거주지 출발 운임을 비교한 뒤 지급하세요.");
    }
    if(d.memo.trim()) add("출장자 전달사항", d.memo.trim());
    return list;
}
// A saved segment can repeat its only price in gen/pre. Its offer labels identify the grades actually sold.
export function busReferenceFares(view, pair = view?.gradeSegmentOverride, pickedOffers = []) {
    if (!view || view.partialRoute) return [];
    const legs = view.areaSegments?.length ? view.areaSegments : view.segments || [];
    if (legs.some(l=>/rail|train|ferry|dosun|ship|air|철도|선박|항공/i.test([l.kind,l.mode,l.edge_type].join(" ")))) return [];
    const rows = pair?.gradeChoiceSegments || [];
    const grades = [["일반","gen","general"],["우등","pre","premium"]];
    const fixed = rows.length ? Math.max(0,(pair.gen ?? 0)-rows.reduce((sum,r)=>sum+(r.gen || 0),0)) : 0;
    const result = [];
    for (const [label,column,storedKey] of grades) {
        let amounts = [];
        if (rows.length) {
            let available = false;
            let totals = [fixed + (pair.fixedExtra || 0)];
            for (const [i,row] of rows.entries()) {
                const offers = row.savedOffers || [];
                const matching = offers.filter(o=>o.label.includes(label) && o.amount>0);
                const named = row[column+"Label"];
                const declared = matching.length>0 || (!offers.length && row[column]>0 && (!named || named.includes(label)));
                available ||= declared;
                const chosen = pickedOffers[i];
                const preferred = chosen?.label?.includes(label) && chosen.amount>0 ? chosen.amount : row[column];
                let values;
                if (matching.length) {
                    values = matching.some(o=>o.amount===preferred) ? [preferred] : [...new Set(matching.map(o=>o.amount))];
                } else {
                    // When a feeder has one grade, the existing itinerary uses it for either through fare.
                    const fixedLeg = row[column] || chosen?.amount || (offers.every(o=>o.amount===offers[0]?.amount) ? offers[0]?.amount : null);
                    values = fixedLeg>0 ? [fixedLeg] : [];
                }
                totals = [...new Set(totals.flatMap(total=>values.map(value=>total+value)))];
            }
            if (available) amounts=totals;
        } else {
            const known = Number(view[storedKey] ?? view.localBusDisplay?.[column==="pre"?"deluxe":"general"]);
            const labels = legs.filter(l=>l.fare_counted!==false).map(l=>l.fareClass || l.fareType || l.grade || "");
            const sold = labels.some(s=>s.includes(label));
            const hasGradeLabels = labels.some(s=>/일반|우등/.test(s));
            if (known>0 && (view[storedKey]!=null || !hasGradeLabels || sold)) amounts=[known];
            else if (pair?.[column]>0 || (view.gradeSelectable && view[column]>0)) amounts=[(pair?.[column] ?? view[column]) + (pair?.fixedExtra || 0)];
            else if (sold && labels.filter(s=>/일반|우등/.test(s)).every(s=>s.includes(label))) {
                const fare=view.fare ?? view.cost ?? view.gen;
                if (fare>0) amounts=[fare];
            }
        }
        for(const amount of amounts)if(Number.isSafeInteger(amount) && amount>0)result.push({label,amount});
    }
    return result;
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
