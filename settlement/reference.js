// Amounts are one-way. A choice group belongs to one actual segment of the itinerary.
const valid = value => Number.isSafeInteger(value) && value >= 0;
const one = (label,amount) => [{label,amount}];
const gradeOf = label => label.includes("우등") ? "우등" : label.includes("일반") ? "일반" : "";
function busLabel(label,mode) {
    if (!label) return "버스";
    if (!["일반","우등"].includes(label)) return label;
    return (mode==="EXPRESS_BUS"?"고속":mode==="INTERCITY_BUS"?"시외":"버스")+label;
}
function busGroup(row,leg={}) {
    const offers=row.savedOffers?.length ? row.savedOffers :
        [{label:row.genLabel,amount:row.gen},{label:row.preLabel,amount:row.pre}].filter(o=>o.label);
    const groups=new Map();
    for (const offer of offers) {
        if (!valid(offer.amount) || !offer.label) continue;
        const label=busLabel(offer.label,leg.transport_mode), grade=gradeOf(label);
        const key=JSON.stringify([grade || label,offer.amount]);
        const prev=groups.get(key);
        if (prev && prev.label!==label && /^(시외|고속)/.test(label) && /^(시외|고속)/.test(prev.label)) prev.label="시외(고속)"+grade;
        else if (!prev) groups.set(key,{label,grade,amount:offer.amount});
    }
    return [...groups.values()];
}
export function countedRuralFare(view) {
    return (view.areaSegments || []).reduce((sum,l)=>sum+(l.edge_type==="RURAL" && l.fare_counted ? l.fare || 0 : 0),0);
}
export function routeFareGroups(view,pair,ruralRows,adjustment=0) {
    if (!view || view.partialRoute) return [];
    const legs=view.areaSegments?.length?view.areaSegments:view.segments||[];
    if ([...legs,...(view.islandLegs||[])].some(l=>/ferry|rail|train|ship|dosun|air|선박|항공|철도/i.test([l.kind,l.mode,l.edge_type,l.transport_mode].join(" ")))) return [];
    const groups=[];
    // Replace counted rural amounts with their zoned fares once. Manual rural fares are outside the base.
    let fixed=adjustment-countedRuralFare(view);
    const rows=pair?.gradeChoiceSegments || [];
    if(rows.length) {
        fixed+=(pair.gen||0)+(pair.fixedExtra||0);
        for(const row of rows) {
            const choices=busGroup(row,legs[row.segmentIndex]);
            if(!choices.length)return [];
            groups.push(choices);
            fixed-=row.gen||0;
        }
        // An attached single-grade bus can be part of the fixed portion of a combined route.
        const covered=new Set(rows.map(r=>r.segmentIndex));
        if(rows.every(r=>Number.isInteger(r.segmentIndex)))for(const [i,l] of legs.entries()){
            if(covered.has(i)||l.edge_type!=="BUS"||!l.fare_counted||!valid(l.fare))continue;
            groups.push(one(busLabel(l.fareClass || l.fareType,l.transport_mode),l.fare));fixed-=l.fare;
        }
    }else{
        const buses=legs.filter(l=>(l.edge_type==="BUS" || l.kind==="bus" || l.savedOffers?.length) && l.fare_counted!==false);
        const local=view.localBusDisplay;
        if(!buses.length && !ruralRows.length && !valid(view.cost ?? view.fare ?? view.gen ?? pair?.gen ?? view.general))return [];
        const base=view.cost ?? view.fare ?? view.gen ?? 0;
        const legacy=!buses.some(l=>l.savedOffers?.length) && busReferenceFares(view,pair);
        if(legacy?.length){
            const choices=legacy.map(({label,amount})=>{
                const raw=buses.map(l=>l.fareClass||l.fareType||"").filter(n=>n.includes(label));
                const names=raw.length?raw:[label];
                return {label:labelsForTotal(names.map(n=>busLabel(n,buses[0]?.transport_mode))),grade:label,amount};
            });
            groups.push(choices);
        }else{
            fixed+=base;
            for(const l of buses) {
                const amount=l.fare ?? l.gen;
                const choices=busGroup(l,l);
                if(!valid(amount)&&!choices.length)return [];
                groups.push(choices.length?choices:one(busLabel(l.fareClass||l.fareType||l.grade,l.transport_mode),amount));
                fixed-=amount||0;
            }
        }
        if(!groups.length && !ruralRows.length && valid(base) && base>0){
            groups.push(one(local?.fareLabel || legs.find(l=>l.fare_counted)?.fareType || "교통비",base));fixed-=base;
        }
    }
    for(const row of ruralRows){
        const values=new Map();
        for(const [raw,amount] of row.referenceAmounts){
            if(valid(amount))values.set(raw==="성인일반"?"일반":raw,amount);
        }
        if(!values.size)return [];
        groups.push([...values].map(([resident,amount])=>({resident,amount,label:"농어촌버스("+resident+")"})));
    }
    if(!groups.length || !Number.isSafeInteger(fixed))return [];
    if(fixed)groups.push(one("",fixed));
    return groups;
}
function labelsForTotal(labels){
    const names=[...new Set(labels.filter(Boolean))];
    for(const grade of ["일반","우등"]){
        if(names.includes("시외(고속)"+grade)||(names.includes("시외"+grade)&&names.includes("고속"+grade))){
            const joined="시외(고속)"+grade;
            const indexes=names.map((n,i)=>[joined,"시외"+grade,"고속"+grade].includes(n)?i:-1).filter(i=>i>=0);
            for(const i of indexes.reverse())names.splice(i,1);
            names.unshift(joined);
        }
    }
    return names.sort((a,b)=>Number(a.startsWith("농어촌버스"))-Number(b.startsWith("농어촌버스"))).join("+");
}
export function tripFareOptions(legs) {
    const groups=[];
    for(const leg of legs){
        if(!leg.from || !leg.to || leg.from===leg.to)return [];
        if(leg.mode==="동승" || leg.mode==="관용차"){groups.push(one(leg.mode,0));continue;}
        if(leg.fare!=null && /^\d+$/.test(String(leg.fare)) && valid(Number(leg.fare))){
            groups.push(one(leg.mode+"(입력액)",Number(leg.fare)));continue;
        }
        if(!leg.references?.length)return [];
        groups.push(...leg.references);
    }
    if(!groups.length || groups.some(g=>!g.length))return [];
    const residents=[...new Set(groups.flat().map(o=>o.resident).filter(Boolean))];
    const results=new Map();
    for(const grade of ["일반","우등"])for(const resident of residents.length?residents:[""]){
        let totals=[{labels:[],amount:0}];
        for(const group of groups){
            let options=group;
            if(options.some(o=>o.grade===grade))options=options.filter(o=>o.grade===grade);
            if(options.some(o=>o.resident)){
                const matches=options.filter(o=>o.resident===resident);
                options=matches.length?matches:options.filter(o=>o.resident==="일반");
            }
            const next=new Map();
            for(const prev of totals)for(const opt of options){
                const labels=[...new Set([...prev.labels,opt.label])].sort();
                const amount=prev.amount+opt.amount;
                next.set(JSON.stringify([labels,amount]),{labels,amount});
            }
            totals=[...next.values()];
        }
        for(const {labels,amount} of totals){
            const label=labelsForTotal(labels);
            if(valid(amount)&&label)results.set(JSON.stringify([label,amount]),{label,amount});
        }
    }
    return [...results.values()].sort((a,b)=>a.amount-b.amount||a.label.localeCompare(b.label,"ko"));
}

export function tripFareLines(legs, compact=false) {
    const lines=tripFareOptions(legs).map(({label,amount})=>{
        const grade=compact && label.match(/^(?:시외(?:\(고속\))?|고속|버스)(일반|우등)$/);
        return (grade ? grade[1] : label)+" "+amount.toLocaleString("ko-KR")+"원";
    });
    return [...new Set(lines)];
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

