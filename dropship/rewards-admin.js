"use strict";
const $=id=>document.getElementById(id), API="/api/dropship/admin/rewards";
let page=1,total=0,discountPage=1,discountTotal=0,loaded=false,busy=false;
function message(s,error=false){$("status").textContent=s;$("status").classList.toggle("error",error);}
function el(tag,text,parent){const node=document.createElement(tag);node.textContent=text||"";if(parent)parent.append(node);return node;}
function input(form,label,type,attrs={}){const l=el("label",label,form),field=document.createElement("input");field.type=type;Object.assign(field,attrs);l.append(field);return field;}
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
async function call(body){
  const res=await fetch(API+(body?"":"?page="+page+"&discountPage="+discountPage),{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const d=await res.json().catch(()=>({}));if(!res.ok||!d.ok)throw new Error(d.error||"Rewards service unavailable.");return d;
}
function submitForm(form,body){
  form.onsubmit=async e=>{
    e.preventDefault();if(busy)return;
    const payload=body();busy=true;const btn=form.querySelector("button");btn.disabled=true;
    try{const d=await call(payload);await load();message(d.message);}
    catch(e){message(e.message,true);}finally{busy=false;btn.disabled=false;}
  };
}
function discountRow(r){
  const article=el("article","",$("discounts"));article.className="order";
  el("h3",r.customer_name||"Customer",article);
  el("p","Order "+r.order_id+" · "+money(r.points)+" discount ("+r.points+" points) · Merchandise estimate "+money(r.item_total_minor),article).className="muted";
  const state=r.order_status==="cancelled"?"Cancelled order — points released":r.status;
  el("p","Discount: "+state+" · Order: "+r.order_status,article);
  if(r.decision_note)el("p",r.decision_note,article).className="muted";
  if(r.status==="approved"&&r.order_status!=="cancelled"){
    el("p","Apply once: "+money(r.quote_minor)+" − "+money(r.points)+" = "+money(r.quote_minor-r.points)+" net merchandise. Shipping, taxes and duties remain separate. Quoted costs: "+money(r.cost_minor),article);
  }
  if(r.order_status==="cancelled")return;
  if(r.status==="requested"&&r.order_status==="requested"){
    const form=el("form","",article);
    const quote=input(form,"Final undiscounted merchandise quote (USD)","number",{required:true,min:"0.01",max:(r.item_total_minor/100).toFixed(2),step:"0.01",value:(r.item_total_minor/100).toFixed(2)});
    const cost=input(form,"Complete attributable cost (USD)","number",{required:true,min:"0.01",step:"0.01",max:"1000000"});
    const preview=el("p","Enter quote and costs to check margin.",form);preview.className="muted";
    function calc(){const net=Number(quote.value)-r.points/100,c=Number(cost.value);preview.textContent=net>0&&c>0?"After discount: "+money(Math.round(net*100))+" · Contribution: "+money(Math.round((net-c)*100))+" · Margin: "+((net-c)*100/net).toFixed(1)+"% (minimum 15%).":"Enter quote and costs to check margin.";}
    quote.oninput=calc;cost.oninput=calc;
    const confirm=input(form,"Confirm all attributable costs are included, no other discounts, and no payment has been taken","checkbox",{required:true});
    el("button","Approve discount for final quote",form).type="submit";
    submitForm(form,()=>({action:"approveDiscount",orderId:r.order_id,quoteMinor:Math.round(Number(quote.value)*100),costMinor:Math.round(Number(cost.value)*100),confirmCosts:confirm.checked}));
  }
  if(r.status==="requested"||(r.status==="approved"&&r.order_status==="requested")){
    const form=el("form","",article),reason=input(form,"Reason to "+(r.status==="requested"?"decline":"release")+" discount","text",{required:true,minLength:4,maxLength:200});
    let confirm=null;if(r.status==="approved")confirm=input(form,"Confirm the discount has not been used in a payment or accepted quote","checkbox",{required:true});
    const btn=el("button",r.status==="requested"?"Decline & release points":"Release unused discount",form);btn.type="submit";btn.className="secondary";
    submitForm(form,()=>({action:r.status==="requested"?"rejectDiscount":"releaseDiscount",orderId:r.order_id,reason:reason.value.trim(),confirmUnused:confirm?.checked??false}));
  }
}
function row(order){
  const article=el("article","",$("orders"));article.className="order";
  el("h3",order.customer_name||"Customer",article);el("p","Order "+order.id+" · Merchandise estimate "+money(order.item_total_minor),article).className="muted";
  if(order.discount_status==="approved")el("p","Approved discount "+money(order.discount_minor)+" · Approved net merchandise "+money(order.discount_quote_minor-order.discount_minor),article);
  if(order.discount_status==="requested"){el("p","Resolve the pending discount in the section above before verifying this purchase.",article);return;}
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
    const amount=input(form,"Verified net merchandise (USD)","number",{required:true,min:"0.01",max:(Math.min(order.item_total_minor,order.discount_status==="approved"?order.discount_quote_minor-order.discount_minor:order.item_total_minor)/100).toFixed(2),step:"0.01"});
    const reference=input(form,"Payment transaction reference","text",{required:true,minLength:4,maxLength:120,autocomplete:"off"});
    const confirm=input(form,"Actual payment settled, delivery complete and return window passed (not a sandbox payment)","checkbox",{required:true});
    const button=el("button","Verify purchase for points",form);button.type="submit";
    body=()=>({action:"verify",orderId:order.id,merchandiseMinor:Math.round(Number(amount.value)*100),paymentReference:reference.value.trim(),confirmPaidDelivered:confirm.checked});
  }
  submitForm(form,body);
}
async function load(){
  $("refresh").disabled=true;
  try{const d=await call();loaded=true;total=d.total;discountTotal=d.discountTotal||0;$("discounts").replaceChildren();for(const r of d.discounts||[])discountRow(r);if(!(d.discounts||[]).length)el("p","No discount requests on this page.",$("discounts"));$("orders").replaceChildren();for(const order of d.orders)row(order);if(!d.orders.length)el("p","No fulfilled orders on this page.",$("orders"));message("Authorized. "+total+" fulfilled order(s).");}
  catch(e){loaded=false;$("discounts").replaceChildren();$("orders").replaceChildren();message(e.message,true);}
  finally{$("refresh").disabled=false;$("page").textContent=loaded?"Page "+page:"";$("previous").disabled=!loaded||page<=1;$("next").disabled=!loaded||page*40>=total;$("discount-page").textContent=loaded?"Page "+discountPage:"";$("discount-prev").disabled=!loaded||discountPage<=1;$("discount-next").disabled=!loaded||discountPage*40>=discountTotal;}
}
$("refresh").onclick=load;$("previous").onclick=()=>{if(page>1){page--;load();}};$("next").onclick=()=>{if(page*40<total){page++;load();}};$("discount-prev").onclick=()=>{if(discountPage>1){discountPage--;load();}};$("discount-next").onclick=()=>{if(discountPage*40<discountTotal){discountPage++;load();}};load();
