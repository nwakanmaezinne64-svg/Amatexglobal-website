// Private customer/admin support conversations. No external messaging or public posting.
import { json, requireDatabase, findSessionMember } from "../_lib/auth.js";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId=v=>typeof v==="string"&&UUID.test(v);
class SupportError extends Error{constructor(message,status=400){super(message);this.status=status;}}
function reject(message,status){throw new SupportError(message,status);}
async function schema(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS member_support_messages (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    sender_role TEXT NOT NULL CHECK(sender_role IN ('member','admin')),
    message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 2000),
    request_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(sender_id,request_id)
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS member_support_thread ON member_support_messages(member_id,created_at DESC,id DESC)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS member_support_sender ON member_support_messages(sender_id,created_at DESC)").run();
}
const publicMessage=m=>({id:m.id,role:m.sender_role,text:m.message,createdAt:m.created_at});
function adminOnly(member){if(member.role!=="admin")reject("Administrator access required.",403);}
async function inbox(db,url,member){
  adminOnly(member);
  const offset=Number(url.searchParams.get("offset")||"0");
  if(!Number.isSafeInteger(offset)||offset<0||offset>10000)reject("Invalid inbox page.");
  const q=(url.searchParams.get("q")||"").trim().slice(0,100).toLowerCase();
  const rows=(await db.prepare(`SELECT m.id,m.full_name,m.email,m.status,s.sender_role,s.message,s.created_at
    FROM members m
    JOIN member_support_messages s ON s.id=(SELECT id FROM member_support_messages WHERE member_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1)
    WHERE m.role='member' AND (instr(lower(m.full_name),?)>0 OR instr(lower(m.email),?)>0)
    ORDER BY s.created_at DESC,s.id DESC LIMIT 51 OFFSET ?`).bind(q,q,offset).all()).results||[];
  return json({ok:true,account:{role:"admin",name:member.full_name},threads:rows.slice(0,50).map(m=>({id:m.id,name:m.full_name,email:m.email,status:m.status,lastRole:m.sender_role,lastText:m.message.slice(0,100),updatedAt:m.created_at})),hasMore:rows.length>50,offset});
}
async function selectThread(db,member,id){
  if(member.role==="member"){
    if(id&&id!==member.id)reject("Conversation unavailable.",403);
    return {id:member.id,full_name:member.full_name,status:"active"};
  }
  adminOnly(member);
  if(!isId(id))reject("Choose a customer conversation.");
  const row=await db.prepare("SELECT id,full_name,email,status FROM members WHERE id=? AND role='member' AND EXISTS (SELECT 1 FROM member_support_messages WHERE member_id=members.id) LIMIT 1").bind(id).first();
  if(!row)reject("Conversation unavailable.",404);
  return row;
}
async function messages(db,url,member){
  const customer=await selectThread(db,member,url.searchParams.get("thread"));
  const time=url.searchParams.get("beforeTime"),id=url.searchParams.get("beforeId");
  if((time!==null||id!==null)&&(!Number.isSafeInteger(Number(time))||Number(time)<0||!isId(id)))reject("Invalid message history cursor.");
  const where=time!==null?" AND (created_at<? OR (created_at=? AND id<?))":"";
  const rows=(await db.prepare("SELECT id,sender_role,message,created_at FROM member_support_messages WHERE member_id=?"+where+" ORDER BY created_at DESC,id DESC LIMIT 101").bind(customer.id,...(time!==null?[Number(time),Number(time),id]:[])).all()).results||[];
  return json({ok:true,account:{role:member.role,name:member.full_name},thread:{id:customer.id,name:customer.full_name,status:customer.status,...(member.role==="admin"?{email:customer.email}:{})},messages:rows.slice(0,100).reverse().map(publicMessage),hasOlder:rows.length>100});
}
async function input(request){
  const type=request.headers.get("Content-Type")||"";
  if(!type.toLowerCase().startsWith("application/json"))reject("Send JSON.",415);
  if(Number(request.headers.get("Content-Length"))>12000)reject("Message request is too large.",413);
  const raw=await request.text();
  if(new TextEncoder().encode(raw).length>12000)reject("Message request is too large.",413);
  let body;try{body=JSON.parse(raw);}catch{reject("Invalid message.");}
  if(!body||typeof body!=="object"||Array.isArray(body))reject("Invalid message.");
  const message=typeof body.text==="string"?body.text.trim():"";
  if(!message||message.length>2000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message))reject("Write a message between 1 and 2,000 characters.");
  if(!isId(body.requestId))reject("Invalid message reference; refresh and try again.");
  if(body.thread!==undefined&&body.thread!==null&&!isId(body.thread))reject("Invalid conversation.");
  return {message,requestId:body.requestId.toLowerCase(),thread:body.thread};
}
async function send(db,request,member){
  const data=await input(request);
  const customer=await selectThread(db,member,data.thread);
  if(customer.status!=="active")reject("This member account is not active.",409);
  const existing=()=>db.prepare("SELECT id,member_id,sender_role,message,created_at FROM member_support_messages WHERE sender_id=? AND request_id=?").bind(member.id,data.requestId).first();
  const complete=old=>{
    if(old.member_id!==customer.id||old.message!==data.message)reject("This message reference was already used for a different message.",409);
    return json({ok:true,message:publicMessage(old),deduplicated:true});
  };
  const old=await existing();if(old)return complete(old);
  const now=Date.now(),id=crypto.randomUUID(),admin=member.role==="admin";
  const result=await db.prepare(`INSERT OR IGNORE INTO member_support_messages (id,member_id,sender_id,sender_role,message,request_id,created_at)
    SELECT ?,?,?,?,?,?,? WHERE
    (SELECT COUNT(*) FROM member_support_messages WHERE sender_id=? AND created_at>?) < ?
    AND (SELECT COUNT(*) FROM member_support_messages WHERE sender_id=? AND created_at>?) < ?`).bind(id,customer.id,member.id,member.role,data.message,data.requestId,now,member.id,now-60000,admin?60:15,member.id,now-86400000,admin?1000:100).run();
  if(result.meta?.changes===1)return json({ok:true,message:{id,role:member.role,text:data.message,createdAt:now}},201);
  const concurrent=await existing();if(concurrent)return complete(concurrent);
  reject("Message limit reached. Please wait and try again.",429);
}
export async function onRequest({request,env}){
  try{
    if(!["GET","POST"].includes(request.method))return json({error:"Method not allowed."},405,{"Allow":"GET, POST"});
    const url=new URL(request.url);
    if(request.method==="POST"&&request.headers.get("Origin")!==url.origin)reject("Request origin not allowed.",403);
    const db=requireDatabase(env);
    const member=await findSessionMember(request,db);
    if(!member)reject("Sign in to your AmatexGlobal account.",401);
    if(!["admin","member"].includes(member.role))reject("Support access unavailable.",403);
    await schema(db);
    if(request.method==="POST")return await send(db,request,member);
    if(url.searchParams.get("view")==="inbox")return await inbox(db,url,member);
    if(url.searchParams.get("view")==="account")return json({ok:true,account:{id:member.id,name:member.full_name,role:member.role}});
    return await messages(db,url,member);
  }catch(e){
    if(e instanceof SupportError)return json({error:e.message},e.status);
    return json({error:"Support messaging is temporarily unavailable. Please try again later."},503);
  }
}
