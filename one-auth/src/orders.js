import {ensureFulfilment} from "./fulfilment-schema.js";
import {ensureLiveTables} from "./live-schema.js";
// Unpaid order requests. No PayPal capture, CJ order creation, or supplier calls here.
const ORIGIN="https://amatexglobal.com";
const BASE="/api/dropship";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNTRIES=new Set("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" "));
const STATUSES=["requested","processing","fulfilled","cancelled"];
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
class OrderError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const reject=(message,status)=>{throw new OrderError(message,status);};
const SCHEMA=`CREATE TABLE IF NOT EXISTS cj_order_requests (
  id TEXT PRIMARY KEY, member_id TEXT NOT NULL, customer_name TEXT NOT NULL, customer_email TEXT NOT NULL,
  request_key TEXT NOT NULL, request_signature TEXT NOT NULL,
  destination_country TEXT NOT NULL, delivery_city TEXT NOT NULL DEFAULT '', option_notes TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL, item_total_minor INTEGER NOT NULL CHECK(item_total_minor>0),
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','processing','fulfilled','cancelled')),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT, fulfilled_at INTEGER,
  fulfillment_reference TEXT, UNIQUE(member_id,request_key)
)`;
const REDEMPTION_SCHEMA=`CREATE TABLE IF NOT EXISTS cj_reward_redemptions (
    order_id TEXT PRIMARY KEY, member_id TEXT NOT NULL,
    points INTEGER NOT NULL CHECK(points>=100 AND points%100=0),
    status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','rejected','withdrawn')),
    requested_at INTEGER NOT NULL, decided_at INTEGER, decided_by TEXT, decision_note TEXT,
    quote_minor INTEGER, cost_minor INTEGER
  )`;
export async function ensureTable(db){
  if(!db)reject("Order requests database is not configured.",503);
  await db.prepare(SCHEMA).run();
  await db.prepare(REDEMPTION_SCHEMA).run();
  await ensureLiveTables(db);
  await db.prepare("CREATE INDEX IF NOT EXISTS cj_order_requests_status_date ON cj_order_requests(status,created_at)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cj_order_requests_member_date ON cj_order_requests(member_id,created_at)").run();
}
function cleanText(v,max,label,required=false){
  const s=typeof v==="string"?v.trim():"";
  if(s.length>max||/[\x00-\x1f\x7f]/.test(s)||(required&&!s))reject("Enter a valid "+label+".");
  return s;
}
function cookieToken(request){
  for(const part of (request.headers.get("Cookie")||"").split(";")){
    const [name,...rest]=part.trim().split("=");
    if(name==="__Host-amatex_session"){
      const token=rest.join("=");
      return /^[A-Za-z0-9_-]{43}$/.test(token)?token:null;
    }
  }
  return null;
}
// Verify identity against the main-site member session server-side. Never accept
// a customer ID, name or email supplied by the browser.
export async function getMember(request){
  const token=cookieToken(request);
  if(!token)return null;
  let response;
  try{response=await fetch(ORIGIN+"/api/me",{redirect:"error",headers:{Cookie:"__Host-amatex_session="+token,Accept:"application/json"},signal:AbortSignal.timeout(8000)});}
  catch{reject("Member sign-in service temporarily unavailable.",503);}
  if(response.status===401)return null;
  if(!response.ok)reject("Member sign-in service temporarily unavailable.",503);
  const {member}=await response.json();
  if(!member||typeof member.id!=="string"||!member.id||member.id.length>200||typeof member.email!=="string"||member.email.length>254||!/^\S+@\S+\.\S+$/.test(member.email))return null;
  return {id:member.id,email:member.email,fullName:String(member.fullName||"").slice(0,100)};
}
async function bodyJSON(request){
  if(!(request.headers.get("Content-Type")||"").toLowerCase().startsWith("application/json"))reject("JSON is required.",415);
  if(Number(request.headers.get("Content-Length"))>8192)reject("Request is too large.",413);
  const raw=await request.text();
  if(raw.length>8192)reject("Request is too large.",413);
  let body;try{body=JSON.parse(raw);}catch{reject("Invalid order request.");}
  if(!body||typeof body!=="object"||Array.isArray(body))reject("Invalid order request.");
  return body;
}
export function validateRequest(body){
  if(typeof body.requestKey!=="string"||!UUID.test(body.requestKey))reject("Missing request reference. Refresh the store and try again.");
  if(!COUNTRIES.has(body.destinationCountry))reject("Select a delivery country.");
  if(!Array.isArray(body.items)||body.items.length<1||body.items.length>10)reject("Choose 1–10 different published products.");
  const seen=new Set(),items=[];
  for(const item of body.items){
    if(!item||typeof item.productId!=="string"||!UUID.test(item.productId)||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>5)reject("Each item must be a published product with 1–5 units.");
    const productId=item.productId.toLowerCase();
    if(seen.has(productId))reject("Duplicate product in request.");
    seen.add(productId);items.push({productId,quantity:item.quantity});
  }
  items.sort((a,b)=>a.productId.localeCompare(b.productId));
  const deliveryCity=cleanText(body.deliveryCity,100,"delivery city");
  const optionNotes=cleanText(body.optionNotes,200,"product preference");
  return {requestKey:body.requestKey.toLowerCase(),items,destinationCountry:body.destinationCountry,deliveryCity,optionNotes};
}
async function makeSignature(input){
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(input)));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
function confirmed(row,status=200){
  return json({ok:true,orderId:row.id,status:row.status,itemTotalMinor:row.item_total_minor,currency:"USD",paymentCollected:false,
    message:"Request received. Review your order in My orders & payments and provide the delivery address. No payment was collected by this request."},status);
}
async function previous(db,memberId,key){
  return db.prepare("SELECT id,status,request_signature,item_total_minor FROM cj_order_requests WHERE member_id=? AND request_key=?").bind(memberId,key).first();
}
function checkSignature(row,signature){
  if(row.request_signature!==signature)reject("This request reference has already been used for a different cart. Check your previous request.",409);
  return confirmed(row);
}
async function createRequest(request,db,member){
  const input=validateRequest(await bodyJSON(request));
  await ensureTable(db);
  const signature=await makeSignature(input);
  const old=await previous(db,member.id,input.requestKey);
  if(old)return checkSignature(old,signature);
  const items=[];let total=0;
  for(const {productId,quantity} of input.items){
    const p=await db.prepare("SELECT id,cj_product_id,title,sku,country_code,price_minor FROM cj_store_products WHERE id=? AND status='active' AND price_minor>0").bind(productId).first();
    if(!p||!Number.isSafeInteger(p.price_minor)||p.price_minor<1)reject("One of your products is no longer published. Refresh your cart.",409);
    const line=p.price_minor*quantity;
    if(!Number.isSafeInteger(line)||!Number.isSafeInteger(total+line))reject("Could not calculate the item price.",409);
    total+=line;
    items.push({productId:p.id,cjProductId:p.cj_product_id,title:p.title,sku:p.sku,warehouse:p.country_code,quantity,unitMinor:p.price_minor,lineMinor:line});
  }
  const now=Date.now(),id=crypto.randomUUID();
  // One atomic insert; no overbooking/stock reservation and no duplicate request
  // on retry. Cap each signed-in member to 10 new requests per 24 hours.
  const r=await db.prepare("INSERT OR IGNORE INTO cj_order_requests (id,member_id,customer_name,customer_email,request_key,request_signature,destination_country,delivery_city,option_notes,items_json,item_total_minor,status,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,'requested',?,? WHERE (SELECT COUNT(*) FROM cj_order_requests WHERE member_id=? AND created_at>?)<10").bind(id,member.id,member.fullName,member.email,input.requestKey,signature,input.destinationCountry,input.deliveryCity,input.optionNotes,JSON.stringify(items),total,now,now,member.id,now-86400000).run();
  if(r.meta?.changes===1)return confirmed({id,status:"requested",item_total_minor:total},201);
  const concurrent=await previous(db,member.id,input.requestKey);
  if(concurrent)return checkSignature(concurrent,signature);
  reject("You have reached the daily request limit. Please try again later.",429);
}
const fields="id,customer_name,customer_email,destination_country,delivery_city,option_notes,items_json,item_total_minor,status,created_at,updated_at,updated_by,fulfilled_at,fulfillment_reference";
async function listOrders(db,url){
  await ensureTable(db);
  const status=url.searchParams.get("status")||"all";
  if(status!=="all"&&!STATUSES.includes(status))reject("Choose a valid order status.");
  const rawPage=Number(url.searchParams.get("page")||1);
  const page=Number.isSafeInteger(rawPage)?Math.min(10000,Math.max(1,rawPage)):1;
  const limit=40;
  const counts={requested:0,processing:0,fulfilled:0,cancelled:0};
  const countRows=await db.prepare("SELECT status,COUNT(*) AS count FROM cj_order_requests GROUP BY status").all();
  for(const r of countRows.results||[])if(STATUSES.includes(r.status))counts[r.status]=r.count;
  const matched=status==="all"?Object.values(counts).reduce((a,b)=>a+b,0):counts[status];
  const query="SELECT "+fields+",(SELECT r.status FROM cj_reward_redemptions r WHERE r.order_id=cj_order_requests.id) AS discount_status,(SELECT r.points FROM cj_reward_redemptions r WHERE r.order_id=cj_order_requests.id) AS discount_minor,(SELECT r.quote_minor FROM cj_reward_redemptions r WHERE r.order_id=cj_order_requests.id) AS discount_quote_minor,(SELECT p.status FROM cj_live_payments p WHERE p.order_id=cj_order_requests.id) AS payment_status,(SELECT p.paypal_status FROM cj_live_payments p WHERE p.order_id=cj_order_requests.id) AS paypal_status,(SELECT p.total_minor FROM cj_live_payments p WHERE p.order_id=cj_order_requests.id) AS payment_total_minor,(SELECT p.capture_id FROM cj_live_payments p WHERE p.order_id=cj_order_requests.id) AS capture_id,(SELECT p.verified_at FROM cj_live_payments p WHERE p.order_id=cj_order_requests.id) AS payment_verified_at FROM cj_order_requests"+(status==="all"?"":" WHERE status=?")+" ORDER BY CASE status WHEN 'requested' THEN 0 WHEN 'processing' THEN 1 ELSE 2 END,created_at DESC,id LIMIT ? OFFSET ?";
  const result=await db.prepare(query).bind(...(status==="all"?[]:[status]),limit,(page-1)*limit).all();
  return json({ok:true,counts,matched,page,pageSize:limit,orders:(result.results||[]).map(({items_json,...row})=>({...row,items:JSON.parse(items_json),paymentCollected:row.payment_status==="paid"&&row.paypal_status==="COMPLETED",currency:"USD"}))});
}
async function updateOrder(request,db,id,admin){
  const body=await bodyJSON(request);
  const from=body.expectedStatus,to=body.status;
  const valid={requested:["processing","cancelled"],processing:["fulfilled","cancelled"]};
  if(!valid[from]?.includes(to))reject("Use a valid order status transition.",409);
  let ref=null;
  if(to==="fulfilled"){
    if(body.confirmFulfilled!==true)reject("Confirm the order was actually fulfilled.",400);
    ref=cleanText(body.fulfillmentReference,200,"fulfillment reference",true);
  }
  await ensureTable(db);
  await ensureFulfilment(db);
  const now=Date.now();
  const r=await db.prepare("UPDATE cj_order_requests SET status=?,updated_at=?,updated_by=?,fulfilled_at=?,fulfillment_reference=? WHERE id=? AND status=? AND NOT EXISTS(SELECT 1 FROM cj_fulfilment_jobs j WHERE j.order_id=cj_order_requests.id AND j.status IN ('planned','creating')) AND (? NOT IN ('processing','fulfilled') OR NOT EXISTS(SELECT 1 FROM cj_reward_redemptions r WHERE r.order_id=cj_order_requests.id AND r.status='requested')) AND NOT EXISTS(SELECT 1 FROM cj_live_payments p WHERE p.order_id=cj_order_requests.id AND ((?='cancelled' AND p.status NOT IN ('quoted','closed')) OR (? IN ('processing','fulfilled') AND (p.status<>'paid' OR p.paypal_status<>'COMPLETED' OR p.verified_at IS NULL OR p.verified_at<?))))").bind(to,now,admin.email,to==="fulfilled"?now:null,ref,id,from,to,to,to,now-600000).run();
  if(r.meta?.changes!==1)reject("Order changed, no longer exists, or has a pending discount, an unresolved payment or stale payment verification. Review payments and refresh the dashboard.",409);
  return json({ok:true,id,status:to,paymentCollected:false,message:"Status recorded. No payment or supplier action was performed."});
}
export function isOrderRoute(path){
  return path===BASE+"/orders"||path===BASE+"/orders/status"||path===BASE+"/admin/orders"||path.startsWith(BASE+"/admin/orders/");
}
export async function handleOrderRequest(request,env,url,requireAdmin){
  try{
    const path=url.pathname,method=request.method;
    if(method!=="GET"&&request.headers.get("Origin")!==ORIGIN)reject("Request origin not allowed.",403);
    if(path===BASE+"/orders/status"&&method==="GET"){
      // No private data is returned. Fail closed until the administrator has
      // initialized the additive D1 schema and the approved catalogue exists.
      if(!env.DB)return json({ready:false});
      try{
        await env.DB.prepare("SELECT 1 FROM cj_order_requests LIMIT 1").first();
        const published=await env.DB.prepare("SELECT 1 AS available FROM cj_store_products WHERE status=\'active\' AND price_minor>0 LIMIT 1").first();
        return json({ready:Boolean(published?.available)});
      }catch{return json({ready:false});}
    }
    if(path===BASE+"/orders"){
      if(method!=="POST")reject("Method not allowed.",405);
      const member=await getMember(request);
      if(!member)reject("Sign in to your AmatexGlobal customer account first.",401);
      return await createRequest(request,env.DB,member);
    }
    const admin=await requireAdmin(request,env);
    if(!admin)reject("Sign in with the authorized AmatexGlobal administrator account.",401);
    if(path===BASE+"/admin/orders"&&method==="GET")return await listOrders(env.DB,url);
    const id=path.startsWith(BASE+"/admin/orders/")?path.slice((BASE+"/admin/orders/").length):"";
    if(UUID.test(id)&&method==="PATCH")return await updateOrder(request,env.DB,id,admin);
    reject("Order endpoint not found.",404);
  }catch(e){
    if(e instanceof OrderError)return json({error:e.message},e.status);
    return json({error:"Order request service unavailable. Please try again."},503);
  }
}

