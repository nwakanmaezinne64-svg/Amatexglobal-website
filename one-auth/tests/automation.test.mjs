import assert from "node:assert/strict";
import {test} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {runAutomation,automationStatus} from "../src/automation.js";
import {orderPayload} from "../src/checkout.js";

function setup(){
  const sql=new DatabaseSync(":memory:");
  const DB={prepare(query){let values=[];return{bind(...a){values=a;return this;},async first(){return sql.prepare(query).get(...values)||null;},async all(){return{results:sql.prepare(query).all(...values)};},async run(){return{meta:{changes:sql.prepare(query).run(...values).changes}};}};}};
  return {sql,env:{DB,ADMIN_EMAIL:"owner@example.test"}};
}
test("auto review holds unpaid requests, detects changed listing and does not edit order statuses",async()=>{
 const {sql,env}=setup();
 try{
  sql.exec("CREATE TABLE cj_order_requests(id TEXT,status TEXT,items_json TEXT,created_at INTEGER); CREATE TABLE cj_store_products(id TEXT,cj_product_id TEXT,price_minor INTEGER,status TEXT,country_code TEXT);");
  sql.prepare("INSERT INTO cj_store_products VALUES('p','cj',2800,'active','CN')").run();
  const row=sql.prepare("INSERT INTO cj_order_requests VALUES(?,?,?,?)");
  const item={productId:"p",cjProductId:"cj",unitMinor:2800,warehouse:"CN",quantity:1};
  row.run("one","requested",JSON.stringify([item]),1);
  row.run("two","requested",JSON.stringify([{...item,unitMinor:2000}]),2);
  row.run("three","cancelled",JSON.stringify([item]),3);
  const prev=globalThis.fetch;globalThis.fetch=()=>{throw Error("Unexpected network call");};
  try{await runAutomation(env,Date.now()-1000);await runAutomation(env);}finally{globalThis.fetch=prev;}
  const result=sql.prepare("SELECT order_id,outcome FROM cj_automation_reviews ORDER BY order_id").all().map(x=>({...x}));
  assert.deepEqual(result,[{order_id:"one",outcome:"hold_unpaid"},{order_id:"two",outcome:"hold_catalogue"}]);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM cj_order_requests WHERE status='requested'").get().n,2);
  const r=await automationStatus(new Request("https://amatexglobal.com/api/dropship/admin/automation"),env,async()=>null);
  assert.equal(r.status,401);
  const ok=await automationStatus(new Request("https://amatexglobal.com/api/dropship/admin/automation"),env,async()=>({email:env.ADMIN_EMAIL}));
  const data=await ok.json();assert.equal(data.liveFulfilmentEnabled,false);assert.equal(data.reviews.length,2);assert.equal(data.pending,0);assert.equal(data.health.state,"ok");
 }finally{sql.close();}
});
test("missing sandbox opt-in or credentials cannot capture even with live credentials",async()=>{
 const {sql,env}=setup();
 const prev=globalThis.fetch;globalThis.fetch=()=>{throw Error("Unexpected network call");};
 try{
  const now=Date.now();
  sql.exec("CREATE TABLE cj_checkout_tests (id TEXT, admin_email TEXT, created_at INTEGER, status TEXT, paypal_order_id TEXT, capture_id TEXT)");
  sql.prepare("INSERT INTO cj_checkout_tests VALUES(?,?,?,?,?,?)").run("test-1",env.ADMIN_EMAIL,now,"created","ORD1",null);
  Object.assign(env,{AUTO_SANDBOX_CAPTURE:"true",PAYPAL_CLIENT_ID:"live",PAYPAL_CLIENT_SECRET:"live"});
  await runAutomation(env,now);
  assert.equal(sql.prepare("SELECT sandbox_checked FROM cj_automation_health").get().sandbox_checked,0);
  assert.equal(sql.prepare("SELECT capture_id FROM cj_checkout_tests").get().capture_id,null);
 }finally{globalThis.fetch=prev;sql.close();}
});
test("sandbox auto-capture verifies approval and amount; repeated run does not recapture or call CJ",async()=>{
 const {sql,env}=setup();
 Object.assign(env,{AUTO_SANDBOX_CAPTURE:"true",PAYPAL_SANDBOX_CLIENT_ID:"test",PAYPAL_SANDBOX_CLIENT_SECRET:"secret"});
 const now=Date.now(),id="TEST-QUOTE",q={productId:"p",totalMinor:1000,itemMinor:1000,priceMinor:1000,quantity:1,title:"Sample",variant:{vid:"v",sku:"s"},shipping:{shippingMinor:0},address:{country:"US",line1:"Test",city:"Test",region:"CA",postal:"90001"}};
 sql.exec("CREATE TABLE cj_checkout_tests(id TEXT PRIMARY KEY,admin_email TEXT,created_at INTEGER,expires_at INTEGER,quote_json TEXT,status TEXT,paypal_order_id TEXT UNIQUE,approval_url TEXT,capture_id TEXT)");
 sql.prepare("INSERT INTO cj_checkout_tests VALUES(?,?,?,?,?,?,?,?,?)").run(id,env.ADMIN_EMAIL,now,now+600000,JSON.stringify(q),"created","ORD1","sandbox",null);
 let captures=0;
 const prev=globalThis.fetch;
 globalThis.fetch=async(url,opt)=>{
  assert.equal(new URL(url).origin,"https://api-m.sandbox.paypal.com");
  const p=new URL(url).pathname;
  if(p.endsWith("/token"))return Response.json({access_token:"test-token",token_type:"Bearer"});
  if(p.endsWith("/capture")){assert.equal(opt.headers["PayPal-Request-Id"],"c-"+id);captures++;return Response.json({status:"COMPLETED"});}
  const data={id:"ORD1",status:captures?"COMPLETED":"APPROVED",intent:"CAPTURE",purchase_units:orderPayload(id,q).purchase_units};
  if(captures)data.purchase_units[0].payments={captures:[{id:"CAP1",status:"COMPLETED",amount:{currency_code:"USD",value:"10.00"}}]};
  return Response.json(data);
 };
 try{
  await runAutomation(env,now);assert.equal(captures,1);
  assert.equal(sql.prepare("SELECT capture_id FROM cj_checkout_tests").get().capture_id,"CAP1");
  assert.equal(sql.prepare("SELECT outcome FROM cj_automation_sandbox").get().outcome,"sandbox_payment_verified");
  await runAutomation(env,now+600001);assert.equal(captures,1);
 }finally{globalThis.fetch=prev;sql.close();}
});
