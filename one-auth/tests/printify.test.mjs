import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { handleDropshipRequest } from "../src/dropship.js";

const ORIGIN="https://amatexglobal.com";
const prefix="/api/dropship/admin/printify/";
const owner="a".repeat(43), member="m".repeat(43);
const token="test-printify-credential-never-return";
const productId="5d39b159e7c48c000728c89f";
const shopId=5432;
const sourceProduct=()=>({
  id:productId,shop_id:shopId,title:"Amatex mug",description:"<p>Example mug</p>",visible:true,blueprint_id:68,print_provider_id:9,
  images:[{src:"https://images.printify.com/mockup/other.jpg",is_default:false},{src:"https://images.printify.com/mockup/mug.jpg",is_default:true}],
  variants:[
    {id:33719,sku:"MUG-1",title:"White / 11oz",cost:516,price:860,is_enabled:true,is_available:true},
    {id:33720,sku:"MUG-2",title:"Black / 11oz",cost:550,price:900,is_enabled:true,is_available:false},
    {id:33721,sku:"MUG-3",title:"Red / 11oz",cost:600,price:950,is_enabled:false,is_available:true}
  ],user_id:123456,updated_at:"2026-12-31"
});
function setup(){
  const sql=new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE cj_store_products(id TEXT PRIMARY KEY,cj_product_id TEXT,title TEXT,sku TEXT,country_code TEXT,price_minor INTEGER,status TEXT)");
  sql.prepare("INSERT INTO cj_store_products VALUES (?,?,?,?,?,?,?)").run("cj-id","cj-product","CJ gadget","CJ1","CN",2800,"active");
  const DB={prepare(query){let params=[];return{bind(...a){params=a;return this;},async first(){return sql.prepare(query).get(...params)||null;},async all(){return{results:sql.prepare(query).all(...params)};},async run(){const r=sql.prepare(query).run(...params);return{meta:{changes:r.changes}};}};}};
  const env={DB,ADMIN_EMAIL:"owner@example.test",PRINTIFY_API_TOKEN:token};
  const state={calls:[],product:sourceProduct(),providerStatus:200,shops:[{id:5432,title:"Amatex API shop",sales_channel:"api"}],lastPage:3};
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async(url,opts)=>{
    if(url===ORIGIN+"/api/me"){
      const cookie=opts.headers.Cookie;
      if(cookie==="__Host-amatex_session="+owner)return Response.json({member:{role:"admin",email:"owner@example.test"}});
      if(cookie==="__Host-amatex_session="+member)return Response.json({member:{role:"member",email:"member@example.test"}});
      return Response.json({error:"Sign in"},{status:401});
    }
    assert.ok(url.startsWith("https://api.printify.com/v1/"),"no third-party traffic except Printify");
    assert.equal(opts.method,"GET","supplier access must remain read-only");
    assert.equal(opts.redirect,"error");
    assert.equal(opts.headers.Authorization,"Bearer "+token);
    assert.equal(opts.headers["User-Agent"],"AmatexGlobalStore");
    state.calls.push(url);
    if(state.providerStatus!==200)return Response.json({message:token},{status:state.providerStatus});
    if(url.endsWith("/shops.json"))return Response.json(state.shops);
    if(url==="https://api.printify.com/v1/shops/5432/products.json?limit=12&page=2")return Response.json({current_page:2,last_page:state.lastPage,data:[state.product]});
    if(url==="https://api.printify.com/v1/shops/5432/products/"+productId+".json")return Response.json(state.product);
    throw Error("Unexpected supplier request");
  };
  const run=async(path,method="GET",body,who=owner,origin=ORIGIN)=>{
    const url=new URL(ORIGIN+prefix+path),headers={Accept:"application/json","Content-Type":"application/json",Origin:origin};
    if(who)headers.Cookie="__Host-amatex_session="+who;
    const request=new Request(url,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
    const response=await handleDropshipRequest(request,env,url);
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.equal(response.headers.get("x-content-type-options"),"nosniff");
    const raw=await response.text();assert.ok(!raw.includes(token));
    return{status:response.status,body:JSON.parse(raw)};
  };
  return{sql,env,state,run,close(){globalThis.fetch=oldFetch;sql.close();}};
}
const input={shopId,productId,confirmRights:true};
test("Printify owner-only routes verify authentication before contacting the supplier or creating tables",async()=>{
  const s=setup();try{
    for(const who of [null,member])assert.equal((await s.run("shops","GET",undefined,who)).status,401);
    assert.equal((await s.run("drafts","POST",input,null)).status,401);
    assert.equal((await s.run("drafts","POST",input,owner,"https://evil.example")).status,403);
    assert.equal((await s.run("drafts","GET",undefined,member)).status,401);
    assert.equal(s.state.calls.length,0);
    assert.equal(s.sql.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='printify_store_drafts'").get().n,0);
  }finally{s.close();}
});
test("real read-only shops discovery and paginated product normalization do not expose raw upstream data",async()=>{
  const s=setup();try{
    const shops=await s.run("shops");
    assert.deepEqual(shops.body,{ok:true,connected:true,shops:[{id:5432,title:"Amatex API shop",salesChannel:"api"}]});
    const cat=await s.run("products?shopId=5432&page=2");
    assert.equal(cat.status,200);assert.equal(cat.body.lastPage,3);assert.equal(cat.body.skipped,0);
    const p=cat.body.products[0];assert.equal(p.image,"https://images.printify.com/mockup/mug.jpg");
    assert.equal(p.availableCount,1);assert.equal(p.enabledCount,2);assert.equal(p.variants[0].costMinor,516);assert.equal(p.variants[1].available,false);
    assert.equal(p.user_id,undefined);
    assert.equal((await s.run("products?shopId=5432&page=0")).status,400);
    assert.equal((await s.run("products?shopId=../../orders")).status,400);
    assert.equal(s.state.calls.length,2);
  }finally{s.close();}
});
test("authorized import refetches exact product, persists a private draft and never changes CJ",async()=>{
  const s=setup();try{
    assert.equal((await s.run("drafts")).body.drafts.length,0);
    assert.equal((await s.run("drafts","POST",{...input,confirmRights:false})).status,400);
    assert.equal(s.state.calls.length,0);
    const imported=await s.run("drafts","POST",{...input,price:1,title:"Forged product",status:"active"});
    assert.equal(imported.status,201);assert.equal(imported.body.status,"draft");
    const saved=s.sql.prepare("SELECT * FROM printify_store_drafts").get();
    assert.equal(saved.title,"Amatex mug");assert.equal(saved.status,"draft");assert.equal(saved.imported_by,"owner@example.test");
    assert.equal(JSON.parse(saved.product_json).variants[0].costMinor,516);
    s.state.product.title="Changed title";
    assert.equal((await s.run("drafts","POST",input)).status,200);
    const list=await s.run("drafts");assert.equal(list.body.drafts.length,1);assert.equal(list.body.drafts[0].product.title,"Amatex mug");
    assert.equal(s.sql.prepare("SELECT COUNT(*) n FROM cj_store_products").get().n,1);
    assert.equal(s.sql.prepare("SELECT status FROM cj_store_products").get().status,"active");
    assert.throws(()=>s.sql.prepare("UPDATE printify_store_drafts SET status='active'").run());
    assert.equal((await s.run("drafts","PATCH",input)).status,405);
    assert.equal((await s.run("orders","POST",input)).status,404);
    assert.equal(s.state.calls.length,2);
  }finally{s.close();}
});
test("missing token, invalid token, rate limit and incomplete data fail closed and redact upstream errors",async()=>{
  const s=setup();try{
    delete s.env.PRINTIFY_API_TOKEN;
    assert.equal((await s.run("shops")).status,503);
    assert.equal(s.state.calls.length,0);
    s.env.PRINTIFY_API_TOKEN=token;
    s.state.providerStatus=401;assert.equal((await s.run("shops")).status,502);
    s.state.providerStatus=429;assert.equal((await s.run("shops")).status,429);
    s.state.providerStatus=200;s.state.product.shop_id=999;
    assert.equal((await s.run("products?shopId=5432&page=2")).body.skipped,1);
    assert.equal((await s.run("drafts","POST",input)).status,409);
    s.state.product=sourceProduct();s.state.product.images=[{src:"https://evil.example/mockup.jpg"}];
    assert.equal((await s.run("drafts","POST",input)).status,409);
    assert.equal(s.sql.prepare("SELECT COUNT(*) n FROM printify_store_drafts").get().n,0);
  }finally{s.close();}
});
test("dashboard script uses private namespace and contains no token credential input or publishing control",()=>{
  const html=readFileSync(new URL("../../dropship/printify-admin.html",import.meta.url),"utf8");
  const js=readFileSync(new URL("../../dropship/printify-admin.js",import.meta.url),"utf8");
  assert.match(html,/noindex,nofollow/);assert.match(html,/id="test" disabled/);
  assert.match(js,/\/api\/dropship\/admin\/printify\//);assert.match(js,/confirmRights/);
  assert.doesNotMatch(js,/innerHTML|orders\/|send_to_production|PRINTIFY_API_TOKEN/);
});
