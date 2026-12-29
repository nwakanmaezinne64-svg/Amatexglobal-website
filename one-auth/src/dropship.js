function json(data,status=200,headers={}){return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff",...headers}});}
function fail(message,status=502){return json({connected:false,error:message},status);}
async function getAccessToken(apiKey,origin){const cache=typeof caches!=="undefined"?caches.default:null;const key=new Request(new URL("/__internal/cj-access-token",origin).toString());if(cache){const hit=await cache.match(key);if(hit){const saved=await hit.json();if(saved.accessToken)return saved.accessToken;}}const response=await fetch("https://developers.cjdropshipping.com/api2.0/v1/authentication/getAccessToken",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({apiKey})});if(!response.ok)throw new Error("CJ authentication service unavailable.");const payload=await response.json();if(![0,200].includes(Number(payload.code))||!payload.data?.accessToken)throw new Error("CJ API key could not be authenticated.");if(cache){const saved=new Response(JSON.stringify({accessToken:payload.data.accessToken}),{headers:{"content-type":"application/json","cache-control":"public, max-age=21600"}});await cache.put(key,saved);}return payload.data.accessToken;}
export async function handleDropshipRequest(request,env,url){
 if(url.pathname!=="/api/dropship/products"||request.method!=="GET")return json({error:"not_found"},404);
 if(!env.CJ_API_KEY)return fail("CJ supplier connection is not configured yet. The authorised account manager must add the CJ_API_KEY Worker secret.",503);
 const q=(url.searchParams.get("q")||"").trim().slice(0,100),page=Math.max(1,Math.min(1000,Number(url.searchParams.get("page")||1))),size=Math.max(1,Math.min(48,Number(url.searchParams.get("size")||24))),country=(url.searchParams.get("countryCode")||"").toUpperCase();
 const cacheKey=new Request(new URL("/api/dropship/products?"+new URLSearchParams({q,page:String(page),size:String(size),countryCode:country}),url.origin).toString());
 const cache=typeof caches!=="undefined"?caches.default:null;
 if(cache){const hit=await cache.match(cacheKey);if(hit)return hit;}
 try{
  const accessToken=await getAccessToken(env.CJ_API_KEY,url.origin);
  const params=new URLSearchParams({page:String(page),size:String(size)});if(q)params.set("keyWord",q);if(country)params.set("countryCode",country);
  const response=await fetch("https://developers.cjdropshipping.com/api2.0/v1/product/listV2?"+params,{headers:{"CJ-Access-Token":accessToken,"Accept":"application/json"}});
  if(!response.ok)throw new Error("CJ product catalogue request failed.");
  const payload=await response.json();if(![0,200].includes(Number(payload.code))||!payload.data)throw new Error("CJ did not return a valid product catalogue.");
  const raw=payload.data.productList||payload.data.list||[];
  const products=raw.map(p=>({id:p.id||p.pid,name:p.nameEn||p.productNameEn||p.productName||"Product",sku:p.sku||p.productSku||"",image:p.bigImage||p.productImage||"",price:Number(p.sellPrice||0),category:p.categoryName||"",countryCode:p.countryCode||country||""})).filter(p=>p.id&&p.image&&Number.isFinite(p.price));
  const result=json({connected:true,products,total:Number(payload.data.total||products.length),page,pageSize:size});
  if(cache){const cached=new Response(JSON.stringify({connected:true,products,total:Number(payload.data.total||products.length),page,pageSize:size}),{status:200,headers:{"content-type":"application/json; charset=utf-8","cache-control":"public, max-age=300"}});await cache.put(cacheKey,cached.clone());}
  return result;
 }catch(error){return fail(error.message||"Supplier catalogue unavailable.",502);}
}