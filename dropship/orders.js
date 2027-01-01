const $=id=>document.getElementById(id),base="/api/dropship/admin/orders";
const labels={all:"All orders",requested:"Requested orders",processing:"In fulfilment",fulfilled:"Fulfilled orders",cancelled:"Cancelled orders"};
let filter="all",page=1,loading=false,editing=false,epoch=0,authorized=false;
const money=n=>"$"+(Number(n)/100).toFixed(2);
const date=n=>n?new Date(n).toLocaleString():"—";
const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
function status(message,error=false){$("load-status").textContent=message;$("load-status").classList.toggle("error",error);}
function clearSensitive(){authorized=false;$("automation-state").textContent="Sign in to see automation status.";$("automation-reviews").replaceChildren();for(const s of ["requested","processing","fulfilled","cancelled"])$(s).textContent="—";$("orders").replaceChildren(el("p","Sign in to view orders.","empty"));$("previous").disabled=true;$("next").disabled=true;$("page").textContent="—";}
async function request(path="",options={}){
  const response=await fetch(base+path,{credentials:"same-origin",headers:{"Content-Type":"application/json",Accept:"application/json"},cache:"no-store",...options});
  const data=await response.json().catch(()=>({error:"Order API not connected yet."}));
  if(!response.ok||!data.ok){const error=new Error(data.error||"Request failed.");error.httpStatus=response.status;throw error;}
  return data;
}
function setFilter(value){filter=value;page=1;editing=false;$("list-title").textContent=labels[value];for(const b of document.querySelectorAll("[data-filter]"))b.setAttribute("aria-pressed",String(b.dataset.filter===filter));load(true);}
function details(parent,label,text){const row=el("p"),name=el("strong",label+": ");row.append(name,document.createTextNode(String(text||"Not provided")));parent.append(row);}
async function update(order,to,extra={}){
  if(!authorized)return;
  const ticket=++epoch;editing=true;
  $("refresh").disabled=true;
  const controls=[...$("orders").querySelectorAll("button")];controls.forEach(b=>b.disabled=true);
  try{
    const result=await request("/"+encodeURIComponent(order.id),{method:"PATCH",body:JSON.stringify({status:to,expectedStatus:order.status,...extra})});
    if(ticket!==epoch)return;
    status(result.message||"Status recorded.");
    editing=false;await load(true);
  }catch(e){if(e.httpStatus===401)clearSensitive();status(e.message,true);editing=false;await load(true);}
  finally{controls.forEach(b=>b.disabled=false);$("refresh").disabled=false;}
}
function render(orders){
  const root=$("orders");root.replaceChildren();
  if(!orders.length){root.append(el("p","No "+(filter==="all"?"orders":labels[filter].toLowerCase())+" yet.","empty"));return;}
  for(const order of orders){
    const card=el("article",undefined,"order");
    const top=el("div",undefined,"top");top.append(el("h3","Order "+order.id),el("span",labels[order.status],"pill "+order.status));card.append(top);
    const information=el("div",undefined,"details");
    details(information,"Requested",date(order.created_at));details(information,"Customer",order.customer_name);details(information,"Account email",order.customer_email);details(information,"Destination",order.destination_country);details(information,"City / postal area",order.delivery_city);details(information,"Product preferences",order.option_notes);
    const itemList=el("ul",undefined,"items");for(const item of order.items){const line=el("li",item.title+" × "+item.quantity+" • "+money(item.lineMinor));line.append(el("div","SKU: "+(item.sku||"Not listed")+" · CJ ID: "+item.cjProductId+" · Listed warehouse: "+(item.warehouse||"Not confirmed")+" · "+money(item.unitMinor)+" per unit","meta"));itemList.append(line);}
    const price=el("p","Merchandise estimate: "+money(order.item_total_minor)+" USD. Shipping and taxes not included.","badge");
    card.append(information,itemList,price,el("p",order.payment_status?"Live payment: "+order.payment_status+" · "+money(order.payment_total_minor)+" · "+(order.paypal_status||"Awaiting customer approval"):"Payment: not recorded. Never fulfil without verified payment.","warn"));
    const payLink=el("a","Review live payment & delivery details");payLink.href="/payments/live-admin?order="+encodeURIComponent(order.id);card.append(payLink);
    const verifiedLive=order.paymentCollected&&order.payment_verified_at>Date.now()-600000;
    if(order.discount_status&&order.status!=="cancelled"){
      const reward=el("p",undefined,"warn");
      if(order.discount_status==="requested")reward.append(document.createTextNode("Pending reward discount. Review before processing. "));
      else if(order.discount_status==="approved")reward.append(document.createTextNode("Approved reward discount: "+money(order.discount_minor)+" · Final net merchandise quote: "+money(order.discount_quote_minor-order.discount_minor)+". Apply once before payment. "));
      else reward.append(document.createTextNode("Reward discount: "+order.discount_status+". "));
      const link=el("a","Review rewards");link.href="/dropship/rewards-admin.html";reward.append(link);card.append(reward);
    }
    if(order.fulfilled_at){details(card,"Fulfilled",date(order.fulfilled_at));details(card,"Fulfilment reference",order.fulfillment_reference);}
    if(order.updated_at!==order.created_at)details(card,"Last updated",date(order.updated_at));
    const actions=el("div",undefined,"actions");
    if(order.status==="requested"&&order.discount_status!=="requested"&&(!order.payment_status||verifiedLive)){
      const start=el("button","Start manual fulfilment");start.type="button";start.addEventListener("click",()=>{if(order.payment_status||window.confirm("Confirm that funds have actually settled outside this website before fulfilment."))update(order,"processing");});actions.append(start);
    }
    if(["requested","processing"].includes(order.status)&&(!order.payment_status||order.payment_status==="quoted"||order.payment_status==="closed")){
      const cancel=el("button","Cancel request","secondary");cancel.type="button";cancel.addEventListener("click",()=>{if(window.confirm("Record this request as cancelled? This does not send a cancellation message or refund."))update(order,"cancelled");});actions.append(cancel);
    }
    if(order.status==="processing"&&order.discount_status!=="requested"&&(!order.payment_status||verifiedLive)){
      const form=el("form",undefined,"fulfillment");const label=el("label","Fulfilment reference or tracking number");const ref=el("input");ref.type="text";ref.required=true;ref.maxLength=200;ref.placeholder="Actual fulfilment reference";label.append(ref);
      const confirmLabel=el("label"),verify=el("input");verify.type="checkbox";verify.required=true;confirmLabel.append(verify,document.createTextNode(" I confirm this order has actually been fulfilled outside this dashboard."));
      const submit=el("button","Mark fulfilled");submit.type="submit";form.append(label,confirmLabel,submit);
      form.addEventListener("input",()=>{editing=true;});form.addEventListener("submit",event=>{event.preventDefault();if(verify.checked&&ref.value.trim())update(order,"fulfilled",{confirmFulfilled:true,fulfillmentReference:ref.value.trim()});});
      actions.append(form);
    }
    card.append(actions);root.append(card);
  }
}
async function loadAutomation(ticket){
  try{
    const r=await fetch("/api/dropship/admin/automation",{credentials:"same-origin",headers:{Accept:"application/json"},cache:"no-store"});
    const data=await r.json();
    if(ticket!==epoch)return;
    if(!r.ok||!data.ok)throw Error(data.error||"Automation API not deployed.");
    const h=data.health,age=h?.finished_at?Date.now()-h.finished_at:Infinity;
    const last=h?.state==="running"&&Date.now()-h.started_at<360000?"Review running":h?.state==="ok"&&age<720000?"Review active":h?.state==="error"?"Last run failed — inspect Worker":"No recent successful run — check Worker deployment";
    $("automation-state").textContent=last+" · "+data.pending+" awaiting intake review · CJ order creation "+(data.liveFulfilmentEnabled?"ON (manual CJ payment)":"OFF")+" · Sandbox auto-capture "+(data.sandboxAutoCapture?"ON":"OFF")+(h?.finished_at?" · Last run "+date(h.finished_at):"");
    const list=$("automation-reviews");list.replaceChildren();
    if(data.reviews.length){
      list.append(el("h3","Reviewed requests (latest 50)"));
      for(const review of data.reviews){
        const block=el("article",undefined,"order");
        block.append(el("strong","Order "+review.order_id),el("p",review.reason,"warn"),el("p","Reviewed "+date(review.reviewed_at),"meta"));list.append(block);
      }
    }
  }catch(e){if(ticket!==epoch)return;$("automation-state").textContent=e.message;$("automation-reviews").replaceChildren();}
}
async function load(force=false){
  if((loading||editing)&&!force)return;
  const ticket=++epoch;loading=true;
  try{
    const data=await request("?"+new URLSearchParams({status:filter,page:String(page)}));
    if(ticket!==epoch)return;
    authorized=true;
    for(const s of ["requested","processing","fulfilled","cancelled"])$(s).textContent=String(data.counts[s]);
    const lastPage=Math.max(1,Math.ceil(data.matched/data.pageSize));
    if(page>lastPage){page=lastPage;loading=false;return load(true);}
    $("page").textContent="Page "+page+" of "+lastPage+" · "+data.matched+" requests";
    $("previous").disabled=page<=1;$("next").disabled=page>=lastPage;
    render(data.orders);
    await loadAutomation(ticket);
    if(ticket!==epoch)return;
    status("Orders up to date · "+new Date().toLocaleTimeString()+" · Automatic refresh every 30 seconds.");
  }catch(e){if(ticket!==epoch)return;clearSensitive();status(e.message,true);}
  finally{if(ticket===epoch)loading=false;}
}
for(const b of document.querySelectorAll("[data-filter]"))b.addEventListener("click",()=>setFilter(b.dataset.filter));
$("refresh").addEventListener("click",()=>{editing=false;load(true);});
$("previous").addEventListener("click",()=>{if(page>1){page--;editing=false;load(true);}});
$("next").addEventListener("click",()=>{page++;editing=false;load(true);});
setInterval(()=>{if(!document.hidden&&!editing)load();},30000);
window.addEventListener("focus",()=>{if(!editing)load();});
load();


