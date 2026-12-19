// The mobile draft owns its selection state. All mode changes and per-leg
// transport inference run through the same settlement model as the PC editor.
import {createDraft, modes as allModes, proofOptions, syncTrip, changeModes, route,
        selectedModes, toggleLegMode, reconcileLegs, newLeg, resetRoute} from "./model.js";

const modes = allModes.filter(mode => mode !== "공동임차");
function init(seed) {
    const draft = createDraft(seed);
    const {legs, proofs, proofLegs} = draft;
    // The desktop editor also initializes return and outgoing legs separately.
    const state = {legs, modes:draft.modes, proofs, proofLegs};
    return syncTrip(state, null, seed, true);
}

// Keep leg identities across edit, insertion and deletion, including the return leg.
function changeRoute(d, pairs, {insert, remove, reset, prefill} = {}) {
    if (reset) return resetRoute(d);
    const legs = [...d.legs];
    if (prefill && pairs.length === 3 && legs.length === 2) insert = 0;
    if (insert != null) {
        const copy = legs[insert];
        const extra = newLeg(copy.part);
        legs.splice(insert + 1, 0, {...extra, mode:copy.mode, picks:copy.picks});
    }
    if (remove != null) legs.splice(remove, 1);
    return reconcileLegs(d, pairs.map(([from,to],i) => {
        const prev = legs[i];
        return prev.from === from && prev.to === to ? prev : {...prev, from, to};
    }));
}

function changeProof(d, name) {
    const proofs = d.proofs.includes(name) ? d.proofs.filter(p=>p!==name) : [...d.proofs,name];
    const proofLegs = {...d.proofLegs};
    if(!proofs.includes(name)) delete proofLegs[name];
    return {...d, proofs, proofLegs};
}

export function useTransport(lookup, initial, origin, dest, via, options) {
    const {useState, useEffect, useLayoutEffect, useMemo} = window.React;
    const [state,setState] = useState(()=>init({
        ...lookup, from:origin, to:dest, via, modes:initial?.modes
    }));
    const known = useMemo(()=>new Set(options),[options]);
    const legs = route(state);
    const pairs = legs.map(l=>[l.from,l.to]);
    const signature = JSON.stringify(pairs);
    const apply = update => setState(prev=>syncTrip(update(prev), prev, lookup));

    // An already open draft may receive the resolved route or a newly selected ALT.
    // Keep explicit checkbox edits when the detected mode list has not changed.
    useLayoutEffect(()=>{
        setState(prev=>syncTrip(prev, prev, lookup, true));
    },[lookup]);
    useEffect(()=>{
        let live = true;
        const pending = [];
        for(const [from,to] of pairs) {
            if(!from||!to||from===to||!known.has(from)||!known.has(to))continue;
            const request = lookup.prepare(from,to);
            if(request)pending.push(request);
        }
        if(pending.length)Promise.allSettled(pending).then(()=>{
            if(live)setState(prev=>syncTrip(prev, prev, lookup, true));
        });
        return ()=>{ live=false };
    },[signature,lookup,known]);

    const chosen = modes.filter(m=>state.modes.includes(m));
    const assigned = legs.map(selectedModes);
    const effective = chosen.filter(m=>assigned.some(picks=>picks.includes(m)));
    const items = effective.flatMap(m=>proofOptions[m]);
    const proofs = items.filter(p=>state.proofs.includes(p));
    const complete = !!chosen.length && assigned.every(picks=>picks.length) &&
        effective.every(m=>!proofOptions[m].length||proofOptions[m].some(p=>proofs.includes(p)));
    return {
        modes, chosen, assigned, items, proofs, complete, pairs,
        isTransport:key=>modes.includes(key)||items.includes(key),
        checked:key=>chosen.includes(key)||proofs.includes(key),
        toggle:key=>apply(d=>modes.includes(key)?changeModes(d,key,true):changeProof(d,key)),
        switchLeg:(index,mode)=>apply(d=>toggleLegMode(d,legs[index].id,mode)),
        changeRoute:(next,edit)=>apply(d=>changeRoute(d,next,edit))
    };
}
