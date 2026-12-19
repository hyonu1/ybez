import {prepareOutput,outputFile,saveFile,supportsShare} from "./mobile-output.js";
// Compact read-only confirmation. Both samples use the current settlement, never the fare search.
import {renderReceipts} from "./receipt-editor.js";
import {paymentView} from "./mobile-payment.js";
import {documentFont,documentFontCss,documentPages,thumbnail} from "./form.js";
import {paper,pageMargins,receiptHeading,officerHeading,glueIcon} from "./form-layout.js";

const {createElement:h,useRef,useState,useLayoutEffect,useEffect}=window.React;

function outputPages({data,transport,options,lookup}){
    const {draft,view}=paymentView(data,transport,options,lookup);
    draft.tripPlace=data.where||"";
    return documentPages(draft,view,{desktop:true,fareFor:()=>null});
}

// Reuse the form's HWPX cover renderer. The object URL lives only as long as the dialog.
function Cover({page}){
    const [src,setSrc]=useState("");
    const [failed,fail]=useState(false);
    useEffect(()=>{
        let alive=true,url;
        thumbnail(page).then(blob=>{
            if(!alive)return;
            url=URL.createObjectURL(blob);
            setSrc(url);
        }).catch(()=>{if(alive)fail(true);});
        return ()=>{alive=false;if(url)URL.revokeObjectURL(url);};
    },[page]);
    if(failed)return h("span",{className:"sampleError"},"정산서를 표시할 수 없어요");
    return src?h("img",{src,alt:"여비 정산 신청서",draggable:false,onError:()=>fail(true)}):null;
}

// The desktop compositor draws only the first evidence cell, without edit controls.
function ProofPreview({items}){
    const [url,setUrl]=useState("");
    const [failed,fail]=useState(false);
    useEffect(()=>{
        let current=true,src;
        renderReceipts(items).then(bytes=>{
            if(!current)return;
            src=URL.createObjectURL(new Blob([bytes],{type:"image/png"}));
            setUrl(src);
        }).catch(()=>{if(current)fail(true);});
        return ()=>{current=false;if(src)URL.revokeObjectURL(src);};
    },[items]);
    if(failed)return h("span",{className:"sampleError"},"증빙을 표시할 수 없어요");
    return url?h("img",{src:url,className:"m9-preview",alt:"증빙 배치",draggable:false,
        style:{width:"100%",height:"auto",opacity:1,display:"block",maxHeight:"100%",objectFit:"contain",objectPosition:"top"},
        onError:()=>fail(true)}):null;
}

function Evidence({page,index,photos}){
    const node=useRef(null);
    const margins=pageMargins(index);
    useLayoutEffect(()=>{
        const grid=node.current,host=grid.parentElement;
        const fit=()=>{grid.style.transform="scale("+(host.clientWidth/grid.offsetWidth)+")";};
        fit();
        const observer=new ResizeObserver(fit);
        observer.observe(host);
        return ()=>observer.disconnect();
    },[]);
    const px=mm=>mm*744/paper.width+"px";
    return h("div",{ref:node,className:"evidenceSample","aria-hidden":"true",
        style:{fontFamily:documentFont,padding:px(margins.top)+" "+px(paper.side)+" "+px(margins.bottom)}},
        h("div",null,h("strong",null,receiptHeading," ",h("img",{src:glueIcon,alt:""})),page.evidenceHint,
            photos?.length>0&&h(ProofPreview,{items:photos})),
        h("div",null,h("strong",null,officerHeading),page.right.map((note,i)=>
            h("div",{key:i},note.title&&h("b",null,note.fareReference?"":"☐ ",note.title),
                note.text,note.boldText&&h("b",null,note.boldText),note.citation&&h("small",null,note.citation)))));
}

function sample(title,count,child){
    return h("figure",null,h("div",{className:"outputPage"},child),
        h("figcaption",null,title,count>1&&h("span",null," "+count+"쪽")));
}

export function OutputConfirm(props){
    const {action,format,chooseFormat,cancel,confirm,icon}=props;
    const saving=action==="저장";
    const dialog=useRef(null);
    const [preview]=useState(()=>outputPages(props));
    const [prepared,store]=useState(null),[file,setFile]=useState(null);
    const [error,report]=useState(""),[running,setRunning]=useState(false);
    const lock=useRef(false);
    const pages=prepared?.pages||preview;
    useEffect(()=>{
        const job=new AbortController();
        prepareOutput(props,job.signal).then(result=>{
            if(!job.signal.aborted)store(result);
        }).catch(e=>{if(!job.signal.aborted)report(e.message||"입력값을 확인해 주세요.");});
        return ()=>job.abort();
    },[]);
    useEffect(()=>{
        if(!saving||!prepared)return;
        let active=true;
        setFile(null);report("");
        outputFile(prepared,format).then(value=>{if(active)setFile(value);})
            .catch(()=>{if(active)report(format+" 파일을 만들지 못했어요. 다시 시도해 주세요.");});
        return ()=>{active=false;};
    },[format,prepared]);
    const ready=!!prepared&&(!saving||!!file)&&!running;
    const share=saving&&supportsShare(file);
    function close(){if(!lock.current)cancel();}
    async function perform(sharing){
        if(lock.current||!ready)return;
        lock.current=true;setRunning(true);report("");
        try{
            if(!saving){
                const {printPages}=await import("./print.js");
                await printPages(prepared.pages);
                confirm("",false);
            }else if(sharing){
                await navigator.share({files:[file]});
                confirm("",false);
            }else{
                const stored=await saveFile(file);
                confirm(stored?"저장했어요.":"다운로드를 요청했어요.",stored);
            }
        }catch(e){
            if(e.name!=="AbortError")report((sharing?"공유":action)+"하지 못했어요. 입력 내용은 유지됩니다.");
        }finally{lock.current=false;setRunning(false);}
    }
    const firstBack=pages.findIndex(p=>p.kind==="evidence");
    const evidenceCount=pages.filter(p=>p.kind==="evidence").length;
    useLayoutEffect(()=>{
        const el=dialog.current;
        el.showModal();
        return ()=>el.close();
    },[]);
    const dismiss=e=>{
        if(e.target!==dialog.current)return;
        const rect=e.currentTarget.getBoundingClientRect();
        if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close();
    };
    return h("dialog",{className:"outputConfirm",ref:dialog,"aria-labelledby":"outputQuestion",
        onCancel:e=>{e.preventDefault();e.stopPropagation();close();},onClick:dismiss},
        // The mobile dialog is inside a shadow root. The preview canvas uses the document's fonts.
        window.ReactDOM.createPortal(h("style",null,documentFontCss),document.head),
        h("div",{className:"outputSamples"},
            sample("정산서",pages.length-evidenceCount,h(Cover,{page:pages[0]})),
            firstBack>=0&&sample("증빙",evidenceCount,h(Evidence,{page:pages[firstBack],index:firstBack,photos:props.photos}))),
        h("h2",{id:"outputQuestion"},"여비정산서를 "+action+"할까요?"),
        saving&&h("div",{className:"outputFormat",role:"group","aria-label":"저장 형식"},
            ["PDF","HWPX"].map(f=>h("button",{key:f,type:"button","aria-pressed":format===f,
                disabled:running,onClick:()=>{if(f!==format){setFile(null);chooseFormat(f);}}},f))),
        error?h("p",{role:"alert",style:{color:"#983348",fontSize:14,margin:"0 0 12px"}},error):
            !ready&&h("p",{role:"status",style:{fontSize:14,margin:"0 0 12px"}},running?(action+" 중…"):"출력 준비 중…"),
        h("div",{className:"outputActions",style:share?{gridTemplateColumns:"1fr 1fr 1.4fr"}:undefined},
            h("button",{type:"button",disabled:running,onClick:close},"취소"),
            share&&h("button",{type:"button",disabled:!ready,onClick:()=>perform(true)},"공유"),
            h("button",{type:"button",className:"primary",disabled:!ready,onClick:()=>perform(false)},
                icon(saving?"save":"print"),action+"하기")));
}

// Never acknowledge a file or print job that wasn't created.
export function OutputNotice({message,clear}){
    useEffect(()=>{
        const timer=setTimeout(clear,3000);
        return ()=>clearTimeout(timer);
    },[message]);
    return h("div",{className:"outputNotice",role:"status"},message);
}
