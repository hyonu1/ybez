import {details,validation} from "./model.js";
import {paymentView} from "./mobile-payment.js";
import {documentPages} from "./form.js";
import {bindOutputFares} from "./output-seed.js";
import {renderReceipts} from "./receipt-editor.js";

// Build a snapshot from the current form. Never mutate the route search or draft.
export async function prepareOutput({data,transport,options,lookup,outputSeed,photos},signal){
    const {draft}=paymentView(data,transport,options,lookup);
    draft.tripPlace=data.where||"";
    const seed={...await outputSeed(),desktop:true,cityList:options,
        lodgingCap:lookup.lodgingCap,lodging:lookup.lodging};
    bindOutputFares(seed);
    let view=details(draft,seed);
    const problem=validation(draft,view);
    if(problem)throw Error(problem);
    if(signal.aborted)return;
    await seed.prepareFares(view.legs);
    if(signal.aborted)return;
    view=details(draft,seed);
    const pages=documentPages(draft,view,seed);
    const evidence=pages.find(page=>page.kind==="evidence");
    if(photos.length){
        if(!evidence)throw Error("증빙 쪽을 만들지 못했어요.");
        evidence.evidencePng=await renderReceipts(photos);
    }
    const name=["여비정산서",data.start,data.name||view.destination].join("_").replace(/[<>:"/\\|?*\x00-\x1f]/g,"_");
    return {pages,name};
}

export async function outputFile({pages,name},format){
    const blob=format==="HWPX" ? await (await import("./hwpx.js")).exportDocument(pages)
        : await (await import("./print.js")).exportPdf(pages);
    if(!blob?.size)throw Error("파일을 만들지 못했어요.");
    return new File([blob],name+"."+format.toLowerCase(),{type:blob.type});
}

export function supportsShare(file){
    try{return !!(file&&navigator.share&&navigator.canShare?.({files:[file]}));}
    catch{return false;}
}

export async function saveFile(file){
    // Only a successful close on the native writable stream confirms a save.
    if(typeof window.showSaveFilePicker==="function"&&window.isSecureContext){
        let handle;
        try{handle=await window.showSaveFilePicker({suggestedName:file.name});}
        catch(error){if(error.name!=="SecurityError")throw error;}
        if(handle){
            const stream=await handle.createWritable();
            try{await stream.write(file);await stream.close();return true;}
            catch(error){try{await stream.abort();}catch{}throw error;}
        }
    }
    const a=document.createElement("a"),url=URL.createObjectURL(file);
    a.download=file.name;a.href=url;
    try{document.body.append(a);a.click();}
    finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
    return false;
}
