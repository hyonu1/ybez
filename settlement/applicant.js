// Keep the desktop key and its existing driver preferences. Legacy mobile
// entries are used only for fields missing from the shared profile.
const profileKey="ybez.settlement.applicant";
const legacyKey="ybez.m06.mock";
const fields=["org","rank","name"];
function read(key){
    try{return JSON.parse(localStorage.getItem(key))||{};}catch{return {};}
}
export function applicant(d){
    return Object.fromEntries(fields.map(k=>[k,typeof d[k]==="string"?d[k]:""]));
}
export function readProfile(){
    const saved=read(profileKey),legacy=applicant(read(legacyKey));
    const profile=applicant(saved);
    for(const key of fields){
        if(typeof saved[key]!=="string")profile[key]=legacy[key];
    }
    return {...profile,
        ranks:Array.isArray(saved.ranks)?saved.ranks.filter(v=>typeof v==="string"&&v.trim()):[],
        driverChoices:saved.driverChoices&&typeof saved.driverChoices==="object"&&!Array.isArray(saved.driverChoices)?saved.driverChoices:{}};
}
export function persistProfile(profile){
    try{localStorage.setItem(profileKey,JSON.stringify(profile));}catch{/* Private or restricted browser. */}
}
export function rememberApplicant(key,value){
    if(!fields.includes(key))return;
    const profile=readProfile(),text=value.trim();
    if(text!==profile[key])persistProfile({...profile,[key]:text});
}
export function useApplicantSync(change){
    const callback=window.React.useRef(change);
    callback.current=change;
    window.React.useEffect(()=>{
        function update(e){
            if(e.key===profileKey||e.key===null)callback.current(applicant(readProfile()));
        }
        window.addEventListener("storage",update);
        return ()=>window.removeEventListener("storage",update);
    },[]);
}

const {createElement:h,useRef}=window.React;
export function NewForm({reset,disabled=false}){
    const box=useRef(null);
    function dismiss(){box.current.close();}
    return h("span",{className:"st-restart"},
        h("style",null,styles),
        h("button",{type:"button",className:"st-start-over",title:"새로 작성","aria-label":"새로 작성",
            "aria-haspopup":"dialog",disabled,onClick:()=>box.current.showModal()},
            h("span",{"aria-hidden":true},h("svg",{viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",
                strokeWidth:2.5,strokeLinecap:"round",strokeLinejoin:"round"},
                h("path",{d:"M20 10A8 8 0 1 0 19 16 M20 4v6h-6"})))),
        h("dialog",{className:"st-restart-box",ref:box,"aria-labelledby":"new-form-title",
            "aria-describedby":"new-form-note",onCancel:e=>{e.stopPropagation();},
            onClick:e=>{if(e.target===box.current)dismiss();}},
            h("div",null,h("strong",{id:"new-form-title"},"새로 작성하시겠습니까?"),
                h("p",{id:"new-form-note"},"신청인 정보를 제외한 모든 내용이 초기화됩니다."),
                h("div",null,h("button",{type:"button",onClick:dismiss},"취소"),
                    h("button",{type:"button",onClick:()=>{dismiss();reset();}},"새로 작성")))));
}
const styles=`
.st-restart{display:flex;align-items:center;position:relative;flex:none;padding-left:5px;align-self:center}
.st-restart:before{content:"";position:absolute;left:0;width:1px;height:24px;background:#d6dee6}
.st-restart button.st-start-over{display:grid;place-items:center;width:44px;height:44px;min-height:0;padding:0;border:0;border-radius:50%;background:transparent;cursor:pointer;box-shadow:none}
.st-restart .st-start-over>span{box-sizing:border-box;display:grid;place-items:center;width:31px;height:31px;border-radius:50%;border:1px solid #e66c6b;
 color:#bd272b;background:linear-gradient(#fffafa,#ffe5e4);box-shadow:inset 0 2px 2px white,0 2px #ca7574,0 3px 5px #802f3429;
 transform:translateY(-1px);transition:transform .1s,box-shadow .1s}
.st-restart button.st-start-over svg{display:block;color:inherit;width:19px;height:19px;filter:drop-shadow(0 1px white)}
.st-restart button.st-start-over:focus-visible{outline:2px solid #b52834;outline-offset:-2px}
@media(hover:hover){.st-restart button.st-start-over:hover>span{border-color:#cb4043;background:linear-gradient(#fff6f6,#ffdada)}}
.st-restart button.st-start-over:active>span{transform:translateY(1px);box-shadow:inset 0 2px 4px #a42f3233;background:#ffdddd}
@media(prefers-reduced-motion:reduce){.st-restart .st-start-over>span{transition:none}}
.st-restart dialog.st-restart-box{box-sizing:border-box;position:fixed;inset:0;margin:auto;padding:0;width:min(360px,calc(100% - 32px));height:fit-content;border:0;border-radius:18px;background:white;color:#173358;text-align:left;white-space:normal;box-shadow:0 18px 60px #10264438;font:inherit}
.st-restart-box::backdrop{background:#10244075}
.st-restart-box>div{padding:23px 20px 18px}
.st-restart-box strong{font-size:18px;line-height:1.45;letter-spacing:-.04em}
.st-restart-box p{margin:9px 0 21px;font-size:15px;line-height:1.55;word-break:keep-all;color:#435875;font-weight:500;letter-spacing:-.03em}
.st-restart-box>div>div{display:flex;gap:8px}
.st-restart dialog.st-restart-box button{flex:1;height:46px;padding:0;border:0;border-radius:10px;background:#edf2fa;color:#284568;cursor:pointer;font:inherit;font-size:15px;font-weight:700}
.st-restart dialog.st-restart-box button+button{background:#bc2c34;color:white}
.st-restart dialog.st-restart-box button:active{filter:brightness(.92);box-shadow:inset 0 2px 4px #0002}
.st-restart dialog.st-restart-box button:focus-visible{outline:2px solid #1866ca;outline-offset:2px}
.draft .st-tab-line{display:flex;align-items:flex-end;margin:0 -4cqw;padding:0 1cqw 0 3.2cqw;gap:10px}
.draft .st-tab-line .tabs{margin:0;padding-inline:0;flex:1;min-width:0}
.draft .st-tab-line .st-restart{align-self:flex-end;padding:0}
.draft .st-tab-line .st-restart:before{display:none}
.draft .st-step-line{display:flex;align-items:center;background:white;margin:0 -4cqw;padding-inline:1cqw;border-bottom:1px solid #dde7f5}
.draft .st-step-line .steps{border-bottom:none;margin:0;flex:1;min-width:0;padding-inline:0;grid-template-columns:1fr 12px 1.25fr 12px .8fr 12px 1.25fr}
@container phone (max-width:374px){
 .draft .st-step-line .steps{grid-template-columns:1fr 9px 1.27fr 9px .78fr 9px 1.27fr}
 .draft .st-step-line .stepArrow svg{width:9px}
 .draft .st-step-line .steps button{font-size:13px;gap:1px}
 .draft .st-step-line .stepMark{width:10px}

}
@media print{.st-restart{display:none}}
`;

