import assert from "node:assert/strict";
import {test} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {onRequest} from "../functions/api/support.js";
import {createSession} from "../functions/_lib/auth.js";

const origin="https://amatexglobal.com";
async function setup(){
 const sql=new DatabaseSync(":memory:");
 sql.exec(readFileSync(new URL("../schema.sql",import.meta.url),"utf8"));
 const DB={prepare(q){let values=[];return{bind(...v){values=v;return this;},async first(){return sql.prepare(q).get(...values)||null;},async all(){return {results:sql.prepare(q).all(...values)};},async run(){return {meta:{changes:sql.prepare(q).run(...values).changes}};}};}};
 const users={buyer:{id:crypto.randomUUID(),name:"Buyer",role:"member"},other:{id:crypto.randomUUID(),name:"Other",role:"member"},admin:{id:crypto.randomUUID(),name:"Owner",role:"admin"}};
 for(const [key,u] of Object.entries(users)){
  sql.prepare("INSERT INTO members(id,full_name,email,password_hash,password_salt,role) VALUES(?,?,?,?,?,?)").run(u.id,u.name,key+"@example.test","hash","salt",u.role);
  u.cookie=(await createSession(DB,u.id)).cookie.split(";")[0];
 }
 const send=async(path="",who="buyer",body,requestOrigin=origin)=>{
  const headers={Origin:requestOrigin,"Content-Type":"application/json"};
  if(who)headers.Cookie=users[who].cookie;
  const req=new Request(origin+"/api/support"+path,{method:body===undefined?"GET":"POST",headers,body:body===undefined?undefined:JSON.stringify(body)});
  const res=await onRequest({request:req,env:{DB}});
  assert.equal(res.headers.get("Cache-Control"),"no-store");return {status:res.status,body:await res.json()};
 };
 return {sql,users,send};
}
test("support requires active authentication and prevents cross-account access",async()=>{
 const s=await setup();try{
  assert.equal((await s.send("",null)).status,401);
  assert.equal((await s.send("?view=inbox","buyer")).status,403);
  assert.equal((await s.send("?thread="+s.users.other.id,"buyer")).status,403);
  assert.equal((await s.send("","buyer",{thread:s.users.other.id,text:"spoof",requestId:crypto.randomUUID()})).status,403);
  assert.equal((await s.send("","buyer",{text:"hello",requestId:crypto.randomUUID()},"https://malicious.example")).status,403);
  s.sql.prepare("UPDATE members SET status='suspended' WHERE id=?").run(s.users.buyer.id);
  assert.equal((await s.send("","buyer")).status,401);
 }finally{s.sql.close();}
});
test("private customer message and administrator reply persist; another customer cannot read them",async()=>{
 const s=await setup();try{
  const requestId=crypto.randomUUID(),p={text:"Hello support!",requestId};
  const a=await s.send("","buyer",p);assert.equal(a.status,201);assert.equal(a.body.message.role,"member");
  const b=await s.send("","buyer",p);assert.equal(b.status,200);assert.equal(b.body.message.id,a.body.message.id);
  assert.equal((await s.send("","buyer",{...p,text:"Changed"})).status,409);
  const list=await s.send("?view=inbox","admin");
  assert.equal(list.body.threads.length,1);assert.equal(list.body.threads[0].id,s.users.buyer.id);assert.equal(list.body.threads[0].lastRole,"member");
  const adminReply=await s.send("","admin",{thread:s.users.buyer.id,requestId:crypto.randomUUID(),text:"How may we help?"});
  assert.equal(adminReply.status,201);assert.equal(adminReply.body.message.role,"admin");
  const buyer=await s.send("","buyer");assert.equal(buyer.body.messages.length,2);assert.equal(buyer.body.messages[1].text,"How may we help?");
  assert.equal((await s.send("","other")).body.messages.length,0);
  assert.equal((await s.send("?thread="+s.users.buyer.id,"other")).status,403);
  assert.equal(s.sql.prepare("SELECT COUNT(*) AS n FROM member_support_messages").get().n,2);
 }finally{s.sql.close();}
});
test("admin cannot send unsolicited messages; limits and history pagination work",async()=>{
 const s=await setup();try{
  assert.equal((await s.send("","admin",{thread:s.users.other.id,requestId:crypto.randomUUID(),text:"Unsolicited"})).status,404);
  assert.equal((await s.send("","buyer",{text:"x".repeat(2001),requestId:crypto.randomUUID()})).status,400);
  for(let i=0;i<15;i++)assert.equal((await s.send("","buyer",{text:"Message "+i,requestId:crypto.randomUUID()})).status,201);
  assert.equal((await s.send("","buyer",{text:"extra",requestId:crypto.randomUUID()})).status,429);
  const insert=s.sql.prepare("INSERT INTO member_support_messages VALUES(?,?,?,?,?,?,?)");
  for(let i=0;i<100;i++)insert.run(crypto.randomUUID(),s.users.buyer.id,s.users.buyer.id,"member","Old "+i,crypto.randomUUID(),i+1);
  const recent=await s.send("","buyer");assert.equal(recent.body.messages.length,100);assert.equal(recent.body.hasOlder,true);
  const first=recent.body.messages[0];
  const older=await s.send("?"+new URLSearchParams({beforeTime:String(first.createdAt),beforeId:first.id}),"buyer");assert.equal(older.body.messages.length,15);assert.equal(older.body.hasOlder,false);
 }finally{s.sql.close();}
});
