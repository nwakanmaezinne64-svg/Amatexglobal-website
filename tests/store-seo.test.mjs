import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {seoCatalogue} from "../one-auth/src/seo-catalogue.js";
import {productPage,directoryPage,sitemap} from "../functions/_lib/store-seo.js";
const db=new DatabaseSync(":memory:");
db.exec("CREATE TABLE cj_store_products(id TEXT PRIMARY KEY,title TEXT,sku TEXT,image_url TEXT,category TEXT,country_code TEXT,price_minor INTEGER,status TEXT,updated_at INTEGER,supplier_price REAL)");
const ids=[];
for(let i=1;i<=103;i++){
  const id="00000000-0000-4000-8000-"+String(i).padStart(12,"0"); ids.push(id);
  db.prepare("INSERT INTO cj_store_products VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,i===1?'Headphones </script> & "test"':"Product "+i,"SKU-"+i,"https://example.com/product.jpg","Technology","CN",1234,i===102?"draft":i===103?"archived":"active",1700000000000,1);
}
const env={DB:{prepare(sql){const statement=db.prepare(sql);return {bind(...args){return {first:async()=>statement.get(...args),all:async()=>({results:statement.all(...args)})}},all:async()=>({results:statement.all()})}}}};
const fetcher=async url=>seoCatalogue(new Request(url),env,new URL(url));
test("catalogue returns every active product with cursor; excludes private fields and drafts",async()=>{
 const res=await fetcher("https://amatexglobal.com/api/dropship/seo-catalogue");
 const first=await res.json();assert.equal(first.products.length,100);assert.equal(first.nextCursor,ids[99]);assert.equal(first.products[0].supplier_price,undefined);
 const second=await (await fetcher("https://amatexglobal.com/api/dropship/seo-catalogue?after="+first.nextCursor)).json();assert.equal(second.products.length,1);assert.equal(second.products[0].id,ids[100]);assert.equal(second.nextCursor,null);
 for(const id of ids.slice(101))assert.equal((await fetcher("https://amatexglobal.com/api/dropship/seo-catalogue?id="+id)).status,404);
});
test("server-rendered product is crawlable, escapes untrusted text, links to existing checkout",async()=>{
 const response=await productPage(ids[0],fetcher);assert.equal(response.status,200);const html=await response.text();
 assert.match(html,/<h1>Headphones &lt;\/script&gt; &amp; &quot;test&quot;<\/h1>/);
 assert.match(html,/application\/ld\+json/);assert.match(html,/\\u003c\/script>/);
 assert.match(html,/<link rel="canonical" href="https:\/\/amatexglobal.com\/dropship\/product\//);
 assert.match(html,/\$12\.34 USD/);assert.match(html,/\/dropship\/\?q=SKU-1/);
 assert.doesNotMatch(html,/"availability"|"offers"|"aggregateRating"/);
});
test("unpublished, malformed and temporarily unavailable products fail honestly",async()=>{
 assert.equal((await productPage(ids[101],fetcher)).status,404);
 assert.equal((await productPage("invalid",fetcher)).status,404);
 const r=await productPage(ids[0],async()=>new Response("offline",{status:503}));assert.equal(r.status,503);assert.equal(r.headers.get("X-Robots-Tag"),"noindex");
});
test("sitemap includes all 101 published products and no archived or admin routes",async()=>{
 const response=await sitemap(fetcher);assert.equal(response.status,200);
 const xml=await response.text();assert.equal((xml.match(/<loc>https:\/\/amatexglobal.com\/dropship\/product\//g)||[]).length,101);
 assert.doesNotMatch(xml,new RegExp(ids[101]));assert.doesNotMatch(xml,new RegExp(ids[102]));
 assert.doesNotMatch(xml,/\/admin\/|\/api\/|\/payments\//);
 assert.match(xml,/<lastmod>2023-11-14T22:13:20.000Z<\/lastmod>/);
 assert.equal((await sitemap(async()=>new Response("failed",{status:503}))).status,503);
});
test("product directory is readable without JavaScript and links to the next page",async()=>{
 const r=await directoryPage(new Request("https://amatexglobal.com/dropship/products/"),fetcher);assert.equal(r.status,200);const html=await r.text();
 assert.match(html,new RegExp("href=\"/dropship/product/"+ids[0]+"\""));assert.match(html,/Next products/);
 const second=await directoryPage(new Request("https://amatexglobal.com/dropship/products/?after="+ids[99]),fetcher);assert.match(await second.text(),/Product 101/);
});
test("existing public catalogue supports staggered Pages and backend deployment",async()=>{
 const oldProduct={id:ids[0],name:"Old public product",price:10,sku:"SKU-1"};
 const legacy=async url=>new Response(JSON.stringify(url.includes("seo-catalogue")?{error:"Dropshipping endpoint not found."}:{connected:true,products:[oldProduct]}),{status:url.includes("seo-catalogue")?404:200});
 assert.match(await (await sitemap(legacy)).text(),new RegExp(ids[0]));
 assert.equal((await productPage(ids[0],legacy)).status,200);
 assert.equal((await productPage(ids[1],legacy)).status,404);
});
test("Pages route entry points use existing STORE_DB without an HTTP subrequest",async()=>{
 const p=await import("../functions/dropship/product/[id].js");
 const d=await import("../functions/dropship/products/index.js");
 const s=await import("../functions/sitemap.xml.js");
 const ctx={env:{STORE_DB:env.DB},params:{id:ids[0]},request:new Request("https://amatexglobal.com/dropship/products/")};
 assert.equal((await p.onRequestGet(ctx)).status,200);
 assert.equal((await d.onRequestGet(ctx)).status,200);
 const xml=await (await s.onRequestGet(ctx)).text();assert.match(xml,new RegExp(ids[100]));
});
