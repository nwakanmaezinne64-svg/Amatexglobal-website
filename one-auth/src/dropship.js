const COOKIE="__Host-one_session";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
function cookieValue(req,name){for(const part of (req.headers.get("Cookie")||"").split(";")){const i=part.indexOf("=");if(i>0&&part.slice(0,i).trim()===name)return part.slice(i+1).trim();}return null;}
async function digest(value){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));let raw="";for(const b of new Uint8Array(bytes))raw+=String.fromCharCode(b);return btoa(raw).replace(/=/g,"").replace(/\\+/g,"-").replace(/\\//g,"_");}
async function currentUser(request,env){const token=cookieValue(request,COOKIE);if(!token)return null;return env.DB.prepare("SELECT u.id,u.email,u.display_name AS name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND s.revoked_at IS NULL AND u.status='active' LIMIT 1").bind(await digest(token),Math.floor(Date.now()/1000)).first();}
async function requireAdmin(request,env){const user=await currentUser(request,env);if(!user)return {error:json({error:"Sign in with the authorised administrator account first."},401)};if(!env.ADMIN_EMAIL||user.email.toLowerCase()!==env.ADMIN_EMAIL.toLowerCase())return {error:json({error:"Administrator access required."},403)};return {user};}
async function getAccessToken(apiKey,origin){const cache=typeof caches!=="undefined"?caches.default:null;const key=new Request(new URL("/__internal/cj-access-token",origin).toString());if(cache){const hit=await cache.match(key);if(hit){const saved=await hit.json();if(saved.accessToken)return saved.accessToken;}}const response=await fetch("https://developers.cjdropshipping.com/api2.0/v1/authentication/getAccessToken",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({apiKey})});if(!response.ok)throw new Error("CJ authentication service unavailable.");const payload=await response.json();if(![0,200].includes(Number(payload.code))||!payload.data?.accessToken)throw new Error("CJ API key could not be authenticated.");if(cache){await cache.put(key,new Response(JSON.stringify({accessToken:payload.data.accessToken}),{headers:{"content-type":"application/json","cache-control":"public, max-age=21600"}}));}return payload.data.accessToken;}
function validImage(value){try{const u=new URL(String(value||""));return u.protocol==="https:"&&u.href.length<=1000?u.href:null;}catch{return null;}}
function mapProduct(p){return {id:String(p.pid||p.id||""),name:String(p.productNameEn||p.nameEn||p.productName||"Product").slice(0,200),sku:String(p.productSku||p.sku||"").slice(0,100),image:validImage(p.bigImage||p.productImage||p.image),category:String(p.categoryName||"").slice(0,200),countryCode:String(p.countryCode||"").slice(0,8),supplierPrice:Number(p.sellPrice||p.productPrice||p.price||0)};}
async function cjCatalogue(env,url){if(!env.CJ_API_KEY)throw new Error("CJ_API_KEY Worker secret is not configured.");const token=await getAccessToken(env.CJ_API_KEY,url.origin);const page=Math.max(1,Math.min(1000,Number(url.searchParams.get("page")||1))),size=Math.max(1,Math.min(100,Number(url.searchParams.get("size")||48))),q=(url.searchParams.get("q")||"").trim().slice(0,100),country=(url.searchParams.get("countryCode")||"").toUpperCase();const params=new URLSearchParams({page:String(page),size:String(size)});if(q)params.set("keyWord",q);if(country)params.set("countryCode",country);const response=await fetch("https://developers.cjdropshipping.com/api2.0/v1/product/listV2?"+params,{headers:{"CJ-Access-Token":token,"Accept":"application/json"}});if(!response.ok)throw new Error("CJ product catalogue request failed.");const payload=await response.json();if(![0,200].includes(Number(payload.code))||!payload.data)throw new Error("CJ did not return a valid product catalogue.");const raw=payload.data.productList||payload.data.list||[];return {products:raw.map(mapProduct).filter(p=>p.id&&p.image&&Number.isFinite(p.supplierPrice)),total:Number(payload.data.total||raw.length),page,pageSize:size};}
export async function handleDropshipRequest(request,env,url){
 if(!env.DB)return json({error:"Dropshipping database is not configured."},503);
 const path=url.pathname;
 if(path==="/api/dropship/products"&&request.method==="GET"){
  const q=(url.searchParams.get("q")||"").trim().slice(0,80),country=(url.searchParams.get("countryCode")||"").toUpperCase();
  let sql="SELECT id AS id,title AS name,sku,image_url AS image,category,country_code AS countryCode,price_minor/100.0 AS price FROM dropship_products WHERE status='active' AND price_minor IS NOT NULL";
  const args=[];if(q){sql+=" AND (title LIKE ? OR sku LIKE ? OR category LIKE ?)";args.push("%"+q+"%","%"+q+"%","%"+q+"%");}if(country){sql+=" AND country_code=?";args.push(country);}sql+=" ORDER BY updated_at DESC LIMIT 100";
  const rows=await env.DB.prepare(sql).bind(...args).all();return json({connected:true,products:rows.results||[],total:(rows.results||[]).length});
 }
 if(path==="/api/dropship/catalogue"&&request.method==="GET"){
  const auth=await requireAdmin(request,env);if(auth.error)return auth.error;
  try{return json({connected:true,...await cjCatalogue(env,url)});}catch(e){return json({connected:false,error:e.message||"CJ catalogue unavailable."},502);}
 }
 if(path==="/api/dropship/admin/products"&&request.method==="GET"){
  const auth=await requireAdmin(request,env);if(auth.error)return auth.error;
  const rows=await env.DB.prepare("SELECT id,cj_product_id,title,sku,category,country_code,image_url,supplier_price,price_minor,status,created_at,updated_at FROM dropship_products ORDER BY updated_at DESC LIMIT 300").all();
  return json({ok:true,products:rows.results||[],admin:auth.user.email});
 }
 if(path==="/api/dropship/admin/products"&&request.method==="POST"){
  const auth=await requireAdmin(request,env);if(auth.error)return auth.error;
  const origin=request.headers.get("Origin");if(origin&&origin!==(env.APP_ORIGIN||url.origin))return json({error:"Request origin not allowed."},403);
  let body;try{body=await request.json();}catch{return json({error:"Send valid product details."},400);}
  const p=body.product||{},id=String(p.id||"").trim(),title=String(p.name||"").trim(),sku=String(p.sku||"").trim(),image=validImage(p.image),category=String(p.category||"").slice(0,200),country=String(p.countryCode||"").toUpperCase().slice(0,8),supplierPrice=Number(p.supplierPrice);
  if(!id||id.length>200||title.length<2||title.length>200||!image||!Number.isFinite(supplierPrice)||supplierPrice<0||supplierPrice>1000000)return json({error:"CJ product data is incomplete or invalid. Refresh the catalogue and try again."},400);
  const now=Math.floor(Date.now()/1000),localId=crypto.randomUUID();
  await env.DB.prepare("INSERT INTO dropship_products (id,cj_product_id,title,sku,category,country_code,image_url,supplier_price,price_minor,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,NULL,'draft',?,?,?) ON CONFLICT(cj_product_id) DO UPDATE SET title=excluded.title,sku=excluded.sku,category=excluded.category,country_code=excluded.country_code,image_url=excluded.image_url,supplier_price=excluded.supplier_price,updated_at=excluded.updated_at").bind(localId,id,title,sku||null,category||null,country||null,image,supplierPrice,auth.user.id,now,now).run();
  return json({ok:true,message:"Product imported as a draft. Set your selling price and publish it when reviewed."},201);
 }
 const match=path.match(/^\/api\/dropship\/admin\/products\/([0-9a-f-]{36})$/i);
 if(match&&request.method==="PATCH"){
  const auth=await requireAdmin(request,env);if(auth.error)return auth.error;
  const origin=request.headers.get("Origin");if(origin&&origin!==(env.APP_ORIGIN||url.origin))return json({error:"Request origin not allowed."},403);
  let body;try{body=await request.json();}catch{return json({error:"Send valid product updates."},400);}
  const status=String(body.status||"draft"),price=Number(body.retailPrice);
  if(!["draft","active","archived"].includes(status))return json({error:"Choose draft, active or archived."},400);
  if(status==="active"&&(!Number.isFinite(price)||price<0.01||price>1000000))return json({error:"Enter a valid retail price before publishing."},400);
  const result=await env.DB.prepare("UPDATE dropship_products SET status=?,price_minor=?,updated_at=? WHERE id=?").bind(status,status==="active"?Math.round(price*100):Number.isFinite(price)&&price>0?Math.round(price*100):null,Math.floor(Date.now()/1000),match[1]).run();
  if(!result.meta||result.meta.changes!==1)return json({error:"Imported product not found."},404);
  return json({ok:true,message:status==="active"?"Product published to the public store.":"Product saved."});
 }
 return json({error:"Dropshipping endpoint not found."},404);
}