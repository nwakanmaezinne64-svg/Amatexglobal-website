"use strict";
const $=id=>document.getElementById(id), API="/api/dropship/admin/rewards";
let page=1,total=0,loaded=false,busy=false;
function message(s,error=false){$("status").textContent=s;$("status").classList.toggle("error",error);}
function el(tag,text,parent){const node=document.createElement(tag);node.textContent=text||"";if(parent)parent.append(node);return node;}
function input(form,label,type,attrs={}){const l=el("label",label,form),field=document.createElement("input");field.type=type;Object.assign(field,attrs);l.append(field);return field;}
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
async function call(body){
  const res=await fetch(API+(body?"":"?page="+page),{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const d=await res.json().catch(()=>({}));if(!res.ok||!d.ok)throw new Error(d.error||"Rewards service unavailable.");return d;
}
function row(order){
  const article=el("article","",$("orders"));article.className="order";
  el("h3",order.customer_name||"Customer",article);el("p","Order "+order.id+" · Merchandise estimate "+money(order.item_total_minor),article).className="muted";
  if(order.reversed_at){el("p","Reversed: "+order.reversal_reason,article);return;}
  const form=el("form","",article);
  let body;
  if(order.verified_at){
    el("p","Verified merchandise: "+money(order.merchandise_minor)+" · Reference: "+order.payment_reference,article);
    const reason=input(form,"Reversal reason","text",{required:true,minLength:4,maxLength:200});
    const confirm=input(form,"Confirm refund, chargeback or correction","checkbox",{required:true});
    const button=el("button","Reverse reward qualification",form);button.className="danger";button.type="submit";
    body=()=>({action:"reverse",orderId:order.id,reason:reason.value.trim(),confirmReverse:confirm.checked});
  }else{
    const amount=input(form,"Verified net merchandise (USD)","number",{required:true,min:"0.01",max:(order.item_total_minor/100).toFixed(2),step:"0.01"});
    const reference=input(form,"Payment transaction reference","text",{required:true,minLength:4,maxLength:120,autocomplete:"off"});
    const confirm=input(form,"Actual payment settled, delivery complete and return window passed (not a sandbox payment)","checkbox",{required:true});
    const button=el("button","Verify purchase for points",form);button.type="submit";
    body=()=>({action:"verify",orderId:order.id,merchandiseMinor:Math.round(Number(amount.value)*100),paymentReference:reference.value.trim(),confirmPaidDelivered:confirm.checked});
  }
  form.onsubmit=async e=>{
    e.preventDefault();if(busy)return;
    const payload=body();busy=true;const btn=form.querySelector("button");btn.disabled=true;
    try{const d=await call(payload);await load();message(d.message);}
    catch(e){message(e.message,true);}finally{busy=false;btn.disabled=false;}
  };
}
async function load(){
  $("refresh").disabled=true;
  try{const d=await call();loaded=true;total=d.total;$("orders").replaceChildren();for(const order of d.orders)row(order);if(!d.orders.length)el("p","No fulfilled orders on this page.",$("orders"));message("Authorized. "+total+" fulfilled order(s).");}
  catch(e){loaded=false;$("orders").replaceChildren();message(e.message,true);}
  finally{$("refresh").disabled=false;$("page").textContent=loaded?"Page "+page:"";$("previous").disabled=!loaded||page<=1;$("next").disabled=!loaded||page*40>=total;}
}
$("refresh").onclick=load;$("previous").onclick=()=>{if(page>1){page--;load();}};$("next").onclick=()=>{if(page*40<total){page++;load();}};load();
