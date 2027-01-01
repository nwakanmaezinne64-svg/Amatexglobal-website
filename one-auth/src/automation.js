import {runFulfilment} from "./fulfilment.js";
import {ensureFulfilment} from "./fulfilment-schema.js";
// Unattended order assistant. This phase performs read-only intake review and
// optionally reconciles approved *sandbox* PayPal payments. No live payment or
// supplier order creation/payment is possible from this module.
import { captureOrder } from "./checkout.js";

const APP="https://amatexglobal.com";
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const sandboxEnabled=env=>env.AUTO_SANDBOX_CAPTURE==="true"&&Boolean(env.PAYPAL_SANDBOX_CLIENT_ID&&env.PAYPAL_SANDBOX_CLIENT_SECRET&&env.ADMIN_EMAIL);
const tableExists=async(db,name)=>Boolean(await db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name=?").bind(name).first());

async function ensure(db){
  await db.prepare("CREATE TABLE IF NOT EXISTS cj_automation_reviews (order_id TEXT PRIMARY KEY, reviewed_at INTEGER NOT NULL, outcome TEXT NOT NULL, reason TEXT NOT NULL)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS cj_automation_sandbox (quote_id TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, outcome TEXT NOT NULL)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS cj_automation_health (id INTEGER PRIMARY KEY CHECK(id=1), started_at INTEGER NOT NULL, finished_at INTEGER, state TEXT NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0, sandbox_checked INTEGER NOT NULL DEFAULT 0, sandbox_completed INTEGER NOT NULL DEFAULT 0)").run();
}

export async function reviewRequests(db,now=Date.now()){
  if(!await tableExists(db,"cj_order_requests"))return 0;
  const rows=(await db.prepare("SELECT o.id,o.items_json FROM cj_order_requests o LEFT JOIN cj_automation_reviews a ON a.order_id=o.id WHERE o.status='requested' AND a.order_id IS NULL ORDER BY o.created_at,o.id LIMIT 10").all()).results||[];
  let reviewed=0;
  for(const row of rows){
    let outcome="hold_unpaid",reason="Payment not collected. Exact variant, complete delivery address, confirmed inventory, final shipping and supplier cost are required before fulfilment.";
    try{
      const items=JSON.parse(row.items_json);
      if(!Array.isArray(items)||items.length<1||items.length>10||items.some(i=>typeof i.productId!=="string"||!i.productId||!Number.isSafeInteger(i.unitMinor)||i.unitMinor<1||!Number.isInteger(i.quantity)||i.quantity<1||i.quantity>5))throw Error("invalid");
      const current=(await db.prepare("SELECT id,cj_product_id,price_minor,status,country_code FROM cj_store_products WHERE id IN ("+items.map(()=>"?").join(",")+")").bind(...items.map(i=>i.productId)).all()).results||[];
      if(items.some(i=>!current.some(p=>p.id===i.productId&&p.cj_product_id===i.cjProductId&&p.status==="active"&&p.price_minor===i.unitMinor&&(p.country_code||"")===(i.warehouse||"")))){
        outcome="hold_catalogue";reason="A listing, warehouse, or price changed after the request. Reconfirm the product and price with the customer; payment is still unverified.";
      }
    }catch{outcome="hold_review";reason="Unable to validate the saved basket against the catalogue. Administrator review required; payment is unverified.";}
    const result=await db.prepare("INSERT OR IGNORE INTO cj_automation_reviews (order_id,reviewed_at,outcome,reason) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM cj_order_requests WHERE id=? AND status='requested')").bind(row.id,now,outcome,reason,row.id).run();
    reviewed+=result.meta?.changes||0;
  }
  return reviewed;
}

export async function reconcileSandbox(env,now=Date.now()){
  if(!sandboxEnabled(env)||!await tableExists(env.DB,"cj_checkout_tests"))return {checked:0,completed:0};
  const owner=String(env.ADMIN_EMAIL).trim().toLowerCase();
  // Fair queue; avoid hammering unapproved transactions or auto-capturing old rehearsals.
  const rows=(await env.DB.prepare("SELECT q.id,q.paypal_order_id FROM cj_checkout_tests q LEFT JOIN cj_automation_sandbox a ON a.quote_id=q.id WHERE q.admin_email=? AND q.status='created' AND q.capture_id IS NULL AND q.paypal_order_id IS NOT NULL AND q.created_at>? AND (a.checked_at IS NULL OR a.checked_at<?) ORDER BY COALESCE(a.checked_at,0),q.created_at,q.id LIMIT 2").bind(owner,now-86400000,now-600000).all()).results||[];
  let checked=0,completed=0;
  for(const row of rows){
    let outcome="awaiting_approval_or_review";
    // A successful capture is confirmed from the sandbox Orders API by the
    // existing server-side matching, amount, ownership and idempotency checks.
    try{
      const response=await captureOrder(env,env.DB,{email:owner},row.paypal_order_id);
      const result=await response.json();
      if(response.ok&&result.ok&&result.mode==="sandbox"&&result.captureId){outcome="sandbox_payment_verified";completed++;}
    }catch{/* Check again on a later run; never switch to live credentials. */}
    await env.DB.prepare("INSERT INTO cj_automation_sandbox(quote_id,checked_at,outcome) VALUES(?,?,?) ON CONFLICT(quote_id) DO UPDATE SET checked_at=excluded.checked_at,outcome=excluded.outcome").bind(row.id,now,outcome).run();
    checked++;
  }
  return {checked,completed};
}

export async function runAutomation(env,now=Date.now(),cj=null){
  const db=env.DB;if(!db)throw Error("Database unavailable");
  await ensure(db);
  // A short lease prevents overlapping runs; stale runs are recoverable.
  const lease=await db.prepare("INSERT INTO cj_automation_health(id,started_at,state) VALUES(1,?,'running') ON CONFLICT(id) DO UPDATE SET started_at=excluded.started_at,finished_at=NULL,state='running',reviewed=0,sandbox_checked=0,sandbox_completed=0 WHERE cj_automation_health.state!='running' OR cj_automation_health.started_at<?").bind(now,now-300000).run();
  if(lease.meta?.changes!==1)return;
  let reviewed=0,checked=0,completed=0,state="ok";
  try{
    reviewed=await reviewRequests(db,now);
    ({checked,completed}=await reconcileSandbox(env,now));
    if(cj)await runFulfilment(env,cj.cjGet,cj.cjPost);
  }catch{state="error";}
  await db.prepare("UPDATE cj_automation_health SET finished_at=?,state=?,reviewed=?,sandbox_checked=?,sandbox_completed=? WHERE id=1 AND started_at=?").bind(Date.now(),state,reviewed,checked,completed,now).run();
}

export async function automationStatus(request,env,requireAdmin){
  if(request.method!=="GET")return json({error:"Method not allowed."},405);
  if(!await requireAdmin(request,env))return json({error:"Administrator sign-in required."},401);
  if(!env.DB)return json({error:"Database unavailable."},503);
  try{
    const db=env.DB;
    await ensure(db);
    const health=await db.prepare("SELECT started_at,finished_at,state,reviewed,sandbox_checked,sandbox_completed FROM cj_automation_health WHERE id=1").first();
    const reviews=await tableExists(db,"cj_order_requests")?(await db.prepare("SELECT a.order_id,a.reviewed_at,a.outcome,a.reason FROM cj_automation_reviews a JOIN cj_order_requests o ON o.id=a.order_id WHERE o.status='requested' ORDER BY a.reviewed_at DESC,a.order_id LIMIT 50").all()).results||[]:[];
    const pending=await tableExists(db,"cj_order_requests")?await db.prepare("SELECT COUNT(*) AS n FROM cj_order_requests o LEFT JOIN cj_automation_reviews a ON a.order_id=o.id WHERE o.status='requested' AND a.order_id IS NULL").first():null;
    await ensureFulfilment(db);const fulfil=await db.prepare("SELECT enabled FROM cj_fulfilment_config WHERE id=1").first();
    return json({ok:true,mode:fulfil?.enabled?"create-only":"review-only",liveFulfilmentEnabled:!!fulfil?.enabled,sandboxAutoCapture:sandboxEnabled(env),health,reviews,pending:pending?.n||0});
  }catch{return json({error:"Automation status temporarily unavailable."},503);}
}

