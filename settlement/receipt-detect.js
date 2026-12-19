// All analysis runs on a reduced image. Keep document coordinates independent
// of the display size and of the full-resolution image used by rectify().
import {validCorners} from "./perspective.js";
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const area=q=>Math.abs(cross(q[0],q[1],q[2])+cross(q[0],q[2],q[3]))/2;
const length=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
const clip=x=>Math.min(1,Math.max(0,x));

// Row extrema give the same convex hull as the entire connected region.
function quadrilateral(points){
    const half=list=>{
        const out=[];
        for(const p of list){
            while(out.length>=2&&cross(out.at(-2),out.at(-1),p)<=0)out.pop();
            out.push(p);
        }
        out.pop();
        return out;
    };
    const hull=half(points).concat(half(points.reverse()));
    if(hull.length<4)return null;
    let removed=0;
    while(hull.length>4){
        let loss=Infinity,drop=0;
        for(let i=0;i<hull.length;i++){
            const a=Math.abs(cross(hull.at(i-1),hull[i],hull[(i+1)%hull.length]));
            if(a<loss){loss=a;drop=i;}
        }
        removed+=loss/2;
        hull.splice(drop,1);
    }
    if(removed>area(hull)*.17)return null;
    return hull;
}

function components(mask,w,h,edges,consider){
    const queue=new Int32Array(w*h),low=new Int32Array(h),high=new Int32Array(h);
    const neighbors=[-w-1,-w,-w+1,-1,1,w-1,w,w+1];
    for(let k=w+1;k<mask.length-w-1;k++){
        if(!mask[k])continue;
        let head=0,end=0,minX=w,minY=h,maxX=0,maxY=0;
        queue[end++]=k;mask[k]=0;
        while(head<end){
            const n=queue[head++],x=n%w,y=(n-x)/w;
            if(y>maxY||y<minY){low[y]=high[y]=x;}
            else{low[y]=Math.min(low[y],x);high[y]=Math.max(high[y],x);}
            minY=Math.min(minY,y);maxY=Math.max(maxY,y);
            minX=Math.min(minX,x);maxX=Math.max(maxX,x);
            for(let j=0;j<8;j++){
                const m=n+neighbors[j];
                if(mask[m]){queue[end++]=m;mask[m]=0;}
            }
        }
        const box=(maxY-minY)*(maxX-minX);
        if(box<w*h*.055||end<(edges?Math.sqrt(box)*1.4:box*.22))continue;
        // A component spanning the entire canvas is usually the background.
        if(minX<=1&&minY<=1&&maxX>=w-2&&maxY>=h-2)continue;
        const outline=[];
        for(let y=minY;y<=maxY;y++){
            outline.push([low[y]+.5,y+.5]);
            if(low[y]!==high[y])outline.push([high[y]+.5,y+.5]);
        }
        const q=quadrilateral(outline);
        if(q&&area(q)>.055*w*h&&area(q)>box*.4)consider(q);
    }
}

function order(q,w,h){
    let best,score=-Infinity;
    for(let i=0;i<4;i++){
        const p=q.slice(i).concat(q.slice(0,i));
        const normalized=p.map(([x,y])=>[clip(x/w),clip(y/h)]);
        if(!validCorners(normalized))continue;
        const [a,b,c,d]=p;
        const s=(b[0]-a[0])/length(a,b)+(c[0]-d[0])/length(d,c)
            +(c[1]-b[1])/length(b,c)+(d[1]-a[1])/length(a,d);
        if(s>score){best=p;score=s;}
    }
    return best;
}

function threshold(hist,total){
    let sum=0;
    for(let j=0;j<256;j++)sum+=j*hist[j];
    let count=0,left=0,largest=0,best=128;
    for(let j=0;j<255;j++){
        left+=j*hist[j];count+=hist[j];
        if(!count||count===total)continue;
        const score=(left*total-sum*count)**2/(count*(total-count));
        if(score>largest){largest=score;best=j;}
    }
    return best;
}

// Locate the strongest consistent edge near each side, then refit the line.
// Removing outliers keeps shadows, print and isolated objects from moving a corner.
function side(a,b,sample,range){
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
    if(len<12)return null;
    const nx=-dy/len,ny=dx/len;
    const data=[];
    for(let j=0;j<40;j++){
        const t=.055+.89*j/39,x=a[0]+dx*t,y=a[1]+dy*t;
        const at=d=>sample(x+d*nx,y+d*ny);
        const diff=d=>at(d+1.15)-at(d-1.15);
        let peak=0,offset=0;
        for(let d=-range;d<=range;d++){
            const value=Math.abs(diff(d))/(1+.055*Math.abs(d));
            if(value>peak){peak=value;offset=d;}
        }
        if(peak<5)continue;
        const l=Math.abs(diff(offset-1)),r=Math.abs(diff(offset+1)),c=Math.abs(diff(offset));
        const denom=2*(2*c-l-r);
        const z=offset+(denom>.001?Math.min(.5,Math.max(-.5,(r-l)/denom)):0);
        const contrast=at(z+2.5)-at(z-2.5);
        if(Math.abs(contrast)>=7)data.push({t,z,contrast});
    }
    if(data.length<17)return null;
    const polarity=data.reduce((n,p)=>n+Math.sign(p.contrast),0)>=0?1:-1;
    let keep=data.filter(p=>p.contrast*polarity>0);
    let start=0,slope=0;
    for(const tolerance of [3.2,1.8,1.5]){
        if(keep.length<17)return null;
        let st=0,sz=0,stt=0,stz=0;
        for(const p of keep){st+=p.t;sz+=p.z;stt+=p.t*p.t;stz+=p.t*p.z;}
        const n=keep.length;
        slope=(n*stz-st*sz)/(n*stt-st*st);
        start=(sz-slope*st)/n;
        keep=keep.filter(p=>Math.abs(p.z-(start+slope*p.t))<=tolerance);
    }
    if(keep.length<17||Math.max(Math.abs(start),Math.abs(start+slope))>range+1.5)return null;
    const s=[a[0]+nx*start,a[1]+ny*start],e=[b[0]+nx*(start+slope),b[1]+ny*(start+slope)];
    const contrast=keep.reduce((n,p)=>n+Math.abs(p.contrast),0)/keep.length;
    return {s,e,polarity,support:keep.length/40,contrast};
}

function intersection(a,b){
    const r=cross(b.s,b.e,a.s),t=r/(r-cross(b.s,b.e,a.e));
    return [a.s[0]+t*(a.e[0]-a.s[0]),a.s[1]+t*(a.e[1]-a.s[1])];
}

export function findReceipt({width:w,height:h,data}){
    if(Math.min(w,h)<40)return null;
    const size=w*h,light=new Uint8Array(size),blur=new Uint8Array(size),hist=new Uint32Array(256);
    for(let i=0;i<size;i++){
        const j=i*4;
        light[i]=(data[j]*77+data[j+1]*150+data[j+2]*29+128)>>8;
    }
    let min=255,max=0;
    for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++){
        const v=(4*light[i]+2*(light[i-1]+light[i+1]+light[i-w]+light[i+w])+
            light[i-w-1]+light[i-w+1]+light[i+w-1]+light[i+w+1]+8)>>4;
        blur[i]=v;hist[v]++;min=Math.min(min,v);max=Math.max(max,v);
    }
    if(max-min<10)return null;
    const sample=(x,y)=>{
        x-=.5;y-=.5;
        if(x<0||x>=w-1||y<0||y>=h-1)return NaN;
        const u=x|0,v=y|0,dx=x-u,dy=y-v,k=v*w+u;
        return (light[k]*(1-dx)+light[k+1]*dx)*(1-dy)+(light[k+w]*(1-dx)+light[k+w+1]*dx)*dy;
    };
    let best=null,bestScore=0;
    const range=Math.max(4,Math.round(Math.max(w,h)*.013));
    function consider(raw){
        const p=order(raw,w,h);
        if(!p)return;
        const lines=p.map((a,i)=>side(a,p[(i+1)%4],sample,range));
        if(lines.some(s=>!s))return;
        const support=lines.reduce((n,e)=>n+e.support,0)/4;
        const contrast=lines.reduce((n,e)=>n+e.contrast,0)/4;
        const agreement=Math.abs(lines.reduce((n,e)=>n+e.polarity,0));
        if(support<.68||contrast<10||agreement<2)return;
        const corners=lines.map((line,i)=>intersection(lines.at(i-1),line));
        if(corners.some(([x,y])=>!Number.isFinite(x+y)||x<0||x>w||y<0||y>h))return;
        const quad=corners.map(([x,y])=>[x/w,y/h]);
        if(!validCorners(quad))return;
        // A screenshot with a colored heading can look like a white rectangle.
        // Three sides flush with the frame give too little evidence for a crop.
        const [tl,tr,br,bl]=quad;
        const gaps=[Math.max(tl[1],tr[1]),1-Math.min(tr[0],br[0]),
            1-Math.min(br[1],bl[1]),Math.max(bl[0],tl[0])];
        if(gaps.filter(g=>g<.015).length>=3)return;
        const coverage=area(quad);
        if(coverage<.055||coverage>.985)return;
        const score=Math.sqrt(coverage)*support*(.65+.35*Math.min(1,contrast/60))*(agreement===4?1:.86);
        if(score>bestScore){bestScore=score;best=quad;}
    }
    const cut=threshold(hist,(w-2)*(h-2)),mask=new Uint8Array(size);
    const levels=new Set([cut,Math.round((cut+max)/2),Math.round(max-.16*(max-min)),Math.round(max-.35*(max-min))]);
    for(const t of levels){
        // Each pass starts with a fresh mask; its one-pixel frame stays empty.
        for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++)mask[i]=blur[i]>t?1:0;
        components(mask,w,h,false,consider);
        if(t===cut){
            for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++)mask[i]=blur[i]<=t?1:0;
            components(mask,w,h,false,consider);
        }
    }
    for(const t of [10,24]){
        for(let y=2;y<h-2;y++)for(let x=2,i=y*w+2;x<w-2;x++,i++)
            mask[i]=Math.abs(blur[i-1]-blur[i+1])+Math.abs(blur[i+w]-blur[i-w])>=t?1:0;
        components(mask,w,h,true,consider);
    }
    return best;
}

if(typeof WorkerGlobalScope!=="undefined"&&self instanceof WorkerGlobalScope){
    self.onmessage=({data})=>{self.postMessage(findReceipt(data));};
}
