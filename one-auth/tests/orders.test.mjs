import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { handleDropshipRequest } from "../src/dropship.js";

const origin="https://amatexglobal.com";
const memberToken="m".repeat(43),adminToken="a".repeat(43);
const productId="11111111-1111-1111-1111-111111111111";
const key="22222222-2222-2222-2222-222222222222";
const input={requestKey:key,destinationCountry:"NG",deliveryCity:"Lagos",optionNotes:"Blue",items:[{productId,quantity:2}]};
function setup(){
  const sql=new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE cj_store_products(id TEXT PRIMARY KEY,cj_product_id TEXT,title TEXT,sku TEXT,country_code TEXT,price_minor INTEGER,status TEXT)");
  sql.prepare("INSERT INTO cj_store_products VALUES (?,?,?,?,?,?,?)").run(productId,"cj-product","Sample item","SKU-1","CN",2800,"active");
  const DB={prepare(query){let values=[];return{bind(...a){values=a;return this;},async first(){return sql.prepare(query).get(...values)||null;},async all(){return {results:sql.prepare(query).all(...values)};},async run(){const r=sql.prepare(query).run(...values);return {meta:{changes:r.changes}};}};}};
  const env={DB,ADMIN_EMAIL:"owner@example.test"};
  const previousFetch=globalThis.fetch;
  globalThis.fetch=async(url,opts)=>{
    assert.equal(url,origin+"/api/me","Only the member verification endpoint may be called; no CJ or PayPal calls");
    const cookie=opts.headers.Cookie;
    if(cookie==="__Host-amatex_session="+memberToken)return Response.json({member:{id:"member-1",email:"buyer@example.test",fullName:"Buyer",role:"member"}});
    if(cookie==="__Host-amatex_session="+adminToken)return Response.json({member:{id:"admin-1",email:"owner@example.test",fullName:"Owner",role:"admin"}});
    return Response.json({error:"Please sign in."},{status:401});
  };
  async function run(path,method="GET",body,token=memberToken,requestOrigin=origin){
    const url=new URL(origin+"/api/dropship"+path),headers={Accept:"application/json","Content-Type":"application/json",Origin:requestOrigin};
    if(token)headers.Cookie="__Host-amatex_session="+token;
    const request=new Request(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    const response=await handleDropshipRequest(request,env,url);
    assert.equal(response.headers.get("Cache-Control"),"no-store");
    return {status:response.status,body:await response.json()};
  }
  return {run,sql,close(){globalThis.fetch=previousFetch;sql.close();}};
}

test("signed-in request persists merchandise calculated from server catalogue, retries do not create duplicates",async()=>{
  const s=setup();
  try{
    const a=await s.run("/orders","POST",{...input,price:0.01,customer_email:"forged@example.test"});
    assert.equal(a.status,201);assert.equal(a.body.paymentCollected,false);
    assert.equal(a.body.itemTotalMinor,5600);assert.equal(a.body.status,"requested");
    const b=await s.run("/orders","POST",input);assert.equal(b.status,200);assert.equal(b.body.orderId,a.body.orderId);
    assert.equal((await s.run("/orders","POST",{...input,items:[{productId,quantity:3}]})).status,409);
    const row=s.sql.prepare("SELECT * FROM cj_order_requests").get();
    assert.equal(row.customer_email,"buyer@example.test");assert.equal(row.destination_country,"NG");
    assert.equal(JSON.parse(row.items_json)[0].unitMinor,2800);
    assert.equal(s.sql.prepare("SELECT COUNT(*) AS n FROM cj_order_requests").get().n,1);
  }finally{s.close();}
});
test("authentication, origin, unsupported quantities and unpublished items fail closed",async()=>{
  const s=setup();
  try{
    assert.equal((await s.run("/orders","POST",input,null)).status,401);
    assert.equal((await s.run("/orders","POST",input,memberToken,"https://other.test")).status,403);
    assert.equal((await s.run("/orders","POST",{...input,destinationCountry:"ZZ"})).status,400);
    assert.equal((await s.run("/orders","POST",{...input,items:[{productId,quantity:6}]})).status,400);
    assert.equal((await s.run("/admin/orders","GET",undefined,null)).status,401);
    assert.equal((await s.run("/admin/orders","GET",undefined,memberToken)).status,401);
    assert.equal((await s.run("/orders")).status,405);
    s.sql.prepare("UPDATE cj_store_products SET status='draft'").run();
    assert.equal((await s.run("/orders","POST",input)).status,409);
    assert.equal(s.sql.prepare("SELECT COUNT(*) AS n FROM cj_order_requests").get().n,0);
  }finally{s.close();}
});
test("counts and manual fulfilment follow an owner-only transition, never payment or supplier action",async()=>{
  const s=setup();
  try{
    const a=await s.run("/orders","POST",input),id=a.body.orderId,path="/admin/orders/"+id;
    let list=await s.run("/admin/orders","GET",undefined,adminToken);
    assert.deepEqual(list.body.counts,{requested:1,processing:0,fulfilled:0,cancelled:0});
    assert.equal(list.body.orders[0].items[0].cjProductId,"cj-product");
    assert.equal((await s.run(path,"PATCH",{expectedStatus:"requested",status:"processing"},memberToken)).status,401);
    assert.equal((await s.run(path,"PATCH",{expectedStatus:"requested",status:"fulfilled",confirmFulfilled:true,fulfillmentReference:"x"},adminToken)).status,409);
    assert.equal((await s.run(path,"PATCH",{expectedStatus:"requested",status:"processing"},adminToken)).status,200);
    assert.equal((await s.run(path,"PATCH",{expectedStatus:"requested",status:"cancelled"},adminToken)).status,409);
    assert.equal((await s.run(path,"PATCH",{expectedStatus:"processing",status:"fulfilled",fulfillmentReference:"x"},adminToken)).status,400);
    assert.equal((await s.run(path,"PATCH",{expectedStatus:"processing",status:"fulfilled",confirmFulfilled:true,fulfillmentReference:"CJ-TRACK-1"},adminToken)).status,200);
    list=await s.run("/admin/orders?status=fulfilled","GET",undefined,adminToken);
    assert.deepEqual(list.body.counts,{requested:0,processing:0,fulfilled:1,cancelled:0});
    assert.equal(list.body.orders[0].fulfillment_reference,"CJ-TRACK-1");
    assert.equal(list.body.orders[0].paymentCollected,false);
    assert.ok(list.body.orders[0].fulfilled_at);
    assert.equal((await s.run("/admin/orders?status=requested","GET",undefined,adminToken)).body.orders.length,0);
  }finally{s.close();}
});
test("daily account limit prevents uncontrolled repeated requests and retries remain safe",async()=>{
  const s=setup();
  try{
    for(let i=0;i<10;i++){
      const requestKey="33333333-3333-3333-3333-"+String(i).padStart(12,"0");
      assert.equal((await s.run("/orders","POST",{...input,requestKey})).status,201);
    }
    assert.equal((await s.run("/orders","POST",input)).status,429);
    assert.equal((await s.run("/orders","POST",{...input,requestKey:"33333333-3333-3333-3333-000000000000"})).status,200);
  }finally{s.close();}
});

test("public readiness is fail-closed until the owner initializes persistence and never exposes order data",async()=>{
  const s=setup();
  try{
    assert.deepEqual((await s.run("/orders/status","GET",undefined,null)).body,{ready:false});
    assert.equal((await s.run("/admin/orders","GET",undefined,adminToken)).status,200);
    assert.deepEqual((await s.run("/orders/status","GET",undefined,null)).body,{ready:true});
    await s.run("/orders","POST",input);
    assert.deepEqual((await s.run("/orders/status","GET",undefined,null)).body,{ready:true});
    s.sql.prepare("UPDATE cj_store_products SET status='draft'").run();
    assert.deepEqual((await s.run("/orders/status","GET",undefined,null)).body,{ready:false});
  }finally{s.close();}
});
