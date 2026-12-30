import assert from "node:assert/strict";
import { test } from "node:test";
import { handleCheckout, parseFreight, parseInventory, orderPayload, orderMatches, completedCapture } from "../src/checkout.js";

const product={id:"prod-1",cj_product_id:"cj1",title:"Test box",country_code:"",price_minor:2800};
const admin={email:"owner@example.test"};
const address={country:"US",postal:"90001",line1:"123 Test Street",city:"Los Angeles",region:"CA"};
const vc={vid:"vid1",pid:"cj1",variantKey:"Blue",variantSku:"SKU1",variantSellPrice:5, inventories:[{countryCode:"CN",totalInventory:20,verifiedWarehouse:1}]};
const qdata={productId:"prod-1",vid:"vid1",origin:"CN",quantity:2,address};
function setup(){
 const rows=new Map();
 const db={prepare(sql){let args=[];return {bind(...a){args=a;return this;},async first(){
 if(sql.startsWith("SELECT id,cj_product_id"))return args[0]===product.id?product:null;
 if(sql.includes("WHERE paypal_order_id="))return [...rows.values()].find(r=>r.paypal_order_id===args[0]&&r.admin_email===args[1])??null;
 if(sql.includes("WHERE id="))return rows.get(args[0])?.admin_email===args[1]?rows.get(args[0]):null;
 throw Error(sql);
 },async run(){
 if(sql.startsWith("CREATE TABLE"))return {};
 if(sql.startsWith("INSERT")){const [id,email,created,expires,quote]=args;rows.set(id,{id,admin_email:email,created_at:created,expires_at:expires,quote_json:quote,status:"quoted"});return {};}
 if(sql.includes("SET paypal_order_id")){const [order,url,id,email]=args;Object.assign(rows.get(id),{paypal_order_id:order,approval_url:url,status:"created"});return {};}
 if(sql.includes("SET status='sandbox_completed'")){const [capture,id]=args;Object.assign(rows.get(id),{capture_id:capture,status:"sandbox_completed"});return {};}
 throw Error(sql);
 }};}};
 let env={DB:db};
 const cjGet=async(e,p)=>p.includes("queryByVid")?vc:p.includes("/variant/query?")?[vc]:null;
 const cjPost=async(e,p,b)=>{assert.equal(p,"/logistic/freightCalculate");assert.equal(b.products[0].vid,"vid1");assert.equal(b.startCountryCode,"CN");return [{logisticName:"Standard",logisticPrice:6.25,logisticAging:"7-12"},{logisticName:"Other",logisticPrice:9.0}]};
 const run=async(action,data,origin="https://amatexglobal.com",who=admin,headers={})=>{const url=new URL("https://amatexglobal.com/api/dropship/admin/checkout/"+action);const request=new Request(url,{method:data===undefined?"GET":"POST",headers:{Origin:origin,...headers},body:data===undefined?undefined:JSON.stringify(data)});const r=await handleCheckout(request,env,url,who,cjGet,cjPost);return {status:r.status,body:await r.json()};};
 return {run,rows,env};
}
test("quotes only approved prices and CJ inventory",async()=>{let s=setup();const r=await s.run("quote",{...qdata,price:0.01});assert.equal(r.status,200);assert.equal(r.body.quote.totalMinor,6225);assert.equal(r.body.quote.itemMinor,5600);assert.equal(r.body.quote.shipping.name,"Standard");assert.equal(s.rows.size,1);});
test("rejects unsafe quantity, unknown product, mismatched variant and no stock",async()=>{const s=setup();for(const change of [{quantity:0},{quantity:6},{productId:"not-published"},{vid:"wrong"},{origin:"GB"},{address:{...address,country:"UK1"}}])assert.ok((await s.run("quote",{...qdata,...change})).status>=400);assert.equal(s.rows.size,0);});
test("rejects cross-origin mutation and sandbox use without distinct credentials",async()=>{const s=setup();assert.equal((await s.run("quote",qdata,"https://other.test")).status,403);const q=await s.run("quote",qdata);s.env.PAYPAL_CLIENT_ID="liveid";s.env.PAYPAL_CLIENT_SECRET="livesecret";assert.equal((await s.run("create",{quoteId:q.body.quoteId})).status,503);assert.equal((await s.run("create",{quoteId:q.body.quoteId},"https://amatexglobal.com",{email:"other@example.test"})).status,404);});
test("parsers fail closed on malformed or missing supplier information",()=>{assert.deepEqual(parseInventory({inventories:[{countryCode:"US",totalInventory:0}]}),[]);assert.deepEqual(parseFreight([{logisticName:"Bad",logisticPrice:"invalid"}]),[]);assert.equal(parseFreight([{logisticName:"valid",logisticPrice:"0.00"}])[0].shippingMinor,0);});
test("sandbox create, approved capture, recorded retry; never uses live host",async()=>{const s=setup();s.env.PAYPAL_SANDBOX_CLIENT_ID="sandbox-id";s.env.PAYPAL_SANDBOX_CLIENT_SECRET="sandbox-secret";const q=await s.run("quote",qdata);const quoteId=q.body.quoteId,quote=q.body.quote;
let captured=false,creates=0,captures=0,requests=[];
const prev=globalThis.fetch;globalThis.fetch=async(url,opt={})=>{requests.push(url);assert.equal(new URL(url).origin,"https://api-m.sandbox.paypal.com");const path=new URL(url).pathname;
const data={id:"ORDER1",intent:"CAPTURE",status:captured?"COMPLETED":"APPROVED",purchase_units:orderPayload(quoteId,quote).purchase_units};
if(captured)data.purchase_units[0].payments={captures:[{id:"CAPTURE1",status:"COMPLETED",amount:{currency_code:"USD",value:"62.25"}}]};
if(path.endsWith("/token"))return Response.json({access_token:"token",token_type:"Bearer"});
if(path==="/v2/checkout/orders"){creates++;assert.equal(opt.headers["PayPal-Request-Id"],"o-"+quoteId);assert.equal(JSON.parse(opt.body).purchase_units[0].amount.value,"62.25");return Response.json({id:"ORDER1",links:[{rel:"payer-action",href:"https://www.sandbox.paypal.com/checkoutnow?token=ORDER1"}]});}
if(path.endsWith("/capture")){captures++;assert.equal(opt.headers["PayPal-Request-Id"],"c-"+quoteId);captured=true;return Response.json({id:"ORDER1",status:"COMPLETED"});}
return Response.json(data);
};
try{const o=await s.run("create",{quoteId});assert.equal(o.body.orderId,"ORDER1");assert.equal((await s.run("create",{quoteId})).status,200);assert.equal(creates,1);
const c=await s.run("capture",{orderId:"ORDER1"});assert.equal(c.body.captureId,"CAPTURE1");assert.equal((await s.run("capture",{orderId:"ORDER1"})).body.captureId,"CAPTURE1");assert.equal(captures,1);assert.equal(s.rows.get(quoteId).status,"sandbox_completed");}
finally{globalThis.fetch=prev;}
});
test("incorrect amount, currency, order reference or pending capture cannot be marked complete",()=>{const q={totalMinor:1000,shipping:{shippingMinor:0},itemMinor:1000,priceMinor:1000,quantity:1,title:"Test",variant:{vid:"v",sku:"s"},address};const data={id:"ORDER1",intent:"CAPTURE",status:"COMPLETED",purchase_units:orderPayload("quote1",q).purchase_units};assert.ok(orderMatches(data,"quote1",q,"ORDER1"));data.purchase_units[0].amount.value="0.01";assert.equal(orderMatches(data,"quote1",q,"ORDER1"),false);data.purchase_units[0].payments={captures:[{id:"CAPTURE1",status:"PENDING",amount:{currency_code:"USD",value:"10.00"}}]};assert.equal(completedCapture(data,q),null);});
