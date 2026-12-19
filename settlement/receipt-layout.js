// The editor and HWPX bitmap use the same drawing coordinates.
export const boardWidth=855,boardHeight=1500;
const limit=(value,max)=>Math.max(0,Math.min(value,max));

export function bounds(item,place=item.place){
    const sideways=place.turn%2===1;
    const width=sideways?item.h:item.w,height=sideways?item.w:item.h;
    const scale=Math.min(place.scale,boardWidth/width,boardHeight/height);
    return {x:place.x,y:place.y,w:width*scale,h:height*scale,scale};
}
export function initialPlace(item,existing,remaining){
    const count=existing.length+remaining,cols=2,rows=Math.ceil(count/cols);
    const cellW=boardWidth/cols,cellH=boardHeight/rows;
    const scale=Math.min(cellW*.96/item.w,cellH*.96/item.h);
    const occupied=existing.map(other=>bounds(other));
    // Prefer the first available half-width slot. Include the free edges of
    // previously moved receipts, without changing their position or scale.
    const gapX=boardWidth*.01,gapY=boardHeight*.02;
    const xs=[gapX,cellW+gapX,...occupied.map(r=>r.x+r.w+2*gapX)].sort((a,b)=>a-b);
    const ys=[gapY,...occupied.map(r=>r.y+r.h+gapY)].sort((a,b)=>a-b);
    for(const y of ys)for(const x of xs){
        const right=x+item.w*scale,bottom=y+item.h*scale;
        if(right>boardWidth-gapX+.001||bottom>boardHeight-gapY+.001)continue;
        if(occupied.every(r=>right<=r.x||x>=r.x+r.w||bottom<=r.y||y>=r.y+r.h))
            return {x,y,scale,turn:0};
    }
    let best,bestOverlap=Infinity;
    for(let i=0;i<rows*cols;i++){
        const x=cellW*((i%cols)+.02),y=cellH*(Math.floor(i/cols)+.02);
        let overlap=0;
        for(const r of occupied){
            const w=Math.max(0,Math.min(x+item.w*scale,r.x+r.w)-Math.max(x,r.x));
            const h=Math.max(0,Math.min(y+item.h*scale,r.y+r.h)-Math.max(y,r.y));
            overlap+=w*h;
        }
        if(overlap<bestOverlap){best={x,y,scale,turn:0};bestOverlap=overlap;}
        if(!overlap)break;
    }
    return best;
}
export function move(item,dx,dy){
    const r=bounds(item);
    return {...item.place,x:limit(r.x+dx,boardWidth-r.w),y:limit(r.y+dy,boardHeight-r.h)};
}
export function rotate(item){
    const old=bounds(item),place={...item.place,turn:(item.place.turn+1)%4},r=bounds(item,place);
    place.x=limit(old.x+(old.w-r.w)/2,boardWidth-r.w);
    place.y=limit(old.y+(old.h-r.h)/2,boardHeight-r.h);
    return place;
}
export function resize(item,corner,dx,dy){
    const r=bounds(item),west=corner.endsWith("w"),north=corner.startsWith("n");
    const anchorX=west?r.x+r.w:r.x,anchorY=north?r.y+r.h:r.y;
    const max=Math.min((west?anchorX:boardWidth-anchorX)/r.w,(north?anchorY:boardHeight-anchorY)/r.h);
    const projected=1+((west?-dx:dx)*r.w+(north?-dy:dy)*r.h)/(r.w*r.w+r.h*r.h);
    const factor=Math.min(max,Math.max(Math.min(1,40/Math.max(r.w,r.h)),projected));
    return {...item.place,scale:r.scale*factor,x:west?anchorX-r.w*factor:anchorX,y:north?anchorY-r.h*factor:anchorY};
}
