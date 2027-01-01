import { ensureTable, getMember } from "./orders.js";

const BASE="/api/dropship", ORIGIN="https://amatexglobal.com";
const CODE=/^[A-F0-9]{16}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
class RewardError extends Error{constructor(message,status=400){super(message);this.status=status;}}
function fail(message,status){throw new RewardError(message,status);}
const SCHEMA=[
  `CREATE TABLE IF NOT EXISTS cj_reward_members (
    member_id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, joined_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS cj_reward_referrals (
    referred_id TEXT PRIMARY KEY, referrer_id TEXT NOT NULL, claimed_at INTEGER NOT NULL,
    CHECK(referred_id<>referrer_id)
  )`,
  "CREATE INDEX IF NOT EXISTS cj_reward_referrer ON cj_reward_referrals(referrer_id)",
  `CREATE TABLE IF NOT EXISTS cj_reward_purchases (
    order_id TEXT PRIMARY KEY, member_id TEXT NOT NULL, merchandise_minor INTEGER NOT NULL CHECK(merchandise_minor>0),
    payment_reference TEXT NOT NULL COLLATE NOCASE UNIQUE, verified_at INTEGER NOT NULL, verified_by TEXT NOT NULL,
    reversed_at INTEGER, reversed_by TEXT, reversal_reason TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS cj_reward_purchase_member ON cj_reward_purchases(member_id,reversed_at)",
  "CREATE INDEX IF NOT EXISTS cj_reward_redemption_member ON cj_reward_redemptions(member_id,status)",
  "CREATE INDEX IF NOT EXISTS cj_reward_redemption_status ON cj_reward_redemptions(status,requested_at)"
];
export async function ensure(db){
  await ensureTable(db);
  for(const sql of SCHEMA)await db.prepare(sql).run();
}
async function parse(request){
  if(!(request.headers.get("Content-Type")||"").toLowerCase().startsWith("application/json"))fail("JSON is required.",415);
  if(Number(request.headers.get("Content-Length"))>4096)fail("Request too large.",413);
  const raw=await request.text();
  if(raw.length>4096)fail("Request too large.",413);
  let b;try{b=JSON.parse(raw);}catch{fail("Invalid JSON.");}
  if(!b||typeof b!=="object"||Array.isArray(b))fail("Invalid request.");
  return b;
}
const randomCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,"0")).join("").toUpperCase();
async function enroll(db,id){
  for(let i=0;i<3;i++){
    const row=await db.prepare("SELECT code FROM cj_reward_members WHERE member_id=?").bind(id).first();
    if(row)return row.code;
    await db.prepare("INSERT OR IGNORE INTO cj_reward_members(member_id,code,joined_at) VALUES(?,?,?)").bind(id,randomCode(),Date.now()).run();
  }
  const row=await db.prepare("SELECT code FROM cj_reward_members WHERE member_id=?").bind(id).first();
  if(row)return row.code;
  fail("Could not create your referral link. Try again.",503);
}
// 100 points = USD 1.00. Reserve points atomically when asking for a
// discount. Tier reflects earned points, not spendable balance. Canceled
// orders release their reservation; a refund of an earning purchase can
// create a deficit, which blocks new reservations/approvals until recovered.
const eligible = a => `(
  COALESCE((SELECT SUM(CAST(p.merchandise_minor/100 AS INTEGER)) FROM cj_reward_purchases p
    WHERE p.member_id=${a}.member_id AND p.reversed_at IS NULL),0)
  +100*(SELECT COUNT(*) FROM cj_reward_referrals rr WHERE rr.referrer_id=${a}.member_id AND EXISTS(
    SELECT 1 FROM cj_reward_purchases p WHERE p.member_id=rr.referred_id AND p.reversed_at IS NULL AND p.verified_at>=rr.claimed_at))
  +50*(SELECT COUNT(*) FROM cj_reward_referrals rr WHERE rr.referred_id=${a}.member_id AND EXISTS(
    SELECT 1 FROM cj_reward_purchases p WHERE p.member_id=rr.referred_id AND p.reversed_at IS NULL AND p.verified_at>=rr.claimed_at))
)`;
const committed = a => `COALESCE((SELECT SUM(r.points) FROM cj_reward_redemptions r
 JOIN cj_order_requests ord ON ord.id=r.order_id WHERE r.member_id=${a}.member_id
 AND r.status IN ('requested','approved') AND ord.status<>'cancelled'),0)`;
const wallet = a => `(${eligible(a)}-${committed(a)})`;
const moneyLimit = 100000000;
const validMinor = n => Number.isSafeInteger(n) && n>=0 && n<=moneyLimit;

async function dashboard(db,id){
  const enrolled=await db.prepare("SELECT code FROM cj_reward_members WHERE member_id=?").bind(id).first();
  const claimed=await db.prepare("SELECT 1 AS claimed FROM cj_reward_referrals WHERE referred_id=?").bind(id).first();
  const hasOrder=await db.prepare("SELECT 1 AS found FROM cj_order_requests WHERE member_id=? LIMIT 1").bind(id).first();
  const purchases=await db.prepare("SELECT COUNT(*) AS count,COALESCE(SUM(CAST(merchandise_minor/100 AS INTEGER)),0) AS points FROM cj_reward_purchases WHERE member_id=? AND reversed_at IS NULL").bind(id).first();
  const referrals=await db.prepare(`SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN EXISTS(
      SELECT 1 FROM cj_reward_purchases p WHERE p.member_id=r.referred_id AND p.reversed_at IS NULL AND p.verified_at>=r.claimed_at
    ) THEN 1 ELSE 0 END),0) AS qualified FROM cj_reward_referrals r WHERE r.referrer_id=?`).bind(id).first();
  const own=await db.prepare(`SELECT 1 AS qualified FROM cj_reward_referrals r WHERE r.referred_id=? AND EXISTS(
     SELECT 1 FROM cj_reward_purchases p WHERE p.member_id=r.referred_id AND p.reversed_at IS NULL AND p.verified_at>=r.claimed_at
  )`).bind(id).first();
  const loyaltyPoints=Number(purchases.points),referralPoints=Number(referrals.qualified)*100+(own?50:0);
  const points=loyaltyPoints+referralPoints;
  const tier=points>=1500?"Gold":points>=500?"Silver":"Member";
  const balance=await db.prepare(`SELECT ${committed("w")} AS committed,${wallet("w")} AS available FROM (SELECT ? AS member_id) w`).bind(id).first();
  const orders=await db.prepare(`SELECT o.id,o.item_total_minor,o.created_at FROM cj_order_requests o
    WHERE o.member_id=? AND o.status='requested' AND o.item_total_minor>=1000 AND NOT EXISTS
    (SELECT 1 FROM cj_reward_redemptions r WHERE r.order_id=o.id) ORDER BY o.created_at DESC LIMIT 40`).bind(id).all();
  const redemptions=await db.prepare(`SELECT r.order_id,r.points,r.status,r.requested_at,r.decision_note,r.quote_minor,o.status AS order_status
    FROM cj_reward_redemptions r JOIN cj_order_requests o ON o.id=r.order_id
    WHERE r.member_id=? ORDER BY r.requested_at DESC LIMIT 40`).bind(id).all();
  return {ok:true,code:enrolled?.code||null,referralClaimed:Boolean(claimed),canClaim:!claimed&&!hasOrder,
    points,loyaltyPoints,referralPoints,qualifiedOrders:purchases.count,referrals:referrals.total,
    qualifiedReferrals:referrals.qualified,tier,nextTier:points<500?"Silver":points<1500?"Gold":null,
    nextTierAt:points<500?500:points<1500?1500:null,redemptionEnabled:true,
    availablePoints:Math.max(0,Number(balance.available)),committedPoints:Number(balance.committed),
    deficitPoints:Math.max(0,-Number(balance.available)),orders:orders.results||[],redemptions:redemptions.results||[]};
}
async function claim(db,id,raw){
  const code=typeof raw==="string"?raw.trim().toUpperCase():"";
  if(!CODE.test(code))fail("Enter a valid 16-character referral code.");
  const ref=await db.prepare("SELECT member_id FROM cj_reward_members WHERE code=?").bind(code).first();
  if(!ref)fail("Referral code not found.");
  if(ref.member_id===id)fail("You cannot use your own referral code.");
  const old=await db.prepare("SELECT referrer_id FROM cj_reward_referrals WHERE referred_id=?").bind(id).first();
  if(old){if(old.referrer_id===ref.member_id)return;fail("A referral has already been linked to your account.",409);}
  // One permanent attribution, only before the first order request. No award on signup.
  const result=await db.prepare(`INSERT OR IGNORE INTO cj_reward_referrals(referred_id,referrer_id,claimed_at)
    SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM cj_order_requests WHERE member_id=?)
    AND NOT EXISTS(SELECT 1 FROM cj_reward_referrals WHERE referred_id=? AND referrer_id=?)`)
    .bind(id,ref.member_id,Date.now(),id,ref.member_id,id).run();
  if(result.meta?.changes!==1){
    const existing=await db.prepare("SELECT referrer_id FROM cj_reward_referrals WHERE referred_id=?").bind(id).first();
    if(existing?.referrer_id===ref.member_id)return;
    fail("A referral must be linked before your first order request; reciprocal referrals are not permitted.",409);
  }
}
function cleanText(v,max,label,min=1){
  const s=typeof v==="string"?v.trim():"";
  if(s.length<min||s.length>max||/[\x00-\x1f\x7f]/.test(s))fail("Enter a valid "+label+".");
  return s;
}
async function reserve(db,id,b){
  const points=b.points;
  if(typeof b.orderId!=="string"||!UUID.test(b.orderId)||!Number.isSafeInteger(points)||points<100||points%100!==0||points>moneyLimit)fail("Choose an order and a whole-dollar discount (100 points per $1).");
  const old=await db.prepare("SELECT member_id,points,status FROM cj_reward_redemptions WHERE order_id=?").bind(b.orderId).first();
  if(old?.member_id===id&&old.points===points&&old.status==="requested")return;
  const result=await db.prepare(`INSERT OR IGNORE INTO cj_reward_redemptions(order_id,member_id,points,requested_at)
    SELECT o.id,o.member_id,?,? FROM cj_order_requests o
    WHERE o.id=? AND o.member_id=? AND o.status='requested' AND o.item_total_minor>=?*10
      AND NOT EXISTS(SELECT 1 FROM cj_live_payments p WHERE p.order_id=o.id)
      AND ${wallet("o")}>=?`).bind(points,Date.now(),b.orderId,id,points,points).run();
  if(result.meta?.changes!==1){
    const current=await db.prepare("SELECT member_id,points,status FROM cj_reward_redemptions WHERE order_id=?").bind(b.orderId).first();
    if(current?.member_id===id&&current.points===points&&current.status==="requested")return;
    fail("Discount unavailable: check your available points, order status and 10% cap. Only one request is allowed per order.",409);
  }
}
async function withdraw(db,id,b){
  if(typeof b.orderId!=="string"||!UUID.test(b.orderId))fail("Invalid order reference.");
  const r=await db.prepare("UPDATE cj_reward_redemptions SET status='withdrawn',decided_at=?,decision_note='Withdrawn by customer' WHERE order_id=? AND member_id=? AND status='requested'").bind(Date.now(),b.orderId,id).run();
  if(r.meta?.changes!==1)fail("Only your pending discount request can be withdrawn.",409);
}
async function listDiscounts(db,url){
  let p=Number(url.searchParams.get("discountPage")||1);if(!Number.isSafeInteger(p)||p<1||p>10000)p=1;
  const count=await db.prepare("SELECT COUNT(*) AS n FROM cj_reward_redemptions").first();
  const rows=await db.prepare(`SELECT r.order_id,r.points,r.status,r.requested_at,r.decided_at,r.decision_note,r.quote_minor,r.cost_minor,
    o.customer_name,o.item_total_minor,o.status AS order_status
    FROM cj_reward_redemptions r JOIN cj_order_requests o ON o.id=r.order_id
    ORDER BY CASE WHEN r.status='requested' AND o.status='requested' THEN 0 ELSE 1 END,r.requested_at DESC LIMIT 40 OFFSET ?`).bind((p-1)*40).all();
  return {discounts:rows.results||[],discountPage:p,discountTotal:count.n};
}
async function decide(db,id,b,admin){
  if(b.action==="approveDiscount"){
    if(b.confirmCosts!==true)fail("Confirm the cost estimate is complete, there is no other discount, and no payment has been taken.");
    const quote=b.quoteMinor,cost=b.costMinor;
    if(!validMinor(quote)||quote<=0||!validMinor(cost)||cost<=0)fail("Enter valid final merchandise and complete cost amounts.");
    // Cap at 10% of both estimated and final merchandise; post-discount
    // contribution margin must remain at least 15%. Shipping/taxes are never discounted.
    // Atomic guarded update: a refunded earning purchase must not permit overspend.
    const result=await db.prepare(`UPDATE cj_reward_redemptions AS r SET status='approved',quote_minor=?,cost_minor=?,decided_at=?,decided_by=?,decision_note='Approved for final quote'
      WHERE r.order_id=? AND r.status='requested' AND EXISTS(SELECT 1 FROM cj_order_requests o
        WHERE o.id=r.order_id AND o.member_id=r.member_id AND o.status='requested' AND o.item_total_minor>=r.points*10 AND o.item_total_minor>=?)
      AND ?>=r.points*10 AND (? - r.points)*85>=?*100 AND ${wallet("r")}>=0`)
      .bind(quote,cost,Date.now(),admin.email,id,quote,quote,quote,cost).run();
    if(result.meta?.changes!==1)fail("Cannot approve: order must still be unpaid/requested, points must cover the discount, quote must not exceed the estimate, and the 10% cap and 15% post-discount margin must pass.",409);
    return {ok:true,message:"Discount approved. Apply it once to the final merchandise quote before arranging payment; payment is not collected here."};
  }
  const reason=cleanText(b.reason,200,"decision reason",4);
  if(b.action==="rejectDiscount"){
    const result=await db.prepare("UPDATE cj_reward_redemptions SET status='rejected',decided_at=?,decided_by=?,decision_note=? WHERE order_id=? AND status='requested'").bind(Date.now(),admin.email,reason,id).run();
    if(result.meta?.changes!==1)fail("No pending discount request.",409);
    return {ok:true,message:"Discount declined; reserved points have been released."};
  }
  if(b.action==="releaseDiscount"){
    if(b.confirmUnused!==true)fail("Confirm the approved discount has never been used in a payment or quote accepted by the customer.");
    const result=await db.prepare(`UPDATE cj_reward_redemptions SET status='rejected',decided_at=?,decided_by=?,decision_note=?
      WHERE order_id=? AND status='approved' AND NOT EXISTS(SELECT 1 FROM cj_live_payments p WHERE p.order_id=cj_reward_redemptions.order_id) AND EXISTS(SELECT 1 FROM cj_order_requests o WHERE o.id=cj_reward_redemptions.order_id AND o.status='requested')`).bind(Date.now(),admin.email,reason,id).run();
    if(result.meta?.changes!==1)fail("Only an unused discount on a still-requested order can be released.",409);
    return {ok:true,message:"Unused discount released; points returned."};
  }
  fail("Unknown discount action.");
}
async function listAdmin(db,url){
  let page=Number(url.searchParams.get("page")||1);
  if(!Number.isSafeInteger(page)||page<1||page>10000)page=1;
  const count=await db.prepare("SELECT COUNT(*) AS n FROM cj_order_requests WHERE status='fulfilled'").first();
  const rows=await db.prepare(`SELECT o.id,o.customer_name,o.item_total_minor,o.fulfilled_at,p.merchandise_minor,
     p.payment_reference,p.verified_at,p.verified_by,p.reversed_at,p.reversal_reason,r.status AS discount_status,r.points AS discount_minor,r.quote_minor AS discount_quote_minor
     FROM cj_order_requests o LEFT JOIN cj_reward_purchases p ON p.order_id=o.id LEFT JOIN cj_reward_redemptions r ON r.order_id=o.id WHERE o.status='fulfilled'
     ORDER BY o.fulfilled_at DESC,o.id LIMIT 40 OFFSET ?`).bind((page-1)*40).all();
  return {ok:true,page,total:count.n,orders:rows.results||[],...await listDiscounts(db,url)};
}
async function verify(db,id,b,admin){
  if(b.confirmPaidDelivered!==true)fail("Confirm that actual payment settled, delivery completed, and the return window passed.");
  const minor=b.merchandiseMinor;
  if(!Number.isSafeInteger(minor)||minor<1)fail("Enter the verified net merchandise amount in cents.");
  const reference=cleanText(b.paymentReference,120,"payment transaction reference",4);
  // Unique order and payment reference; one payment cannot generate repeated awards.
  const result=await db.prepare(`INSERT OR IGNORE INTO cj_reward_purchases(order_id,member_id,merchandise_minor,payment_reference,verified_at,verified_by)
     SELECT o.id,o.member_id,?,?,?,? FROM cj_order_requests o WHERE o.id=? AND o.status='fulfilled'
     AND o.item_total_minor>=? AND NOT EXISTS(SELECT 1 FROM cj_reward_redemptions r WHERE r.order_id=o.id
       AND (r.status='requested' OR (r.status='approved' AND r.quote_minor-r.points<?)))
     AND NOT EXISTS(SELECT 1 FROM cj_live_payments lp WHERE lp.order_id=o.id AND (lp.status<>'paid' OR lp.paypal_status<>'COMPLETED' OR lp.capture_id IS NULL OR lp.capture_id<>? COLLATE NOCASE OR lp.merchandise_minor<>? OR lp.verified_at IS NULL OR lp.verified_at<?))
     `).bind(minor,reference,Date.now(),admin.email,id,minor,minor,reference,minor,Date.now()-600000).run();
  if(result.meta?.changes!==1)fail("Only fulfilled orders with a unique payment reference, resolved discount, and net merchandise no higher than the estimate or approved discounted quote can be verified once.",409);
  return {ok:true,message:"Purchase verified for rewards. No payment was collected or transferred."};
}
async function reverse(db,id,b,admin){
  const reason=cleanText(b.reason,200,"reversal reason",4);
  if(b.confirmReverse!==true)fail("Confirm the refund, chargeback or correction.");
  const result=await db.prepare("UPDATE cj_reward_purchases SET reversed_at=?,reversed_by=?,reversal_reason=? WHERE order_id=? AND reversed_at IS NULL").bind(Date.now(),admin.email,reason,id).run();
  if(result.meta?.changes!==1)fail("No active purchase verification to reverse.",409);
  return {ok:true,message:"Reward qualification reversed. No refund or money movement was performed."};
}
export const isRewardsRoute=path=>path===BASE+"/rewards"||path===BASE+"/admin/rewards";
export async function handleRewardsRequest(request,env,url,requireAdmin){
  try{
    const method=request.method;
    if(method!=="GET"&&method!=="POST")fail("Method not allowed.",405);
    if(method==="POST"&&request.headers.get("Origin")!==ORIGIN)fail("Request origin not allowed.",403);
    if(!env.DB)fail("Rewards are temporarily unavailable.",503);
    if(url.pathname===BASE+"/rewards"){
      const member=await getMember(request);
      if(!member)fail("Sign in to view your rewards.",401);
      await ensure(env.DB);
      if(method==="POST"){
        const b=await parse(request);
        if(b.action==="join")await enroll(env.DB,member.id);
        else if(b.action==="claim")await claim(env.DB,member.id,b.code);
        else if(b.action==="redeem")await reserve(env.DB,member.id,b);
        else if(b.action==="withdrawDiscount")await withdraw(env.DB,member.id,b);
        else fail("Unknown rewards action.");
      }
      return json(await dashboard(env.DB,member.id));
    }
    const admin=await requireAdmin(request,env);
    if(!admin)fail("Sign in with the authorized administrator account.",401);
    await ensure(env.DB);
    if(method==="GET")return json(await listAdmin(env.DB,url));
    const b=await parse(request);
    if(typeof b.orderId!=="string"||!UUID.test(b.orderId))fail("Invalid order reference.");
    if(b.action==="verify")return json(await verify(env.DB,b.orderId,b,admin));
    if(b.action==="reverse")return json(await reverse(env.DB,b.orderId,b,admin));
    if(["approveDiscount","rejectDiscount","releaseDiscount"].includes(b.action))return json(await decide(env.DB,b.orderId,b,admin));
    fail("Unknown rewards action.");
  }catch(e){
    if(e instanceof RewardError)return json({error:e.message},e.status);
    return json({error:e.status===503?"Member or order service temporarily unavailable.":"Rewards service temporarily unavailable. Please try again."},503);
  }
}
