const $=id=>document.getElementById(id);
const BASE="/api/dropship/admin/checkout/";
let sandbox=false,quoteId="",busy=false,rev=0;
function status(msg,type=""){ const n=$("status");n.textContent=msg;n.className="notice "+type; }
function money(n){return Number.isInteger(n)?"$"+(n/100).toFixed(2):"Not supplied";}
async function req(path,opt={}){const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...opt,headers:{Accept:"application/json",...(opt.method==="POST"?{"Content-Type":"application/json"}:{})}});const d=await r.json().catch(()=>({error:"The checkout API returned an unreadable response. Check deployment."}));if(!r.ok)throw Error(d.error||"Checkout test request failed.");return d;}
const post=(action,data)=>req(BASE+action,{method:"POST",body:JSON.stringify(data)});
function fill(id,rows,empty){const el=$(id);el.replaceChildren();if(!rows.length){const o=new Option(empty,"");el.add(o);}else rows.forEach(x=>el.add(new Option(x.label,x.value))); }
function resetQuote(){quoteId="";$("quote-panel").hidden=true;$("create").disabled=true;}
function setBusy(v){busy=v;$("fields").disabled=v;$("quote").disabled=v||!$("origin").value;$("create").disabled=v||!sandbox||!quoteId;}
async function loadProducts(){
  const n=++rev;resetQuote();setBusy(true);status("Loading approved products…");
  try{const d=await req("/api/dropship/products");if(n!==rev)return;fill("product",(d.products||[]).map(p=>({value:p.id,label:p.name+" — $"+Number(p.price).toFixed(2)})),"No approved products");await loadVariants();}
  catch(e){status(e.message,"error");}finally{if(n===rev)setBusy(false);}
}
async function loadVariants(){
  const n=++rev;resetQuote();fill("variant",[],"Loading variants…");fill("origin",[],"Choose a variant");$("inventory").textContent="";setBusy(true);
  if(!$("product").value){status("Publish a reviewed CJ product first.","error");setBusy(false);return;}
  try{const d=await req(BASE+"variants?"+new URLSearchParams({productId:$("product").value}));if(n!==rev)return;fill("variant",d.variants.map(v=>({value:v.vid,label:[v.name,v.sku].filter(Boolean).join(" · ")||v.vid})),"No confirmed variants");if(!$("variant").value){status("CJ returned no eligible variants for this product.","error");setBusy(false);return;}await loadInventory();}
  catch(e){status(e.message,"error");if(n===rev)setBusy(false);}
}
async function loadInventory(){
  const n=++rev;resetQuote();fill("origin",[],"Checking inventory…");setBusy(true);status("Checking variant inventory with CJ…");$("inventory").textContent="";
  try{const d=await req(BASE+"inventory?"+new URLSearchParams({productId:$("product").value,vid:$("variant").value}));if(n!==rev)return;fill("origin",d.inventory.map(i=>({value:i.country,label:i.country+" · "+i.available+" available"+(i.verified?" · verified warehouse":" · supplier-reported")})),"No confirmed stock");$("inventory").textContent="CJ variant unit cost: "+money(d.supplierUnitMinor);status($("origin").value?"Variant inventory returned. Enter a test destination and obtain shipping.":"No confirmed stock for this variant.",$("origin").value?"success":"error");}
  catch(e){status(e.message,"error");}finally{if(n===rev)setBusy(false);}
}
$("product").addEventListener("change",loadVariants);$("variant").addEventListener("change",loadInventory);$("refresh").addEventListener("click",loadProducts);
for(const name of ["origin","quantity","country","postal","line1","city","region"])$(name).addEventListener("input",resetQuote);
$("country").addEventListener("change",()=>{resetQuote();for(const id of ["postal","city","region"])$(id).value="";status("Destination updated. Enter synthetic postal code, city and region for the selected country before requesting a CJ estimate.");});
$("quote-form").addEventListener("submit",async e=>{e.preventDefault();if(busy)return;resetQuote();const data={productId:$("product").value,vid:$("variant").value,quantity:Number($("quantity").value),origin:$("origin").value,address:{country:$("country").value.trim().toUpperCase(),postal:$("postal").value,line1:$("line1").value,city:$("city").value,region:$("region").value}};setBusy(true);status("Requesting a shipping estimate from CJ…");
try{const d=await post("quote",data),q=d.quote;quoteId=d.quoteId;$("quote-panel").hidden=false;$("quote-product").textContent=q.title+" · "+q.variant.name+" × "+q.quantity;$("shipping").textContent=q.shipping.name+" · "+q.origin+" → "+q.address.country+(q.shipping.days?" · "+q.shipping.days+" delivery time reported by CJ":"");$("items").textContent=money(q.itemMinor);$("freight").textContent=money(q.shipping.shippingMinor);$("total").textContent=money(q.totalMinor);$("tax-note").textContent=d.taxNote+" Supplier-reported tax: "+money(q.shipping.reportedTaxesMinor)+"; clearance: "+money(q.shipping.reportedClearanceMinor)+"."; $("sandbox-state").textContent=sandbox?"Sandbox credentials are configured.":"Shipping can be tested now. Add the two sandbox secrets to enable the test payment.";status("CJ shipping estimate obtained. No payment was made.","success");$("quote-panel").scrollIntoView({block:"nearest"});}
catch(e){status(e.message,"error");}finally{setBusy(false);}});
$("create").addEventListener("click",async()=>{if(busy||!quoteId||!sandbox)return;setBusy(true);status("Creating a sandbox order. No real money will be charged.");try{const d=await post("create",{quoteId});if(d.alreadyCaptured){status("This sandbox test is already complete. Capture ID: "+d.captureId,"success");return;}const u=new URL(d.approvalUrl);if(u.protocol!=="https:"||!["sandbox.paypal.com","www.sandbox.paypal.com"].includes(u.hostname))throw Error("Invalid sandbox approval link.");location.assign(u.href);}catch(e){status(e.message,"error");}finally{setBusy(false);}});
const params=new URLSearchParams(location.search),orderId=params.get("token");
$("capture").addEventListener("click",async()=>{if(!orderId||busy)return;$("capture").disabled=true;setBusy(true);status("Verifying and capturing a sandbox payment…");try{const d=await post("capture",{orderId});status("Sandbox payment completed and recorded. Capture ID: "+d.captureId+". No real payment or CJ order occurred.","success");$("capture-info").textContent="Sandbox capture recorded: "+d.captureId;$("capture").hidden=true;}catch(e){status(e.message,"error");}finally{$("capture").disabled=false;setBusy(false);}});
(async()=>{try{const d=await req(BASE+"status");sandbox=d.sandboxConfigured;if(params.get("result")==="approved"&&orderId){$("capture-panel").hidden=false;status("PayPal Sandbox approval returned. Complete the sandbox capture.","success");$("fields").disabled=true;return;}if(params.get("result")==="cancelled")status("Sandbox approval was cancelled. No live payment was made.");await loadProducts();}catch(e){status(e.message,"error");}})();