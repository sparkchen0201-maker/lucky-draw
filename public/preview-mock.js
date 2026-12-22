/* 視覺預覽用：只在瀏覽器記憶體裡跑的假後端，不連資料庫，重新整理就清空 */
(function(){
const B={docs:new Map(),sessions:new Set(['preview'])};
const rid=()=>Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2);
const docsOf=c=>[...B.docs.entries()].filter(([p])=>p.startsWith(c+'/')).map(([p,d])=>({id:p.split('/')[1],d}));
function sp(){const st=B.docs.get('meta/stage')||{};const pz=B.docs.get('prizes/'+(st.prizeId||''))||null;return{phase:st.phase||'idle',batch:st.batch??null,prizeName:pz?pz.name:null,theme:pz?pz.theme||null:null,amount:pz?pz.amount??null:null,winners:st.winners||[]}}
B.docs.set('meta/config',{title:'尾牙春酒抽獎（預覽）',sub:'畫面預覽，資料只在這個分頁'});
const F={
 adm_status:()=>({configured:true}),
 adm_login:()=>({ok:true,token:'preview'}),adm_logout:()=>({ok:true}),adm_change_code:()=>({ok:true}),adm_setup:()=>({ok:false,err:'exists'}),
 adm_list:({p_token})=>B.sessions.has(p_token)?{ok:true,docs:[...B.docs.entries()].map(([p,d])=>({col:p.split('/')[0],id:p.split('/')[1],data:JSON.parse(JSON.stringify(d))}))}:{ok:false,err:'auth'},
 adm_write:({p_token,p_ops})=>{if(!B.sessions.has(p_token))return{ok:false,err:'auth'};for(const o of p_ops){const d=JSON.parse(JSON.stringify(o.data??{}));if(o.op==='set')B.docs.set(o.path,d);else if(o.op==='update')B.docs.set(o.path,{...(B.docs.get(o.path)||{}),...d});else B.docs.delete(o.path)}return{ok:true,n:p_ops.length}},
 phone_checkin:({p_name,p_emp})=>{const L=docsOf('people').filter(x=>x.d.name===p_name||x.d.name.replace('（示範）','')===p_name).filter(x=>!p_emp||x.d.empNo===p_emp);if(!L.length)return{ok:false,err:'notfound'};if(L.length>1)return{ok:false,err:'dup'};const x=L[0];B.docs.set('people/'+x.id,{...x.d,checkedIn:true,checkedAt:Date.now()});return{ok:true,token:'ph:'+x.id}},
 phone_status:({p_token})=>{const id=String(p_token||'').slice(3),x=B.docs.get('people/'+id);if(!x)return{ok:false,err:'token'};const c=B.docs.get('meta/config')||{};return{ok:true,me:{name:x.name,empNo:x.empNo,checkedIn:!!x.checkedIn},wins:docsOf('draws').filter(d=>d.d.personId===id).map(d=>({prizeName:d.d.prizeName,amount:d.d.amount,status:d.d.status,batch:d.d.batch})),stage:sp(),cfg:{title:c.title,sub:c.sub}}},
 pub_info:()=>{const c=B.docs.get('meta/config')||{};return{title:c.title,sub:c.sub,stage:sp()}}
};
try{localStorage.setItem('lottery.adm','preview')}catch(_){}
window.supabase={createClient:()=>({rpc:async(fn,a)=>{try{return{data:F[fn]?F[fn](a||{}):null,error:null}}catch(e){return{data:null,error:{message:e.message}}}},channel:()=>{const c={on:()=>c,subscribe:()=>c,send:()=>Promise.resolve('ok')};return c}})};
window.LD_CFG={url:'https://preview.invalid',key:'preview'};window.LD_PREVIEW=true;
})();
/* 預覽專用：網址加 ?slow=4 讓大螢幕動畫放慢 4 倍，方便逐段檢查 */
(function(){const m=/[?&]slow=(\d+(?:\.\d+)?)/.exec(location.search);if(m)window.LD_SLOW=Math.min(10,Math.max(1,+m[1]))})();
