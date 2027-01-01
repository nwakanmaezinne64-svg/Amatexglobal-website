// Lightweight application API protection. No bodies, query strings, cookies,
// passwords, emails or raw IP addresses are stored in the event log.
const ORIGIN="https://amatexglobal.com", BUCKET=300000, RETENTION=7*86400000, BLOCK=3600000, PAUSE=900000;
const schema=[
  "CREATE TABLE IF NOT EXISTS ag_sec_config (id INTEGER PRIMARY KEY CHECK(id=1), secret TEXT NOT NULL, pause_until INTEGER NOT NULL DEFAULT 0)",
  `CREATE TABLE IF NOT EXISTS ag_sec_events (id TEXT PRIMARY KEY, bucket INTEGER NOT NULL, source TEXT NOT NULL, category TEXT NOT NULL, area TEXT NOT NULL, count INTEGER NOT NULL, last_at INTEGER NOT NULL, UNIQUE(bucket,source,category,area))`,
  "CREATE INDEX IF NOT EXISTS ag_sec_events_bucket ON ag_sec_events(bucket)",
  "CREATE INDEX IF NOT EXISTS ag_sec_events_source ON ag_sec_events(source,category,last_at)",
  "CREATE TABLE IF NOT EXISTS ag_sec_blocks (source TEXT PRIMARY KEY, until_at INTEGER NOT NULL, created_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS ag_sec_actions (id TEXT PRIMARY KEY, kind TEXT NOT NULL, source TEXT NOT NULL, at INTEGER NOT NULL, until_at INTEGER NOT NULL)",
  "INSERT OR IGNORE INTO ag_sec_config(id,secret) VALUES(1,lower(hex(randomblob(32))))"
];
const json=(body,status=200,extra={})=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...extra}});
const sourcePattern=/^[a-f0-9]{64}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const prepared=new WeakMap();
async function ensure(db){
  if(!db)throw Error("No monitoring database");
  if(prepared.has(db))return prepared.get(db);
  const p=(async()=>{for(const sql of schema)await db.prepare(sql).run();})().catch(e=>{prepared.delete(db);throw e;});
  prepared.set(db,p);return p;
}
async function config(db){
  if(!db)throw Error("No monitoring database");
  // Healthy requests need a point lookup, not a series of DDL statements.
  try{const row=await db.prepare("SELECT secret,pause_until FROM ag_sec_config WHERE id=1").first();if(row)return row;}catch{}
  await ensure(db);
  return db.prepare("SELECT secret,pause_until FROM ag_sec_config WHERE id=1").first();
}
async function fingerprint(req,key){
  // Only use Cloudflare edge-provided network metadata on the deployed website.
  // A network address may represent several people; it is not an identity.
  const ip=req.headers.get("CF-Connecting-IP")||"";
  if(!req.cf||!["amatexglobal.com","www.amatexglobal.com"].includes(new URL(req.url).hostname)||!ip||ip.length>45||!/^[0-9a-f:.]+$/i.test(ip)||!/[.:]/.test(ip))return "unknown";
  const h=await crypto.subtle.importKey("raw",new TextEncoder().encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",h,new TextEncoder().encode(ip.toLowerCase()))),b=>b.toString(16).padStart(2,"0")).join("");
}
function area(path){
  if(path==="/api/admin-security"||path==="/api/dropship/admin/security")return "Security center";
  if(path.startsWith("/api/admin-google")||path.startsWith("/api/auth/")||["/api/login","/api/register","/api/logout","/api/me"].includes(path))return "Sign-in and accounts";
  if(path==="/api/admin-live-payments"||path.startsWith("/api/dropship/admin/")||path==="/api/staff/roles"||path==="/api/paypal-auth-check"||path==="/api/cj-auth-check")return "Administration";
  if(path==="/api/live-payments"||path.startsWith("/api/dropship/"))return "Store and checkout";
  if(path.startsWith("/api/market/"))return "Marketplace";
  if(path.startsWith("/api/support"))return "Support";
  return "Other API";
}
const control=p=>p==="/api/admin-security"||p==="/api/dropship/admin/security";
const recovery=p=>control(p)||["/api/login","/api/logout","/api/me","/api/auth/me","/api/auth/logout"].includes(p)||p.startsWith("/api/admin-google/")||p.startsWith("/api/auth/google/");
const isWrite=m=>["POST","PUT","PATCH","DELETE"].includes(m);
const privileged=(p)=>control(p)||area(p)==="Administration";
function classify(req,res){
  const p=new URL(req.url).pathname,status=res.status;
  if(p==="/api/login"&&req.method==="POST"&&status===401)return "sign_in_failed";
  if((p==="/api/admin-google/callback"||p==="/api/auth/google/callback")&&status>=300&&status<400){
    try{const q=new URL(res.headers.get("Location"),ORIGIN).searchParams;const v=q.get("google")||q.get("signin");if(["not_admin","identity_failed","state_error","identity_rejected"].includes(v))return "sign_in_failed";}catch{}
  }
  if(status===403||status===401&&privileged(p))return "access_denied";
  if(status===429)return "rate_limited";
  if(status===404)return "api_not_found";
  if(status===400&&isWrite(req.method))return "invalid_request";
  if(status>=500)return "service_error";
  return null;
}
async function record(db,source,category,section,now=Date.now()){
  const b=Math.floor(now/BUCKET)*BUCKET;
  // Bound event storage by time and per-window diversity, aggregate duplicates;
  // a distributed flood must not create unlimited monitoring records.
  await db.prepare("DELETE FROM ag_sec_events WHERE bucket<?").bind(now-RETENTION).run();
  await db.prepare(`INSERT INTO ag_sec_events(id,bucket,source,category,area,count,last_at)
    SELECT ?,?,?,?,?,1,? WHERE EXISTS(SELECT 1 FROM ag_sec_events WHERE bucket=? AND source=? AND category=? AND area=?)
       OR (SELECT COUNT(*) FROM ag_sec_events WHERE bucket=?)<100
    ON CONFLICT(bucket,source,category,area) DO UPDATE SET count=count+1,last_at=excluded.last_at`)
    .bind(crypto.randomUUID(),b,source,category,section,now,b,source,category,section,b).run();
}
async function safeRecord(db,source,category,section){try{await record(db,source,category,section);}catch{console.warn("Security event could not be recorded");}}
export async function guardApi(req,env,next){
  const path=new URL(req.url).pathname;
  if(!path.startsWith("/api/")||req.method==="OPTIONS")return next();
  const db=env.DB;let c,source="unknown";
  // Monitoring failure never disables existing authorization or takes down the site.
  // The admin dashboard reports unavailable instead of implying protection.
  try{
    c=await config(db);source=await fingerprint(req,c.secret);
    const now=Date.now(),section=area(path);
    if(!recovery(path)){
      if(c.pause_until>now&&isWrite(req.method)){
        await safeRecord(db,source,"write_paused",section);return json({error:"This action is temporarily paused for security review. Try again later."},503,{"Retry-After":"60"});
      }
      if(source!=="unknown"){
        const block=await db.prepare("SELECT until_at FROM ag_sec_blocks WHERE source=? AND until_at>?").bind(source,now).first();
        if(block){await safeRecord(db,source,"network_blocked",section);return json({error:"This network is temporarily restricted. If you believe this is a mistake, contact support."},403);}
      }
    }
    // Password-guessing mitigation, scoped to password sign-in only; no account lockout.
    if(path==="/api/login"&&req.method==="POST"&&source!=="unknown"){
      const failed=await db.prepare("SELECT COALESCE(SUM(count),0) AS n FROM ag_sec_events WHERE source=? AND category='sign_in_failed' AND last_at>?").bind(source,now-PAUSE).first();
      if(failed.n>=12){await safeRecord(db,source,"sign_in_throttled",section);return json({error:"Too many unsuccessful sign-ins from this network. Wait 15 minutes or use your authorized Google sign-in."},429,{"Retry-After":"900"});}
    }
  }catch{console.warn("Application security monitoring unavailable");}
  let response;
  try{response=await next();}catch(e){if(c)await safeRecord(db,source,"service_error",area(path));throw e;}
  if(c){const category=classify(req,response);if(category)await safeRecord(db,source,category,area(path));}
  return response;
}
class ErrorStatus extends Error{constructor(message,status=400){super(message);this.status=status;}}
const reject=(message,status)=>{throw new ErrorStatus(message,status);};
async function parse(req){
  if(!(req.headers.get("Content-Type")||"").toLowerCase().startsWith("application/json"))reject("JSON required.",415);
  if(Number(req.headers.get("Content-Length"))>2048)reject("Request too large.",413);
  const raw=await req.text();if(raw.length>2048)reject("Request too large.",413);
  let b;try{b=JSON.parse(raw);}catch{reject("Invalid JSON.");}
  if(!b||typeof b!=="object"||Array.isArray(b))reject("Invalid request.");return b;
}
async function audit(db,kind,source,until){await db.prepare("INSERT INTO ag_sec_actions VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),kind,source,Date.now(),until).run();}
async function dashboard(db,c,own){
  const now=Date.now();
  await db.prepare("DELETE FROM ag_sec_events WHERE bucket<?").bind(now-RETENTION).run();
  await db.prepare("DELETE FROM ag_sec_blocks WHERE until_at<=?").bind(now).run();
  await db.prepare("DELETE FROM ag_sec_actions WHERE at<?").bind(now-RETENTION).run();
  const counts=await db.prepare("SELECT category,SUM(count) AS count FROM ag_sec_events WHERE last_at>=? GROUP BY category").bind(now-86400000).all();
  const events=await db.prepare("SELECT e.id,e.source,e.category,e.area,e.count,e.last_at,b.until_at FROM ag_sec_events e LEFT JOIN ag_sec_blocks b ON b.source=e.source AND b.until_at>? WHERE e.bucket>=? ORDER BY e.last_at DESC LIMIT 80").bind(now,now-RETENTION).all();
  const blocks=await db.prepare("SELECT source,until_at,created_at FROM ag_sec_blocks WHERE until_at>? ORDER BY until_at LIMIT 100").bind(now).all();
  const actions=await db.prepare("SELECT kind,source,at,until_at FROM ag_sec_actions ORDER BY at DESC LIMIT 50").all();
  const masked=s=>s==="unknown"?"Unavailable":s.slice(0,12);
  return {ok:true,networkProtection:own!=="unknown",pauseUntil:c.pause_until>now?c.pause_until:0,counts:counts.results||[],events:(events.results||[]).map(e=>({id:e.id,network:masked(e.source),category:e.category,area:e.area,count:e.count,lastAt:e.last_at,blockedUntil:e.until_at||0,canBlock:e.source!=="unknown"&&own!=="unknown"&&e.source!==own&&!e.until_at&&["sign_in_failed","access_denied","rate_limited","api_not_found","invalid_request","sign_in_throttled"].includes(e.category)})),blocks:(blocks.results||[]).map(b=>({id:b.source,network:masked(b.source),untilAt:b.until_at,createdAt:b.created_at})),actions:(actions.results||[]).map(a=>({kind:a.kind,network:a.source==="all"?"All protected APIs":masked(a.source),at:a.at,untilAt:a.until_at}))};
}
export async function handleSecurity(req,env,requireAdmin){
  try{
    if(!["GET","POST"].includes(req.method))reject("Method not allowed.",405);
    if(new URL(req.url).origin!==ORIGIN)reject("Open the security center on amatexglobal.com.",403);
    if(req.method==="POST"&&req.headers.get("Origin")!==ORIGIN)reject("Request origin not allowed.",403);
    if(!env.DB)reject("Security monitoring database unavailable.",503);
    const admin=await requireAdmin(req,env);if(!admin)reject("Owner administrator sign-in required.",401);
    const db=env.DB,c=await config(db),own=await fingerprint(req,c.secret);
    if(req.method==="POST"){
      const b=await parse(req),now=Date.now();
      if(b.confirm!==true)reject("Confirm the security action.");
      if(b.action==="block"){
        if(!uuid.test(b.eventId||"")||own==="unknown")reject("Network block requires an identifiable administrator network and existing event.");
        const event=await db.prepare("SELECT source,category FROM ag_sec_events WHERE id=? AND bucket>=?").bind(b.eventId,now-RETENTION).first();
        if(!event||event.source==="unknown"||event.source===own||!sourcePattern.test(event.source)||!["sign_in_failed","access_denied","rate_limited","api_not_found","invalid_request","sign_in_throttled"].includes(event.category))reject("This event cannot be blocked. Your own network and service errors are not eligible.",409);
        const result=await db.prepare("INSERT INTO ag_sec_blocks(source,until_at,created_at) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM ag_sec_blocks WHERE until_at>?)<100 ON CONFLICT(source) DO UPDATE SET until_at=excluded.until_at,created_at=excluded.created_at").bind(event.source,now+BLOCK,now,now).run();
        if(result.meta?.changes!==1)reject("Active block limit reached. Review existing blocks.",409);
        await audit(db,"block",event.source,now+BLOCK);
      }else if(b.action==="unblock"){
        if(!sourcePattern.test(b.blockId||""))reject("Invalid block.");
        const result=await db.prepare("DELETE FROM ag_sec_blocks WHERE source=? AND until_at>?").bind(b.blockId,now).run();
        if(result.meta?.changes!==1)reject("Block already expired or removed.",409);
        await audit(db,"unblock",b.blockId,0);
      }else if(b.action==="pause"||b.action==="resume"){
        const until=b.action==="pause"?now+PAUSE:0;
        await db.prepare("UPDATE ag_sec_config SET pause_until=? WHERE id=1").bind(until).run();
        await audit(db,b.action,"all",until);
      }else reject("Unknown security action.");
    }
    return json(await dashboard(db,await config(db),own));
  }catch(e){if(e instanceof ErrorStatus)return json({ok:false,error:e.message},e.status);console.warn("Security center unavailable");return json({ok:false,error:"Security monitoring temporarily unavailable. Existing authorization controls remain in effect."},503);}
}
