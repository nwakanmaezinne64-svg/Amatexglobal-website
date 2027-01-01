import assert from "node:assert/strict";
import {test} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {ensureTable} from "../src/orders.js";
import {verifyForFulfilment,handleLive} from "../../functions/_lib/live-payments.js";
const ORIGIN="https://amatexglobal.com",id="11111111-1111-4111-8111-111111111111",owner={id:"owner",email:"owner@example.test"},buyer={id:"buyer",email:"buyer@example.test"},other={id:"other",email:"other@example.test"},merchant="TESTMERCHANT1";
function setup(){
 const sql=new DatabaseSync(":memory:");
 const DB={prepare(q){let args=[];return{bind(...a){args=a;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return{results:sql.prepare(q).all(...args)};},async run(){return{meta:{changes:sql.prepare(q).run(...args).changes}}}}}};
 const env={DB,STORE_DB:DB,PAYPAL_CLIENT_ID:"mock-live",PAYPAL_CLIENT_SECRET:"mock-secret"};
 const prev=globalThis.fetch;let order,creates=0,captures=0,wrong=false,pending=false;
 globalThis.fetch=async(url,opt)=>{
  assert.ok(url.startsWith("https://api-m.paypal.com/"),"No sandbox, third-party or real network requests");
  const path=new URL(url).pathname;
  if(path==="/v1/oauth2/token")return Response.json({access_token:"MOCK",token_type:"Bearer"});
  if(path==="/v2/checkout/orders"&&opt.method==="POST"){
   creates++;assert.equal(opt.headers["PayPal-Request-Id"],"o-"+id);const p=JSON.parse(opt.body);assert.equal(p.purchase_units[0].amount.value,"65.56");assert.equal(p.payment_source.paypal.experience_context.shipping_preference,"SET_PROVIDED_ADDRESS");
   order={...p,id:"ORDER1",status:"CREATED",links:[{rel:"payer-action",href:"https://www.paypal.com/checkoutnow?token=ORDER1"}]};order.purchase_units[0].payee={merchant_id:wrong?"WRONGMERCHANT":merchant};return Response.json(order);
  }
  if(path==="/v2/checkout/orders/ORDER1"&&opt.method==="GET")return Response.json(order);
  if(path==="/v2/checkout/orders/ORDER1/capture"&&opt.method==="POST"){captures++;assert.equal(opt.headers["PayPal-Request-Id"],"c-"+id);order.status="COMPLETED";order.purchase_units[0].payments={captures:[{id:"CAPTURE1",amount:{currency_code:"USD",value:"65.56"},status:pending?"PENDING":"COMPLETED"}]};return Response.json(order);}
  if(path==="/v2/payments/captures/CAPTURE1")return Response.json(order.purchase_units[0].payments.captures[0]);
  throw Error("Unexpected mock PayPal call");
 };
 async function init(){
  await ensureTable(DB);
  sql.exec("CREATE TABLE ag_sec_config(id INTEGER PRIMARY KEY,pause_until INTEGER NOT NULL);INSERT INTO ag_sec_config VALUES(1,0)");
  sql.prepare("INSERT INTO cj_order_requests(id,member_id,customer_name,customer_email,request_key,request_signature,destination_country,items_json,item_total_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(id,buyer.id,"Test Buyer",buyer.email,"key","sig","US",JSON.stringify([{title:"Test item",quantity:1,lineMinor:2800}]),2800,Date.now(),Date.now());
 }
 async function run(body,member=buyer,isAdmin=false){const r=await handleLive(new Request(ORIGIN+"/api/live-payments",{method:body?"POST":"GET",headers:{"Content-Type":"application/json",Origin:ORIGIN},body:body?JSON.stringify(body):undefined}),env,{member,isAdmin});return{status:r.status,body:await r.json()};}
 async function quote(){
  let r=await run({action:"enable",merchantId:merchant,confirm:true},owner,true);assert.equal(r.status,200,JSON.stringify(r.body));
  r=await run({action:"address",orderId:id,fullName:"Test Buyer",line1:"TEST STREET",line2:"",city:"Test City",region:"CA",postal:"90001"});assert.equal(r.status,200,JSON.stringify(r.body));
  const revision=r.body.orders[0].revision;
  r=await run({action:"quote",orderId:id,revision,variantNotes:"Blue / 1",shippingService:"CJ test route",deliveryEstimate:"4–8 days",shippingMinor:3756,taxMinor:0,dutyMinor:0,confirm:true},owner,true);assert.equal(r.status,200,JSON.stringify(r.body));
  assert.equal(r.body.orders[0].total_minor,6556);
 }
 return {sql,env,init,run,quote,approve(){order.status="APPROVED";},wrong(){wrong=true;},pending(){pending=true;},get creates(){return creates;},get captures(){return captures;},close(){globalThis.fetch=prev;sql.close();}};
}
test("live order requires reviewed immutable quote, authenticated owner and exact capture; repeated capture is safe",async()=>{
 const s=setup();try{await s.init();assert.equal((await s.run({action:"create",orderId:id,confirm:true})).status,409);await s.quote();
 assert.equal((await s.run({action:"create",orderId:id,confirm:true},other)).status,404);
 assert.equal((await s.run({action:"address",orderId:id,fullName:"Other",line1:"Other",city:"CA",region:"CA",postal:"90001"})).status,409);
 const create={action:"create",orderId:id,confirm:true};
 let r=await s.run(create);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.approvalUrl,"https://www.paypal.com/checkoutnow?token=ORDER1");
 assert.equal((await s.run(create)).status,200);assert.equal(s.creates,1);
 const capture={action:"capture",orderId:id,paypalOrderId:"ORDER1",confirm:true};
 assert.equal((await s.run(capture)).status,409);assert.equal(s.captures,0);s.approve();
 s.sql.exec("UPDATE ag_sec_config SET pause_until=9999999999999");assert.equal((await s.run(capture)).status,503);assert.equal(s.captures,0);s.sql.exec("UPDATE ag_sec_config SET pause_until=0");
 r=await s.run(capture);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.orders[0].payment_status,"paid");assert.equal(r.body.orders[0].capture_id,"CAPTURE1");assert.equal(s.captures,1);
 assert.equal((await s.run(capture)).status,200);assert.equal(s.captures,1);
 assert.equal(await verifyForFulfilment(s.env,id),true);assert.equal(s.captures,1);
 }finally{s.close();}
});
test("unexpected merchant is rejected before exposing a payment approval URL",async()=>{const s=setup();try{await s.init();await s.quote();s.wrong();const r=await s.run({action:"create",orderId:id,confirm:true});assert.equal(r.status,409);assert.equal(r.body.approvalUrl,undefined);assert.equal(s.captures,0);}finally{s.close();}});
test("pending payment never becomes paid",async()=>{const s=setup();try{await s.init();await s.quote();s.pending();assert.equal((await s.run({action:"create",orderId:id,confirm:true})).status,200);s.approve();const r=await s.run({action:"capture",orderId:id,paypalOrderId:"ORDER1",confirm:true});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.orders[0].payment_status,"review");assert.equal(r.body.orders[0].paypal_status,"PENDING");}finally{s.close();}});
test("no payment service when live binding missing or sandbox configuration",async()=>{const s=setup();try{await s.init();s.env.PAYPAL_ENV="sandbox";assert.equal((await s.run({action:"enable",merchantId:merchant,confirm:true},owner,true)).status,503);delete s.env.STORE_DB;assert.equal((await s.run()).status,503);assert.equal(s.creates,0);}finally{s.close();}});
