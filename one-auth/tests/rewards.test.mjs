import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { handleDropshipRequest } from "../src/dropship.js";

const origin="https://amatexglobal.com",product="11111111-1111-1111-1111-111111111111";
const tokens={inviter:"i".repeat(43),buyer:"b".repeat(43),other:"o".repeat(43),admin:"a".repeat(43)};
function setup(){
  const sql=new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE cj_store_products(id TEXT PRIMARY KEY,cj_product_id TEXT,title TEXT,sku TEXT,country_code TEXT,price_minor INTEGER,status TEXT)");
  sql.prepare("INSERT INTO cj_store_products VALUES (?,?,?,?,?,?,?)").run(product,"cj","Sample","SKU","CN",2800,"active");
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
  const verify=(orderId,paymentReference,amount=2800,confirmPaidDelivered=true,who="admin")=>call("/admin/rewards",who,{action:"verify",orderId,paymentReference,merchandiseMinor:amount,confirmPaidDelivered});
  return {sql,call,order,fulfill,verify,close(){globalThis.fetch=oldFetch;sql.close();}};
}
test("referral links are unique, private and stable; attribution is one-time and requires a signed-in customer before first request",async()=>{
  const s=setup();try{
    assert.equal((await s.call("/rewards",null)).status,401);
    assert.equal((await s.call("/rewards","buyer",{action:"join"},"POST","https://evil.test")).status,403);
    const a=(await s.call("/rewards","inviter",{action:"join"})).body;
    assert.match(a.code,/^[A-F0-9]{16}$/);assert.equal(a.points,0);
    assert.equal((await s.call("/rewards","inviter",{action:"join"})).body.code,a.code);
    const b=(await s.call("/rewards","buyer",{action:"join"})).body;
    assert.notEqual(b.code,a.code);
    assert.equal((await s.call("/rewards","buyer",{action:"claim",code:b.code})).status,400);
    assert.equal((await s.call("/rewards","buyer",{action:"claim",code:"AAAAAAAAAAAAAAAA"})).status,400);
    assert.equal((await s.call("/rewards","buyer",{action:"claim",code:a.code.toLowerCase()})).body.referralClaimed,true);
    assert.equal((await s.call("/rewards","buyer",{action:"claim",code:a.code})).status,200);
    assert.equal((await s.call("/rewards","inviter",{action:"claim",code:b.code})).status,409);
    await s.order("other");
    assert.equal((await s.call("/rewards","other",{action:"claim",code:a.code})).status,409);
    const i=(await s.call("/rewards","inviter")).body;
    assert.equal(i.referrals,1);assert.equal(i.qualifiedReferrals,0);assert.equal(i.points,0);
  }finally{s.close();}
});
test("only settled and fulfilled verified purchases award points; referral bonus is once, duplicate references and unauthorized changes fail",async()=>{
  const s=setup();try{
    const code=(await s.call("/rewards","inviter",{action:"join"})).body.code;
    await s.call("/rewards","buyer",{action:"claim",code});
    const id=await s.order("buyer");
    assert.equal((await s.verify(id,"PAY-1")).status,409);
    await s.fulfill(id);
    assert.equal((await s.call("/rewards","buyer")).body.points,0);
    assert.equal((await s.call("/admin/rewards","buyer")).status,401);
    assert.equal((await s.verify(id,"PAY-1",2800,true,"buyer")).status,401);
    assert.equal((await s.verify(id,"PAY-1",2800,false)).status,400);
    assert.equal((await s.verify(id,"PAY-1",2801)).status,409);
    assert.equal((await s.verify(id,"PAY-1",2750)).status,200);
    assert.equal((await s.verify(id,"PAY-2")).status,409);
    assert.equal((await s.call("/rewards","buyer")).body.points,77);
    assert.equal((await s.call("/rewards","inviter")).body.points,100);
    const second=await s.order("buyer");await s.fulfill(second);
    assert.equal((await s.verify(second,"pay-1")).status,409);
    assert.equal((await s.verify(second,"PAY-2")).status,200);
    assert.equal((await s.call("/rewards","buyer")).body.points,105);
    assert.equal((await s.call("/rewards","inviter")).body.points,100);
    const list=(await s.call("/admin/rewards","admin")).body;
    assert.equal(list.total,2);
    assert.equal((await s.call("/rewards","other")).body.points,0);
    assert.equal((await s.call("/rewards","buyer")).body.redemptionEnabled,false);
    assert.equal((await s.call("/rewards","buyer",{action:"redeem",points:1})).status,400);
  }finally{s.close();}
});
test("refund reversals remove points and referral bonuses without moving money; a remaining qualified purchase retains the one referral bonus",async()=>{
  const s=setup();try{
    const code=(await s.call("/rewards","inviter",{action:"join"})).body.code;await s.call("/rewards","buyer",{action:"claim",code});
    const a=await s.order("buyer"), b=await s.order("buyer");await s.fulfill(a);await s.fulfill(b);
    await s.verify(a,"REFUND-A");await s.verify(b,"REFUND-B");
    const reverse=orderId=>({action:"reverse",orderId,reason:"Full refund",confirmReverse:true});
    assert.equal((await s.call("/admin/rewards","buyer",reverse(a))).status,401);
    assert.equal((await s.call("/admin/rewards","admin",reverse(a))).status,200);
    assert.equal((await s.call("/rewards","buyer")).body.points,78);
    assert.equal((await s.call("/rewards","inviter")).body.points,100);
    assert.equal((await s.call("/admin/rewards","admin",reverse(b))).status,200);
    assert.equal((await s.call("/rewards","buyer")).body.points,0);
    assert.equal((await s.call("/rewards","inviter")).body.points,0);
    assert.equal((await s.call("/admin/rewards","admin",reverse(b))).status,409);
    assert.equal((await s.verify(b,"REFUND-C")).status,409);
  }finally{s.close();}
});
