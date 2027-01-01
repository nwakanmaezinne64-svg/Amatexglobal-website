"use strict";
const $=id=>document.getElementById(id);
const API="/api/dropship/rewards";
let mode="login", data=null;
const params=new URLSearchParams(location.search), raw=params.get("ref")||"";
let pending=/^[a-f0-9]{16}$/i.test(raw)?raw.toUpperCase():"";
function status(message,error=false){$("message").textContent=message;$("message").classList.toggle("error",error);}
async function request(path,body){
  const res=await fetch(path,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const d=await res.json().catch(()=>({}));
  if(!res.ok){const e=new Error(d.error||"Service unavailable. Try again.");e.status=res.status;throw e;}
  return d;
}
function showMode(next){
  mode=next;const reg=next==="register";
  $("name-field").hidden=!reg;$("name").required=reg;$("password").minLength=reg?12:1;
  $("password").autocomplete=reg?"new-password":"current-password";
  $("account-title").textContent=reg?"Create your AmatexGlobal account":"Sign in to your store rewards";
  $("account-submit").textContent=reg?"Create account":"Sign in";
}
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
function add(tag,text,parent){const e=document.createElement(tag);e.textContent=text||"";parent.append(e);return e;}
function maxDiscount(){
  const order=data?.orders?.find(o=>o.id===$("discount-order").value);
  return order?Math.min(Math.floor(data.availablePoints/100)*100,Math.floor(order.item_total_minor/1000)*100):0;
}
function updateLimit(){
  const max=maxDiscount(), field=$("discount-points");
  field.max=max;field.value=max>=100?Math.min(max,Math.max(100,Number(field.value)||100)):100;
  $("discount-estimate").textContent=max>=100?"Maximum on this order: "+money(max)+" ("+max+" points). Final discount is reviewed before payment.":"There are not enough available points for this order.";
  $("discount-form").querySelector("button").disabled=max<100;
}
function renderDiscounts(d){
  $("discount-panel").hidden=!d.redemptionEnabled;
  if(!d.redemptionEnabled)return;
  $("available-points").textContent=d.availablePoints;$("committed-points").textContent=d.committedPoints;
  $("deficit").hidden=!d.deficitPoints;$("deficit").textContent=d.deficitPoints?"A reversal caused a "+d.deficitPoints+"-point deficit. Future points restore eligibility.":"";
  const orders=d.orders||[];
  $("discount-form").hidden=d.availablePoints<100||!orders.length;
  $("discount-note").textContent=d.availablePoints<100?"You need at least 100 available points.":!orders.length?"Submit an unpaid order request of at least $10 in the store to request a discount.":"Choose an unpaid order below.";
  const select=$("discount-order");select.replaceChildren();
  for(const order of orders){const opt=add("option",order.id+" · "+money(order.item_total_minor),select);opt.value=order.id;}
  updateLimit();
  const history=$("discount-history");history.replaceChildren();
  if(!(d.redemptions||[]).length)add("p","No discount requests yet.",history);
  for(const r of d.redemptions||[]){
    const row=add("article","",history);row.className="order";
    const state=r.order_status==="cancelled"?"Order cancelled — points released":r.status==="approved"?"Approved — applied manually to final quote":r.status==="requested"?"Pending review":r.status==="withdrawn"?"Withdrawn":"Declined";
    add("p",r.order_id+" · "+money(r.points)+" ("+r.points+" points) · "+state,row);
    if(r.quote_minor&&r.status==="approved"&&r.order_status!=="cancelled")add("p","Approved merchandise quote after discount: "+money(r.quote_minor-r.points),row);
    if(r.decision_note)add("p",r.decision_note,row).className="muted";
    if(r.status==="requested"&&r.order_status!=="cancelled"){
      const btn=add("button","Withdraw pending request",row);btn.className="secondary";btn.type="button";
      btn.onclick=async()=>{btn.disabled=true;try{render(await request(API,{action:"withdrawDiscount",orderId:r.order_id}));status("Discount request withdrawn. Points released.");}catch(e){status(e.message,true);}finally{btn.disabled=false;}};
    }
  }
}
function render(d){
  data=d;$("account").hidden=true;$("dashboard").hidden=false;
  for(const [id,key] of Object.entries({"points":"points","purchase-points":"loyaltyPoints","referral-points":"referralPoints","purchase-count":"qualifiedOrders","ref-count":"referrals","qualified-count":"qualifiedReferrals","tier":"tier"}))$(id).textContent=d[key];
  $("tier-progress").max=d.nextTierAt||1500;$("tier-progress").value=Math.min(d.points,d.nextTierAt||1500);
  $("tier-next").textContent=d.nextTier?Math.max(0,d.nextTierAt-d.points)+" points to "+d.nextTier:"Highest loyalty tier reached";
  $("join-rewards").hidden=Boolean(d.code);$("invite").hidden=!d.code;
  if(d.code){
    const link=new URL("/dropship/rewards.html",location.origin);link.searchParams.set("ref",d.code);
    $("ref-link").value=link.toString();$("whatsapp").href="https://wa.me/?text="+encodeURIComponent("Shop at AmatexGlobal Store! Use my referral link before your first order request. Get 50 bonus points after your first qualified purchase, plus 1 point for each verified USD of merchandise. Save your points for eligible store discounts (approval required). Join here: "+link.toString());
  }
  $("claim-form").hidden=!d.canClaim;
  if(d.canClaim&&pending)$("code").value=pending;
  renderDiscounts(d);
  $("claim-info").textContent=d.referralClaimed?"A referral code is already linked to your account.":d.canClaim?"Link your friend's code before submitting your first order request.":"A referral can only be linked before your first order request.";
}
async function load(){
  try{const d=await request(API);render(d);status(pending&&d.canClaim?"You were invited! Confirm the referral code below before your first order.":"Your rewards are up to date.");}
  catch(e){$("dashboard").hidden=true;if(e.status===401){$("account").hidden=false;showMode(pending?"register":"login");status(pending?"You received a referral invitation. Create an account or sign in to link it.":"Sign in to view your rewards.");}else status(e.message,true);}
}
$("sign-in-mode").onclick=()=>showMode("login");$("join-mode").onclick=()=>showMode("register");
$("account-form").onsubmit=async e=>{
  e.preventDefault();const btn=$("account-submit");btn.disabled=true;
  try{const payload={email:$("email").value.trim(),password:$("password").value};if(mode==="register")payload.fullName=$("name").value.trim();
    await request(mode==="register"?"/api/register":"/api/login",payload);$("password").value="";await load();
  }catch(e){status(e.message,true);}finally{btn.disabled=false;}
};
$("join-rewards").onclick=async()=>{const btn=$("join-rewards");btn.disabled=true;try{render(await request(API,{action:"join"}));status("Your unique referral link is ready.");}catch(e){status(e.message,true);}finally{btn.disabled=false;}};
$("claim-form").onsubmit=async e=>{e.preventDefault();const btn=e.currentTarget.querySelector("button");btn.disabled=true;try{render(await request(API,{action:"claim",code:$("code").value.trim()}));pending="";status("Referral linked. Points become eligible only after a verified qualified purchase.");}catch(e){status(e.message,true);}finally{btn.disabled=false;}};
$("copy").onclick=async()=>{const field=$("ref-link");try{await navigator.clipboard.writeText(field.value);status("Referral link copied.");}catch{field.focus();field.select();status("Select and copy your referral link.");}};
$("discount-order").onchange=updateLimit;
$("discount-form").onsubmit=async e=>{
  e.preventDefault();const btn=e.currentTarget.querySelector("button"),points=Number($("discount-points").value);btn.disabled=true;
  try{render(await request(API,{action:"redeem",orderId:$("discount-order").value,points}));status("Discount requested. Points reserved pending approval; no payment taken.");}
  catch(e){status(e.message,true);btn.disabled=false;}
};
load();
