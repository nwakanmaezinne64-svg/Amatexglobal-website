import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { handleDropshipRequest } from "../src/dropship.js";

const origin="https://amatexglobal.com",product="11111111-1111-1111-1111-111111111111";
const tokens={inviter:"i".repeat(43),buyer:"b".repeat(43),other:"o".repeat(43),admin:"a".repeat(43)};
for(let i=0;i<20;i++)tokens["buyer"+i]=String(i).padStart(2,"0")+"x".repeat(41);
function setup(){
  const sql=new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE cj_store_products(id TEXT PRIMARY KEY,cj_product_id TEXT,title TEXT,sku TEXT,country_code TEXT,price_minor INTEGER,status TEXT)");
  sql.prepare("INSERT INTO cj_store_products VALUES (?,?,?,?,?,?,?)").run(product,"cj","Sample","SKU","CN",10000,"active");
  const DB={prepare(query){let values=[];return{bind(...a){values=a;return this;},async first(){return sql.prepare(query).get(...values)||null;},async all(){return {results:sql.prepare(query).all(...values)};},async run(){const r=sql.prepare(query).run(...values);return {meta:{changes:r.changes}};}};}};
  const env={DB,ADMIN_EMAIL:"admin@example.test"};
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async(url,opts)=>{
    assert.equal(url,origin+"/api/me","No supplier or payment calls allowed");
    const who=Object.keys(tokens).find(k=>opts.headers.Cookie==="__Host-amatex_session="+tokens[k]);
    return who?Response.json({member:{id:who,email:who+"@example.test",fullName:who,role:who==="admin"?"admin":"member"}}):Response.json({error:"Please sign in."},{status:401});
  };
  async function call(path,who="buyer",body,method=body?"POST":"GET",requestOrigin=origin){
    const url=new URL(origin+"/api/dropship"+path);
    const headers={Origin:requestOrigin,Accept:"application/json","Content-Type":"application/json"};
    if(who)headers.Cookie="__Host-amatex_session="+tokens[who];
    const req=new Request(url,{headers,method,body:body?JSON.stringify(body):undefined});
    const res=await handleDropshipRequest(req,env,url);
    assert.equal(res.headers.get("Cache-Control"),"no-store");
    return {status:res.status,body:await res.json()};
  }
  let seq=0;
  async function order(who){const r=await call("/orders",who,{requestKey:"22222222-2222-2222-2222-"+String(++seq).padStart(12,"0"),destinationCountry:"NG",items:[{productId:product,quantity:1}]});assert.equal(r.status,201);return r.body.orderId;}
  async function fulfill(id){assert.equal((await call("/admin/orders/"+id,"admin",{expectedStatus:"requested",status:"processing"},"PATCH")).status,200);assert.equal((await call("/admin/orders/"+id,"admin",{expectedStatus:"processing",status:"fulfilled",confirmFulfilled:true,fulfillmentReference:"TRACK"},"PATCH")).status,200);}
  const verify=(orderId,paymentReference,amount=10000,confirmPaidDelivered=true,who="admin")=>call("/admin/rewards",who,{action:"verify",orderId,paymentReference,merchandiseMinor:amount,confirmPaidDelivered});
  return {sql,call,order,fulfill,verify,close(){globalThis.fetch=oldFetch;sql.close();}};
}
const enable={action:"enable",mode:"two_percent",confirm:true};
const credit=(orderId,amountMinor=200,costMinor=7000)=>({action:"credit",orderId,amountMinor,costMinor,confirmFunded:true});
const request=(id,amountMinor=500)=>({action:"withdraw",id,amountMinor,method:"paypal",confirm:true});
const id=n=>"44444444-4444-4444-4444-"+String(n).padStart(12,"0");
async function qualified(s,who,code,ref){
  await s.call("/rewards",who,{action:"claim",code});
  const o=await s.order(who);await s.fulfill(o);assert.equal((await s.verify(o,ref)).status,200);return o;
}
test("cash is separate, disabled until administrator activates policy, and only funded first verified referrals qualify",async()=>{
  const s=setup();try{
    assert.equal((await s.call("/wallet",null)).status,401);
    assert.equal((await s.call("/admin/wallet","buyer")).status,401);
    assert.equal((await s.call("/admin/wallet","admin",enable,"POST","https://evil.test")).status,403);
    const code=(await s.call("/rewards","inviter",{action:"join"})).body.code;
    const order=await qualified(s,"buyer",code,"PAY-A"), second=await s.order("buyer");await s.fulfill(second);await s.verify(second,"PAY-B");
    assert.equal((await s.call("/wallet","inviter")).body.availableMinor,0);
    assert.equal((await s.call("/admin/wallet","admin",credit(order))).status,409);
    assert.equal((await s.call("/admin/wallet","buyer",enable)).status,401);
    assert.equal((await s.call("/admin/wallet","admin",enable)).status,200);
    assert.equal((await s.call("/admin/wallet","admin",enable)).status,409);
    const list=(await s.call("/admin/wallet","admin")).body;
    assert.equal(list.candidates.length,1);assert.equal(list.candidates[0].order_id,order);
    assert.equal((await s.call("/admin/wallet","admin",credit(second))).status,409);
    assert.equal((await s.call("/admin/wallet","admin",{...credit(order),confirmFunded:false})).status,400);
    assert.equal((await s.call("/admin/wallet","admin",credit(order,201))).status,409);
    assert.equal((await s.call("/admin/wallet","admin",credit(order,200,8500))).status,409);
    assert.equal((await s.call("/admin/wallet","admin",credit(order))).status,200);
    assert.equal((await s.call("/admin/wallet","admin",credit(order))).status,409);
    assert.equal((await s.call("/wallet","buyer")).body.availableMinor,0);
    assert.equal((await s.call("/wallet","inviter")).body.availableMinor,200);
    assert.equal((await s.call("/wallet","inviter",request(id(1)))).status,409);
    assert.equal((await s.call("/wallet","inviter",request(id(2),200))).status,400);
    assert.equal((await s.call("/rewards","inviter")).body.points,100);
  }finally{s.close();}
});
test("credits reserve withdrawals atomically, restrict actions to owner/admin, and require a unique external payment reference",async()=>{
  const s=setup();try{
    await s.call("/admin/wallet","admin",enable);
    const code=(await s.call("/rewards","inviter",{action:"join"})).body.code, orders=[];
    for(let i=0;i<7;i++){orders.push(await qualified(s,"buyer"+i,code,"PAY-"+i));assert.equal((await s.call("/admin/wallet","admin",credit(orders[i]))).status,200);}
    assert.equal((await s.call("/wallet","inviter")).body.availableMinor,1400);
    assert.equal((await s.call("/wallet","other",request(id(1)))).status,409);
    assert.equal((await s.call("/wallet","inviter",request(id(1)))).status,200);
    assert.equal((await s.call("/wallet","inviter",request(id(1)))).body.heldMinor,500);
    assert.equal((await s.call("/wallet","inviter",request(id(2)))).status,200);
    assert.equal((await s.call("/wallet","inviter",request(id(3)))).status,409);
    assert.equal((await s.call("/wallet","other",{action:"cancel",id:id(1)})).status,409);
    assert.equal((await s.call("/admin/wallet","admin",{action:"paid",id:id(1),confirmPaid:true,reference:"TX-1"})).status,409);
    assert.equal((await s.call("/admin/wallet","admin",{action:"approve",id:id(1),confirm:true})).status,200);
    assert.equal((await s.call("/wallet","inviter",{action:"cancel",id:id(1)})).status,409);
    assert.equal((await s.call("/admin/wallet","admin",{action:"paid",id:id(1),confirmPaid:true,reference:"TX-1"})).status,200);
    assert.equal((await s.call("/admin/wallet","admin",{action:"approve",id:id(2),confirm:true})).status,200);
    assert.equal((await s.call("/admin/wallet","admin",{action:"paid",id:id(2),confirmPaid:true,reference:"tx-1"})).status,409);
    assert.equal((await s.call("/admin/wallet","admin",{action:"decline",id:id(2),reason:"No supported method",confirmUnpaid:true})).status,200);
    assert.equal((await s.call("/wallet","inviter")).body.availableMinor,900);
    assert.equal((await s.call("/wallet","inviter")).body.paidMinor,500);
    assert.equal((await s.call("/wallet","inviter",request(id(4),900))).status,200);
    await s.call("/admin/rewards","admin",{action:"reverse",orderId:orders[0],reason:"Chargeback",confirmReverse:true});
    assert.equal((await s.call("/wallet","inviter")).body.deficitMinor,200);
    assert.equal((await s.call("/admin/wallet","admin",{action:"approve",id:id(4),confirm:true})).status,409);
    assert.equal((await s.call("/wallet","inviter",{action:"cancel",id:id(4)})).status,200);
    assert.equal((await s.call("/wallet","inviter")).body.availableMinor,700);
    assert.equal((await s.call("/wallet","other")).body.withdrawals.length,0);
  }finally{s.close();}
});
