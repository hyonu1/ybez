import {chosenFareLookup,majority,needsRoadFare} from "./model.js";

export function bindOutputFares(seed){
    seed.fareFor=chosenFareLookup(seed,seed.storedFare);
    const referenceCache=new Map(), knownCities=new Set(seed.cityList);
    const keyFor=(from,to)=>JSON.stringify([from,to]);
    seed.fareReferences=(from,to)=>referenceCache.get(keyFor(from,to))?.value;
    seed.prepareFares=legs=>{
        const pending=[];
        for(const leg of legs){
            const {from,to}=leg;
            if(seed.eligibleForReference?.(from,to)===false || (!seed.desktop && !needsRoadFare(leg)) || from===to || !knownCities.has(from) || !knownCities.has(to)) continue;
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
}
