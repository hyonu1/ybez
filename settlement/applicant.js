// Only an explicit opt-in may put an applicant's name, rank and organisation on disk.
const profileKey="ybez.settlement.applicant";
const legacyKey="ybez.m06.mock";
const fields=["org","rank","name"];
function read(key){
    try{
        const value=JSON.parse(localStorage.getItem(key));
        if(value && typeof value==="object" && !Array.isArray(value))return value;
    }catch{}
    return {};
}
function write(key,obj){
    try{
        if(Object.keys(obj).length)localStorage.setItem(key,JSON.stringify(obj));
        else localStorage.removeItem(key);
        return true;
    }catch{return false;}
}
export function applicant(d){
    return Object.fromEntries(fields.map(k=>[k,typeof d[k]==="string"?d[k]:""]));
}
function strip(profile){
    for(const key of fields)delete profile[key];
    delete profile.rememberApplicant;
    return profile;
}
function prefs(p){
    return p.driverChoices && typeof p.driverChoices==="object" && !Array.isArray(p.driverChoices)?p.driverChoices:{};
}
// Older driver preferences used JSON.stringify([org,name]) as the actual property name.
// Match the existing choices locally, without keeping that clear-text identifier.
function driverSalt(){
    return Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
}
async function driverId(key,salt){
    const input=new TextEncoder().encode(salt+":"+key);
    const result=await crypto.subtle.digest("SHA-256",input);
    return "v1:"+Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,"0")).join("");
}
const volatileDrivers=Object.create(null);
async function migrate(){
    const legacy=read(legacyKey);
    if(fields.some(k=>k in legacy))write(legacyKey,strip(legacy));
    const old=read(profileKey);
    const keys=Object.keys(prefs(old)).filter(k=>k.startsWith("["));
    if(old.rememberApplicant!==true && fields.some(k=>k in old)){
        strip(old);
        write(profileKey,old);
    }
    if(!keys.length)return;
    const salt=old.driverSalt||driverSalt();
    const ids=await Promise.all(keys.map(k=>driverId(k,salt).catch(()=>null)));
    const current=read(profileKey);
    if(current.driverSalt && current.driverSalt!==salt)return migrate();
    const choices=prefs(current);
    keys.forEach((k,i)=>{
        if(!(k in choices))return;
        if(ids[i])choices[ids[i]]=choices[k];
        else volatileDrivers[k]=choices[k];
        delete choices[k];
    });
    current.driverSalt=salt;
    if(!write(profileKey,current)){
        // A full store may fit the old clear-text key but not the longer digest.
        // Keep the choice in this document, and only shrink the stored record.
        const smaller=read(profileKey);
        const raw=prefs(smaller);
        for(const k of keys){
            if(!(k in raw))continue;
            volatileDrivers[k]=raw[k];
            delete raw[k];
        }
        write(profileKey,smaller);
    }
}
await migrate();
export function readProfile(){
    const p=read(profileKey);
    return {...applicant(p.rememberApplicant===true?p:{}),
        ranks:Array.isArray(p.ranks)?p.ranks.filter(v=>typeof v==="string"&&v.trim()):[],
        driverChoices:{...volatileDrivers}};
}
export async function loadDriver(key){
    const p=read(profileKey);
    if(!p.driverSalt || !crypto.subtle)return;
    return prefs(p)[await driverId(key,p.driverSalt)];
}
export async function storeDriver(key,checked){
    const p=read(profileKey);
    if(p.rememberApplicant!==true || !crypto.subtle)return;
    const salt=p.driverSalt||driverSalt();
    const id=await driverId(key,salt);
    const current=read(profileKey);
    if(current.rememberApplicant!==true || (current.driverSalt && current.driverSalt!==salt))return;
    if(prefs(current)[id]===checked)return;
    write(profileKey,{...current,driverSalt:salt,driverChoices:{...prefs(current),[id]:checked}});
}
export function rememberApplicant(key,value){
    if(!fields.includes(key))return;
    const p=read(profileKey);
    if(p.rememberApplicant===true && p[key]!==value.trim()){
        p[key]=value.trim();
        if(!write(profileKey,p))window.dispatchEvent(new Event("ybez:storage-error"));
    }
}
export function useApplicantSync(change){
    const callback=window.React.useRef(change);
    callback.current=change;
    const [checked,setChecked]=window.React.useState(()=>read(profileKey).rememberApplicant===true);
    const [error,setError]=window.React.useState("");
    window.React.useEffect(()=>{
        function update(e){
            if(e.key!==profileKey && e.key!==null)return;
            const p=read(profileKey);
            const enabled=p.rememberApplicant===true;
            setChecked(enabled);
            setError("");
            // Turning off storage must not erase a draft in another open tab.
            if(enabled)callback.current(applicant(p));
        }
        const failed=()=>setError("신청인 정보 저장 실패 · 브라우저 설정을 확인하세요.");
        window.addEventListener("storage",update);
        window.addEventListener("ybez:storage-error",failed);
        return ()=>{
            window.removeEventListener("storage",update);
            window.removeEventListener("ybez:storage-error",failed);
        };
    },[]);
    return d=>h("div",{className:"st-opt-row"},
        h("label",{className:"st-opt"},"신청인 정보 저장",
            h("input",{type:"checkbox",autoComplete:"off",checked,onChange:e=>{
                const on=e.target.checked,p=read(profileKey);
                if(on)Object.assign(p,applicant(d),{rememberApplicant:true});
                else strip(p);
                if(!write(profileKey,p)){
                    setError(on?"신청인 정보를 저장할 수 없습니다.":"삭제 실패 · 브라우저에서 사이트 데이터를 지워 주세요.");
                    return;
                }
                setError("");setChecked(on);
            }})),
        error&&h("small",{role:"alert"},error));
}
export function Author(){
    return h("small",{className:"st-author"},"I'm 현우 ",h("span",null,"|")," 우수영초등학교");
}

// Only the display flag is shared across tabs. Never put applicant data in a cookie.
const noticeKey="ybez_notice_seen";
let seen=false;
function noticeSeen(){
    if(seen)return true;
    try{if(document.cookie.split(/;\s*/).includes(noticeKey+"=1"))return true;}catch{}
    try{return sessionStorage.getItem(noticeKey)==="1";}catch{return false;}
}
export const privacyCopy={
    processing:"작성 내용과 증빙은 이 기기에서만 처리되며",
    access:"운영자가 열람·수집하지 않습니다.",
    personal:"개인 기기 사용을 권장하며, ",
    setting:"「신청인 정보 저장」을 해제하세요"
};
export function PrivacyNotice(){
    const dialog=window.React.useRef(null);
    window.React.useLayoutEffect(()=>{
        if(noticeSeen())return;
        const el=dialog.current;
        el.showModal();
        try{
            document.cookie=noticeKey+"=1; Path=/; SameSite=Strict"+(location.protocol==="https:"?"; Secure":"");
        }catch{}
        if(!noticeSeen())try{sessionStorage.setItem(noticeKey,"1");}catch{}
        seen=true;
        const timer=setTimeout(()=>el.close(),5000);
        const cancel=()=>clearTimeout(timer);
        el.addEventListener("close",cancel,{once:true});
        return ()=>{cancel();el.removeEventListener("close",cancel);if(el.open)el.close();};
    },[]);
    return h("dialog",{className:"st-privacy",ref:dialog,"aria-label":"개인정보 보호 안내",onCancel:e=>e.stopPropagation()},
        h("p",null,privacyCopy.processing,h("br"),privacyCopy.access),
        h("p",null,privacyCopy.personal,
            h("span",{className:"public-device"},"공용기기에서는",h("br"),privacyCopy.setting)),
        h("button",{type:"button",onClick:()=>dialog.current.close()},"확인"),
        h("div",{className:"timer","aria-hidden":true},h("div")));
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

