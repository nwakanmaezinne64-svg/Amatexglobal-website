import {ensureFulfilment} from "./fulfilment-schema.js";
import {parseInventory,parseFreight} from "./checkout.js";
const APP="https://amatexglobal.com",CREATE="/shopping/order/createOrderV2";
const uuid=/^[0-9a-f-]{36}$/i,idOK=v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const eq=(a,b)=>String(a??"").trim().replace(/\s+/g," ").toLowerCase()===String(b??"").trim().replace(/\s+/g," ").toLowerCase();
const minor=v=>/^\d+(\.\d{1,4})?$/.test(String(v))&&Number.isSafeInteger(Math.round(Number(v)*100))?Math.round(Number(v)*100):null;
const out=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
class Hold extends Error{}
const hold=m=>{throw new Hold(m);};
const cfg=db=>db.prepare("SELECT * FROM cj_fulfilment_config WHERE id=1").first();
const securityOK=async db=>{const p=await db.prepare("SELECT pause_until FROM ag_sec_config WHERE id=1").first();return !!p&&p.pause_until<=Date.now();};
async function quote(db,id){
 return db.prepare(`SELECT p.*,o.status AS order_status,o.items_json,o.destination_country FROM cj_live_payments p JOIN cj_order_requests o ON o.id=p.order_id WHERE p.order_id=?`).bind(id).first();
}
function validAddress(a){
 if(!a||!(/^[A-Z]{2}$/.test(a.country_code)))hold("Destination is invalid.");
 for(const [key,max,required] of [["full_name",50,true],["address_line_1",120,true],["address_line_2",120,false],["admin_area_1",50,true],["admin_area_2",50,true],["postal_code",20,false]]){
  if(typeof a[key]!=="string"||a[key].length>max||(required&&!a[key].trim())||/[\x00-\x1f\x7f]/.test(a[key]))hold("Delivery details need review for CJ.");
 }
}
export function supplierPayload(ref,a,plan,sandbox=false){
 validAddress(a);
 if(a.phone&&!/^[+0-9() .-]{6,20}$/.test(a.phone))hold("Delivery phone needs review.");
 const country=new Intl.DisplayNames(["en"],{type:"region"}).of(a.country_code);
 return {orderNumber:ref,shippingCountryCode:a.country_code,shippingCountry:country,shippingProvince:a.admin_area_1,shippingCity:a.admin_area_2,shippingZip:a.postal_code,shippingCustomerName:a.full_name,...(a.phone?{shippingPhone:a.phone}:{}),shippingAddress:a.address_line_1,shippingAddress2:a.address_line_2,logisticName:plan.service,fromCountryCode:plan.origin,payType:3,isSandbox:sandbox?1:0,shopLogisticsType:2,orderFlow:1,products:plan.items.map(x=>({vid:x.vid,quantity:x.quantity}))};
}
function exactToken(notes,token){
 return typeof token==="string"&&token.length>0&&notes.toLowerCase().split(/[^a-z0-9_-]+/).includes(token.toLowerCase());
}
async function checkPlan(env,q,plan,get,post){
 const items=JSON.parse(q.items_json),a=JSON.parse(q.address_json);
 validAddress(a);
 if(a.country_code!==q.destination_country||plan.service!==q.shipping_service||plan.service.length>50||!(/^[A-Z]{2}$/.test(plan.origin))||!Array.isArray(plan.items)||plan.items.length!==items.length||items.length<1||items.length>5)hold("Order, warehouse or shipping service needs review.");
 let productCost=0;const seen=new Set();
 for(let i=0;i<items.length;i++){
  const line=items[i],p=plan.items[i];
  if(p.productId!==line.productId||p.quantity!==line.quantity||!idOK(p.vid)||seen.has(p.vid)||!Number.isInteger(p.quantity)||p.quantity<1||p.quantity>5)hold("Variant or quantity mismatch.");
  seen.add(p.vid);
  const row=await env.DB.prepare("SELECT cj_product_id,country_code,status FROM cj_store_products WHERE id=?").bind(line.productId).first();
  if(!row||row.status!=="active"||row.cj_product_id!==line.cjProductId||(row.country_code&&row.country_code!==plan.origin))hold("Approved listing or warehouse changed.");
  const v=await get(env,"/product/variant/queryByVid?"+new URLSearchParams({vid:p.vid,features:"enable_inventory"}));
  if(!v||!eq(v.vid,p.vid)||!eq(v.pid,line.cjProductId)||(!exactToken(q.variant_notes,p.vid)&&!exactToken(q.variant_notes,v.variantSku)))hold("Use an exact CJ variant SKU or VID that appears in the customer-approved quote.");
  if(!parseInventory(v).some(x=>x.country===plan.origin&&x.available>=p.quantity))hold("CJ stock is no longer confirmed.");
  const cost=minor(v.variantSellPrice);if(cost===null||cost<=0)hold("CJ did not confirm the variant cost.");
  productCost+=cost*p.quantity;
 }
 const freight=parseFreight(await post(env,"/logistic/freightCalculate",{startCountryCode:plan.origin,endCountryCode:a.country_code,zip:a.postal_code,products:plan.items.map(x=>({vid:x.vid,quantity:x.quantity}))})).find(x=>x.name===plan.service);
 if(!freight)hold("The exact approved shipping service is no longer available.");
 // Add any reported tax/clearance conservatively; manual supplier payment still
 // requires the owner to review the actual CJ invoice.
 const cost=productCost+freight.shippingMinor+(freight.reportedTaxesMinor||0)+(freight.reportedClearanceMinor||0);
 if(!Number.isSafeInteger(cost)||cost<1||cost>plan.maxCostMinor||cost>Math.floor((q.merchandise_minor+q.shipping_minor)*0.85))hold("Supplier cost exceeds the approved limit or the 15% fee/margin reserve.");
 return cost;
}
const US_STATES=Object.fromEntries("AL:Alabama|AK:Alaska|AZ:Arizona|AR:Arkansas|CA:California|CO:Colorado|CT:Connecticut|DE:Delaware|DC:District of Columbia|FL:Florida|GA:Georgia|HI:Hawaii|ID:Idaho|IL:Illinois|IN:Indiana|IA:Iowa|KS:Kansas|KY:Kentucky|LA:Louisiana|ME:Maine|MD:Maryland|MA:Massachusetts|MI:Michigan|MN:Minnesota|MS:Mississippi|MO:Missouri|MT:Montana|NE:Nebraska|NV:Nevada|NH:New Hampshire|NJ:New Jersey|NM:New Mexico|NY:New York|NC:North Carolina|ND:North Dakota|OH:Ohio|OK:Oklahoma|OR:Oregon|PA:Pennsylvania|RI:Rhode Island|SC:South Carolina|SD:South Dakota|TN:Tennessee|TX:Texas|UT:Utah|VT:Vermont|VA:Virginia|WA:Washington|WV:West Virginia|WI:Wisconsin|WY:Wyoming".split("|").map(s=>s.split(":")));
function sameRegion(x,y,country){return eq(x,y)||(country==="US"&&eq(US_STATES[String(x).toUpperCase()]||x,US_STATES[String(y).toUpperCase()]||y));}
function supplierChecks(d,ref,a,plan,sandbox=false,lookupConfirmed=false){
 const address=eq(d?.shippingAddress,[a.address_line_1,a.address_line_2].filter(Boolean).join(" "))||(eq(d?.shippingAddress,a.address_line_1)&&eq(d?.shippingAddress2,a.address_line_2));
 const refs=[d?.platformOrderId,d?.orderNum,d?.orderNumber].filter(Boolean);
 return {
   supplierID:idOK(d?.orderId),
   sandboxFlag:d?.isSandbox!==null&&d?.isSandbox!==undefined&&Number(d.isSandbox)===(sandbox?1:0),
   reference:lookupConfirmed||refs.some(v=>eq(v,ref)||eq(v,"api_"+ref)),
   country:eq(d?.shippingCountryCode,a.country_code),
   region:sameRegion(d?.shippingProvince,a.admin_area_1,a.country_code),
   city:eq(d?.shippingCity,a.admin_area_2),
   recipient:eq(d?.shippingCustomerName,a.full_name),
   phone:!a.phone||String(d?.shippingPhone||"").replace(/\D/g,"")===a.phone.replace(/\D/g,""),
   address,origin:eq(d?.fromCountryCode,plan.origin),shipping:eq(d?.logisticName,plan.service),
   variants:Array.isArray(d?.productList)&&d.productList.length===plan.items.length&&plan.items.every(p=>d.productList.filter(v=>eq(v.vid,p.vid)&&Number(v.quantity)===p.quantity).length===1)
 };
}
export function matchesSupplier(d,ref,a,plan,sandbox=false,lookupConfirmed=false){return Object.values(supplierChecks(d,ref,a,plan,sandbox,lookupConfirmed)).every(Boolean);}
async function confirmedReference(env,get,d,ref){
 if([d?.platformOrderId,d?.orderNum,d?.orderNumber].some(v=>eq(v,ref)||eq(v,"api_"+ref)))return true;
 // CJ documents getOrderDetail as supporting a custom order ID as well as CJ ID.
 // If the returned display number has been normalized, independently resolve
 // the exact original store order reference and require the same CJ order ID.
 try{const byRef=await get(env,"/shopping/order/getOrderDetail?"+new URLSearchParams({orderId:ref}));return idOK(d?.orderId)&&byRef?.orderId===d.orderId;}catch{return false;}
}
async function verifyPayment(env,id,keyText){
 const raw=JSON.stringify({orderId:id,ts:Date.now()});
 const key=await crypto.subtle.importKey("raw",Uint8Array.from(keyText.match(/../g),v=>parseInt(v,16)),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const sig=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,"0")).join("");
 const r=await fetch(APP+"/api/internal-cj-payment-check",{method:"POST",headers:{"Content-Type":"application/json","X-CJ-Bridge":sig},body:raw,redirect:"error",signal:AbortSignal.timeout(45000)});
 return r.ok&&(await r.json()).paid===true;
}
const update=(db,id,status,reason)=>db.prepare("UPDATE cj_fulfilment_jobs SET status=?,reason=?,updated_at=? WHERE order_id=?").bind(status,reason,Date.now(),id).run();
async function poll(env,j,get,verify=verifyPayment){
 const db=env.DB,q=await quote(db,j.order_id);
 if(!q||!j.supplier_id)return;
 const plan=JSON.parse(j.plan_json),a=JSON.parse(q.address_json),ref="AMT-"+j.order_id;
 const d=await get(env,"/shopping/order/getOrderDetail?"+new URLSearchParams({orderId:j.supplier_id}));
 // CJ create may return a sub-order code while detail returns a canonical ID.
 // The exact unique merchant reference and independent custom-ID resolution
 // bind the result to the submitted order, along with every approved field.
 if(!matchesSupplier(d,ref,a,plan,false,await confirmedReference(env,get,d,ref)))hold("CJ order details differ from the approved order. Do not pay CJ until reviewed.");
 const amount=minor(d.orderAmount);
 if(d.currency!=="USD"||amount===null||amount>j.max_cost_minor)hold("CJ total is unconfirmed or above the cost limit. Do not pay CJ.");
 const status={CREATED:"awaiting_cj_payment",IN_CART:"awaiting_cj_payment",UNPAID:"awaiting_cj_payment",UNSHIPPED:"supplier_paid",SHIPPED:"shipped",DELIVERED:"delivered"}[d.orderStatus];
 if(!status||d.disputeId||d.disputeOpenedId)hold("CJ reported an exception or unrecognized status. Review in My CJ.");
 const tracking=typeof d.trackNumber==="string"&&d.trackNumber.length<=200&&!/[\x00-\x1f\x7f]/.test(d.trackNumber)?d.trackNumber:null;
 await db.prepare("UPDATE cj_fulfilment_jobs SET status=?,reason=?,supplier_cost_minor=?,tracking=?,updated_at=? WHERE order_id=?").bind(status,status==="awaiting_cj_payment"?"Review and pay CJ manually in My CJ. No supplier payment has been made by AmatexGlobal.":"CJ status synchronized.",amount,tracking,Date.now(),j.order_id).run();
 // Only confirmed supplier payment can advance customer fulfilment; never mark
 // delivered without a fresh PayPal verification and supplier delivery report.
 if(["supplier_paid","shipped","delivered"].includes(status)){
  const c=await cfg(db);
  if(c?.enabled&&await securityOK(db)&&await verify(env,j.order_id,c.bridge_key)){
   await db.prepare("UPDATE cj_order_requests SET status=?,updated_at=?,updated_by='cj-automation',fulfilled_at=?,fulfillment_reference=? WHERE id=? AND status IN ('requested','processing') AND EXISTS(SELECT 1 FROM cj_live_payments p WHERE p.order_id=cj_order_requests.id AND p.status='paid' AND p.paypal_status='COMPLETED' AND p.verified_at>?)").bind(status==="delivered"?"fulfilled":"processing",Date.now(),status==="delivered"?Date.now():null,tracking||j.supplier_id,j.order_id,Date.now()-60000).run();
  }
 }
}
export async function runFulfilment(env,get,post,verify=verifyPayment){
 const db=env.DB;await ensureFulfilment(db);
 let c=await cfg(db);if(!c?.enabled||!await securityOK(db))return;
 // A crash after claiming is held for human reconciliation, never resubmitted.
 await db.prepare("UPDATE cj_fulfilment_jobs SET status='review',reason='Submission interrupted; search My CJ for AMT-order ID before doing anything else.',updated_at=? WHERE status='creating' AND updated_at<?").bind(Date.now(),Date.now()-600000).run();
 const j=await db.prepare(`SELECT j.* FROM cj_fulfilment_jobs j JOIN cj_live_payments p ON p.order_id=j.order_id JOIN cj_order_requests o ON o.id=j.order_id WHERE j.status='planned' AND p.status='paid' AND p.paypal_status='COMPLETED' AND p.capture_id IS NOT NULL AND o.status='requested' ORDER BY j.created_at LIMIT 1`).first();
 if(j){
  let claimed=false;
  try{
   const q=await quote(db,j.order_id),plan=JSON.parse(j.plan_json);
   await checkPlan(env,q,plan,get,post);
   if(!await verify(env,j.order_id,c.bridge_key))hold("PayPal settlement could not be reconfirmed. Do not submit manually until reviewed.");
   c=await cfg(db);if(!c?.enabled||!await securityOK(db))return;
   const claim=await db.prepare(`UPDATE cj_fulfilment_jobs SET status='creating',reason='Supplier submission in progress.',updated_at=? WHERE order_id=? AND status='planned' AND EXISTS(SELECT 1 FROM cj_fulfilment_config WHERE id=1 AND enabled=1) AND EXISTS(SELECT 1 FROM cj_order_requests o JOIN cj_live_payments p ON p.order_id=o.id WHERE o.id=cj_fulfilment_jobs.order_id AND o.status='requested' AND p.status='paid' AND p.paypal_status='COMPLETED' AND p.verified_at>? AND p.capture_id IS NOT NULL)`).bind(Date.now(),j.order_id,Date.now()-60000).run();
   if(claim.meta?.changes!==1)return;
   claimed=true;
   const ref="AMT-"+j.order_id,a=JSON.parse(q.address_json);
   const d=await post(env,CREATE,supplierPayload(ref,a,plan,false));
   if(!idOK(d?.orderId))hold("CJ did not confirm a supplier ID. Search My CJ for the exact AMT order reference; do not submit twice.");
   await db.prepare("UPDATE cj_fulfilment_jobs SET supplier_id=?,updated_at=? WHERE order_id=? AND status='creating'").bind(d.orderId,Date.now(),j.order_id).run();
   if((d.interceptOrderReasons?.length||0)>0||d.logisticsMiss===true||d.logisticsMiss===1)hold("CJ intercepted this order. Review the supplier order before paying.");
   await poll(env,{...j,supplier_id:d.orderId},get,verify);
  }catch(e){const reason=e instanceof Hold?e.message:claimed?"CJ submission uncertain; check the exact AMT reference in My CJ before any manual action.":"Preflight lookup unavailable; no order submitted.";if(claimed)await update(db,j.order_id,"review",reason);else await db.prepare("UPDATE cj_fulfilment_jobs SET status='review_preflight',reason=?,updated_at=? WHERE order_id=? AND status='planned'").bind(reason,Date.now(),j.order_id).run();}
  return;
 }
 // Poll one order per run; no API calls to pay, top up or dispatch.
 const tracked=await db.prepare("SELECT * FROM cj_fulfilment_jobs WHERE (status IN ('awaiting_cj_payment','supplier_paid','shipped') OR (status='delivered' AND EXISTS(SELECT 1 FROM cj_order_requests o WHERE o.id=cj_fulfilment_jobs.order_id AND o.status IN ('requested','processing')))) AND updated_at<? ORDER BY updated_at LIMIT 1").bind(Date.now()-900000).first();
 if(tracked){try{await poll(env,tracked,get,verify);}catch(e){if(e instanceof Hold)await update(db,tracked.order_id,"review",e.message);else await db.prepare("UPDATE cj_fulfilment_jobs SET updated_at=?,reason='CJ status temporarily unavailable; will retry lookup.' WHERE order_id=?").bind(Date.now(),tracked.order_id).run();}}
}
async function ensureSandboxChecks(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS cj_fulfilment_sandbox_checks(id INTEGER PRIMARY KEY CHECK(id=1),reference TEXT,expected_json TEXT,diagnostic TEXT)").run();
}
async function recordDiagnostic(db,diagnostic){
 await ensureSandboxChecks(db);
 await db.prepare("INSERT INTO cj_fulfilment_sandbox_checks(id,diagnostic) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET diagnostic=excluded.diagnostic").bind(diagnostic).run();
}
function diagnosticFor(detail,ref,a,plan,refVerified=false){
 const checks=supplierChecks(detail,ref,a,plan,true,refVerified);
 const missing=Object.entries(checks).filter(([,v])=>!v).map(([k])=>k);
 const state=typeof detail?.orderStatus==="string"&&/^[A-Z_]{1,40}$/.test(detail.orderStatus)?detail.orderStatus:"unknown";
 const flag=detail?.isSandbox===undefined||detail?.isSandbox===null?"not returned":String(detail.isSandbox)==="1"?"sandbox":String(detail.isSandbox)==="0"?"live":"unrecognized";
 return "CJ status "+state+"; sandbox flag "+flag+"; "+(missing.length?"unconfirmed checks: "+missing.join(", "):"all detail fields matched")+".";
}
async function inspectSandbox(env,get){
 const db=env.DB,c=await cfg(db);if(!idOK(c?.sandbox_id))hold("There is no recorded CJ sandbox order to inspect.");
 const detail=await get(env,"/shopping/order/getOrderDetail?"+new URLSearchParams({orderId:c.sandbox_id}));
 await ensureSandboxChecks(db);
 const saved=await db.prepare("SELECT reference,expected_json FROM cj_fulfilment_sandbox_checks WHERE id=1").first();
 if(saved?.expected_json){
  const {a,plan}=JSON.parse(saved.expected_json);
  const refVerified=await confirmedReference(env,get,detail,saved.reference);
  await recordDiagnostic(db,diagnosticFor(detail,saved.reference,a,plan,refVerified));
  if(matchesSupplier(detail,saved.reference,a,plan,true,refVerified)&&["CREATED","IN_CART","UNPAID"].includes(detail.orderStatus)){
   await db.prepare("UPDATE cj_fulfilment_config SET sandbox_state='passed',updated_at=? WHERE id=1").bind(Date.now()).run();
  }
 }else{
  // Earlier test stored its supplier ID, but not its entire synthetic expectation.
  const state=typeof detail?.orderStatus==="string"&&/^[A-Z_]{1,40}$/.test(detail.orderStatus)?detail.orderStatus:"unknown";
  const flag=detail?.isSandbox===undefined||detail?.isSandbox===null?"not returned":String(detail.isSandbox)==="1"?"sandbox":String(detail.isSandbox)==="0"?"live":"unrecognized";
  const fields=["orderNum","platformOrderId","shippingCountryCode","shippingProvince","shippingCity","shippingAddress","shippingCustomerName","fromCountryCode","logisticName","productList"].filter(k=>detail?.[k]===null||detail?.[k]===undefined||detail?.[k]==="");
  await recordDiagnostic(db,"CJ status "+state+"; sandbox flag "+flag+"; empty fields: "+(fields.join(", ")||"none")+". Run the instrumented sandbox test to confirm all exact fields.");
 }
}
async function sandbox(env,get,post){
 const db=env.DB;
 await ensureSandboxChecks(db);
 const c=await cfg(db);if(c.sandbox_state==="passed")return;
 if(c.sandbox_id){const saved=await db.prepare("SELECT expected_json FROM cj_fulfilment_sandbox_checks WHERE id=1").first();if(saved?.expected_json){await inspectSandbox(env,get);return;}}
 if(c.sandbox_state==="running"&&c.updated_at>Date.now()-600000)hold("Sandbox test already running.");
 const lock=await db.prepare("UPDATE cj_fulfilment_config SET sandbox_state='running',updated_at=? WHERE id=1 AND (sandbox_state!='running' OR updated_at<?)").bind(Date.now(),Date.now()-600000).run();
 if(lock.meta?.changes!==1)hold("Test already running.");
 try{
  const row=await db.prepare("SELECT id,cj_product_id,country_code FROM cj_store_products WHERE status='active' AND price_minor>0 ORDER BY CASE WHEN sku='CJJT1475892' THEN 0 ELSE 1 END,updated_at DESC LIMIT 1").first();
  if(!row)hold("Publish a product for the sandbox rehearsal.");
  const variants=await get(env,"/product/variant/query?"+new URLSearchParams({pid:row.cj_product_id}));
  const v0=variants?.find(v=>idOK(v.vid)&&eq(v.pid,row.cj_product_id));if(!v0)hold("No sandbox test variant found.");
  const v=await get(env,"/product/variant/queryByVid?"+new URLSearchParams({vid:v0.vid,features:"enable_inventory"}));
  const stock=parseInventory(v).find(x=>!row.country_code||x.country===row.country_code);if(!stock)hold("No confirmed sandbox test stock.");
  const a={country_code:"US",full_name:"AmatexGlobal Sandbox Test",address_line_1:"123 Test Street",address_line_2:"",admin_area_2:"Los Angeles",admin_area_1:"California",postal_code:"90001"};
  const items=[{vid:v.vid,quantity:1}];
  const f=parseFreight(await post(env,"/logistic/freightCalculate",{startCountryCode:stock.country,endCountryCode:"US",zip:"90001",products:items}))[0];
  if(!f)hold("CJ returned no synthetic US shipping quote.");
  const ref="AMT-SANDBOX-"+crypto.randomUUID(),plan={items,origin:stock.country,service:f.name};
  await db.prepare("INSERT INTO cj_fulfilment_sandbox_checks(id,reference,expected_json,diagnostic) VALUES(1,?,?,NULL) ON CONFLICT(id) DO UPDATE SET reference=excluded.reference,expected_json=excluded.expected_json,diagnostic=NULL").bind(ref,JSON.stringify({a,plan})).run();
  const d=await post(env,CREATE,supplierPayload(ref,a,plan,true));
  if(!idOK(d?.orderId))hold("CJ did not provide a sandbox ID.");
  await db.prepare("UPDATE cj_fulfilment_config SET sandbox_id=? WHERE id=1").bind(d.orderId).run();
  const detail=await get(env,"/shopping/order/getOrderDetail?"+new URLSearchParams({orderId:d.orderId}));
  const refVerified=await confirmedReference(env,get,detail,ref),diagnostic=diagnosticFor(detail,ref,a,plan,refVerified);
  await recordDiagnostic(db,diagnostic);
  if(!matchesSupplier(detail,ref,a,plan,true,refVerified)||!["CREATED","IN_CART","UNPAID"].includes(detail.orderStatus))hold("CJ sandbox needs review. "+diagnostic);
  await db.prepare("UPDATE cj_fulfilment_config SET sandbox_state='passed',updated_at=? WHERE id=1").bind(Date.now()).run();
 }catch(e){await db.prepare("UPDATE cj_fulfilment_config SET sandbox_state='failed',updated_at=? WHERE id=1").bind(Date.now()).run();throw e;}
}
async function dashboard(db){
 const c=await cfg(db);
 await ensureSandboxChecks(db);const diagnostic=(await db.prepare("SELECT diagnostic FROM cj_fulfilment_sandbox_checks WHERE id=1").first())?.diagnostic||null;
 const rows=(await db.prepare(`SELECT p.order_id,p.status AS payment_status,p.paypal_status,p.merchandise_minor,p.shipping_minor,p.variant_notes,p.shipping_service,o.items_json,o.destination_country,o.status AS order_status,j.status AS job_status,j.reason,j.supplier_id,j.supplier_cost_minor,j.max_cost_minor,j.tracking,j.updated_at FROM cj_live_payments p JOIN cj_order_requests o ON o.id=p.order_id LEFT JOIN cj_fulfilment_jobs j ON j.order_id=p.order_id WHERE o.status IN ('requested','processing') OR j.order_id IS NOT NULL ORDER BY p.quoted_at DESC LIMIT 50`).all()).results||[];
 return {ok:true,enabled:!!c.enabled,sandboxState:c.sandbox_state,sandboxId:c.sandbox_id,sandboxDiagnostic:diagnostic,mode:"create-only",orders:rows.map(({items_json,...r})=>({...r,items:JSON.parse(items_json)}))};
}
export async function handleFulfilment(request,env,admin,get,post){
 if(!admin)return out({ok:false,error:"Administrator sign-in required."},401);
 try{
  const db=env.DB;await ensureFulfilment(db);
  if(request.method==="GET")return out(await dashboard(db));
  if(request.method!=="POST"||request.headers.get("Origin")!==APP)return out({ok:false,error:"Request not allowed."},403);
  const raw=await request.text();if(raw.length>10000)hold("Request too large.");
  const b=JSON.parse(raw);if(b.confirm!==true)hold("Confirm this administrator action.");
  if(b.action==="sandbox")await sandbox(env,get,post);
  else if(b.action==="inspect_sandbox")await inspectSandbox(env,get);
  else if(b.action==="enable"){
   const c=await cfg(db);if(c.sandbox_state!=="passed")hold("A successful CJ sandbox order test is required first.");
   const live=await db.prepare("SELECT enabled FROM cj_live_config WHERE id=1").first();if(!live?.enabled||!await securityOK(db))hold("Live checkout or security controls are paused.");
   await db.prepare("UPDATE cj_fulfilment_config SET enabled=1,updated_at=? WHERE id=1").bind(Date.now()).run();
  }else if(b.action==="pause")await db.prepare("UPDATE cj_fulfilment_config SET enabled=0,updated_at=? WHERE id=1").bind(Date.now()).run();
  else if(b.action==="retry"){
   if(!uuid.test(b.orderId))hold("Invalid order reference.");
   const r=await db.prepare("UPDATE cj_fulfilment_jobs SET status='planned',reason='Preflight retry requested; no earlier submission was made.',updated_at=? WHERE order_id=? AND status='review_preflight' AND supplier_id IS NULL").bind(Date.now(),b.orderId).run();
   if(r.meta?.changes!==1)hold("Only a confirmed pre-submission failure can be retried.");
  }else if(b.action==="plan"){
   if(!uuid.test(b.orderId)||!Array.isArray(b.vids)||!Number.isSafeInteger(b.maxCostMinor)||b.maxCostMinor<1)hold("Select exact variants and the supplier cost limit.");
   const q=await quote(db,b.orderId);if(!q||q.order_status!=="requested"||!["quoted","created","paid"].includes(q.status))hold("An approved customer quote is required.");
   if(b.maxCostMinor>Math.floor((q.merchandise_minor+q.shipping_minor)*0.85))hold("Set a maximum supplier cost within the 15% fee/margin reserve.");
   const lines=JSON.parse(q.items_json);if(lines.length!==b.vids.length)hold("Select every exact variant.");
   const plan={items:lines.map((x,i)=>({productId:x.productId,vid:b.vids[i],quantity:x.quantity})),origin:b.origin,service:q.shipping_service,maxCostMinor:b.maxCostMinor};
   const cost=await checkPlan(env,q,plan,get,post);
   const r=await db.prepare(`INSERT OR IGNORE INTO cj_fulfilment_jobs(order_id,plan_json,max_cost_minor,status,reason,supplier_cost_minor,approved_by,created_at,updated_at) SELECT ?,?,?,'planned','Awaiting verified PayPal settlement.',?,?,?,? WHERE EXISTS(SELECT 1 FROM cj_order_requests WHERE id=? AND status='requested')`).bind(b.orderId,JSON.stringify(plan),b.maxCostMinor,cost,admin.email,Date.now(),Date.now(),b.orderId).run();
   if(r.meta?.changes!==1)hold("A plan already exists or order changed. Review the existing CJ job; do not submit twice.");
  }else hold("Unknown action.");
  return out(await dashboard(db));
 }catch(e){return out({ok:false,error:e instanceof Hold?e.message:"CJ or fulfilment database unavailable. No supplier payment was attempted."},409);}
}
