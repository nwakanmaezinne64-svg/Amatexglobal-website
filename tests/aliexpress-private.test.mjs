import test from "node:test";
import assert from "node:assert/strict";
import {createHash,createHmac} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {productId,normalizeProduct,signTopParameters,fetchProduct} from "../functions/_lib/aliexpress.js";
import {handleAliExpress} from "../functions/api/admin-aliexpress.js";
const ID="1005001234567890", OWNER="nwakanmaezinne64@gmail.com",ORIGIN="https://amatexglobal.com",TOKEN="test_member_session";
const SECRETS={ALIEXPRESS_APP_KEY:"appkey",ALIEXPRESS_APP_SECRET:"secret-value",ALIEXPRESS_ACCESS_TOKEN:"token-value"};
const productResponse = () => ({aliexpress_ds_product_get_response:{rsp_code:"200",result:{
  ae_item_base_info_dto:{product_id:ID,subject:"Example supplier product",currency_code:"USD",product_status_type:"onSelling"},
  ae_multimedia_info_dto:{image_urls:"http://img.alicdn.com/item.jpg;https://other.example/item.jpg"},
  ae_item_sku_info_dtos:{ae_item_sku_info_d_t_o:[
    {id:"sku1",sku_price:"10.49",currency_code:"USD",sku_available_stock:2,ae_sku_property_dtos:{ae_sku_property_d_t_o:[{sku_property_name:"Color",sku_property_value:"Blue"}]}},
    {id:"sku2",sku_price:"20.99",sku_stock:true},
    {id:"sku3",sku_price:"1.00",sku_stock:true,sku_available_stock:0},
    {id:"sku4",sku_price:"0.99",sku_stock:true,currency_code:"EUR"},
    {id:"sku5",sku_price:"2.00"}
  ]}
}}});
const md5=async bytes=>new Uint8Array(createHash("md5").update(bytes).digest());

test("TOP signer matches independent HMAC-MD5 and handles long keys, UTF-8, sorted parameters",async()=>{
  for(const secret of ["test", "a".repeat(100)]){
    const params={b:"é",a:"123",sign:"old",empty:""};
    const expected=createHmac("md5",secret).update("a123bé").digest("hex").toUpperCase();
    assert.equal(await signTopParameters(params,secret,md5),expected);
  }
});
test("item parsing accepts an ID or exact AliExpress item URL and rejects lookalike/other links",()=>{
  assert.equal(productId(ID),ID);
  assert.equal(productId("https://www.aliexpress.com/item/"+ID+".html?tracking=example"),ID);
  assert.equal(productId("https://aliexpress.com.evil.example/item/"+ID+".html"),"");
  assert.equal(productId("http://www.aliexpress.com/item/"+ID+".html"),"");
  assert.equal(productId("https://user@www.aliexpress.com/item/"+ID+".html"),"");
  assert.equal(productId("https://www.aliexpress.com/"),"");
});
test("normalize official response only counts confirmed available USD variants and exact item",()=>{
  const result=normalizeProduct(productResponse(),ID,"NG");
  assert.deepEqual(result.variants.map(v=>v.id),["sku1","sku2"]);
  assert.deepEqual(result.variants[0].options,["Color: Blue"]);
  assert.equal(result.minSupplierPriceMinor,1049);
  assert.equal(result.maxSupplierPriceMinor,2099);
  assert.equal(result.country,"NG");
  assert.equal(result.image,"https://img.alicdn.com/item.jpg");
  assert.throws(()=>normalizeProduct(productResponse(),"123456","NG"));
  const p=productResponse();p.aliexpress_ds_product_get_response.rsp_code="404";
  assert.throws(()=>normalizeProduct(p,ID,"NG"));
  assert.throws(()=>normalizeProduct({error_response:{code:"TOKEN_EXPIRED"}},ID,"NG"));
  const off=productResponse();off.aliexpress_ds_product_get_response.result.ae_item_base_info_dto.product_status_type="offline";
  assert.throws(()=>normalizeProduct(off,ID,"NG"));
  const unavailable=productResponse();unavailable.aliexpress_ds_product_get_response.result.ae_item_sku_info_dtos={};
  assert.throws(()=>normalizeProduct(unavailable,ID,"NG"));
});
test("provider request uses only documented product API over fixed TLS endpoint and private body credentials",async()=>{
  const fetched=await fetchProduct(SECRETS,ID,"NG",async(url,init)=>{
    assert.equal(url,"https://eco.taobao.com/router/rest");
    assert.equal(init.method,"POST");assert.equal(init.redirect,"error");
    const p=Object.fromEntries(init.body);
    assert.equal(p.method,"aliexpress.ds.product.get");assert.equal(p.product_id,ID);assert.equal(p.ship_to_country,"NG");assert.equal(p.target_currency,"USD");
    assert.equal(p.session,SECRETS.ALIEXPRESS_ACCESS_TOKEN);assert.equal(p.app_key,SECRETS.ALIEXPRESS_APP_KEY);
    assert.match(p.timestamp,/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    assert.equal(p.sign,await signTopParameters(p,SECRETS.ALIEXPRESS_APP_SECRET,md5));
    assert.ok(!String(init.body).includes(SECRETS.ALIEXPRESS_APP_SECRET));
    return Response.json(productResponse());
  },(p,s)=>signTopParameters(p,s,md5));
  assert.equal(fetched.id,ID);
});
function database(){
  const sql=new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE members(id TEXT PRIMARY KEY,full_name TEXT,email TEXT,role TEXT,status TEXT); CREATE TABLE member_sessions(member_id TEXT,token_hash TEXT,expires_at TEXT); CREATE TABLE cj_store_products(id TEXT PRIMARY KEY); INSERT INTO cj_store_products VALUES('untouched-cj');");
  for(const [id,email,role,token] of [["owner",OWNER,"admin",TOKEN],["other","other@example.com","admin","other_token"],["member","member@example.com","member","member_token"]]){
    sql.prepare("INSERT INTO members VALUES(?,?,?,?,?)").run(id,id,email,role,"active");
    sql.prepare("INSERT INTO member_sessions VALUES(?,?,?)").run(id,createHash("sha256").update(token).digest("base64url"),"2999-01-01T00:00:00.000Z");
  }
  const db={prepare(query){
    const stmt=sql.prepare(query);
    const bind=(...args)=>({run:async()=>({meta:stmt.run(...args)}),first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)})});
    return {...bind(),bind};
  }};
  return {sql,env:{DB:db,STORE_DB:db,...SECRETS}};
}
function req(method="GET",body,token=TOKEN,origin=ORIGIN){
  const headers={Origin:origin,"Content-Type":"application/json"};
  if(token)headers.Cookie="__Host-amatex_session="+token;
  return new Request(ORIGIN+"/api/admin-aliexpress",{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
}
test("actual route protects owner-only access and refuses cross-origin writes",async()=>{
  const {env}=database();
  const lookup=()=>{throw new Error("must not call provider");};
  assert.equal((await handleAliExpress({request:req("GET",undefined,null),env},lookup)).status,401);
  assert.equal((await handleAliExpress({request:req("GET",undefined,"other_token"),env},lookup)).status,403);
  assert.equal((await handleAliExpress({request:req("GET",undefined,"member_token"),env},lookup)).status,403);
  const payload={action:"import",productId:ID,country:"NG"};
  assert.equal((await handleAliExpress({request:req("POST",payload,TOKEN,"https://other.example"),env},lookup)).status,403);
  assert.equal((await handleAliExpress({request:req("POST",payload),env:{...env,ALIEXPRESS_ACCESS_TOKEN:""}},lookup)).status,503);
  const r=await handleAliExpress({request:req(),env},lookup);
  assert.equal(r.status,200);assert.equal(r.headers.get("Cache-Control"),"no-store");
  assert.equal(r.headers.get("X-Robots-Tag"),"noindex, nofollow");
  const b=await r.json();assert.equal(b.configured,true);assert.equal(b.connected,false);
  assert.ok(!JSON.stringify(b).includes(SECRETS.ALIEXPRESS_ACCESS_TOKEN));
});
test("verified product imports privately, does not change CJ, ignores client prices and preserves duplicate",async()=>{
  const {sql,env}=database();
  let calls=0;
  const lookup=async(_env,id,country)=>{calls++;return normalizeProduct(productResponse(),id,country);};
  const data={action:"preview",productId:ID,country:"NG",supplierPriceMinor:1};
  const preview=await handleAliExpress({request:req("POST",data),env},lookup);
  assert.equal((await preview.json()).product.minSupplierPriceMinor,1049);
  assert.equal(sql.prepare("SELECT count(*) n FROM aliexpress_supplier_drafts").get().n,0);
  const first=await handleAliExpress({request:req("POST",{...data,action:"import",retailPrice:"30.75"}),env},lookup);
  assert.equal(first.status,201);
  const second=await handleAliExpress({request:req("POST",{...data,action:"import",retailPrice:"1"}),env},lookup);
  assert.equal(second.status,200);assert.equal((await second.json()).added,false);assert.equal(calls,3);
  const draft=sql.prepare("SELECT * FROM aliexpress_supplier_drafts").get();
  assert.equal(draft.supplier_min_minor,1049);assert.equal(draft.proposed_retail_minor,3075);assert.equal(draft.status,"draft");
  assert.equal(sql.prepare("SELECT id FROM cj_store_products").get().id,"untouched-cj");
  assert.equal((await (await handleAliExpress({request:req(),env},lookup)).json()).products.length,1);
});
test("provider rejection is sanitized, does not persist invalid data; unsupported purchase action fails",async()=>{
  const {env,sql}=database();
  const lookup=async()=>{throw new Error("raw failure "+SECRETS.ALIEXPRESS_ACCESS_TOKEN);};
  const data={action:"import",productId:ID,country:"NG"};
  const r=await handleAliExpress({request:req("POST",data),env},lookup);
  assert.equal(r.status,502);assert.ok(!(await r.text()).includes(SECRETS.ALIEXPRESS_ACCESS_TOKEN));
  assert.equal(sql.prepare("SELECT count(*) n FROM aliexpress_supplier_drafts").get().n,0);
  assert.equal((await handleAliExpress({request:req("POST",{...data,action:"purchase"}),env},lookup)).status,400);
  assert.equal((await handleAliExpress({request:req("POST",{...data,retailPrice:"0"}),env},lookup)).status,400);
});
