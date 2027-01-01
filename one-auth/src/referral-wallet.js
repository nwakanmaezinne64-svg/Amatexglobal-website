import {getMember} from "./orders.js";
import {ensure as ensureRewards} from "./rewards.js";
const base="/api/dropship", origin="https://amatexglobal.com", minimum=500, max=100000000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json=(b,status=200)=>new Response(JSON.stringify(b),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
class WalletError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(message,status)=>{throw new WalletError(message,status);};
const amount=n=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const ref=(v,label)=>{if(typeof v!=="string"||!uuid.test(v))fail("Invalid "+label+".");return v;};
const clean=(v,label)=>{if(typeof v!=="string"||v.trim().length<4||v.trim().length>120||/[\x00-\x1f\x7f]/.test(v))fail("Enter a valid "+label+".");return v.trim();};
const schemas=[
  `CREATE TABLE IF NOT EXISTS cj_cash_policy (id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL CHECK(mode IN ('two_percent','one_percent','manual')), enabled_at INTEGER NOT NULL, enabled_by TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS cj_cash_credits (order_id TEXT PRIMARY KEY, referred_id TEXT NOT NULL UNIQUE, member_id TEXT NOT NULL, amount_minor INTEGER NOT NULL CHECK(amount_minor>0), cost_minor INTEGER NOT NULL, mode TEXT NOT NULL, funded_at INTEGER NOT NULL, funded_by TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS cj_cash_credits_member ON cj_cash_credits(member_id)`,
  `CREATE TABLE IF NOT EXISTS cj_cash_withdrawals (
    id TEXT PRIMARY KEY, member_id TEXT NOT NULL, member_email TEXT NOT NULL, amount_minor INTEGER NOT NULL CHECK(amount_minor>=500),
    method TEXT NOT NULL CHECK(method IN ('paypal','bank_transfer')), status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','paid','declined','withdrawn')),
    requested_at INTEGER NOT NULL, approved_at INTEGER, approved_by TEXT, decided_at INTEGER, decided_by TEXT, note TEXT, payout_reference TEXT COLLATE NOCASE UNIQUE)`,
  `CREATE INDEX IF NOT EXISTS cj_cash_withdrawal_member ON cj_cash_withdrawals(member_id,status)`,
  `CREATE INDEX IF NOT EXISTS cj_cash_withdrawal_status ON cj_cash_withdrawals(status,requested_at)`
];
async function ensure(db){await ensureRewards(db);for(const sql of schemas)await db.prepare(sql).run();}
async function parse(request){
  if(!(request.headers.get("Content-Type")||"").toLowerCase().startsWith("application/json"))fail("JSON required.",415);
  if(Number(request.headers.get("Content-Length"))>4096)fail("Request too large.",413);
  const raw=await request.text();if(raw.length>4096)fail("Request too large.",413);
  let b;try{b=JSON.parse(raw);}catch{fail("Invalid JSON.");}
  if(!b||typeof b!=="object"||Array.isArray(b))fail("Invalid request.");return b;
}
const funded=a=>`COALESCE((SELECT SUM(c.amount_minor) FROM cj_cash_credits c JOIN cj_reward_purchases p ON p.order_id=c.order_id WHERE c.member_id=${a}.member_id AND p.reversed_at IS NULL),0)`;
const held=a=>`COALESCE((SELECT SUM(w.amount_minor) FROM cj_cash_withdrawals w WHERE w.member_id=${a}.member_id AND w.status IN ('requested','approved')),0)`;
const paid=a=>`COALESCE((SELECT SUM(w.amount_minor) FROM cj_cash_withdrawals w WHERE w.member_id=${a}.member_id AND w.status='paid'),0)`;
const available=a=>`(${funded(a)}-${held(a)}-${paid(a)})`;
// The first verified purchase after attribution, including a subsequently reversed purchase.
// A refund does not create a fresh entitlement on another order.
const first=`p.order_id=(SELECT first.order_id FROM cj_reward_purchases first WHERE first.member_id=r.referred_id AND first.verified_at>=r.claimed_at ORDER BY first.verified_at,first.rowid LIMIT 1)`;
const policy=async db=>(await db.prepare("SELECT mode,enabled_at FROM cj_cash_policy WHERE id=1").first())||null;
async function customer(db,id){
  const b=await db.prepare(`SELECT ${funded("a")} AS funded,${held("a")} AS held,${paid("a")} AS paid,${available("a")} AS available FROM (SELECT ? AS member_id) a`).bind(id).first();
  const credits=await db.prepare(`SELECT c.order_id,c.amount_minor,c.funded_at,p.reversed_at FROM cj_cash_credits c JOIN cj_reward_purchases p ON p.order_id=c.order_id WHERE c.member_id=? ORDER BY c.funded_at DESC LIMIT 100`).bind(id).all();
  const withdrawals=await db.prepare("SELECT id,amount_minor,method,status,requested_at,decided_at,note FROM cj_cash_withdrawals WHERE member_id=? ORDER BY requested_at DESC LIMIT 100").bind(id).all();
  const referral=await db.prepare("SELECT code FROM cj_reward_members WHERE member_id=?").bind(id).first();
  return {ok:true,policy:await policy(db),minimumMinor:minimum,referralCode:referral?.code||null,fundedMinor:b.funded,heldMinor:b.held,paidMinor:b.paid,availableMinor:Math.max(0,b.available),deficitMinor:Math.max(0,-b.available),credits:credits.results||[],withdrawals:withdrawals.results||[]};
}
function page(url,name){const n=Number(url.searchParams.get(name)||1);return Number.isSafeInteger(n)&&n>=1&&n<=10000?n:1;}
async function administrator(db,url){
  const cp=page(url,"creditsPage"),wp=page(url,"withdrawalsPage");
  const candidates=await db.prepare(`SELECT p.order_id,p.merchandise_minor,p.verified_at,r.referrer_id,c.amount_minor
    FROM cj_reward_referrals r JOIN cj_reward_purchases p ON p.member_id=r.referred_id
    LEFT JOIN cj_cash_credits c ON c.referred_id=r.referred_id
    WHERE ${first} AND p.reversed_at IS NULL AND c.order_id IS NULL ORDER BY p.verified_at DESC,p.order_id LIMIT 40 OFFSET ?`).bind((cp-1)*40).all();
  const withdrawals=await db.prepare(`SELECT w.id,w.member_email,w.amount_minor,w.method,w.status,w.requested_at,w.approved_at,w.decided_at,w.payout_reference,w.note,${available("w")} AS available_minor
    FROM cj_cash_withdrawals w ORDER BY CASE WHEN w.status IN ('requested','approved') THEN 0 ELSE 1 END,w.requested_at DESC,w.id LIMIT 40 OFFSET ?`).bind((wp-1)*40).all();
  const totals=await db.prepare(`SELECT COALESCE(SUM(CASE WHEN p.reversed_at IS NULL THEN c.amount_minor ELSE 0 END),0) AS funded FROM cj_cash_credits c JOIN cj_reward_purchases p ON p.order_id=c.order_id`).first();
  const outstanding=await db.prepare("SELECT COALESCE(SUM(CASE WHEN status IN ('requested','approved') THEN amount_minor ELSE 0 END),0) AS held,COALESCE(SUM(CASE WHEN status='paid' THEN amount_minor ELSE 0 END),0) AS paid FROM cj_cash_withdrawals").first();
  const creditCount=await db.prepare(`SELECT COUNT(*) AS n FROM cj_reward_referrals r JOIN cj_reward_purchases p ON p.member_id=r.referred_id LEFT JOIN cj_cash_credits c ON c.referred_id=r.referred_id WHERE ${first} AND p.reversed_at IS NULL AND c.order_id IS NULL`).first();
  const withdrawalCount=await db.prepare("SELECT COUNT(*) AS n FROM cj_cash_withdrawals").first();
  return {ok:true,policy:await policy(db),minimumMinor:minimum,candidates:candidates.results||[],withdrawals:withdrawals.results||[],fundedMinor:totals.funded,heldMinor:outstanding.held,paidMinor:outstanding.paid,creditsPage:cp,withdrawalsPage:wp,creditsTotal:creditCount.n,withdrawalsTotal:withdrawalCount.n};
}
async function memberAction(db,m,b){
  const id=ref(b.id,"withdrawal reference");
  if(b.action==="withdraw"){
    if(!amount(b.amountMinor)||b.amountMinor<minimum||!["paypal","bank_transfer"].includes(b.method)||!m.email||b.confirm!==true)fail("Choose an eligible payout method, confirm the request, and enter at least $5.00.");
    const old=await db.prepare("SELECT member_id,amount_minor,method,status FROM cj_cash_withdrawals WHERE id=?").bind(id).first();
    if(old?.member_id===m.id&&old.amount_minor===b.amountMinor&&old.method===b.method)return;
    const result=await db.prepare(`INSERT OR IGNORE INTO cj_cash_withdrawals(id,member_id,member_email,amount_minor,method,requested_at)
      SELECT ?,a.member_id,?,?,?,? FROM (SELECT ? AS member_id) a WHERE ${available("a")}>=?`).bind(id,m.email,b.amountMinor,b.method,Date.now(),m.id,b.amountMinor).run();
    if(result.meta?.changes!==1)fail("Insufficient available earnings or duplicate request. Refresh your balance.",409);return;
  }
  if(b.action==="cancel"){
    const result=await db.prepare("UPDATE cj_cash_withdrawals SET status='withdrawn',decided_at=?,note='Cancelled by customer' WHERE id=? AND member_id=? AND status='requested'").bind(Date.now(),id,m.id).run();
    if(result.meta?.changes!==1)fail("Only your unapproved withdrawal can be cancelled.",409);return;
  }
  fail("Unknown wallet action.");
}
async function adminAction(db,admin,b){
  const now=Date.now();
  if(b.action==="enable"){
    if(!["two_percent","one_percent","manual"].includes(b.mode)||b.confirm!==true)fail("Choose and confirm the commission policy.");
    const result=await db.prepare("INSERT OR IGNORE INTO cj_cash_policy(id,mode,enabled_at,enabled_by) VALUES(1,?,?,?)").bind(b.mode,now,admin.email).run();
    if(result.meta?.changes!==1)fail("Cash commission policy is already configured.",409);
    return;
  }
  if(b.action==="credit"){
    const order=ref(b.orderId,"order reference");
    if(!amount(b.amountMinor)||b.amountMinor<1||!amount(b.costMinor)||b.costMinor<1||b.confirmFunded!==true)fail("Enter a positive commission and complete costs, and confirm funding is reserved.");
    // Guard eligibility, unique recipient/order, commission/profit limits, and funding confirmation in one write.
    const result=await db.prepare(`INSERT OR IGNORE INTO cj_cash_credits(order_id,referred_id,member_id,amount_minor,cost_minor,mode,funded_at,funded_by)
      SELECT p.order_id,r.referred_id,r.referrer_id,?,?,policy.mode,?,?
      FROM cj_reward_purchases p JOIN cj_reward_referrals r ON r.referred_id=p.member_id CROSS JOIN cj_cash_policy policy
      WHERE policy.id=1 AND p.order_id=? AND p.reversed_at IS NULL AND ${first}
      AND p.merchandise_minor<=100000000 AND p.merchandise_minor>=?
      AND (p.merchandise_minor-?)*20>=?*100
      AND (p.merchandise_minor-?-?)*100>=p.merchandise_minor*15
      AND (policy.mode='manual' OR (policy.mode='two_percent' AND ?<=200 AND p.merchandise_minor*2>=?*100) OR (policy.mode='one_percent' AND ?<=100 AND p.merchandise_minor>=?*100))`)
      .bind(b.amountMinor,b.costMinor,now,admin.email,order,b.costMinor,b.costMinor,b.amountMinor,b.costMinor,b.amountMinor,b.amountMinor,b.amountMinor,b.amountMinor,b.amountMinor).run();
    if(result.meta?.changes!==1)fail("Cannot credit: policy must be enabled; sale must be first, verified, unrefunded and uncredited; commission must meet limits and leave at least 15% of net merchandise as profit.",409);
    return;
  }
  const id=ref(b.id,"withdrawal reference");
  let result;
  if(b.action==="approve"){
    if(b.confirm!==true)fail("Confirm the recipient, available funds and supported payout method.");
    result=await db.prepare(`UPDATE cj_cash_withdrawals AS w SET status='approved',approved_at=?,approved_by=? WHERE w.id=? AND w.status='requested' AND ${available("w")}>=0`).bind(now,admin.email,id).run();
  }else if(b.action==="decline"){
    if(b.confirmUnpaid!==true)fail("Confirm that no payment was sent.");
    result=await db.prepare("UPDATE cj_cash_withdrawals SET status='declined',decided_at=?,decided_by=?,note=? WHERE id=? AND status IN ('requested','approved')").bind(now,admin.email,clean(b.reason,"reason"),id).run();
  }else if(b.action==="paid"){
    if(b.confirmPaid!==true)fail("Confirm the entire approved amount was actually sent outside this website.");
    // Record only a payment already made; even if a later reversal created a deficit, record actual money sent accurately.
    result=await db.prepare("UPDATE OR IGNORE cj_cash_withdrawals SET status='paid',decided_at=?,decided_by=?,payout_reference=?,note='External payment recorded' WHERE id=? AND status='approved'").bind(now,admin.email,clean(b.reference,"unique payout transaction reference"),id).run();
  }else fail("Unknown administrator action.");
  if(result.meta?.changes!==1)fail("Action unavailable: check status, outstanding balance and unique payout reference.",409);
}
export const isWalletRoute=p=>p===base+"/wallet"||p===base+"/admin/wallet";
export async function handleWalletRequest(request,env,url,requireAdmin){
  try{
    if(!["GET","POST"].includes(request.method))fail("Method not allowed.",405);
    if(request.method==="POST"&&request.headers.get("Origin")!==origin)fail("Request origin not allowed.",403);
    if(!env.DB)fail("Wallet unavailable.",503);
    const db=env.DB, admin=url.pathname===base+"/admin/wallet";
    const account=admin?await requireAdmin(request,env):await getMember(request);
    if(!account)fail(admin?"Administrator sign-in required.":"Sign in to view your wallet.",401);
    await ensure(db);
    if(request.method==="POST"){
      const b=await parse(request);if(admin)await adminAction(db,account,b);else await memberAction(db,account,b);
    }
    return json(admin?await administrator(db,url):await customer(db,account.id));
  }catch(e){if(e instanceof WalletError)return json({ok:false,error:e.message},e.status);console.error("Referral wallet request failed",e?.name);return json({ok:false,error:"Wallet temporarily unavailable. Refresh and try again."},503);}
}
