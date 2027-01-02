import {json,requireDatabase,findSessionMember} from "../_lib/auth.js";
const API="/api/print-work";
class Invalid extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(m,s)=>{throw new Invalid(m,s)};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=v=>{if(typeof v!=="string"||!uuid.test(v))fail("Invalid reference.");return v};
function str(v,max,required=true){if(typeof v!=="string"||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)||required&&!v.trim())fail("Check the required fields.");return v.trim()}
const rows=async(db,sql,...p)=>(await db.prepare(sql).bind(...p).all()).results||[];
const first=async(db,sql,...p)=>db.prepare(sql).bind(...p).first();
const run=async(db,sql,...p)=>db.prepare(sql).bind(...p).run();
async function schema(db){
 await run(db,`CREATE TABLE IF NOT EXISTS ag_print_workers(member_id TEXT PRIMARY KEY,skills TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN('requested','approved','declined')),created_at INTEGER NOT NULL,reviewed_at INTEGER,reviewed_by TEXT)`);
 await run(db,`CREATE TABLE IF NOT EXISTS ag_print_work(job_id TEXT PRIMARY KEY,worker_id TEXT NOT NULL,fee_cents INTEGER NOT NULL CHECK(fee_cents BETWEEN 1 AND 10000000),funding_ref TEXT NOT NULL,assigned_by TEXT NOT NULL,stage TEXT NOT NULL CHECK(stage IN('assigned','working','submitted','approved','paid')),worker_note TEXT NOT NULL DEFAULT '',completed_proof TEXT NOT NULL DEFAULT '',assigned_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,approved_at INTEGER,approved_by TEXT,payout_ref TEXT UNIQUE,paid_at INTEGER,paid_by TEXT)`);
 await run(db,"CREATE INDEX IF NOT EXISTS ag_print_work_by_worker ON ag_print_work(worker_id,stage)");
}
function isAdmin(m){if(m.role!=="admin")fail("Administrator access required.",403)}
async function body(req){if(!req.headers.get("content-type")?.startsWith("application/json"))fail("Send JSON.",415);const reader=req.body?.getReader();if(!reader)fail("Missing body.");let n=0,parts=[];while(true){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>940000){await reader.cancel();fail("Request too large.",413)}parts.push(value)}const bytes=new Uint8Array(n);let off=0;for(const p of parts){bytes.set(p,off);off+=p.length}let data;try{data=JSON.parse(new TextDecoder().decode(bytes))}catch{fail("Invalid JSON.")}if(!data||typeof data!=="object"||Array.isArray(data))fail("Invalid request.");return data;}
function validateProof(v){if(!v)return "";if(typeof v!=="string"||v.length>900000||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(v))fail("Completed proof must be a PNG under the upload limit.",413);let raw;try{raw=atob(v.slice(22))}catch{fail("Invalid completed proof.")}if(raw.length<33||raw.slice(0,8)!=="\x89PNG\r\n\x1a\n"||raw.slice(12,16)!=="IHDR")fail("Invalid completed proof.");const dim=i=>raw.charCodeAt(i)*16777216+(raw.charCodeAt(i+1)<<16)+(raw.charCodeAt(i+2)<<8)+raw.charCodeAt(i+3);if(dim(16)<1||dim(20)<1||dim(16)>900||dim(20)>900)fail("Completed proof dimensions exceed the limit.");return v;}
const jobFields="j.id AS job_id,j.project,j.product,j.size,j.color,j.quantity,j.country,j.notes";
const workerFields="w.fee_cents,w.stage,w.worker_note,w.assigned_at,w.updated_at,w.approved_at,w.paid_at,w.payout_ref,CASE WHEN w.completed_proof<>'' THEN 1 ELSE 0 END AS has_completed_proof";
async function memberData(db,m){
 const application=await first(db,"SELECT status,skills,created_at FROM ag_print_workers WHERE member_id=?",m.id);
 const hasJobs=await first(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='ag_print_jobs'");
 const assignments=application?.status==="approved"&&hasJobs?await rows(db,`SELECT ${jobFields},${workerFields} FROM ag_print_work w JOIN ag_print_jobs j ON j.id=w.job_id WHERE w.worker_id=? ORDER BY w.assigned_at DESC LIMIT 100`,m.id):[];
 const wallet=application?.status==="approved"?await first(db,`SELECT COALESCE(SUM(CASE WHEN stage IN('assigned','working','submitted') THEN fee_cents ELSE 0 END),0) AS pending_cents,COALESCE(SUM(CASE WHEN stage='approved' THEN fee_cents ELSE 0 END),0) AS payable_cents,COALESCE(SUM(CASE WHEN stage='paid' THEN fee_cents ELSE 0 END),0) AS paid_cents,COALESCE(SUM(CASE WHEN stage IN('approved','paid') THEN fee_cents ELSE 0 END),0) AS earned_cents FROM ag_print_work WHERE worker_id=?`,m.id):null;
 const data={ok:true,account:{name:m.full_name,role:m.role},application,assignments,wallet};
 if(m.role==="admin"){
 data.workers=await rows(db,`SELECT p.member_id,p.skills,p.status,p.created_at,m.full_name AS name,m.email FROM ag_print_workers p JOIN members m ON m.id=p.member_id WHERE m.status='active' ORDER BY p.created_at DESC LIMIT 200`);
 // New deployments may not have opened the original Print Studio API yet.
 const exists=hasJobs;
 data.unassigned=exists?await rows(db,`SELECT ${jobFields},j.review FROM ag_print_jobs j LEFT JOIN ag_print_work w ON w.job_id=j.id WHERE j.status='quote-ready' AND w.job_id IS NULL ORDER BY j.created_at DESC LIMIT 100`):[];
 data.managed=exists?await rows(db,`SELECT ${jobFields},${workerFields},w.worker_id,w.funding_ref,m.full_name AS worker_name FROM ag_print_work w JOIN ag_print_jobs j ON j.id=w.job_id JOIN members m ON m.id=w.worker_id ORDER BY w.assigned_at DESC LIMIT 200`):[];
 }
 return data;
}
async function change(db,m,b){
 const now=Date.now();
 if(b.action==="apply"){
  const skills=str(b.skills,300);if(b.consent!==true)fail("Confirm your application.");
  const result=await run(db,"INSERT OR IGNORE INTO ag_print_workers(member_id,skills,status,created_at) VALUES(?,?,'requested',?)",m.id,skills,now);
  if(!result.meta?.changes)fail("An application already exists. Contact support if it needs updating.",409);
  return json({ok:true},201);
 }
 if(b.action==="progress"){
  const job=id(b.jobId),stage=b.stage,note=str(b.note||"",500,false);if(!["working","submitted"].includes(stage))fail("Invalid work stage.");
  if(stage==="submitted"&&!note)fail("Describe the completed work and its readiness for review.");
  const old=stage==="working"?"assigned":"working",completed=stage==="submitted"?validateProof(b.completedProof):"";
  const r=await run(db,`UPDATE ag_print_work SET stage=?,worker_note=?,completed_proof=?,updated_at=? WHERE job_id=? AND worker_id=? AND stage=? AND EXISTS(SELECT 1 FROM ag_print_workers WHERE member_id=? AND status='approved')`,stage,note,completed,now,job,m.id,old,m.id);
  if(!r.meta?.changes)fail("Work item not found or stage changed.",409);
  return json({ok:true});
 }
 isAdmin(m);
 if(b.action==="worker-review"){
  const worker=id(b.memberId);if(!["approved","declined"].includes(b.status))fail("Invalid decision.");
  const r=await run(db,`UPDATE ag_print_workers SET status=?,reviewed_at=?,reviewed_by=? WHERE member_id=? AND status='requested' AND EXISTS(SELECT 1 FROM members WHERE id=? AND status='active')`,b.status,now,m.id,worker,worker);
  if(!r.meta?.changes)fail("Application not found or already reviewed.",409);return json({ok:true});
 }
 if(b.action==="assign"){
  const job=id(b.jobId),worker=id(b.memberId),fee=b.feeCents,ref=str(b.fundingRef,150);
  if(!Number.isSafeInteger(fee)||fee<1||fee>10000000||b.fundingConfirmed!==true)fail("Enter an agreed USD fee and confirm funding has been verified separately.");
  const paymentTable=await first(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='ag_print_payment'");if(paymentTable){const payment=await first(db,"SELECT status,worker_minor FROM ag_print_payment WHERE job_id=?",job);if(payment&&(payment.status!=="paid"||payment.worker_minor!==fee))fail("This quote requires verified customer payment and the agreed worker fee from the final price.",409);}
  const r=await run(db,`INSERT OR IGNORE INTO ag_print_work(job_id,worker_id,fee_cents,funding_ref,assigned_by,stage,assigned_at,updated_at) SELECT j.id,p.member_id,?,?,?,'assigned',?,? FROM ag_print_jobs j JOIN ag_print_workers p ON p.member_id=? AND p.status='approved' JOIN members m ON m.id=p.member_id AND m.status='active' WHERE j.id=? AND j.status='quote-ready'`,fee,ref,m.id,now,now,worker,job);
  if(!r.meta?.changes)fail("Request must have a ready quote and an approved worker, and must not already be assigned.",409);return json({ok:true},201);
 }
 if(b.action==="approve-work"){
  const job=id(b.jobId);if(b.completedConfirmed!==true)fail("Confirm you reviewed and accepted the work.");
  const r=await run(db,"UPDATE ag_print_work SET stage='approved',approved_at=?,approved_by=?,updated_at=? WHERE job_id=? AND stage='submitted'",now,m.id,now,job);
  if(!r.meta?.changes)fail("Only submitted work can be approved once.",409);return json({ok:true});
 }
 if(b.action==="record-payout"){
  const job=id(b.jobId),ref=str(b.payoutRef,150);if(b.paymentConfirmed!==true)fail("Confirm the external payment was already completed.");
  const r=await run(db,`UPDATE OR IGNORE ag_print_work SET stage='paid',payout_ref=?,paid_at=?,paid_by=?,updated_at=? WHERE job_id=? AND stage='approved'`,ref,now,m.id,now,job);
  if(!r.meta?.changes)fail("Only an approved unpaid job with a unique transfer reference can be marked paid.",409);return json({ok:true});
 }
 fail("Invalid operation.");
}
export async function onRequest({request,env}){try{
 const url=new URL(request.url);if(!["GET","POST"].includes(request.method))return json({error:"Method not allowed."},405,{Allow:"GET, POST"});
 if(request.method==="POST"&&request.headers.get("origin")!==url.origin)fail("Request origin not allowed.",403);
 const db=requireDatabase(env),m=await findSessionMember(request,db);if(!m||!["member","admin"].includes(m.role))fail("Sign in to your AmatexGlobal account.",401);
 await schema(db);
 if(request.method==="POST")return await change(db,m,await body(request));
 if(url.searchParams.get("view")==="completed"){const job=id(url.searchParams.get("id"));const row=m.role==="admin"?await first(db,"SELECT completed_proof FROM ag_print_work WHERE job_id=?",job):await first(db,"SELECT w.completed_proof FROM ag_print_work w JOIN ag_print_workers p ON p.member_id=w.worker_id AND p.status=\'approved\' WHERE w.job_id=? AND w.worker_id=?",job,m.id);if(!row?.completed_proof)fail("Completed artwork proof not found.",404);return new Response(Uint8Array.from(atob(row.completed_proof.slice(22)),c=>c.charCodeAt(0)),{headers:{"Content-Type":"image/png","Content-Disposition":"attachment; filename=completed-proof-"+job+".png","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});}
 if(url.searchParams.get("view")==="proof"){
  const job=id(url.searchParams.get("id"));
  const row=m.role==="admin"?await first(db,"SELECT proof FROM ag_print_jobs WHERE id=?",job):await first(db,`SELECT j.proof FROM ag_print_jobs j JOIN ag_print_work w ON w.job_id=j.id JOIN ag_print_workers p ON p.member_id=w.worker_id AND p.status='approved' WHERE j.id=? AND w.worker_id=? AND w.stage IN('assigned','working','submitted')`,job,m.id);
  if(!row)fail("Artwork proof not found.",404);
  const raw=atob(row.proof.slice(22));return new Response(Uint8Array.from(raw,c=>c.charCodeAt(0)),{headers:{"Content-Type":"image/png","Content-Disposition":"attachment; filename=print-proof-"+job+".png","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
 }
 return json(await memberData(db,m));
}catch(e){if(e instanceof Invalid)return json({error:e.message},e.status);return json({error:"Print worker service temporarily unavailable."},503)}}
