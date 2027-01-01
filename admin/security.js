"use strict";
const endpoints=[{title:"Website & member APIs",path:"/api/admin-security"},{title:"Store, marketplace & ONE APIs",path:"/api/dropship/admin/security"}];
const labels={sign_in_failed:"Failed sign-in / rejected identity",access_denied:"Access denied",rate_limited:"Rate limit reached",api_not_found:"API not found",invalid_request:"Invalid request",service_error:"Service error (not necessarily an attack)",network_blocked:"Network restriction enforced",write_paused:"Write paused",sign_in_throttled:"Password sign-in throttled"};
const $=id=>document.getElementById(id),time=t=>new Date(t).toLocaleString();
const el=(tag,text,parent,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;if(parent)parent.append(x);return x;};
function button(root,label,func,cls="secondary"){const b=el("button",label,root,cls);b.type="button";b.onclick=func;return b;}
const state=endpoints.map(e=>({...e,busy:false,root:el("section",undefined,$("services"),"panel security-service"),data:null}));
function totals(d,names){return d.counts.filter(c=>names.includes(c.category)).reduce((sum,c)=>sum+c.count,0);}
function mount(s){
  const root=s.root;root.replaceChildren();root.className="panel security-service";const header=el("div",undefined,root,"row");el("h2",s.title,header);
  if(!s.data){root.classList.add("unavailable");el("span","Not verified",header,"service-status warn");el("p",s.error||"Checking protection status…",root,"status");return;}
  const d=s.data,paused=d.pauseUntil>Date.now();
  if(paused)root.classList.add("paused");
  el("span",paused?"Writes paused":d.networkProtection?"Monitoring active":"Monitoring · source unavailable",header,"service-status "+(paused?"bad":d.networkProtection?"":"warn"));
  if(s.error)el("p",s.error,root,"status error");
  const stats=el("div",undefined,root,"stats");
  for(const [name,n] of [["Failed sign-ins / denials",totals(d,["sign_in_failed","access_denied"])],["Other signals",totals(d,["rate_limited","api_not_found","invalid_request","service_error"])],["Stopped / throttled",totals(d,["network_blocked","write_paused","sign_in_throttled"])],["Active network blocks",d.blocks.length]]){const item=el("div",undefined,stats,"stat");el("span",name,item);el("strong",String(n),item);}
  el("p","Event counts cover the last 24 hours; active blocks are current. Groups are limited under heavy traffic.",root,"muted");
  if(!d.networkProtection)el("p","Cloudflare network metadata is unavailable for this session. Event logging can continue, but you cannot create a network block from this session.",root,"status");
  const buttons=el("div",undefined,root,"control-row");
  if(paused){el("p","Protected writes paused until "+time(d.pauseUntil),root,"status error");button(buttons,"Resume protected writes",()=>confirm("Resume protected write operations for "+s.title+"?")&&request(s,{action:"resume",confirm:true}));}
  else button(buttons,"Stop protected writes (15 minutes)",()=>confirm("Pause protected API writes for "+s.title+" for 15 minutes? Customers may be unable to place orders, register, submit support requests or request withdrawals in this service. Read-only access, sign-in and security recovery remain available.")&&request(s,{action:"pause",confirm:true}),"danger");
  el("h3","Recent flagged activity",root);
  if(!d.events.length)el("p","No recorded signals in the retained log. This does not mean every threat has been detected.",root,"muted");
  const grid=el("div",undefined,root,"event-grid");
  for(const e of d.events){
    const item=el("div",undefined,grid,"event-item"),line=el("div",undefined,item,"row");el("span",labels[e.category]||"Security signal",line,"alert-title");el("span",String(e.count)+" event"+(e.count===1?"":"s"),line,"count-tag");
    el("p",e.area+" · "+time(e.lastAt),item,"muted");el("p","Network reference: "+e.network,item,"muted");
    if(e.blockedUntil>Date.now())el("p","Blocked until "+time(e.blockedUntil),item);
    if(e.canBlock)button(item,"Block network for 1 hour",()=>confirm("Block this network on protected APIs in "+s.title+" for one hour? A shared network may include legitimate customers. This is reversible.")&&request(s,{action:"block",eventId:e.id,confirm:true}),"danger");
  }
  el("h3","Active network blocks",root);if(!d.blocks.length)el("p","No active network blocks.",root,"muted");
  for(const b of d.blocks){const item=el("div",undefined,root,"event-item");el("strong","Network "+b.network,item);el("p","Expires "+time(b.untilAt),item);button(item,"Unblock network",()=>confirm("Release this network restriction in "+s.title+"?")&&request(s,{action:"unblock",blockId:b.id,confirm:true}));}
  el("h3","Administrator action history",root);if(!d.actions.length)el("p","No administrator security actions recorded.",root,"muted");
  for(const a of d.actions){const item=el("div",undefined,root,"event-item");el("strong",({block:"Network blocked",unblock:"Network unblocked",pause:"Protected writes paused",resume:"Protected writes resumed"})[a.kind]||a.kind,item);el("p",a.network+" · "+time(a.at),item,"muted");}
  if(s.busy)for(const b of root.querySelectorAll("button"))b.disabled=true;
}
async function request(s,body){
  if(s.busy)return;s.busy=true;s.error=null;mount(s);
  try{const r=await fetch(s.path,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||"Protection status not available.");s.data=data;s.error=null;}
  catch(e){s.error=e.message;s.data=null;}
  finally{s.busy=false;mount(s);$("refresh-time").textContent="Last checked "+time(Date.now());}
}
function refresh(){for(const s of state)request(s);}
$("refresh").onclick=refresh;
refresh();setInterval(()=>{if(!document.hidden&&!state.some(s=>s.busy))refresh();},30000);
