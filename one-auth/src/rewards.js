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
  "CREATE INDEX IF NOT EXISTS cj_reward_purchase_member ON cj_reward_purchases(member_id,reversed_at)"
];
async function ensure(db){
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
  return {ok:true,code:enrolled?.code||null,referralClaimed:Boolean(claimed),canClaim:!claimed&&!hasOrder,
    points,loyaltyPoints,referralPoints,qualifiedOrders:purchases.count,referrals:referrals.total,
    qualifiedReferrals:referrals.qualified,tier,nextTier:points<500?"Silver":points<1500?"Gold":null,
    nextTierAt:points<500?500:points<1500?1500:null,redemptionEnabled:false};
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
async function listAdmin(db,url){
  let page=Number(url.searchParams.get("page")||1);
  if(!Number.isSafeInteger(page)||page<1||page>10000)page=1;
  const count=await db.prepare("SELECT COUNT(*) AS n FROM cj_order_requests WHERE status='fulfilled'").first();
  const rows=await db.prepare(`SELECT o.id,o.customer_name,o.item_total_minor,o.fulfilled_at,p.merchandise_minor,
     p.payment_reference,p.verified_at,p.verified_by,p.reversed_at,p.reversal_reason
     FROM cj_order_requests o LEFT JOIN cj_reward_purchases p ON p.order_id=o.id WHERE o.status='fulfilled'
     ORDER BY o.fulfilled_at DESC,o.id LIMIT 40 OFFSET ?`).bind((page-1)*40).all();
  return {ok:true,page,total:count.n,orders:rows.results||[]};
}
async function verify(db,id,b,admin){
  if(b.confirmPaidDelivered!==true)fail("Confirm that actual payment settled, delivery completed, and the return window passed.");
  const minor=b.merchandiseMinor;
  if(!Number.isSafeInteger(minor)||minor<1)fail("Enter the verified net merchandise amount in cents.");
  const reference=cleanText(b.paymentReference,120,"payment transaction reference",4);
  // Unique order and payment reference; one payment cannot generate repeated awards.
  const result=await db.prepare(`INSERT OR IGNORE INTO cj_reward_purchases(order_id,member_id,merchandise_minor,payment_reference,verified_at,verified_by)
     SELECT o.id,o.member_id,?,?,?,? FROM cj_order_requests o WHERE o.id=? AND o.status='fulfilled'
     AND o.item_total_minor>=?`).bind(minor,reference,Date.now(),admin.email,id,minor).run();
  if(result.meta?.changes!==1)fail("Only fulfilled orders with a unique payment reference and net merchandise amount no higher than the request estimate can be verified once.",409);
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
    fail("Unknown rewards action.");
  }catch(e){
    if(e instanceof RewardError)return json({error:e.message},e.status);
    return json({error:e.status===503?"Member or order service temporarily unavailable.":"Rewards service temporarily unavailable. Please try again."},503);
  }
}
