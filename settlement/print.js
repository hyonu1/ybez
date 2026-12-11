// Use a local frame so neither the application controls nor its scrolling layout are printed.
export async function printPages(pages,renderPage){
    const frame=document.createElement("iframe");
    frame.title="정산서 인쇄";
    frame.style.cssText="position:fixed;left:-3000px;top:0;width:210mm;height:297mm;border:0;pointer-events:none";
    document.body.append(frame);
    const doc=frame.contentDocument, win=frame.contentWindow;
    let imageUrl,root;
    function remove(){
        if(!frame.isConnected)return;
        root?.unmount();
        if(imageUrl)URL.revokeObjectURL(imageUrl);
        frame.remove();
    }
    try{
        doc.documentElement.lang="ko";
        const sheet=doc.createElement("link");
        sheet.rel="stylesheet";
        const loaded=new Promise((resolve,reject)=>{sheet.onload=resolve;sheet.onerror=()=>reject(Error("인쇄 서식을 읽지 못했습니다."));});
        sheet.href=new URL("./editor.css",import.meta.url).href;
        doc.head.append(sheet);
        const style=doc.createElement("style");
        style.textContent=`
        @page{size:A4 portrait;margin:12mm}
        html,body{margin:0;padding:0;color:#111;background:white}
        .st-print-page{width:185.8mm;height:272.6mm;overflow:hidden;break-inside:avoid;position:relative}
        .st-print-page+.st-print-page{break-before:page}
        article.st-front-paper,article.st-back-paper{box-sizing:border-box;padding:0;margin:0;border:0;box-shadow:none;display:flow-root}
        .st-print-page .st-back-grid{min-height:0;box-sizing:border-box}
        .st-print-page .st-evidence-print{display:block;width:100%;height:auto;object-fit:contain;object-position:top left}
        .st-print-page .st-evidence-bitmap{position:relative;min-height:0}
        .st-print-page .st-evidence-bitmap img{position:absolute;inset:0;height:100%}
        .st-print-page .st-back-grid>section:has(.st-evidence-bitmap){display:flex;flex-direction:column}
        .st-print-page .st-evidence-bitmap{flex:1}
        .st-print-page .st-print-tight .st-signature{padding-block:2px}
        .st-print-page .st-print-tight :is(.st-signature p,.st-signature .st-left){margin-block:0}
        .st-print-page :is(button,input){pointer-events:none;color:inherit}
        .st-print-page .st-sign-grid input{text-align:center}
        `;
        doc.head.append(style);
        const host=doc.createElement("main");
        host.className="st-dialog st-desktop-form";doc.body.append(host);
        root=ReactDOM.createRoot(host);
        ReactDOM.flushSync(()=>root.render(pages.map((page,index)=>React.createElement("section",{key:index,className:"st-print-page"},renderPage(page,index)))));
        await loaded;
        const png=pages[1]?.evidencePng;
        if(png){
            const image=doc.createElement("img");image.alt="출장 증빙";image.className="st-evidence-print";
            imageUrl=URL.createObjectURL(new Blob([png],{type:"image/png"}));image.src=imageUrl;
            const board=doc.createElement("div");
            board.className="st-evidence-bitmap";
            board.append(image);
            host.querySelector(".st-back-grid section").append(board);await image.decode();
        }
        doc.body.getBoundingClientRect();
        await doc.fonts.ready;
        for(const section of host.children){
            const paper=section.firstElementChild;
            const table=paper.querySelector(".st-document-table,.st-back-grid");
            const room=()=>section.getBoundingClientRect().height-paper.getBoundingClientRect().height;
            if(table){
                // Grow the form rows, keeping type, borders and the image's aspect ratio intact.
                if(room()<0)paper.classList.add("st-print-tight");
                const extra=room();
                if(extra>0)table.style.height=Math.floor(table.getBoundingClientRect().height+extra)+"px";
            }
            const scale=Math.min(1,section.getBoundingClientRect().height/paper.scrollHeight,section.getBoundingClientRect().width/paper.scrollWidth);
            if(scale<1){paper.style.transformOrigin="top left";paper.style.transform="scale("+scale+")";}
        }
        win.addEventListener("afterprint",()=>setTimeout(remove,0),{once:true});
        win.focus();win.print();
    }catch(err){remove();throw err;}
}
