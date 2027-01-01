import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {ensureTable} from "../src/orders.js";
import {ensureFulfilment} from "../src/fulfilment-schema.js";
import {runFulfilment,handleFulfilment,supplierPayload,matchesSupplier} from "../src/fulfilment.js";
import {onRequest as bridge} from "../../functions/api/internal-cj-payment-check.js";
const id="11111111-1111-4111-8111-111111111111",APP="https://amatexglobal.com",admin={email:"owner@example.test"};
const address={country_code:"US",full_name:"Synthetic Buyer",address_line_1:"123 Test Street",address_line_2:"",admin_area_2:"Los Angeles",admin_area_1:"California",postal_code:"90001"};
const item={productId:"p",cjProductId:"cj",quantity:1,warehouse:"CN",title:"Test item",unitMinor:6000,lineMinor:6000};
async function setup(){
 const sql=new DatabaseSync(":memory:");
 const DB={prepare(q){let a=[];return{bind(...args){a=args;return this;},async first(){return sql.prepare(q).get(...a)||null;},async all(){return{results:sql.prepare(q).all(...a)};},async run(){return{meta:{changes:sql.prepare(q).run(...a).changes}}}}}};
 await ensureTable(DB);await ensureFulfilment(DB);
 sql.exec("CREATE TABLE ag_sec_config(id INTEGER PRIMARY KEY,pause_until INTEGER NOT NULL);INSERT INTO ag_sec_config VALUES(1,0);CREATE TABLE cj_store_products(id TEXT,cj_product_id TEXT,country_code TEXT,status TEXT,sku TEXT,price_minor INTEGER,updated_at INTEGER);INSERT INTO cj_store_products VALUES('p','cj','CN','active','CJJT1475892',6000,1);");
 const now=Date.now();
 sql.prepare("INSERT INTO cj_order_requests(id,member_id,customer_name,customer_email,request_key,request_signature,destination_country,items_json,item_total_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(id,"member","Synthetic Buyer","test@example.test","key","sig","US",JSON.stringify([item]),6000,now,now);
 sql.prepare("INSERT INTO cj_live_config VALUES(1,1,'TESTMERCHANT1',?,?,?)").run(now,now,admin.email);
 sql.prepare("INSERT INTO cj_live_payments(order_id,member_id,merchant_id,address_json,merchandise_minor,shipping_minor,tax_minor,duty_minor,total_minor,variant_notes,shipping_service,delivery_estimate,quoted_at,expires_at,quoted_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id,"member","TESTMERCHANT1",JSON.stringify(address),6000,2000,0,0,8000,"BLUE-SKU","CJ Route","4 days",now,now+86400000,admin.email);
 const env={DB,STORE_DB:DB};let creates=0,detail,stock=9,price=20,verify=true,timeout=false,wrong=false;
 async function get(e,path){
  if(path.startsWith("/product/variant/queryByVid"))return {vid:"v1",pid:"cj",variantSku:"BLUE-SKU",variantSellPrice:price,inventories:[{countryCode:"CN",totalInventory:stock,verifiedWarehouse:1}]};
  if(path.startsWith("/product/variant/query?"))return [{vid:"v1",pid:"cj"}];
  if(path.startsWith("/shopping/order/getOrderDetail"))return {...detail,...(wrong?{shippingCity:"Different City"}:{})};
  throw Error("Unexpected CJ GET "+path);
 }
 async function post(e,path,p){
  if(path==="/logistic/freightCalculate")return [{logisticName:"CJ Route",logisticPrice:10,taxesFee:0,clearanceOperationFee:0}];
  assert.equal(path,"/shopping/order/createOrderV2","No wallet, payment, cart or other CJ mutation");
  assert.equal(p.payType,3);assert.ok(p.orderNumber.startsWith("AMT-"));creates++;
  if(timeout)throw Error("ambiguous timeout");
  detail={orderId:"CANONICAL"+creates,orderNum:p.orderNumber,shippingCountryCode:p.shippingCountryCode,shippingProvince:p.shippingProvince,shippingCity:p.shippingCity,shippingAddress:p.shippingAddress,shippingCustomerName:p.shippingCustomerName,fromCountryCode:p.fromCountryCode,logisticName:p.logisticName,productList:p.products,isSandbox:p.isSandbox,orderStatus:"CREATED",currency:"USD",orderAmount:30};
  return {orderId:"CJORDER"+creates,orderNumber:p.orderNumber};
 }
 async function fresh(){if(!verify)return false;sql.prepare("UPDATE cj_live_payments SET verified_at=? WHERE order_id=?").run(Date.now(),id);return true;}
 async function request(body,who=admin){let r=await handleFulfilment(new Request(APP+"/api/dropship/admin/fulfilment",{method:body?"POST":"GET",headers:{Origin:APP,"Content-Type":"application/json"},body:body?JSON.stringify({...body,confirm:true}):undefined}),env,who,get,post);return {status:r.status,data:await r.json()};}
 const job=()=>sql.prepare("SELECT * FROM cj_fulfilment_jobs WHERE order_id=?").get(id);
 const plan=()=>request({action:"plan",orderId:id,vids:["v1"],origin:"CN",maxCostMinor:4000});
 const paid=()=>sql.exec("UPDATE cj_live_payments SET status='paid',paypal_status='COMPLETED',capture_id='CAP1'");
 const enable=()=>sql.exec("UPDATE cj_fulfilment_config SET enabled=1,sandbox_state='passed'");
 return {sql,env,get,post,fresh,request,job,plan,paid,enable,run:()=>runFulfilment(env,get,post,fresh),get creates(){return creates;},setStock:n=>stock=n,setPrice:n=>price=n,setVerify:b=>verify=b,setTimeout:b=>timeout=b,setWrong:b=>wrong=b,setStatus:s=>{detail.orderStatus=s;detail.trackNumber="TRACK1";sql.exec("UPDATE cj_fulfilment_jobs SET updated_at=0");}};
}
test("sandbox creates only an unpaid synthetic order, enable requires sandbox, owner-only, no secret returned",async()=>{
 const s=await setup();try{
  assert.equal((await s.request(null,null)).status,401);
  assert.equal((await s.request({action:"enable"})).status,409);
  const r=await s.request({action:"sandbox"});assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.sandboxState,"passed");assert.equal(r.data.bridge_key,undefined);assert.equal(s.creates,1);
  assert.equal((await s.request({action:"enable"})).data.enabled,true);
 }finally{s.sql.close();}
});
test("only verified paid planned orders submit once; supplier status and tracking synchronize",async()=>{
 const s=await setup();try{
  s.enable();assert.equal((await s.plan()).status,200);
  await s.run();assert.equal(s.creates,0);s.paid();
  await Promise.all([s.run(),s.run()]);assert.equal(s.creates,1);assert.equal(s.job().status,"awaiting_cj_payment");
  await s.run();assert.equal(s.creates,1);
  s.setStatus("SHIPPED");await s.run();assert.equal(s.job().tracking,"TRACK1");assert.equal(s.job().status,"shipped");assert.equal(s.sql.prepare("SELECT status FROM cj_order_requests").get().status,"processing");
  s.setStatus("DELIVERED");await s.run();assert.equal(s.job().status,"delivered");assert.equal(s.sql.prepare("SELECT status FROM cj_order_requests").get().status,"fulfilled");
 }finally{s.sql.close();}
});
test("pause, stock change, cost increase or failed settlement blocks supplier creation",async()=>{
 for(const mode of ["pause","stock","cost","verify"]){
  const s=await setup();try{s.enable();assert.equal((await s.plan()).status,200);s.paid();
   if(mode==="pause")s.sql.exec("UPDATE ag_sec_config SET pause_until=9999999999999");
   if(mode==="stock")s.setStock(0);
   if(mode==="cost")s.setPrice(100);
   if(mode==="verify")s.setVerify(false);
   await s.run();assert.equal(s.creates,0,mode);
  }finally{s.sql.close();}
 }
});
test("ambiguous creation or mismatched CJ detail is held; never repeats order and never allows retry",async()=>{
 for(const mode of ["timeout","mismatch"]){
  const s=await setup();try{s.enable();assert.equal((await s.plan()).status,200);s.paid();if(mode==="timeout")s.setTimeout(true);else s.setWrong(true);
  await s.run();assert.equal(s.creates,1);assert.equal(s.job().status,"review");await s.run();assert.equal(s.creates,1);assert.equal((await s.request({action:"retry",orderId:id})).status,409);
  }finally{s.sql.close();}
 }
});
test("bridge rejects unsigned requests; supplier payload always has create-only payType",async()=>{
 const s=await setup();try{
  const r=await bridge({request:new Request(APP+"/api/internal-cj-payment-check",{method:"POST",body:JSON.stringify({orderId:id,ts:Date.now()})}),env:s.env});assert.equal(r.status,403);
  assert.equal(supplierPayload("AMT-"+id,address,{origin:"CN",service:"CJ Route",items:[{vid:"v1",quantity:1}]}).payType,3);
 }finally{s.sql.close();}
});
