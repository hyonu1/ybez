// Display geometry and fixed text from the approved HWPX form.
// Paper edges in millimetres. The binding changes sides on every sheet face.
export const paper = {width:210, height:297, side:20, edge:15, header:10, footer:10, binding:5};
export function pageMargins(index) {
    const top=paper.edge+paper.header+(index%2===0 ? paper.binding : 0);
    const bottom=paper.edge+paper.footer+(index%2===1 ? paper.binding : 0);
    return {top,bottom};
}
export const receiptHeading="증빙";
export const officerHeading="여비담당자 ☑";
export const glueIcon=new URL("./glue-stick.png",import.meta.url).href;

export default {
  "title": "여비 정산 신청서",
  "columns": [
    4359,
    7962,
    5841,
    4992,
    986,
    3876,
    979,
    6955,
    1625,
    3592,
    6716
  ],
  "rows": [
    [
      {
        "col": 0,
        "label": "소   속"
      },
      {
        "col": 1,
        "colSpan": 4
      },
      {
        "col": 5,
        "label": "직 급\n(직위)"
      },
      {
        "col": 6,
        "colSpan": 3
      },
      {
        "col": 9,
        "label": "성 명"
      },
      {
        "col": 10
      }
    ],
    [
      {
        "col": 0,
        "rowSpan": 2,
        "label": "출 장\n(부임)\n일 정"
      },
      {
        "col": 1,
        "label": "일  시"
      },
      {
        "col": 2,
        "colSpan": 9
      }
    ],
    [
      {
        "col": 1,
        "label": "출장(부임)지"
      },
      {
        "col": 2,
        "colSpan": 9
      }
    ],
    [
      {
        "col": 0,
        "label": "숙박비"
      },
      {
        "col": 1,
        "label": "상한액 또는 지급받은 선금"
      },
      {
        "col": 2
      },
      {
        "col": 3,
        "label": "실제\n소요액"
      },
      {
        "col": 4,
        "colSpan": 3
      },
      {
        "col": 7,
        "label": "초과지출\n사   유"
      },
      {
        "col": 8,
        "colSpan": 3
      }
    ],
    [
      {
        "col": 0,
        "label": "식 비"
      },
      {
        "col": 1,
        "label": "지급받은 금액"
      },
      {
        "col": 2
      },
      {
        "col": 3,
        "label": "실제\n소요액"
      },
      {
        "col": 4,
        "colSpan": 3
      },
      {
        "col": 7,
        "label": "초과지출\n사   유"
      },
      {
        "col": 8,
        "colSpan": 3
      }
    ],
    [
      {
        "col": 0,
        "rowSpan": 5,
        "label": "운 임"
      },
      {
        "col": 1,
        "label": "일 자"
      },
      {
        "col": 2,
        "label": "교통편"
      },
      {
        "col": 3,
        "label": "출발지"
      },
      {
        "col": 4,
        "colSpan": 3,
        "label": "도착지"
      },
      {
        "col": 7,
        "label": "등 급"
      },
      {
        "col": 8,
        "colSpan": 3,
        "label": "금 액"
      }
    ],
    [
      {
        "col": 1
      },
      {
        "col": 2
      },
      {
        "col": 3
      },
      {
        "col": 4,
        "colSpan": 3
      },
      {
        "col": 7
      },
      {
        "col": 8,
        "colSpan": 3
      }
    ],
    [
      {
        "col": 1
      },
      {
        "col": 2
      },
      {
        "col": 3
      },
      {
        "col": 4,
        "colSpan": 3
      },
      {
        "col": 7
      },
      {
        "col": 8,
        "colSpan": 3
      }
    ],
    [
      {
        "col": 1
      },
      {
        "col": 2
      },
      {
        "col": 3
      },
      {
        "col": 4,
        "colSpan": 3
      },
      {
        "col": 7
      },
      {
        "col": 8,
        "colSpan": 3
      }
    ],
    [
      {
        "col": 1
      },
      {
        "col": 2
      },
      {
        "col": 3
      },
      {
        "col": 4,
        "colSpan": 3
      },
      {
        "col": 7
      },
      {
        "col": 8,
        "colSpan": 3
      }
    ]
  ],
  "declaration": "｢공무원여비규정｣ 제16조 제1항·제2항에 의하여 관계서류를 첨부하여 위와 같이 여비의 정산을 신청합니다.",
  "footnotes": [
    "※ 정산하는 여비항목 중 식비와 준비금은 국외여행에 한하며, 숙박비는 국내여행에 한함(국외여행의 숙박비는 별지 제7호서식 사용)",
    "※ 정산하는 여비항목 중 운임은 국내여행에 한함. 다만, 국내․외 항공운임은 별지 제5호 서식에 의함"
  ],
  "backTitle": "증빙·여비담당자 체크"
};


// A4 body dimensions in millimetres. Keep the internal tracks for the
// applicant and expense cells, sharing the four 22 mm fare columns.
export const formWidths=[16,30,22,22,3,16,3,22,4,13,19];
export const mmUnits=mm=>Math.round(mm*7200/25.4);
export const formTracks=formWidths.map((width,i)=>{
    const start=formWidths.slice(0,i).reduce((s,w)=>s+w,0);
    return mmUnits(start+width)-mmUnits(start);
});
export function applicationSheets(count,attachments,passengers){
    const edges=pageMargins(0);
    const usable=paper.height-edges.top-edges.bottom-0.65;
    const heading=10.75, notes=12;
    const pages=[];
    let start=0;
    function sheet(size,last){
        const first=pages.length===0, headingRows=first?5:0;
        const dataRows=first?Math.max(4,size):size;
        const tableRows=headingRows+(dataRows?1+dataRows:0);
        const room=usable-(first?heading:0)-(last?notes:0);
        const footer=last ? (first?78-(dataRows-4)*23/6:78) : 0;
        const height=tableRows ? (room-footer)/tableRows : 0;
        const rowHeight=first || !last?height:Math.min(13.5,height);
        // Keep the declaration, receipt list, date and signatures together.
        const lines=2+Math.max(1,attachments)+1+1+Math.min(3,passengers);
        const space=footer-3;
        const line=last?Math.min(footer<64?5.55:6.55,space/(lines+0.9)):0;
        const font=Math.min(12,Math.floor(10*line*72/25.4/1.16)/10);
        const gap=Math.max(0,Math.min(footer<64?10:23,space-lines*line));
        const gaps=footer<64?[gap*.30,gap*.30,gap*.40]:[gap*7/23,gap*9/23,gap*7/23];
        pages.push({first,last,start,size,dataRows,headingRows,tableRows,heading,notes,
            rowHeight,footer,line,font,gaps});
        start+=size;
    }
    if(count<=10)sheet(count,true);
    else{
        sheet(Math.min(count,12),false);
        while(count-start>11)sheet(Math.min(17,count-start),false);
        sheet(count-start,true);
    }
    return pages;
}
export function applicationRows(layout,sheet){
    const rows=sheet.first ? layout.rows.slice(0,5) : [];
    if(sheet.dataRows){
        const [label,...fields]=layout.rows[5];
        rows.push([{...label,rowSpan:sheet.dataRows+1},...fields]);
        for(let i=0;i<sheet.dataRows;i++)rows.push(layout.rows[6]);
    }
    return rows;
}
