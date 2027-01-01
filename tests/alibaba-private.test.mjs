import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {item,parseProduct,fetchProduct,manualDraft} from "../functions/_lib/alibaba.js";
import {signTopParameters} from "../functions/_lib/aliexpress.js";
import {handleAlibaba} from "../functions/api/admin-alibaba.js";
const ID="1601234567890",URL="https://www.alibaba.com/product-detail/Example_"+ID+".html", OWNER="nwakanmaezinne64@gmail.com",ORIGIN="https://amatexglobal.com",TOKEN="owner_token";
const SECRET={ALIBABA_APP_KEY:"app-id",ALIBABA_APP_SECRET:"private-secret",ALIBABA_ACCESS_TOKEN:"private-token"};
const md5=async bytes=>new Uint8Array(createHash("md5").update(bytes).digest());
const raw=()=>({alibaba_dropshipping_product_get_response:{value:{distribution_sale_product:[{product_id:Number(ID),name:"Sample item",detail_url:URL,is_can_place_order:true,main_image_url:"https://sc04.alicdn.com/kf/example.jpg",
  moq_and_price:{min_order_quantity:"5",unit:"piece",moq_unit_price:{currency:"USD",amount:"12.30"}},product_sku_list:{product_sku:[{sku_id:2222,inventory_list:{inventory:[{dispatch_country:"CN",inventory:5}]},ladder_price_list:{ladder_price:[{min_quantity:5,max_quantity:20,price:{currency:"USD",amount:"12.30"}},{min_quantity:21,max_quantity:-1,price:{currency:"USD",amount:"10.20"}}]},sku_name_value_list:{product_sku_name_value:[{attr_value_desc:"Color",attr_name_desc:"Black"}]}}]}}]}}});
test("Alibaba IDs and URLs are distinct from AliExpress and unsafe destinations",()=>{
 assert.deepEqual(item(ID),{id:ID,url:null});assert.deepEqual(item(URL+"?tracking=x"),{id:ID,url:URL});
 for(const value of ["https://www.aliexpress.com/item/"+ID+".html","https://alibaba.com.evil.test/product-detail/x_"+ID+".html","http://www.alibaba.com/product-detail/x_"+ID+".html","https://user@alibaba.com/product-detail/x_"+ID+".html","9999999999999999","https://www.alibaba.com/"])
   assert.equal(item(value),null);
});
test("documented product response preserves wholesale MOQ/unit and quantity tiers",()=>{
 const p=parseProduct(raw(),ID);assert.equal(p.minOrderQuantity,5);assert.equal(p.unit,"piece");assert.equal(p.unitPriceMinor,1230);assert.equal(p.orderableReported,true);assert.equal(p.sourceUrl,URL);
 assert.equal(p.variants[0].stockByCountry[0].reportedStock,5);assert.equal(p.variants[0].tiers[1].maxQuantity,null);assert.equal(p.variants[0].tiers[1].unitPriceMinor,1020);
 assert.throws(()=>parseProduct(raw(),"1601234567891"));
 assert.throws(()=>parseProduct({error_response:{code:"TokenExpired"}},ID));
 const wrong=raw();wrong.alibaba_dropshipping_product_get_response.value.distribution_sale_product[0].moq_and_price.moq_unit_price.currency="EUR";
 assert.throws(()=>parseProduct(wrong,ID));
});
test("API adapter calls fixed documented Alibaba product method with numeric ID array and no secret leakage",async()=>{
 const result=await fetchProduct(SECRET,ID,async(url,options)=>{
  assert.equal(url,"https://eco.taobao.com/router/rest");assert.equal(options.method,"POST");assert.equal(options.redirect,"error");
  const p=Object.fromEntries(options.body);assert.equal(p.method,"alibaba.dropshipping.product.get");assert.deepEqual(JSON.parse(p.param_distribution_sale_product_request),{product_ids:[Number(ID)]});
  assert.equal(p.session,SECRET.ALIBABA_ACCESS_TOKEN);assert.equal(p.sign,await signTopParameters(p,SECRET.ALIBABA_APP_SECRET,md5));
  assert.ok(!String(options.body).includes(SECRET.ALIBABA_APP_SECRET));return Response.json(raw());
 },(p,s)=>signTopParameters(p,s,md5));assert.equal(result.id,ID);
});
function database(){
 const sql=new DatabaseSync(":memory:");sql.exec("CREATE TABLE members(id TEXT PRIMARY KEY,full_name TEXT,email TEXT,role TEXT,status TEXT); CREATE TABLE member_sessions(member_id TEXT,token_hash TEXT,expires_at TEXT); CREATE TABLE cj_store_products(id TEXT PRIMARY KEY); INSERT INTO cj_store_products VALUES('keep'); CREATE TABLE aliexpress_supplier_drafts(id TEXT PRIMARY KEY); INSERT INTO aliexpress_supplier_drafts VALUES('keep'); CREATE TABLE printify_supplier_drafts(id TEXT PRIMARY KEY); INSERT INTO printify_supplier_drafts VALUES('keep');");
 for(const [id,email,role,token] of [["owner",OWNER,"admin",TOKEN],["other","other@example.com","admin","other"],["member","member@example.com","member","member"]]){
  sql.prepare("INSERT INTO members VALUES(?,?,?,?,?)").run(id,id,email,role,"active");
  sql.prepare("INSERT INTO member_sessions VALUES(?,?,?)").run(id,createHash("sha256").update(token).digest("base64url"),"2999-01-01T00:00:00.000Z");
 }
 const db={prepare(query){const stmt=sql.prepare(query);const bind=(...args)=>({run:async()=>({meta:stmt.run(...args)}),first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)})});return {...bind(),bind};}};
 return {sql,env:{DB:db,STORE_DB:db}};
}
function req(method="GET",body,token=TOKEN,origin=ORIGIN){
 const headers={Origin:origin,"Content-Type":"application/json"};if(token)headers.Cookie="__Host-amatex_session="+token;
 return new Request(ORIGIN+"/api/admin-alibaba",{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
}
const manual={action:"manual",productId:URL,title:"Manual sample",supplier:"Supplier A",minOrderQuantity:"10",unit:"piece",unitPrice:"8.99",retailPrice:"15",notes:"Destination Nigeria; single-item shipment not confirmed"};
test("manual sourcing validates fields and is clearly unverified",()=>{
 assert.equal(manualDraft(manual).orderableReported,null);
 assert.equal(manualDraft({...manual,minOrderQuantity:"0"}),null);
 assert.equal(manualDraft({...manual,unitPrice:"garbage"}),null);
 assert.equal(manualDraft({...manual,unitPrice:""}).unitPriceMinor,null);
});
test("actual Pages route enforces owner authentication and strict mutation origin",async()=>{
 const {env}=database(),lookup=()=>{throw new Error("not authorized");};
 assert.equal((await handleAlibaba({request:req("GET",undefined,null),env},lookup)).status,401);
 assert.equal((await handleAlibaba({request:req("GET",undefined,"other"),env},lookup)).status,403);
 assert.equal((await handleAlibaba({request:req("GET",undefined,"member"),env},lookup)).status,403);
 assert.equal((await handleAlibaba({request:req("POST",manual,TOKEN,"https://elsewhere.example"),env},lookup)).status,403);
 const r=await handleAlibaba({request:req(),env},lookup);assert.equal(r.headers.get("cache-control"),"no-store");assert.equal(r.headers.get("X-Robots-Tag"),"noindex, nofollow");
 const d=await r.json();assert.equal(d.configured,false);assert.equal(d.connected,false);
});
test("manual draft works without credentials or provider traffic; duplicate preserves original; other suppliers untouched",async()=>{
 const {env,sql}=database();let calls=0;const lookup=async()=>{calls++;throw Error("must not call");};
 const first=await handleAlibaba({request:req("POST",manual),env},lookup);assert.equal(first.status,201);assert.equal((await first.json()).connected,false);
 const second=await handleAlibaba({request:req("POST",{...manual,unitPrice:"1"}),env},lookup);assert.equal(second.status,200);assert.equal((await second.json()).added,false);
 assert.equal(calls,0);
 const d=sql.prepare("SELECT * FROM alibaba_supplier_drafts").get();assert.equal(d.source,"manual");assert.equal(d.orderable_reported,null);assert.equal(d.supplier_unit_price_minor,899);assert.equal(d.status,"draft");
 for(const table of ["cj_store_products","aliexpress_supplier_drafts","printify_supplier_drafts"])assert.equal(sql.prepare("SELECT id FROM "+table).get().id,"keep");
 assert.equal((await handleAlibaba({request:req("POST",{action:"preview",productId:ID}),env},lookup)).status,503);
});
test("verified API draft re-fetches supplier data and remains separate from manual entry",async()=>{
 const {env:base,sql}=database(),env={...base,...SECRET};let calls=0;
 const lookup=async(_env,id)=>{calls++;return parseProduct(raw(),id);};
 await handleAlibaba({request:req("POST",manual),env},lookup);
 const response=await handleAlibaba({request:req("POST",{action:"preview",productId:ID}),env},lookup);assert.equal((await response.json()).connected,true);
 const result=await handleAlibaba({request:req("POST",{action:"import",productId:ID,retailPrice:"25",supplierUnitPriceMinor:1}),env},lookup);
 assert.equal(result.status,201);assert.equal(calls,2);
 const d=sql.prepare("SELECT * FROM alibaba_supplier_drafts WHERE source='api'").get();assert.equal(d.supplier_unit_price_minor,1230);assert.equal(d.moq,5);assert.equal(d.proposed_retail_minor,2500);assert.equal(d.status,"draft");
 assert.equal(sql.prepare("SELECT count(*) n FROM alibaba_supplier_drafts").get().n,2);
});
test("API rejection, non-orderable products and prohibited order actions cannot write drafts",async()=>{
 const {env:base,sql}=database(),env={...base,...SECRET};
 const data={action:"import",productId:ID};
 const rejected=await handleAlibaba({request:req("POST",data),env},async()=>{throw Error(SECRET.ALIBABA_ACCESS_TOKEN);});
 assert.equal(rejected.status,502);assert.ok(!(await rejected.text()).includes(SECRET.ALIBABA_ACCESS_TOKEN));
 assert.equal((await handleAlibaba({request:req("POST",data),env},async()=>({...parseProduct(raw(),ID),orderableReported:false}))).status,409);
 assert.equal((await handleAlibaba({request:req("POST",{...data,action:"order"}),env},async()=>{throw Error("never");})).status,400);
 assert.equal(sql.prepare("SELECT count(*) n FROM alibaba_supplier_drafts").get().n,0);
});
