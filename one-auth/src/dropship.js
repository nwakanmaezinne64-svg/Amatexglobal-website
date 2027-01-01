import { handlePrintifyRequest, isPrintifyRoute } from "./printify.js";
import { seoCatalogue } from "./seo-catalogue.js";
import { handleFulfilment } from "./fulfilment.js";
import { handleCheckout } from "./checkout.js";
import { handleCustomerAI } from "./customer-ai.js";
import { automationStatus } from "./automation.js";
import { handleOrderRequest, isOrderRoute } from "./orders.js";
import { handleRewardsRequest, isRewardsRoute } from "./rewards.js";
import { handleWalletRequest, isWalletRoute } from "./referral-wallet.js";
const BASE = "https://developers.cjdropshipping.com/api2.0/v1";
const ORIGIN = "https://amatexglobal.com";
const json = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const fail=(message,status=502)=>json({connected:false,error:message},status);
const cookieValue=(req,name)=>{for(const part of (req.headers.get("Cookie")||"").split(";")){const i=part.indexOf("=");if(i>0&&part.slice(0,i).trim()===name)return part.slice(i+1).trim();}return null;};
async function digest(value){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
export async function requireAdmin(request,env){
  const owner=String(env.ADMIN_EMAIL||"").toLowerCase();
  // The main Pages site issues a separate protected administrator session.
  const pagesSession=cookieValue(request,"__Host-amatex_session");
  if(pagesSession && /^[A-Za-z0-9_-]{43}$/.test(pagesSession)){
    try {
      const response=await fetch(ORIGIN+"/api/me",{redirect:"error",headers:{Cookie:"__Host-amatex_session="+pagesSession,Accept:"application/json"},signal:AbortSignal.timeout(8000)});
      if(response.ok){const data=await response.json();const m=data.member;const email=String(m?.email||"").toLowerCase();if(m?.role==="admin" && email && (!owner||email===owner))return {email};}
    }catch{}
  }
  const oneSession=cookieValue(request,"__Host-one_session");
  if(oneSession && owner && env.DB && /^[A-Za-z0-9_-]{43}$/.test(oneSession)){
    try{
      const user=await env.DB.prepare("SELECT u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND s.revoked_at IS NULL AND u.status='active' LIMIT 1").bind(await digest(oneSession),Math.floor(Date.now()/1000)).first();
      if(user?.email?.toLowerCase()===owner)return {email:owner};
    }catch{}
  }
  return null;
}
let cachedToken=null, tokenInFlight=null, queued=Promise.resolve(), lastCall=0;
function cjFetch(path,options={}){
  const run=queued.then(async()=>{
    const delay=Math.max(0,1100-(Date.now()-lastCall));if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    lastCall=Date.now();
    return fetch(BASE+path,{...options,redirect:"error",signal:AbortSignal.timeout(path.startsWith("/shopping/")?65000:12000)});
  });
  queued=run.catch(()=>{});return run;
}
async function token(env){
  if(!env.CJ_API_KEY)throw new Error("CJ_API_KEY is not configured in the catalogue Worker.");
  if(cachedToken?.key===env.CJ_API_KEY&&cachedToken.expires>Date.now())return cachedToken.value;
  if(tokenInFlight?.key===env.CJ_API_KEY)return tokenInFlight.promise;
  const promise=(async()=>{
    const res=await cjFetch("/authentication/getAccessToken",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({apiKey:env.CJ_API_KEY})});
    const data=await res.json();
    if(!res.ok||![0,200].includes(Number(data.code))||data.result===false||typeof data.data?.accessToken!=="string")throw new Error("CJ rejected API authentication; check your CJ account and API key.");
    cachedToken={key:env.CJ_API_KEY,value:data.data.accessToken,expires:Date.now()+3600000};
    return cachedToken.value;
  })();
  tokenInFlight={key:env.CJ_API_KEY,promise};
  try{return await promise;}finally{if(tokenInFlight?.promise===promise)tokenInFlight=null;}
}
export async function cjGet(env,path){
  const accessToken=await token(env);
  const res=await cjFetch(path,{headers:{"CJ-Access-Token":accessToken,Accept:"application/json"}});
  if(res.status===401){cachedToken=null;throw new Error("CJ rejected the access token. Please try again.");}
  const payload=await res.json();
  if(!res.ok||![0,200].includes(Number(payload.code))||payload.result===false||!payload.data)throw new Error("CJ did not accept the catalogue request. Check account authorization.");
  return payload.data;
}
export async function cjPost(env,path,body){
  const accessToken=await token(env);
  const res=await cjFetch(path,{method:"POST",headers:{"CJ-Access-Token":accessToken,Accept:"application/json","Content-Type":"application/json"},body:JSON.stringify(body)});
  if(res.status===401){cachedToken=null;throw new Error("CJ rejected the access token. Please try again.");}
  const payload=await res.json();
  if(!res.ok||![0,200].includes(Number(payload.code))||payload.result===false||!payload.data)throw new Error("CJ did not accept the freight request.");
  return payload.data;
}
function imageURL(v){try{const url=new URL(String(v||""));return url.protocol==="https:"&&url.href.length<=2000?url.href:null;}catch{return null;}}
function money(v){if(typeof v!=="string"&&typeof v!=="number")return null;const s=String(v).trim();if(!/^\d+(\.\d{1,4})?$/.test(s))return null;const n=Number(s);return Number.isFinite(n)&&n>0&&n<=1000000?n:null;}
function product(p,country=""){
  return {id:String(p.id||p.pid||"").slice(0,200),name:String(p.nameEn||p.productNameEn||"").trim().slice(0,200),sku:String(p.sku||p.productSku||p.spu||"").slice(0,100),image:imageURL(p.bigImage||p.productImage),category:String(p.threeCategoryName||p.categoryName||"").slice(0,200),countryCode:country,supplierPrice:money(p.sellPrice??p.productPrice)};
}
// CJ listV2 returns data.content[].productList, not data.productList.
export function parseCatalogue(data,country=""){
  let raw;
  if(Array.isArray(data.content))raw=data.content.flatMap(group=>Array.isArray(group?.productList)?group.productList:[]);
  else if(Array.isArray(data.productList))raw=data.productList;
  else if(Array.isArray(data.list))raw=data.list;
  else throw new Error("CJ returned an unrecognized product-list format.");
  const products=raw.map(p=>product(p,country)).filter(p=>p.id&&p.name&&p.image&&p.supplierPrice!==null);
  return {products, total:Number.isFinite(Number(data.totalRecords??data.total))?Number(data.totalRecords??data.total):raw.length,returned:raw.length};
}
const allowedCountries=new Set(["","US","GB","DE","FR","CN"]);
function countryCode(v){const c=String(v||"").toUpperCase();return allowedCountries.has(c)?c:"";}
async function search(env,url){
  const q=(url.searchParams.get("q")||"").trim().slice(0,100);
  const country=countryCode(url.searchParams.get("countryCode"));
  const page=Math.min(1000,Math.max(1,Math.trunc(Number(url.searchParams.get("page"))||1)));
  const size=Math.min(48,Math.max(1,Math.trunc(Number(url.searchParams.get("size"))||24)));
  const p=new URLSearchParams({page:String(page),size:String(size)});
  if(q)p.set("keyWord",q);if(country)p.set("countryCode",country);
  return { ...parseCatalogue(await cjGet(env,"/product/listV2?"+p),country),page,pageSize:size };
}
const CREATE="CREATE TABLE IF NOT EXISTS cj_store_products (id TEXT PRIMARY KEY, cj_product_id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, sku TEXT, category TEXT, country_code TEXT, image_url TEXT NOT NULL, supplier_price REAL NOT NULL, price_minor INTEGER, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','archived')), reviewed_by TEXT, updated_at INTEGER NOT NULL)";
async function ensureTable(env){if(!env.DB)throw new Error("CJ catalogue database is not configured.");await env.DB.prepare(CREATE).run();}
function sameOrigin(request){return request.headers.get("Origin")===ORIGIN;}
async function connection(env){
  // Only non-sensitive status/count is cached. Tokens never enter Cache API.
  const cache=typeof caches!=="undefined"?caches.default:null;
  const key=new Request(ORIGIN+"/api/dropship/connection?cache-version=2");
  if(cache){const hit=await cache.match(key);if(hit)return hit;}
  const data=parseCatalogue(await cjGet(env,"/product/listV2?page=1&size=1"));
  const result={connected:true,availableProducts:data.total,returned:data.returned,checkoutEnabled:false,message:"CJ authentication and catalogue query succeeded."};
  if(cache)await cache.put(key,new Response(JSON.stringify(result),{headers:{"content-type":"application/json","cache-control":"public,max-age=300"}}));
  return json(result);
}
export async function handleDropshipRequest(request,env,url){
  try{
    const path=url.pathname,method=request.method;
    if(isPrintifyRoute(path))return handlePrintifyRequest(request,env,url,requireAdmin);
    if(path==="/api/dropship/seo-catalogue")return seoCatalogue(request,env,url);
    if(path==="/api/dropship/support-ai"||path==="/api/dropship/support-ai/status")return handleCustomerAI(request,env,url);
    if(path==="/api/dropship/admin/fulfilment")return handleFulfilment(request,env,await requireAdmin(request,env),cjGet,cjPost);
    if(path==="/api/dropship/admin/automation")return automationStatus(request,env,requireAdmin);
    if(isRewardsRoute(path))return handleRewardsRequest(request,env,url,requireAdmin);
    if(isWalletRoute(path))return handleWalletRequest(request,env,url,requireAdmin);
    if(isOrderRoute(path))return handleOrderRequest(request,env,url,requireAdmin);
    if(path==="/api/dropship/connection"&&method==="GET")return await connection(env);
    if(path==="/api/dropship/products"&&method==="GET"){
      if(!env.DB)return json({connected:false,products:[],error:"Catalogue database is not configured."},503);
      let query="SELECT id,title AS name,sku,image_url AS image,category,country_code AS countryCode,price_minor/100.0 AS price FROM cj_store_products WHERE status='active' AND price_minor>0";
      const args=[],q=(url.searchParams.get("q")||"").trim().slice(0,80),country=countryCode(url.searchParams.get("countryCode"));
      if(q){query+=" AND (title LIKE ? OR sku LIKE ? OR category LIKE ?)";args.push("%"+q+"%","%"+q+"%","%"+q+"%");}
      if(country){query+=" AND country_code=?";args.push(country);}
      query+=" ORDER BY updated_at DESC LIMIT 100";
      try{const rows=await env.DB.prepare(query).bind(...args).all();return json({connected:true,products:rows.results||[],total:(rows.results||[]).length});}
      catch{return json({connected:true,products:[],total:0,setupRequired:true,message:"No approved catalogue initialized."});}
    }
    if(/^\/api\/dropship\/admin\/checkout\/(status|variants|inventory|quote|create|capture)$/.test(path)){
      const admin=await requireAdmin(request,env);
      if(!admin)return fail("Sign in with the authorized AmatexGlobal administrator account.",401);
      return await handleCheckout(request,env,url,admin,cjGet,cjPost);
    }
    if(!["/api/dropship/catalogue","/api/dropship/admin/products"].includes(path)&&!/^\/api\/dropship\/admin\/products\/[0-9a-f-]{36}$/i.test(path))return fail("Dropshipping endpoint not found.",404);
    const admin=await requireAdmin(request,env);
    if(!admin)return fail("Sign in with the authorized AmatexGlobal administrator account.",401);
    if(path==="/api/dropship/catalogue"&&method==="GET")return json({connected:true,...await search(env,url)});
    if(!["GET","POST","PATCH"].includes(method))return fail("Method not allowed.",405);
    if(method!=="GET"&&!sameOrigin(request))return fail("Request origin not allowed.",403);
    await ensureTable(env);
    if(path==="/api/dropship/admin/products"&&method==="GET"){
      const rows=await env.DB.prepare("SELECT id,cj_product_id,title,sku,category,country_code,image_url,supplier_price,price_minor,status,updated_at FROM cj_store_products ORDER BY updated_at DESC LIMIT 300").all();
      return json({ok:true,products:rows.results||[],admin:admin.email});
    }
    if(path==="/api/dropship/admin/products"&&method==="POST"){
      const body=await request.json().catch(()=>null),id=String(body?.id||"").trim(),country=countryCode(body?.countryCode);
      if(!id||id.length>200)return fail("Select a CJ product first.",400);
      const params=new URLSearchParams({pid:id});if(country)params.set("countryCode",country);
      const p=product(await cjGet(env,"/product/query?"+params),country);
      if(p.id!==id||!p.name||!p.image||p.supplierPrice===null)return fail("CJ could not confirm this product and a single supplier price. Review it in CJ.",400);
      const r=await env.DB.prepare("INSERT INTO cj_store_products (id,cj_product_id,title,sku,category,country_code,image_url,supplier_price,status,reviewed_by,updated_at) VALUES (?,?,?,?,?,?,?,?,'draft',?,?) ON CONFLICT(cj_product_id) DO NOTHING").bind(crypto.randomUUID(),p.id,p.name,p.sku,p.category,p.countryCode,p.image,p.supplierPrice,admin.email,Date.now()).run();
      return json({ok:true,message:r.meta?.changes===0?"Already imported. Existing published price is unchanged.":"Product imported as a draft."},201);
    }
    const match=path.match(/^\/api\/dropship\/admin\/products\/([0-9a-f-]{36})$/i);
    if(match&&method==="PATCH"){
      const body=await request.json().catch(()=>null),status=body?.status,price=money(body?.retailPrice);
      if(!["draft","active","archived"].includes(status))return fail("Choose a valid product status.",400);
      if(status==="active"&&(price===null||price<0.01||body.confirmRights!==true))return fail("Enter a valid USD retail price and confirm permission to list this product.",400);
      const r=await env.DB.prepare("UPDATE cj_store_products SET status=?,price_minor=?,reviewed_by=?,updated_at=? WHERE id=?").bind(status,price===null?null:Math.round(price*100),admin.email,Date.now(),match[1]).run();
      if(r.meta?.changes!==1)return fail("Product not found.",404);
      return json({ok:true,message:status==="active"?"Product published.":"Product saved."});
    }
    return fail("Dropshipping endpoint not found.",404);
  }catch(e){
    const safe=["CJ_API_KEY is not configured in the catalogue Worker.","CJ rejected API authentication; check your CJ account and API key.","CJ rejected the access token. Please try again.","CJ did not accept the catalogue request. Check account authorization.","CJ returned an unrecognized product-list format.","CJ catalogue database is not configured."];
    return fail(safe.includes(e.message)?e.message:"CJ service or catalogue database unavailable. Please try again.");
  }
}



