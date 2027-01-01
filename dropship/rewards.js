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
function render(d){
  data=d;$("account").hidden=true;$("dashboard").hidden=false;
  for(const [id,key] of Object.entries({"points":"points","purchase-points":"loyaltyPoints","referral-points":"referralPoints","purchase-count":"qualifiedOrders","ref-count":"referrals","qualified-count":"qualifiedReferrals","tier":"tier"}))$(id).textContent=d[key];
  $("tier-progress").max=d.nextTierAt||1500;$("tier-progress").value=Math.min(d.points,d.nextTierAt||1500);
  $("tier-next").textContent=d.nextTier?Math.max(0,d.nextTierAt-d.points)+" points to "+d.nextTier:"Highest loyalty tier reached";
  $("join-rewards").hidden=Boolean(d.code);$("invite").hidden=!d.code;
  if(d.code){
    const link=new URL("/dropship/rewards.html",location.origin);link.searchParams.set("ref",d.code);
    $("ref-link").value=link.toString();$("whatsapp").href="https://wa.me/?text="+encodeURIComponent("Join me at AmatexGlobal Store! Link my referral code before your first order request. Rewards are points for verified purchases: "+link.toString());
  }
  $("claim-form").hidden=!d.canClaim;
  if(d.canClaim&&pending)$("code").value=pending;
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
load();
