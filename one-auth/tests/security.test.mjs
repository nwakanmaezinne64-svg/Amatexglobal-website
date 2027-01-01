import assert from "node:assert/strict";
import {test} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {guardApi,handleSecurity} from "../src/security.js";
import {guardApi as pagesGuard,handleSecurity as pagesSecurity} from "../../functions/_lib/security.js";

const ORIGIN="https://amatexglobal.com";
function setup(guard=guardApi,adminHandle=handleSecurity){
  const sql=new DatabaseSync(":memory:");
  const DB={prepare(q){let a=[];return{bind(...args){a=args;return this;},async first(){return sql.prepare(q).get(...a)||null;},async all(){return{results:sql.prepare(q).all(...a)};},async run(){return{meta:{changes:sql.prepare(q).run(...a).changes}};}};}};
  const env={DB};let reached=0;
  function req(path,ip,method="GET",body,origin=ORIGIN){
    const headers={Origin:origin,"Content-Type":"application/json"};
    if(ip)headers["CF-Connecting-IP"]=ip;
    const r=new Request(ORIGIN+path,{method,headers,body:body?JSON.stringify(body):undefined});
    if(ip)Object.defineProperty(r,"cf",{value:{colo:"TEST"}});
    return r;
  }
  const admin=(request,allowed)=>adminHandle(request,env,async()=>allowed?{email:"owner@example.test"}:null);
  async function call(path,ip,method="GET",status=200){const response=await guard(req(path,ip,method),env,()=>{reached++;return new Response("{}",{status});});return response.status;}
  async function dashboard(body,allowed=true,ip="192.0.2.5",origin=ORIGIN){
    const r=await admin(req("/api/admin-security",ip,body?"POST":"GET",body,origin),allowed);return {status:r.status,body:await r.json()};
  }
  return {sql,call,dashboard,req,env,admin,reached:()=>reached,close:()=>sql.close()};
}
test("only owner can read or change controls; failed events are aggregated and sensitive inputs are not stored",async()=>{
 const s=setup();try{
  assert.equal((await s.dashboard(undefined,false)).status,401);
  assert.equal((await s.dashboard({action:"pause",confirm:true},true,"192.0.2.5","https://evil.example")).status,403);
  await s.call("/api/me","192.0.2.6","GET",401); // ordinary logged-out session check
  await s.call("/api/dropship/admin/wallet?token=DO_NOT_LOG","192.0.2.6","GET",401);
  await s.call("/api/dropship/admin/rewards","192.0.2.6","GET",401);
  await s.call("/api/dropship/wallet","192.0.2.6","GET",200);
  const d=(await s.dashboard()).body;
  assert.equal(d.events.length,1);assert.equal(d.events[0].count,2);assert.equal(d.events[0].category,"access_denied");assert.equal(d.events[0].canBlock,true);assert.equal(d.networkProtection,true);
  const log=JSON.stringify(s.sql.prepare("SELECT * FROM ag_sec_events").all());
  assert.ok(!log.includes("DO_NOT_LOG")&&!log.includes("192.0.2.6")&&!log.includes("/api/"));
 }finally{s.close();}
});
test("block and unblock contain a network on protected APIs, protect owner recovery and expire automatically",async()=>{
 const s=setup();try{
  await s.call("/api/dropship/admin/wallet","192.0.2.6","GET",401);
  await s.call("/api/dropship/admin/wallet","192.0.2.5","GET",401);
  const events=(await s.dashboard()).body.events,other=events.find(e=>e.canBlock),own=events.find(e=>!e.canBlock);
  assert.equal((await s.dashboard({action:"block",eventId:own.id,confirm:true})).status,409);
  assert.equal((await s.dashboard({action:"block",eventId:other.id})).status,400);
  assert.equal((await s.dashboard({action:"block",eventId:other.id,confirm:true})).status,200);
  const before=s.reached();assert.equal(await s.call("/api/dropship/orders","192.0.2.6","POST"),403);assert.equal(s.reached(),before);
  assert.equal(await s.call("/api/dropship/orders","192.0.2.7","POST"),200);
  assert.equal(await s.call("/api/me","192.0.2.6"),200);assert.equal(await s.call("/api/login","192.0.2.6","POST"),200);
  const d=(await s.dashboard()).body;assert.equal(d.blocks.length,1);assert.ok(d.events.find(e=>e.category==="network_blocked"));assert.equal(d.actions[0].kind,"block");
  assert.equal((await s.dashboard({action:"unblock",blockId:d.blocks[0].id,confirm:true})).status,200);
  assert.equal(await s.call("/api/dropship/orders","192.0.2.6","POST"),200);
  await s.dashboard({action:"block",eventId:other.id,confirm:true});s.sql.prepare("UPDATE ag_sec_blocks SET until_at=?").run(Date.now()-1);
  assert.equal(await s.call("/api/dropship/orders","192.0.2.6","POST"),200);
 }finally{s.close();}
});
test("emergency pause stops writes before downstream handler, preserves reads and recovery, and resumes",async()=>{
 const s=setup(pagesGuard,pagesSecurity);try{
  assert.equal((await s.dashboard({action:"pause",confirm:true})).status,200);
  const before=s.reached();assert.equal(await s.call("/api/register","192.0.2.6","POST"),503);assert.equal(s.reached(),before);
  assert.equal(await s.call("/api/support","192.0.2.6","GET"),200);
  assert.equal(await s.call("/api/login","192.0.2.6","POST"),200);
  assert.equal(await s.call("/api/admin-security","192.0.2.6","POST"),200);
  assert.equal((await s.dashboard({action:"resume",confirm:true})).status,200);
  assert.equal(await s.call("/api/support","192.0.2.6","POST"),200);
  await s.dashboard({action:"pause",confirm:true});s.sql.prepare("UPDATE ag_sec_config SET pause_until=?").run(Date.now()-1);
  assert.equal(await s.call("/api/support","192.0.2.6","POST"),200);
 }finally{s.close();}
});
test("repeated password failures throttle only password sign-in and unknown metadata cannot be blocked",async()=>{
 const s=setup();try{
  for(let i=0;i<12;i++)assert.equal(await s.call("/api/login","192.0.2.6","POST",401),401);
  const before=s.reached();assert.equal(await s.call("/api/login","192.0.2.6","POST"),429);assert.equal(s.reached(),before);
  assert.equal(await s.call("/api/login","192.0.2.7","POST"),200);
  assert.equal(await s.call("/api/admin-google/start","192.0.2.6"),200);
  assert.equal(await s.call("/api/dropship/products","192.0.2.6"),200);
  await s.call("/api/dropship/admin/wallet",null,"GET",403);
  const d=(await s.dashboard()).body;assert.equal(d.events.find(e=>e.network==="Unavailable").canBlock,false);
  assert.equal((await s.dashboard({action:"block",eventId:d.events.find(e=>e.network==="Unavailable").id,confirm:true})).status,409);
  s.sql.prepare("UPDATE ag_sec_events SET last_at=? WHERE category='sign_in_failed'").run(Date.now()-16*60000);
  assert.equal(await s.call("/api/login","192.0.2.6","POST"),200);
 }finally{s.close();}
});
