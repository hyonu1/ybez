// Receipt geometry. Points use normalized source edges, clockwise TL, TR, BR, BL.
// No DOM or application state: the same projective mapping works at any preview scale.
export const initialCorners=()=>[[.05,.05],[.95,.05],[.95,.95],[.05,.95]];

export function validCorners(q){
    if(!Array.isArray(q)||q.length!==4||!q.every(p=>Array.isArray(p)&&p.length===2&&
        p.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))return false;
    // Keep a convex, non-degenerate selection, ordered left-to-right and top-to-bottom.
    const [a,b,c,d]=q;
    if(b[0]-a[0]<.02||c[0]-d[0]<.02||d[1]-a[1]<.02||c[1]-b[1]<.02)return false;
    for(let i=0;i<4;i++){
        const [x,y]=q[i],[u,v]=q[(i+1)%4],[s,t]=q[(i+2)%4];
        const cross=(u-x)*(t-v)-(v-y)*(s-u);
        if(cross<.001||cross<.025*Math.hypot(u-x,v-y)*Math.hypot(s-u,t-v))return false;
    }
    return true;
}

// Solve the unit rectangle -> source homography. Sampling backward leaves no holes.
export function projection(points,width,height){
    if(!validCorners(points)||![width,height].every(x=>Number.isInteger(x)&&x>0))
        throw new RangeError("네 점의 위치를 다시 확인해 주세요.");
    const [a,b,c,d]=points.map(([x,y])=>[x*width,y*height]);
    const length=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
    // Retain detail from the longer edge. No document size or DPI is assumed.
    const w=Math.max(length(a,b),length(d,c)),h=Math.max(length(a,d),length(b,c));
    const scale=Math.min(1,3000/Math.max(w,h));
    const x1=b[0]-c[0],x2=d[0]-c[0],x3=a[0]-b[0]+c[0]-d[0];
    const y1=b[1]-c[1],y2=d[1]-c[1],y3=a[1]-b[1]+c[1]-d[1];
    const det=x1*y2-x2*y1;
    const g=(x3*y2-x2*y3)/det,k=(x1*y3-x3*y1)/det;
    if(!Number.isFinite(g+k)||Math.min(1+g,1+k,1+g+k)<1e-6)
        throw new RangeError("선택 영역이 너무 좁아요. 네 점을 다시 맞춰 주세요.");
    return {width:Math.max(1,Math.round(w*scale)),height:Math.max(1,Math.round(h*scale)),
        matrix:[b[0]*(1+g)-a[0],d[0]*(1+k)-a[0],a[0],
                b[1]*(1+g)-a[1],d[1]*(1+k)-a[1],a[1],g,k]};
}

export async function rectify(source,output,points,signal){
    const sw=source.width,sh=source.height;
    const {width:w,height:h,matrix:[a,b,c,d,e,f,g,k]}=projection(points,sw,sh);
    const pixels=source.getContext("2d").getImageData(0,0,sw,sh).data;
    output.width=w;output.height=h;
    const ctx=output.getContext("2d");
    const strip=ctx.createImageData(w,Math.min(h,48));
    const dst=strip.data;
    let tick=performance.now();
    for(let start=0;start<h;start+=strip.height){
        if(signal?.aborted)return false;
        const rows=Math.min(h-start,strip.height);
        let pos=0;
        for(let j=0;j<rows;j++){
            const v=(start+j+.5)/h,bx=b*v+c,by=e*v+f,bz=k*v+1;
            for(let i=0;i<w;i++){
                const u=(i+.5)/w,z=1/(g*u+bz);
                // Convert edge coordinates to pixel centres before bilinear sampling.
                const x=Math.max(0,Math.min(sw-1,(a*u+bx)*z-.5));
                const y=Math.max(0,Math.min(sh-1,(d*u+by)*z-.5));
                const x0=Math.floor(x),y0=Math.floor(y),tx=x-x0,ty=y-y0;
                const p=(y0*sw+x0)*4,r=x0+1<sw?p+4:p;
                const below=y0+1<sh?sw*4:0;
                const tl=(1-tx)*(1-ty),tr=tx*(1-ty),bl=(1-tx)*ty,br=tx*ty;
                for(let n=0;n<4;n++)dst[pos++]=pixels[p+n]*tl+pixels[r+n]*tr+
                    pixels[p+below+n]*bl+pixels[r+below+n]*br;
            }
        }
        ctx.putImageData(strip,0,start,0,0,w,rows);
        if(performance.now()-tick>12&&start+rows<h){
            await new Promise(resolve=>setTimeout(resolve,0));
            tick=performance.now();
        }
    }
    return !signal?.aborted;
}
