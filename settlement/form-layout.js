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
