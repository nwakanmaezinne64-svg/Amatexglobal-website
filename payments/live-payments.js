"use strict";
const $=id=>document.getElementById(id),admin=document.body.dataset.admin==="true",endpoint=admin?"/api/admin-live-payments":"/api/live-payments";
const params=new URLSearchParams(location.search),selected=params.get("order"),returnId=params.get("token"),returned=params.get("result")==="approved";
const money=n=>"$"+(Number(n)/100).toFixed(2),fmt=n=>new Date(n).toLocaleString(),state=$("status");
let busy=false,loaded=false;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
function status(s,error=false){state.textContent=s;state.classList.toggle("error",error);}
const url=endpoint+(selected?"?order="+encodeURIComponent(selected):"");
function btn(label,action,cls){const b=el("button",label,cls);b.type="button";b.addEventListener("click",action);return b;}
function input(parent,label,name,value="",opts={}){const l=el("label",label),i=el("input");i.name=name;i.value=value??"";i.required=opts.required!==false;Object.assign(i,opts);l.append(i);parent.append(l);return i;}
function checkbox(parent,description){const l=el("label",undefined,"check"),i=el("input");i.type="checkbox";i.required=true;l.append(i,document.createTextNode(description));parent.append(l);return i;}
function submit(form,label,fn){const b=el("button",label);b.type="submit";form.append(b);form.addEventListener("submit",e=>{e.preventDefault();if(!busy)fn();});}
async function api(body){const r=await fetch(url,{method:body?"POST":"GET",credentials:"same-origin",headers:{"Content-Type":"application/json",Accept:"application/json"},cache:"no-store",body:body?JSON.stringify(body):undefined});const d=await r.json().catch(()=>({error:"Payment service has not been deployed."}));if(!r.ok||!d.ok)throw Error(d.error||"Payment service unavailable.");return d;}
async function act(body,message,redirect=false){
  if(busy)return;busy=true;status("Checking request securely…");const controls=[...document.querySelectorAll("button")];controls.forEach(b=>b.disabled=true);
  try{const d=await api(body);if(redirect){const u=new URL(d.approvalUrl);if(u.protocol!=="https:"||!["www.paypal.com","paypal.com"].includes(u.hostname)||u.username||u.password||u.port)throw Error("Invalid PayPal link.");location.assign(u.href);return;}render(d);status(message);}
  catch(e){status(e.message,true);}
  finally{busy=false;controls.forEach(b=>b.disabled=false);}
}
function row(card,label,value){const p=el("p");p.append(el("strong",label+": "),document.createTextNode(String(value??"—")));card.append(p);}
function displayAddress(card,a){if(a)row(card,"Delivery address",[a.full_name,a.address_line_1,a.address_line_2,a.admin_area_2,a.admin_area_1,a.postal_code,a.country_code,a.phone].filter(Boolean).join(", "));}
function addressForm(card,o){
 const f=el("form");const a=o.address||{};card.append(el("h3","Delivery information"),el("p","Your reviewed shipping address is shared with PayPal and CJ Dropshipping for order fulfilment. Delivery contact details are sent only to the supplier when needed.","muted"),f);
 const n=input(f,"Recipient full name","name",a.full_name,{maxLength:100}),l1=input(f,"Street address","line1",a.address_line_1,{maxLength:120}),l2=input(f,"Apartment / additional address (optional)","line2",a.address_line_2,{maxLength:120,required:false}),city=input(f,"City","city",a.admin_area_2||o.delivery_city,{maxLength:100}),region=input(f,"State / region","region",a.admin_area_1,{maxLength:100}),postal=input(f,"Postal code (if applicable)","postal",a.postal_code,{maxLength:30,required:false}),phone=input(f,"Delivery phone (recommended)","phone",a.phone,{maxLength:20,required:false,type:"tel"});
 submit(f,"Save delivery address",()=>act({action:"address",orderId:o.id,fullName:n.value,line1:l1.value,line2:l2.value,city:city.value,region:region.value,postal:postal.value,phone:phone.value},"Address saved. Please wait for the final delivery and payment quote."));
}
function minor(v){if(!/^\d{1,4}(?:\.\d{1,2})?$/.test(v))throw Error("Enter valid amounts in USD, using 0.00 for no charge.");return Math.round(Number(v)*100);}
function quoteForm(card,o){
 if(!o.address){card.append(el("p","Awaiting the customer's complete delivery address.","muted"));return;}
 if(o.discount_status==="requested"){const l=el("a","Review pending reward discount");l.href="/dropship/rewards-admin";card.append(l);return;}
 const f=el("form"),merch=o.discount_status==="approved"?o.quote_minor-o.points:o.item_total_minor;card.append(el("h3","Publish final quote"),el("p","Net merchandise: "+money(merch)),f);
 const v=input(f,"Exact CJ variant/SKU, quantities and stock warehouse","variants","",{maxLength:600}),s=input(f,"Verified supplier shipping service","service","",{maxLength:120}),e=input(f,"Delivery estimate","estimate","",{maxLength:100}),sh=input(f,"Final shipping (USD)","shipping","",{inputMode:"decimal"}),tax=input(f,"Final tax (USD)","tax","",{inputMode:"decimal"}),duty=input(f,"Prepaid duty/clearance (USD)","duty","",{inputMode:"decimal"});
 const confirm=checkbox(f,"I checked the CJ stock, variants, destination, actual supplier costs, shipping, taxes, duties and margin. This total includes all charges; the customer will not be asked for hidden fees.");
 submit(f,"Publish 24-hour payable quote",()=>{try{act({action:"quote",orderId:o.id,revision:o.revision,variantNotes:v.value,shippingService:s.value,deliveryEstimate:e.value,shippingMinor:minor(sh.value),taxMinor:minor(tax.value),dutyMinor:minor(duty.value),confirm:confirm.checked},"Final quote published. The customer can now review it and pay.");}catch(err){status(err.message,true);}});
}
function quote(card,o,enabled){
 row(card,"Reviewed variants",o.variant_notes);row(card,"Shipping service",o.shipping_service);row(card,"Delivery estimate",o.delivery_estimate);
 row(card,"Merchandise",money(o.merchandise_minor));row(card,"Shipping",money(o.shipping_minor));row(card,"Tax",money(o.tax_minor));row(card,"Prepaid duties / clearance",money(o.duty_minor));card.append(el("h3","Final total: "+money(o.total_minor)+" USD"));row(card,"Quote expires",fmt(o.expires_at));row(card,"Payment status",o.payment_status+(o.paypal_status?" / "+o.paypal_status:""));
 if(o.payment_status==="paid"&&o.paypal_status==="COMPLETED"){card.append(el("p","Payment received and recorded. Thank you! Order fulfilment will be arranged."));row(card,"Payment reference",o.capture_id);}
 if(o.payment_status==="review")card.append(el("p","Payment is under review. Do not pay again.","status"));
 if(admin){if(o.paypal_order_id){card.append(btn("Verify PayPal payment status",()=>act({action:"reconcile",orderId:o.id},"PayPal payment status refreshed.")));row(card,"Last verified",o.verified_at?fmt(o.verified_at):"Not yet verified");}const a=el("a","Open CJ fulfilment plan");a.href="/dropship/fulfilment?order="+encodeURIComponent(o.id);const p=el("p");p.append(a);card.append(p);return;}
 if(o.paypal_order_id&&["created","capturing","paid","review"].includes(o.payment_status))card.append(btn("Check payment status",()=>act({action:"check",orderId:o.id},"Payment status refreshed."),"secondary"));
 if(!enabled||o.status!=="requested"||Date.now()>=o.expires_at){if(!["paid","review"].includes(o.payment_status))card.append(el("p","This quote cannot currently be paid. Contact support before starting a replacement order.","muted"));return;}
 const approved=returned&&selected===o.id&&returnId===o.paypal_order_id&&["created","capturing"].includes(o.payment_status);
 if(approved||["quoted","creating","created"].includes(o.payment_status)){
  const f=el("form");card.append(f);const c=checkbox(f,"I agree to the final total and exact delivery address shown above. This is a real USD payment.");
  submit(f,approved?"Complete payment — "+money(o.total_minor):"Continue to PayPal — "+money(o.total_minor),()=>act(approved?{action:"capture",orderId:o.id,paypalOrderId:returnId,confirm:c.checked}:{action:"create",orderId:o.id,confirm:c.checked},approved?"Payment checked. Review the recorded status below.":"Opening live PayPal.",!approved));
 }
}
function render(d){
 loaded=true;
 if(admin){$("controls").hidden=false;$("config").textContent=d.configured?(d.enabled?"Live payments ENABLED — customer payments on approved quotes only.":"Live payments PAUSED — credentials configured."):"Live PayPal credentials are not available.";if(d.merchantId){$("merchant").value=d.merchantId;$("merchant").readOnly=true;}$("enable-form").hidden=d.enabled;$("pause").hidden=!d.enabled;}
 const root=$("orders");root.replaceChildren();if(!d.orders.length)root.append(el("p","No orders found.","muted"));
 if(!admin&&!d.enabled)root.append(el("p","Live payments are not currently enabled. You can still submit delivery information.","status"));
 if(!admin&&params.get("result")==="cancelled")root.append(el("p","PayPal was cancelled. No new payment is requested automatically. Check your order status.","status"));
 for(const o of d.orders){
  const card=el("article",undefined,"order");card.append(el("h3","Order "+o.id));row(card,"Order status",o.status);row(card,"Destination",o.destination_country);row(card,"Preferences",o.option_notes||"None");if(admin)row(card,"Customer",o.customer_name+" · "+o.customer_email);
  const list=el("ul");for(const item of o.items)list.append(el("li",item.title+" × "+item.quantity+" · "+money(item.lineMinor)+" · "+(item.sku||item.cjProductId)));card.append(list);displayAddress(card,o.address);if(o.payment_status)quote(card,o,d.enabled);else if(o.status==="requested"){if(admin){if(d.enabled)quoteForm(card,o);else card.append(el("p","Enable live payments to publish a quote."));}else addressForm(card,o);}else card.append(el("p","This order is not awaiting a quote.","muted"));root.append(card);
 }
 if(selected){const a=el("a","Show all orders");a.href=admin?"/payments/live-admin":"/dropship/payments";root.append(a);}
}
async function refresh(){if(busy)return;busy=true;status("Loading orders securely…");try{render(await api());status("Orders refreshed.");}catch(e){$("orders").replaceChildren();if(admin)$("controls").hidden=true;status(e.message,true);}finally{busy=false;}}
$("refresh").addEventListener("click",refresh);
if(admin){$("enable-form").addEventListener("submit",e=>{e.preventDefault();act({action:"enable",merchantId:$("merchant").value.trim(),confirm:$("eligibility").checked},"Real payments enabled for reviewed quotes.");});$("pause").addEventListener("click",()=>act({action:"pause",confirm:true},"Live payments paused."));}
refresh();
