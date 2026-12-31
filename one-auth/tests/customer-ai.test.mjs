import {test} from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {handleCustomerAI} from "../src/customer-ai.js";

const base="https://amatexglobal.com/api/dropship/support-ai",origin="https://amatexglobal.com";
function setup(){
 const sql=new DatabaseSync(":memory:");
 const DB={prepare(q){let args=[];return{bind(...a){args=a;return this;},async first(){return sql.prepare(q).get(...args)||null;},async run(){return{meta:{changes:sql.prepare(q).run(...args).changes}};}};}};
 let called=0,modelRequest;
 const env={DB,AI_SUPPORT_ENABLED:"true",AI:{async run(model,data){called++;modelRequest={model,data};return{response:"AmatexGlobal is an independent digital platform offering public information about its store and services."};}}};
 async function ask(question,opts={}){
 const url=new URL(base+(opts.status?"/status":"")),headers={Origin:opts.origin||origin,"Content-Type":"application/json","CF-Connecting-IP":opts.ip||"192.0.2.5"};
 const r=await handleCustomerAI(new Request(url,{method:opts.status?"GET":"POST",headers,body:opts.status?undefined:JSON.stringify({question,previous:opts.previous})}),env,url);
 assert.equal(r.headers.get("Cache-Control"),"no-store");return {status:r.status,data:await r.json()};}
 return {sql,env,ask,get called(){return called;},get modelRequest(){return modelRequest;}};
}
test("configured model answers general questions without any user or payment data",async()=>{
 const s=setup();try{
  assert.equal((await s.ask("",{status:true})).data.aiConfigured,true);
  const a=await s.ask("What is AmatexGlobal?");
  assert.equal(a.data.mode,"ai");assert.equal(s.called,1);
  assert.equal(s.modelRequest.model,"@cf/ibm-granite/granite-4.0-h-micro");assert.equal(s.modelRequest.data.max_tokens,240);
  assert.equal(s.modelRequest.data.messages.length,2);
  assert.match(s.modelRequest.data.messages[0].content,/Online checkout is disabled/);
  assert.equal(s.sql.prepare("SELECT SUM(calls) AS n FROM customer_ai_usage").get().n,1);
  assert.notEqual(s.sql.prepare("SELECT visitor FROM customer_ai_usage").get().visitor,"192.0.2.5");
 }finally{s.sql.close();}
});
test("payments, refunds, personal data, order status and cross-origin are held without model calls",async()=>{
 const s=setup();try{
  for(const text of ["Can I pay today?","Where is my order?","Refund please","Hello my phone +12025550123","My email buyer@example.test","My password is abc","How can I order?"]){
   const r=await s.ask(text);assert.equal(r.status,200);assert.equal(r.data.mode,"guidance");}
  assert.equal(s.called,0);
  assert.equal((await s.ask("Hello",{origin:"https://wrong.test"})).status,403);
  assert.equal((await s.ask("x".repeat(501))).status,400);
  assert.equal((await s.ask("Hello",{previous:["my email a@b.test"]})).data.mode,"guidance");
  assert.equal(s.called,0);
 }finally{s.sql.close();}
});
test("per-visitor and global quotas are enforced atomically and provider failures are honest",async()=>{
 const s=setup();try{
  for(let i=0;i<10;i++)assert.equal((await s.ask("Tell me about the business.")).data.mode,"ai");
  assert.equal((await s.ask("What is AmatexGlobal?")).data.mode,"limit");assert.equal(s.called,10);
  for(let i=0;i<70;i++)assert.equal((await s.ask("Tell me about this platform.",{ip:"198.51.100."+i})).data.mode,"ai");
  assert.equal((await s.ask("Tell me more.",{ip:"198.51.100.250"})).data.mode,"limit");assert.equal(s.called,80);
  assert.equal(s.sql.prepare("SELECT SUM(calls) AS n FROM customer_ai_usage").get().n,80);
 }finally{s.sql.close();}
 const z=setup();try{z.env.AI_SUPPORT_ENABLED="false";assert.equal((await z.ask("Tell me about AmatexGlobal")).data.mode,"unavailable");assert.equal(z.called,0);
 z.env.AI_SUPPORT_ENABLED="true";z.env.AI.run=async()=>{throw Error("provider unavailable")};assert.equal((await z.ask("What is the platform?")).data.mode,"unavailable");
 z.env.AI.run=async()=>({response:"Send money to fake@example.test"});assert.equal((await z.ask("Tell me about this site")).data.mode,"guidance");
 }finally{z.sql.close();}
});
