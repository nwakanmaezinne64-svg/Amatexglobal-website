"use strict";
const $=id=>document.getElementById(id),admin=location.pathname.includes("wallet-admin"),api="/api/dropship/"+(admin?"admin/":"")+"wallet";
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format((Number(n)||0)/100);
const cents=s=>Math.round(Number(s)*100),date=n=>new Date(n).toLocaleString();
const modes={two_percent:"Up to 2% of net merchandise, maximum $2 per referral",one_percent:"Up to 1% of net merchandise, maximum $1 per referral",manual:"Administrator determines each amount within the profit limits"};
let cp=1,wp=1,busy=false,idempotency=null;
function el(tag,text,parent,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;if(parent)parent.append(node);return node;}
function status(text,error=false){$("status").textContent=text;$("status").classList.toggle("error",error);}
function button(parent,label,action,cls="secondary"){const b=el("button",label,parent,cls);b.type="button";b.addEventListener("click",action);return b;}
function input(parent,label,type="number"){const l=el("label",label,parent),i=el("input",undefined,l);i.type=type;i.required=true;if(type==="number"){i.step="0.01";i.min="0.01";}return i;}
function check(parent,label){const l=el("label",undefined,parent,"check"),i=el("input",undefined,l);i.type="checkbox";i.required=true;l.append(document.createTextNode(label));return i;}
function empty(root,msg){root.replaceChildren();if(msg)el("p",msg,root,"muted");}
async function request(body){
  if(busy)return;busy=true;status(body?"Submitting…":"Loading wallet…");
  try{
    const res=await fetch(api+"?creditsPage="+cp+"&withdrawalsPage="+wp,{cache:"no-store",credentials:"same-origin",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
    const d=await res.json();
    if(!res.ok||!d.ok){
      if(res.status===401){$("dashboard").hidden=true;if($("signin"))$("signin").hidden=false;}
      throw new Error(d.error||"Wallet unavailable.");
    }
    $("dashboard").hidden=false;if($("signin"))$("signin").hidden=true;
    for(const key of ["funded","held","paid"])$(key).textContent=money(d[key+"Minor"]);
    $("policy").textContent=d.policy?modes[d.policy.mode]+". Funded credits only; maximum 20% of verified contribution profit, with at least 15% post-commission margin.":"Cash commission policy awaits administrator activation. No cash commissions are promised.";
    if(admin)renderAdmin(d);else renderCustomer(d);
    status(body?"Wallet updated. No automatic transfer was made.":"Wallet up to date.");
    if(body?.action==="withdraw"){idempotency=null;$("withdraw").reset();}
  }catch(e){status(e.message,true);}finally{busy=false;}
}
function renderCustomer(d){
  $("available").textContent=money(d.availableMinor);
  $("deficit").textContent=d.deficitMinor?"Reversed credits exceed remaining balance by "+money(d.deficitMinor)+". Further withdrawals are blocked.":"";
  $("withdraw").hidden=d.availableMinor<d.minimumMinor;
  $("withdraw-note").textContent=d.availableMinor<d.minimumMinor?"You need at least $5.00 in available funded earnings to request a payout.":"Choose an amount up to "+money(d.availableMinor)+".";
  $("amount").max=(d.availableMinor/100).toFixed(2);
  let root=$("withdrawals");empty(root,!d.withdrawals.length?"No withdrawal requests yet.":null);
  for(const w of d.withdrawals){const row=el("div",undefined,root,"order");el("strong",money(w.amount_minor)+" · "+w.status,row);el("p",date(w.requested_at)+" · "+w.method.replace("_"," "),row,"muted");if(w.note)el("p",w.note,row);if(w.status==="requested")button(row,"Cancel request",()=>{if(confirm("Cancel this withdrawal request?"))request({action:"cancel",id:w.id});});}
  root=$("credits");empty(root,!d.credits.length?"No funded cash commissions yet.":null);
  for(const c of d.credits){const row=el("div",undefined,root,"order");el("strong",money(c.amount_minor)+(c.reversed_at?" · Reversed":" · Funded"),row);el("p",date(c.funded_at)+" · Order "+c.order_id,row,"muted");}
}
function renderAdmin(d){
  $("enable").hidden=Boolean(d.policy);
  let root=$("candidates");empty(root,!d.candidates.length?"No eligible uncredited referral sales yet.":null);
  for(const c of d.candidates){
    const row=el("div",undefined,root,"order");el("h3",money(c.merchandise_minor)+" verified net merchandise",row);el("p","Order "+c.order_id+" · Referrer "+c.referrer_id,row,"muted");
    if(!d.policy){el("p","Enable the commission policy before funding credits.",row);continue;}
    const form=el("form",undefined,row),cost=input(form,"Complete actual cost (USD)"),amount=input(form,"Commission to credit (USD)"),confirmed=check(form,"I verified the referral and sale, included all costs and rewards, and reserved sufficient real funds for this commission.");
    const b=el("button","Credit funded commission",form);b.type="submit";
    form.addEventListener("submit",e=>{e.preventDefault();request({action:"credit",orderId:c.order_id,costMinor:cents(cost.value),amountMinor:cents(amount.value),confirmFunded:confirmed.checked});});
  }
  root=$("withdrawals");empty(root,!d.withdrawals.length?"No withdrawal requests yet.":null);
  for(const w of d.withdrawals){
    const row=el("div",undefined,root,"order");el("h3",money(w.amount_minor)+" · "+w.status,row);el("p",w.member_email+" · "+w.method.replace("_"," ")+" · "+date(w.requested_at),row);
    el("p","Reference "+w.id,row,"muted");if(w.payout_reference)el("p","External transaction: "+w.payout_reference,row);if(w.note)el("p",w.note,row);
    if(["requested","approved"].includes(w.status)){
      el("p",w.available_minor<0?"STOP: balance deficit. Do not send payment.":"Ledger balance covers reserved withdrawals. Verify real funds and recipient separately.",row,w.available_minor<0?"error":"muted");
      if(w.status==="requested"&&w.available_minor>=0)button(row,"Approve withdrawal",()=>{if(confirm("Confirm verified recipient, supported payout method and reserved funding. This approval does not pay."))request({action:"approve",id:w.id,confirm:true});});
      if(w.status==="approved"){
        const f=el("form",undefined,row),reference=input(f,"Unique external payout reference","text"),confirmed=check(f,"I already sent the full approved amount outside this website.");
        el("button","Record completed external payout",f).type="submit";f.addEventListener("submit",e=>{e.preventDefault();request({action:"paid",id:w.id,reference:reference.value,confirmPaid:confirmed.checked});});
      }
      button(row,"Decline / release reservation",()=>{const reason=prompt("Reason (customer can see it). Do not include private payment details.");if(reason&&confirm("Confirm no external payment has been sent."))request({action:"decline",id:w.id,reason,confirmUnpaid:true});},"danger");
    }
  }
  for(const [prefix,n,total] of [["credit",cp,d.creditsTotal],["withdraw",wp,d.withdrawalsTotal]]){$(prefix+"-page").textContent="Page "+n+" of "+Math.max(1,Math.ceil(total/40));$(prefix+"-prev").disabled=n===1;$(prefix+"-next").disabled=n*40>=total;}
}
$("refresh").addEventListener("click",()=>request());
if(admin){
  $("enable").addEventListener("submit",e=>{e.preventDefault();request({action:"enable",mode:$("mode").value,confirm:$("enable-confirm").checked});});
  $("credit-prev").onclick=()=>{cp=Math.max(1,cp-1);request();};$("credit-next").onclick=()=>{cp++;request();};$("withdraw-prev").onclick=()=>{wp=Math.max(1,wp-1);request();};$("withdraw-next").onclick=()=>{wp++;request();};
}else{
  $("withdraw").addEventListener("submit",e=>{e.preventDefault();idempotency??=crypto.randomUUID();request({action:"withdraw",id:idempotency,amountMinor:cents($("amount").value),method:$("method").value,confirm:$("confirm").checked});});
}
request();
