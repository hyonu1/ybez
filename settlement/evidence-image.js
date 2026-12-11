// Fixed drawing surface for the first evidence cell (HWP units, 1/7200 inch).
export const evidenceWidth=28500, evidenceHeight=50000;
const HP="http://www.hancom.co.kr/hwpml/2011/paragraph";
const HC="http://www.hancom.co.kr/hwpml/2011/core";
const OPF="http://www.idpf.org/2007/opf/";

function child(parent,ns,name,values={}){
    const node=parent.ownerDocument.createElementNS(ns,name);
    for(const [key,value] of Object.entries(values))node.setAttribute(key,String(value));
    parent.append(node);
    return node;
}

export function attachEvidence(cell,manifest,zip,png){
    // The last paragraph is the image anchor, after any training evidence hint.
    const paragraphs=cell.getElementsByTagNameNS(HP,"p");
    const p=paragraphs.item(paragraphs.length-1);
    const run=p.getElementsByTagNameNS(HP,"run")[0];
    inlinePicture(run,"receiptBoard",1700100021,evidenceWidth,evidenceHeight);
    p.querySelectorAll("*").forEach(n=>{if(n.localName==="linesegarray")n.remove()});
    addPictureFile(manifest,zip,"receiptBoard",png);
}
export function inlinePicture(run,id,objectId,width,height){
    const pic=child(run,HP,"hp:pic",{id:objectId,zOrder:0,numberingType:"PICTURE",
        textWrap:"TOP_AND_BOTTOM",textFlow:"BOTH_SIDES",lock:0,dropcapstyle:"None",
        href:"",groupLevel:0,instid:objectId+1,reverse:0});
    const shape=(name,attrs)=>child(pic,HP,"hp:"+name,attrs);
    const size={width,height};
    shape("offset",{x:0,y:0});shape("orgSz",size);shape("curSz",size);
    shape("flip",{horizontal:0,vertical:0});
    shape("rotationInfo",{angle:0,centerX:size.width/2,centerY:size.height/2,rotateimage:1});
    const rendering=shape("renderingInfo");
    for(const kind of ["transMatrix","scaMatrix","rotMatrix"])
        child(rendering,HC,"hc:"+kind,{e1:1,e2:0,e3:0,e4:0,e5:1,e6:0});
    const rect=shape("imgRect");
    [[0,0],[size.width,0],[size.width,size.height],[0,size.height]].forEach(([x,y],i)=>child(rect,HC,"hc:pt"+i,{x,y}));
    shape("imgClip",{left:0,right:size.width,top:0,bottom:size.height});
    const zero={left:0,right:0,top:0,bottom:0};
    shape("inMargin",zero);shape("imgDim",{dimwidth:size.width,dimheight:size.height});
    child(pic,HC,"hc:img",{binaryItemIDRef:id,bright:0,contrast:0,effect:"REAL_PIC",alpha:0});
    shape("sz",{...size,widthRelTo:"ABSOLUTE",heightRelTo:"ABSOLUTE",protect:0});
    shape("pos",{treatAsChar:1,affectLSpacing:0,flowWithText:1,allowOverlap:0,holdAnchorAndSO:0,
        vertRelTo:"PARA",horzRelTo:"PARA",vertAlign:"TOP",horzAlign:"LEFT",vertOffset:0,horzOffset:0});
    shape("outMargin",zero);
    child(run,HP,"hp:t");
}
export function addPictureFile(manifest,zip,id,png){
    const file="BinData/"+id+".png";
    const items=manifest.getElementsByTagNameNS(OPF,"manifest")[0];
    child(items,OPF,"opf:item",{id,href:file,"media-type":"image/png",isEmbeded:1});
    zip.file(file,png,{compression:"STORE",createFolders:false});
}
