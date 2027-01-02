import {ensureLiveTables} from "./live-schema.js";
const ORIGIN="https://amatexglobal.com", PP="https://api-m.paypal.com", QUOTE_TTL=86400000, MAX=100000;
const RETRY_WINDOW=5*3600000, RETRY_DELAY=30000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PPID=/^[A-Z0-9]{1,36}$/, merchantPattern=/^[A-Z0-9]{13}$/;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
class PayError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(m,s)=>{throw new PayError(m,s);};
const money=n=>Number.isSafeInteger(n)&&n>=0&&n<=MAX;
const str=(v,max,min=1)=>{if(typeof v!=="string")fail("Enter all required details.");const s=v.trim();if(s.length<min||s.length>max||/[\x00-\x1f\x7f]/.test(s))fail("Enter valid details within the specified length.");return s;};
const usd=n=>({currency_code:"USD",value:(n/100).toFixed(2)});
const credentials=env=>String(env.PAYPAL_ENV||"live").toLowerCase()==="live"&&typeof env.PAYPAL_CLIENT_ID==="string"&&env.PAYPAL_CLIENT_ID.trim()&&typeof env.PAYPAL_CLIENT_SECRET==="string"&&env.PAYPAL_CLIENT_SECRET.trim();
const amountMatches=(a,n)=>a?.currency_code==="USD"&&/^\d{1,9}(?:\.\d{1,2})?$/.test(String(a.value))&&Math.round(Number(a.value)*100)===n;
async function parse(req){
  if(!(req.headers.get("Content-Type")||"").toLowerCase().startsWith("application/json"))fail("JSON required.",415);
  if(Number(req.headers.get("Content-Length"))>10000)fail("Request too large.",413);
  const raw=await req.text();if(raw.length>10000)fail("Request too large.",413);
  let b;try{b=JSON.parse(raw);}catch{fail("Invalid JSON.");}if(!b||typeof b!=="object"||Array.isArray(b))fail("Invalid request.");return b;
}
const config=db=>db.prepare("SELECT enabled,merchant_id,enabled_at FROM cj_live_config WHERE id=1").first();
async function token(env){
  if(!credentials(env))fail("Production PayPal credentials are missing or configured for sandbox.",503);
  const r=await fetch(PP+"/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+btoa(env.PAYPAL_CLIENT_ID.trim()+":"+env.PAYPAL_CLIENT_SECRET.trim()),"Content-Type":"application/x-www-form-urlencoded",Accept:"application/json"},body:"grant_type=client_credentials",redirect:"error",signal:AbortSignal.timeout(12000)});
  const d=await r.json().catch(()=>null);if(!r.ok||typeof d?.access_token!=="string"||!d.access_token||String(d.token_type).toLowerCase()!=="bearer")fail("Live PayPal authentication unsuccessful. No payment was attempted.",502);return d.access_token;
}
async function pp(t,path,method="GET",body,id){
  const headers={Authorization:"Bearer "+t,Accept:"application/json","Content-Type":"application/json",Prefer:"return=representation"};
  if(id)headers["PayPal-Request-Id"]=id;
  const r=await fetch(PP+path,{method,headers,body:method==="POST"?JSON.stringify(body||{}):undefined,redirect:"error",signal:AbortSignal.timeout(15000)});
  const data=await r.json().catch(()=>null);
  if(!r.ok||!data)fail("PayPal did not confirm this operation. Do not pay again; refresh the same order or contact support for reconciliation.",502);
  return data;
}
async function active(env,db,merchant){
  const c=await config(db);if(!c?.enabled||!credentials(env)||merchant&&c.merchant_id!==merchant)fail("Live payments are paused or not configured for this merchant.",409);
  // Both security centers may pause payment mutations. Fail closed if the
  // protection database cannot be read; a refund/status lookup never charges.
  for(const binding of [db,env.DB]){
    const p=await binding.prepare("SELECT pause_until FROM ag_sec_config WHERE id=1").first();
    if(!p||p.pause_until>Date.now())fail("Payment operations are paused for security review.",503);
  }
  return c;
}
function address(b,country){
  return {country_code:country,full_name:str(b.fullName,100),address_line_1:str(b.line1,120),address_line_2:str(b.line2??"",120,0),admin_area_2:str(b.city,100),admin_area_1:str(b.region,100),postal_code:str(b.postal,30,0),...(b.phone?{phone:str(b.phone,20)}:{})};
}
function shipping(a){
  const {full_name,phone,...fields}=a;
  return {name:{full_name},address:Object.fromEntries(Object.entries(fields).filter(([,v])=>v!==""))};
}
function norm(v){return String(v??"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();}
function shippingMatches(s,a){
  if(!s?.address)return false;
  return ["country_code","address_line_1","address_line_2","admin_area_2","admin_area_1","postal_code"].every(k=>norm(s.address[k])===norm(a[k]))&&norm(s.name?.full_name)===norm(a.full_name);
}
export function payload(q){
  return {intent:"CAPTURE",purchase_units:[{reference_id:q.order_id,custom_id:q.order_id,invoice_id:"AMT-"+q.order_id,description:"AmatexGlobal reviewed physical goods order",amount:usd(q.total_minor),shipping:shipping(JSON.parse(q.address_json))}],payment_source:{paypal:{experience_context:{brand_name:"AMATEXGLOBAL",shipping_preference:"SET_PROVIDED_ADDRESS",user_action:"PAY_NOW",return_url:ORIGIN+"/dropship/payments?result=approved&order="+q.order_id,cancel_url:ORIGIN+"/dropship/payments?result=cancelled&order="+q.order_id}}}};
}
export function matches(d,q){
  const u=d?.purchase_units;return d?.id===q.paypal_order_id&&d.intent==="CAPTURE"&&Array.isArray(u)&&u.length===1&&u[0].reference_id===q.order_id&&u[0].custom_id===q.order_id&&u[0].invoice_id==="AMT-"+q.order_id&&u[0].payee?.merchant_id===q.merchant_id&&amountMatches(u[0].amount,q.total_minor)&&shippingMatches(u[0].shipping,JSON.parse(q.address_json));
}
function approval(d){const link=d.links?.find(l=>["payer-action","approve"].includes(l.rel))?.href;try{const u=new URL(link);if(u.protocol==="https:"&&["www.paypal.com","paypal.com"].includes(u.hostname)&&!u.username&&!u.password&&u.port==="")return u.href;}catch{}fail("PayPal did not return a verified live approval link.",502);}
const load=(db,id)=>db.prepare("SELECT p.*,o.status AS order_status FROM cj_live_payments p JOIN cj_order_requests o ON o.id=p.order_id WHERE p.order_id=?").bind(id).first();
async function ownedOrder(db,id,m){const o=await db.prepare("SELECT * FROM cj_order_requests WHERE id=? AND member_id=?").bind(id,m.id).first();if(!o)fail("Order not found.",404);return o;}
async function saveAddress(db,m,b,id){
  const o=await ownedOrder(db,id,m);
  const a=address(b,o.destination_country);
  const r=await db.prepare(`INSERT INTO cj_live_addresses(order_id,member_id,revision,address_json,updated_at)
    SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM cj_order_requests WHERE id=? AND member_id=? AND status='requested') AND NOT EXISTS(SELECT 1 FROM cj_live_payments WHERE order_id=?)
    ON CONFLICT(order_id) DO UPDATE SET revision=excluded.revision,address_json=excluded.address_json,updated_at=excluded.updated_at`)
    .bind(id,m.id,crypto.randomUUID(),JSON.stringify(a),Date.now(),id,m.id,id).run();
  if(r.meta?.changes!==1)fail("Delivery address can only be changed before the final quote.",409);
}
async function adminQuote(db,env,admin,b,id){
  const c=await active(env,db);
  if(!UUID.test(b.revision||"")||![b.shippingMinor,b.taxMinor,b.dutyMinor].every(money)||b.confirm!==true)fail("Confirm all variant, stock, delivery, tax, duty, price and supplier costs are final.");
  const variant=str(b.variantNotes,600),service=str(b.shippingService,120),estimate=str(b.deliveryEstimate,100);
  const now=Date.now(),shipping=b.shippingMinor,tax=b.taxMinor,duty=b.dutyMinor,extra=shipping+tax+duty;
  const r=await db.prepare(`INSERT OR IGNORE INTO cj_live_payments(order_id,member_id,merchant_id,address_json,merchandise_minor,shipping_minor,tax_minor,duty_minor,total_minor,variant_notes,shipping_service,delivery_estimate,quoted_at,expires_at,quoted_by)
      SELECT o.id,o.member_id,?,a.address_json,CASE WHEN r.status='approved' THEN r.quote_minor-r.points ELSE o.item_total_minor END,?,?,?,
      (CASE WHEN r.status='approved' THEN r.quote_minor-r.points ELSE o.item_total_minor END)+?, ?,?,?,?,?,?
      FROM cj_order_requests o JOIN cj_live_addresses a ON a.order_id=o.id AND a.member_id=o.member_id
      LEFT JOIN cj_reward_redemptions r ON r.order_id=o.id
      WHERE o.id=? AND o.status='requested' AND a.revision=? AND (r.status IS NULL OR r.status<>'requested')
      AND (CASE WHEN r.status='approved' THEN r.quote_minor-r.points ELSE o.item_total_minor END)>0
      AND (CASE WHEN r.status='approved' THEN r.quote_minor-r.points ELSE o.item_total_minor END)+?<=?
      AND EXISTS(SELECT 1 FROM cj_live_config WHERE id=1 AND enabled=1 AND merchant_id=?)`)
      .bind(c.merchant_id,shipping,tax,duty,extra,variant,service,estimate,now,now+QUOTE_TTL,admin.email,id,b.revision,extra,MAX,c.merchant_id).run();
  if(r.meta?.changes!==1)fail("Cannot publish the quote. Check current address, order status, pending discounts, existing quote and the $1,000 pilot total limit.",409);
}
// Atomically reserve one payment identity per request. Idempotency keys remain
// fixed; after a conservative retry window, require merchant reconciliation.
async function create(db,env,m,id,b){
  if(b.confirm!==true)fail("Confirm the complete quote and address before continuing to PayPal.");
  await ownedOrder(db,id,m);let q=await load(db,id);if(!q||q.member_id!==m.id)fail("No final quote available.",409);
  await active(env,db,q.merchant_id);
  const now=Date.now();if(!["quoted","creating","created"].includes(q.status)||q.order_status!=="requested"||q.expires_at<=now)fail("Quote is not payable. Check your existing order or contact support.",409);
  if(q.status==="created"&&q.paypal_order_id&&q.approval_url)return {approvalUrl:q.approval_url};
  const reserved=await db.prepare(`UPDATE cj_live_payments SET status='creating',create_started_at=COALESCE(create_started_at,?),create_attempt_at=? WHERE order_id=? AND member_id=? AND expires_at>? AND (status='quoted' OR (status='creating' AND create_started_at>? AND create_attempt_at<?))
    AND EXISTS(SELECT 1 FROM cj_order_requests o WHERE o.id=cj_live_payments.order_id AND o.status='requested')
    AND EXISTS(SELECT 1 FROM cj_live_config c WHERE c.id=1 AND c.enabled=1 AND c.merchant_id=cj_live_payments.merchant_id)`).bind(now,now,id,m.id,now,now-RETRY_WINDOW,now-RETRY_DELAY).run();
  if(reserved.meta?.changes!==1)fail("An existing payment setup is in progress. Refresh or contact support instead of starting another payment.",409);
  q=await load(db,id);await active(env,db,q.merchant_id);
  const t=await token(env),d=await pp(t,"/v2/checkout/orders","POST",payload(q),"o-"+id);
  if(!PPID.test(d.id||""))fail("PayPal returned an invalid order reference.",502);
  const link=approval(d);
  // Never let a payer approve an order until a server-side GET verifies the
  // intended merchant and exact amount, shipping address and invoice.
  const details=await pp(t,"/v2/checkout/orders/"+d.id);
  if(!matches(details,{...q,paypal_order_id:d.id})||!["CREATED","PAYER_ACTION_REQUIRED","APPROVED"].includes(details.status))fail("Live PayPal order did not match the approved quote and merchant. Contact support.",409);
  const saved=await db.prepare("UPDATE cj_live_payments SET paypal_order_id=?,approval_url=?,status='created',paypal_status=? WHERE order_id=? AND status='creating' AND (paypal_order_id IS NULL OR paypal_order_id=?)").bind(d.id,link,details.status,id,d.id).run();
  if(saved.meta?.changes!==1)fail("PayPal order needs reconciliation. Do not start another payment.",409);
  return {approvalUrl:link};
}
async function recordCapture(db,q,order,t){
  if(!matches(order,q))fail("PayPal order does not match the saved quote. Do not charge again.",409);
  const caps=order.purchase_units[0].payments?.captures;
  if(!Array.isArray(caps)||caps.length!==1)return false;
  const cap=caps[0];if(!PPID.test(cap.id||"")||!amountMatches(cap.amount,q.total_minor))fail("PayPal capture amount or reference did not match. Administrator reconciliation required.",409);
  const capture=await pp(t,"/v2/payments/captures/"+cap.id);
  if(capture.id!==cap.id||!amountMatches(capture.amount,q.total_minor))fail("PayPal capture verification failed. Contact support.",409);
  const good=order.status==="COMPLETED"&&cap.status==="COMPLETED"&&capture.status==="COMPLETED"&&!capture.status_details?.reason;
  const state=good?"paid":"review";
  const r=await db.prepare(`UPDATE OR IGNORE cj_live_payments SET status=?,paypal_status=?,capture_id=?,verified_at=?,paid_at=CASE WHEN ?='paid' THEN COALESCE(paid_at,?) ELSE paid_at END WHERE order_id=? AND paypal_order_id=? AND (capture_id IS NULL OR capture_id=?) AND status IN ('created','capturing','paid','review')`)
    .bind(state,str(capture.status,40),cap.id,Date.now(),state,Date.now(),q.order_id,q.paypal_order_id,cap.id).run();
  if(r.meta?.changes!==1)fail("Payment recording needs reconciliation. Do not pay again.",409);
  return true;
}
async function capture(db,env,m,id,b){
  if(b.confirm!==true||!PPID.test(b.paypalOrderId||""))fail("Confirm the approved PayPal payment.");
  await ownedOrder(db,id,m);let q=await load(db,id);
  if(!q||q.member_id!==m.id||q.paypal_order_id!==b.paypalOrderId||!["created","capturing","paid","review"].includes(q.status))fail("This payment does not belong to your order.",409);
  const t=await token(env),path="/v2/checkout/orders/"+q.paypal_order_id;
  let d=await pp(t,path);
  if(!matches(d,q))fail("PayPal order does not match your approved quote.",409);
  // Always reconcile an already captured payment, even after a timeout or pause.
  if(await recordCapture(db,q,d,t))return;
  if(q.status==="paid"||q.status==="review"||d.status!=="APPROVED")fail("PayPal has not confirmed approval or payment needs review. Do not create a second payment.",409);
  await active(env,db,q.merchant_id);
  const now=Date.now();
  const reserved=await db.prepare(`UPDATE cj_live_payments SET status='capturing',capture_started_at=COALESCE(capture_started_at,?),capture_attempt_at=? WHERE order_id=? AND member_id=? AND expires_at>? AND (status='created' OR (status='capturing' AND capture_started_at>? AND capture_attempt_at<?)) AND EXISTS(SELECT 1 FROM cj_order_requests WHERE id=cj_live_payments.order_id AND status='requested') AND EXISTS(SELECT 1 FROM cj_live_config WHERE id=1 AND enabled=1 AND merchant_id=cj_live_payments.merchant_id)`).bind(now,now,id,m.id,now,now-RETRY_WINDOW,now-RETRY_DELAY).run();
  if(reserved.meta?.changes!==1)fail("Quote expired or a capture is already in progress. Refresh the same order; no second payment should be made.",409);
  await active(env,db,q.merchant_id);
  await pp(t,path+"/capture","POST",{},"c-"+id);
  d=await pp(t,path);
  if(!await recordCapture(db,q,d,t))fail("Payment is awaiting verification. Do not pay again.",409);
}
async function reconcile(db,env,id){
  const q=await load(db,id);if(!q?.paypal_order_id)fail("No recorded PayPal order. Check PayPal manually before starting any replacement.",409);
  const t=await token(env),d=await pp(t,"/v2/checkout/orders/"+q.paypal_order_id);
  if(!matches(d,q))fail("PayPal order mismatch. Do not fulfil until resolved.",409);
  if(!await recordCapture(db,q,d,t)){
    await db.prepare("UPDATE cj_live_payments SET status=CASE WHEN status IN ('paid','review') THEN 'review' ELSE status END,paypal_status=CASE WHEN status IN ('paid','review') THEN 'UNCONFIRMED' ELSE ? END,verified_at=? WHERE order_id=? AND status IN ('created','capturing','paid','review')").bind(str(d.status,40),Date.now(),id).run();
  }
}
async function dash(db,env,member,isAdmin,url){
  const c=await config(db);
  const id=url.searchParams.get("order");if(id&&!UUID.test(id))fail("Invalid order reference.");
  const result=await db.prepare(`SELECT o.id,o.status,o.destination_country,o.delivery_city,o.option_notes,o.item_total_minor,o.items_json,o.created_at,${isAdmin?"o.customer_name,o.customer_email,":""}a.revision,a.address_json,r.status AS discount_status,r.quote_minor,r.points,
    p.status AS payment_status,p.merchandise_minor,p.shipping_minor,p.tax_minor,p.duty_minor,p.total_minor,p.variant_notes,p.shipping_service,p.delivery_estimate,p.expires_at,p.paypal_order_id,p.paypal_status,p.verified_at,p.capture_id,p.paid_at
    FROM cj_order_requests o LEFT JOIN cj_live_addresses a ON a.order_id=o.id LEFT JOIN cj_live_payments p ON p.order_id=o.id LEFT JOIN cj_reward_redemptions r ON r.order_id=o.id
    WHERE ${isAdmin?"1=1":"o.member_id=?"}${id?" AND o.id=?":""}
    ORDER BY CASE WHEN o.status='requested' THEN 0 WHEN o.status='processing' THEN 1 ELSE 2 END,o.created_at DESC LIMIT 50`).bind(...(isAdmin?[]:[member.id]),...(id?[id]:[])).all();
  return {ok:true,configured:!!credentials(env),enabled:!!c?.enabled&&!!credentials(env),...(isAdmin?{merchantId:c?.merchant_id||null}:{}),orders:(result.results||[]).map(({items_json,address_json,...o})=>({...o,items:JSON.parse(items_json),address:address_json?JSON.parse(address_json):null}))};
}
export async function handleLive(req,env,{member,isAdmin}){
  try{
    if(!["GET","POST"].includes(req.method))fail("Method not allowed.",405);
    const url=new URL(req.url);if(url.origin!==ORIGIN||req.method==="POST"&&req.headers.get("Origin")!==ORIGIN)fail("Request origin not allowed.",403);
    if(!member)fail(isAdmin?"Owner administrator sign-in required.":"Sign in to AmatexGlobal.",401);
    const db=env.STORE_DB;if(!db)fail("The store database connection has not been configured on the website. No live payment can be accepted.",503);
    await ensureLiveTables(db);
    if(req.method==="GET")return json(await dash(db,env,member,isAdmin,url));
    const b=await parse(req);
    if(isAdmin&&(b.action==="enable"||b.action==="pause")){
      if(b.confirm!==true)fail("Confirm this administrator action.");
      if(b.action==="enable"){
        const merchant=str(b.merchantId,13).toUpperCase();if(!merchantPattern.test(merchant))fail("Enter the 13-character merchant ID of your eligible PayPal Business account.");
        const c=await config(db);if(c&&c.merchant_id!==merchant)fail("Existing payee configuration is locked. Contact support before changing the merchant account.",409);
        await token(env);const now=Date.now();
        await db.prepare("INSERT INTO cj_live_config(id,enabled,merchant_id,enabled_at,updated_at,enabled_by) VALUES(1,1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET enabled=1,updated_at=excluded.updated_at WHERE merchant_id=excluded.merchant_id").bind(merchant,now,now,member.email).run();
      }else await db.prepare("UPDATE cj_live_config SET enabled=0,updated_at=? WHERE id=1").bind(Date.now()).run();
      return json(await dash(db,env,member,isAdmin,url));
    }
    if(!UUID.test(b.orderId||""))fail("Invalid order reference.");const id=b.orderId;
    let extra={};
    if(isAdmin){
      if(b.action==="quote")await adminQuote(db,env,member,b,id);
      else if(b.action==="reconcile")await reconcile(db,env,id);
      else fail("Unknown administrator action.");
    }else if(b.action==="address")await saveAddress(db,member,b,id);
    else if(b.action==="create")extra=await create(db,env,member,id,b);
    else if(b.action==="capture")await capture(db,env,member,id,b);
    else if(b.action==="check"){await ownedOrder(db,id,member);await reconcile(db,env,id);}
    else fail("Unknown customer action.");
    return json({...await dash(db,env,member,isAdmin,url),...extra});
  }catch(e){if(e instanceof PayError)return json({ok:false,error:e.message},e.status);console.warn("Live checkout service unavailable",e?.name);return json({ok:false,error:"Payment service temporarily unavailable. If PayPal approval was completed, do not pay again; ask support to reconcile the same order."},503);}
}

// Read-only fresh settlement verification for the authenticated CJ Worker bridge.
// No order creation or payment capture is possible on this path.
export async function verifyForFulfilment(env,id){
  if(!UUID.test(id||"")||!env.STORE_DB)return false;
  const db=env.STORE_DB;
  const q=await load(db,id);
  if(!q||q.status!=="paid"||q.paypal_status!=="COMPLETED"||!q.capture_id||!["requested","processing"].includes(q.order_status))return false;
  await active(env,db,q.merchant_id);
  await reconcile(db,env,id);
  const r=await load(db,id);
  await active(env,db,r?.merchant_id);
  return Boolean(r?.status==="paid"&&r.paypal_status==="COMPLETED"&&r.capture_id===q.capture_id&&r.verified_at>Date.now()-60000&&["requested","processing"].includes(r.order_status));
}

// Shared, verified PayPal primitives used by print quotations; CJ routes remain unchanged.
export {token,pp,active,amountMatches,shippingMatches,approval,credentials,PayError,usd};
