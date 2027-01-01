const $=id=>document.getElementById(id),API="/api/dropship/admin/fulfilment", money=v=>Number.isSafeInteger(v)?"$"+(v/100).toFixed(2):"—";
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
let busy=false;
function status(message,error=false){$("status").textContent=message;$("status").className="status"+(error?" error":"");}
async function api(path=API,body){const r=await fetch(path,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},method:body?"POST":"GET",body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"Service unavailable.");return d;}
async function act(body,message){if(busy)return;busy=true;for(const b of document.querySelectorAll("button"))b.disabled=true;status("Working…");try{render(await api(API,body));status(message);}catch(e){status(e.message,true);}finally{busy=false;for(const b of document.querySelectorAll("button"))b.disabled=false;syncButtons();}}
let current;
function syncButtons(){if(!current)return;$("enable").disabled=current.enabled||current.sandboxState!=="passed";$("pause").disabled=!current.enabled;$("sandbox").disabled=current.sandboxState==="passed";$("inspect").disabled=!current.sandboxId;}
function labeled(form,name,type="text",value=""){const l=el("label",name),i=el("input");i.type=type;i.value=value;i.required=true;l.append(i);form.append(l);return i;}
function row(card,name,value){const p=el("p"),b=el("strong",name+": ");p.append(b,document.createTextNode(String(value??"—")));card.append(p);}
async function addPlan(card,o){
 const form=el("form");card.append(form);
 const line=el("p","Exact variants must match the SKU or VID written on the customer quote.");form.append(line);
 const selects=[];
 for(const item of o.items){
  const label=el("label",item.title+" × "+item.quantity),select=el("select");select.required=true;select.append(new Option("Loading variants…",""));label.append(select);form.append(label);selects.push(select);
  api("/api/dropship/admin/checkout/variants?productId="+encodeURIComponent(item.productId)).then(d=>{select.replaceChildren(new Option("Choose exact quoted variant",""));for(const v of d.variants)select.add(new Option(v.name+" · "+v.sku+" · "+v.vid,v.vid));}).catch(()=>{select.replaceChildren(new Option("Variant lookup failed — refresh",""));});
 }
 const origin=labeled(form,"Approved warehouse country (two letters)","text",o.items[0]?.warehouse||"");origin.maxLength=2;origin.pattern="[A-Za-z]{2}";
 const max=labeled(form,"Maximum supplier cost (USD, including shipping and fees)","number");max.min="0.01";max.max=((o.merchandise_minor+o.shipping_minor)*.85/100).toFixed(2);max.step="0.01";
 const label=el("label"),check=el("input");check.type="checkbox";check.required=true;label.className="check";label.append(check,document.createTextNode("I confirmed these exact variants and warehouse match the customer's approved quote, all shipping and costs are reviewed, and no separate CJ order exists. I will pay CJ manually."));form.append(label);
 const submit=el("button","Save fulfilment plan");submit.type="submit";form.append(submit);
 form.addEventListener("submit",e=>{e.preventDefault();act({action:"plan",orderId:o.order_id,vids:selects.map(s=>s.value),origin:origin.value.trim().toUpperCase(),maxCostMinor:Math.round(Number(max.value)*100),confirm:check.checked},"Fulfilment plan saved. The queue will create the CJ order after verified payment.");});
}
function render(d){
 current=d;$("controls").hidden=false;$("mode").textContent=d.enabled?"ON — automatic CJ order creation; manual supplier payment.":"OFF — no new automatic supplier submissions.";
 $("test").textContent="CJ sandbox: "+d.sandboxState.replaceAll("_"," ")+(d.sandboxId?" · "+d.sandboxId:"");$("diagnostic").textContent=d.sandboxDiagnostic||"";syncButtons();
 const root=$("orders");root.replaceChildren();
 if(!d.orders.length)root.append(el("p","No approved customer quotes yet. New orders will appear here.","muted"));
 const requested=new URL(location.href).searchParams.get("order");
 const rows=[...d.orders].sort((a,b)=>Number(b.order_id===requested)-Number(a.order_id===requested));
 for(const o of rows){
  const card=el("article",undefined,"order");card.style.borderTop="1px solid #ddd";card.style.padding="18px 0";
  card.append(el("h3","Order "+o.order_id.slice(0,8).toUpperCase()));
  row(card,"Store reference","AMT-"+o.order_id);row(card,"Customer payment",o.payment_status+" · "+(o.paypal_status||"not processed"));
  row(card,"Destination",o.destination_country);row(card,"Quoted variants",o.variant_notes);row(card,"Approved shipping",o.shipping_service);
  row(card,"Allowed supplier cost limit",money(Math.floor((o.merchandise_minor+o.shipping_minor)*.85)));
  row(card,"CJ status",o.job_status?.replaceAll("_"," ")||"Plan required");
  if(o.reason)row(card,"Action",o.reason);if(o.supplier_id)row(card,"CJ order ID",o.supplier_id);if(o.max_cost_minor)row(card,"Approved maximum",money(o.max_cost_minor));if(o.supplier_cost_minor!=null)row(card,"Supplier cost",money(o.supplier_cost_minor));if(o.tracking)row(card,"Tracking",o.tracking);
  if(o.job_status==="review_preflight"){const retry=el("button","Retry preflight checks");retry.type="button";retry.onclick=()=>act({action:"retry",orderId:o.order_id,confirm:true},"Preflight retry queued.");card.append(retry);}
  if(!o.job_status&&o.order_status==="requested"&&["quoted","created","paid"].includes(o.payment_status)&&o.items.length<=5){const prepare=el("button","Prepare fulfilment plan");prepare.type="button";prepare.onclick=()=>{prepare.remove();addPlan(card,o);};card.append(prepare);if(o.order_id===requested){prepare.remove();addPlan(card,o);}}
  else if(!o.job_status&&o.items.length>5)card.append(el("p","This order needs manual review (more than five product lines).","muted"));
  root.append(card);
 }
}
async function refresh(){try{render(await api());status("Administrator verified.");}catch(e){$("controls").hidden=true;$("orders").replaceChildren();status(e.message,true);}}
$("sandbox").onclick=()=>{if(confirm("Run one synthetic CJ sandbox order? No real money or shipment is involved."))act({action:"sandbox",confirm:true},"CJ sandbox order verified.");};
$("inspect").onclick=()=>act({action:"inspect_sandbox",confirm:true},"CJ sandbox details inspected.");
$("enable").onclick=()=>{if(confirm("Enable automatic CJ order creation after fresh PayPal verification? You will pay the supplier manually."))act({action:"enable",confirm:true},"Automatic CJ order creation enabled. Supplier payment remains manual.");};
$("pause").onclick=()=>act({action:"pause",confirm:true},"Automatic supplier submission paused. Previously submitted CJ orders are not cancelled.");
$("refresh").onclick=refresh;refresh();
