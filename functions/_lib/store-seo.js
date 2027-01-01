import { seoCatalogue } from "../../one-auth/src/seo-catalogue.js";
const ORIGIN="https://amatexglobal.com";
// Production Pages already has the STORE_DB binding to the same catalogue D1.
// Use the exact same read-only projection in-process, rather than a same-zone HTTP subrequest.
export function catalogueFetcher(env){
  if(!env?.STORE_DB)return fetch;
  return (url,options)=>seoCatalogue(new Request(url,options),{DB:env.STORE_DB},new URL(url));
}

export const productId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const escape=v=>String(v??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
const text=(v,n=200)=>typeof v==="string"?v.trim().slice(0,n):"";
const basePages=["/","/shop-picks/","/dropship/","/dropship/products/","/one/","/support/chat/","/legal"];
const safeImage=v=>{try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password&&u.href.length<=2000?u.href:"";}catch{return "";}};
const pathFor=id=>"/dropship/product/"+id;
const absolute=path=>ORIGIN+path;
function product(raw){
  if(!raw||!productId.test(raw.id)||!text(raw.name)||!Number.isFinite(raw.price)||raw.price<=0)return null;
  const image=safeImage(raw.image);
  return {id:raw.id,name:text(raw.name),sku:text(raw.sku,100),category:text(raw.category),image,price:raw.price,updatedAt:raw.updatedAt};
}
async function load(query,fetcher){
  const url=new URL(ORIGIN+"/api/dropship/seo-catalogue");
  for(const [key,value] of Object.entries(query))if(value)url.searchParams.set(key,value);
  return fetcher(url.toString(),{headers:{Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});
}
// During independent Pages/Worker rollouts retain the existing public catalogue.
async function legacyCatalogue(fetcher){
  const response=await fetcher(ORIGIN+"/api/dropship/products",{headers:{Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error("Catalogue service unavailable");
  const data=await response.json();
  if(data.connected!==true||data.setupRequired||!Array.isArray(data.products))throw Error("Invalid catalogue response");
  return {products:data.products.map(product).filter(Boolean),nextCursor:null,partial:data.products.length>=100};
}
async function isOldBackend(res){
  if(res.status!==404)return false;
  const body=await res.clone().json().catch(()=>null);
  return body?.error==="Dropshipping endpoint not found.";
}
export async function cataloguePage(after="",fetcher=fetch){
  const res=await load({after},fetcher);
  if(!after&&await isOldBackend(res))return legacyCatalogue(fetcher);
  if(!res.ok)throw Error("Catalogue service unavailable");
  const data=await res.json();
  if(!Array.isArray(data.products)||!(data.nextCursor===null||productId.test(data.nextCursor)))throw Error("Invalid catalogue response");
  return {products:data.products.map(product).filter(Boolean),nextCursor:data.nextCursor};
}
function html(body,status=200){
  return new Response(body,{status,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"public, max-age=0, s-maxage=120, must-revalidate","X-Content-Type-Options":"nosniff","Referrer-Policy":"strict-origin-when-cross-origin",...(status!==200?{"X-Robots-Tag":"noindex","Cache-Control":"no-store"}:{})}});
}
function frame(title,description,canonical,content,jsonLd="",image=""){
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><meta name="description" content="${escape(description)}"><link rel="canonical" href="${escape(canonical)}"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:type" content="website"><meta property="og:url" content="${escape(canonical)}">${image?`<meta property="og:image" content="${escape(image)}">`:""}${jsonLd?`<script type="application/ld+json">${jsonLd}</script>`:""}<style>body{margin:0;background:#fafafa;color:#161616;font:16px/1.55 system-ui,sans-serif}header,footer{background:#111;color:#fff;padding:18px max(18px,calc((100% - 1060px)/2));}header a,footer a{color:#fff}main{max-width:1060px;margin:0 auto;padding:25px 18px 50px}h1{line-height:1.15}a{color:#111}nav{display:flex;gap:18px;flex-wrap:wrap}header nav a{text-decoration:none} .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px}article{border:1px solid #ddd;background:#fff;border-radius:12px;padding:16px}img{display:block;width:100%;height:auto;object-fit:contain;max-height:360px} .detail{display:grid;gap:24px;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr))}.price{font-size:1.5rem;font-weight:bold}.button{display:inline-block;padding:12px 19px;background:#111;color:#fff;border-radius:8px;text-decoration:none;font-weight:700}.small{font-size:.9rem;color:#555}h2{font-size:1.1rem}</style></head><body><header><nav><a href="/">AMATEXGLOBAL</a><a href="/dropship/">Store &amp; cart</a><a href="/dropship/products/">Product catalogue</a></nav></header><main>${content}</main><footer><a href="/legal">Policies</a> · <a href="/support/">Customer support</a> · <a href="/feedback/">Feedback</a></footer><script src="/site-insights.js" defer></script></body></html>`;
}
function unavailable(status){
  const missing=status===404;
  return html(frame(missing?"Product not found | AmatexGlobal":"Catalogue temporarily unavailable | AmatexGlobal",missing?"This product is no longer listed.":"Please try again shortly.",absolute("/dropship/products/"),`<h1>${missing?"Product not found":"Catalogue temporarily unavailable"}</h1><p>${missing?"This product may no longer be available in our catalogue.":"We could not check the catalogue right now."}</p><a class="button" href="/dropship/">Return to the store</a>`),status);
}
const money=p=>"$"+p.price.toFixed(2);
const description=p=>`Explore ${p.name}${p.category?" in "+p.category:""} at AmatexGlobal. Review the current listed USD price and request a shipping and availability check.`;
export async function productPage(id,fetcher=fetch){
  if(!productId.test(id||""))return unavailable(404);
  try{
    const res=await load({id},fetcher);
    let p;
    if(await isOldBackend(res)){
      const legacy=await legacyCatalogue(fetcher);
      p=legacy.products.find(item=>item.id===id);
      if(!p)return unavailable(legacy.partial?503:404);
    }else{
      if(res.status===404){const d=await res.json().catch(()=>null);return unavailable(d?.error==="Product not found."?404:503);}
      if(!res.ok)return unavailable(503);
      p=product((await res.json()).product);
    }
    if(!p||p.id!==id)return unavailable(503);
    const url=absolute(pathFor(p.id)),desc=description(p);
    // Don't assert availability, reviews, product brand or a purchase offer before verification.
    const schema={"@context":"https://schema.org","@type":"Product",name:p.name,description:desc,url,...(p.image?{image:[p.image]}:{}),...(p.sku?{sku:p.sku}:{}),...(p.category?{category:p.category}:{})};
    const jsonLd=JSON.stringify(schema).replace(/</g,"\\u003c");
    const content=`<p><a href="/dropship/products/">All products</a> &gt; ${escape(p.category||"Store")}</p><div class="detail"><div>${p.image?`<img src="${escape(p.image)}" alt="${escape(p.name)}" fetchpriority="high">`:"<p>Product photo unavailable.</p>"}</div><div><h1>${escape(p.name)}</h1><p class="price">${money(p)} USD</p><p>${escape(desc)}</p>${p.sku?`<p class="small">SKU: ${escape(p.sku)}</p>`:""}<p class="small">Listed merchandise price; shipping, taxes, stock and delivery are confirmed before payment.</p><a class="button" href="/dropship/?q=${encodeURIComponent(p.sku||p.name.slice(0,80))}">View product in store</a></div></div>`;
    return html(frame(p.name+" | AmatexGlobal Store",desc,url,content,jsonLd,p.image));
  }catch{return unavailable(503);}
}
export async function directoryPage(request,fetcher=fetch){
  const after=new URL(request.url).searchParams.get("after")||"";
  if(after&&!productId.test(after))return unavailable(404);
  try{
    const {products,nextCursor}=await cataloguePage(after,fetcher);
    const path="/dropship/products/"+(after?"?after="+encodeURIComponent(after):"");
    const cards=products.map(p=>`<article>${p.image?`<a href="${pathFor(p.id)}"><img loading="lazy" src="${escape(p.image)}" alt="${escape(p.name)}"></a>`:""}<h2><a href="${pathFor(p.id)}">${escape(p.name)}</a></h2><p>${money(p)} USD</p><p class="small">${escape(p.category)}</p></article>`).join("");
    return html(frame("Product Catalogue | AmatexGlobal Store","Browse published AmatexGlobal products and review current listed prices.",absolute(path),`<h1>Explore AmatexGlobal products</h1><p>Discover our approved catalogue. Availability and delivery are confirmed before payment.</p><p><a class="button" href="/dropship/">Open shopping cart and store</a></p><div class="grid">${cards||"<p>No published products on this page.</p>"}</div>${nextCursor?`<p><a href="/dropship/products/?after=${encodeURIComponent(nextCursor)}">Next products →</a></p>`:""}${after?'<a href="/dropship/products/">First page</a>':""}`));
  }catch{return unavailable(503);}
}
export async function sitemap(fetcher=fetch){
  const root='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
  try{
    const rows=[]; const seen=new Set();let cursor="";
    for(let i=0;i<50;i++){
      const page=await cataloguePage(cursor,fetcher);
      rows.push(...page.products);
      if(!page.nextCursor){cursor="";break;}
      if(seen.has(page.nextCursor))throw Error("Repeated catalogue cursor");
      seen.add(page.nextCursor);cursor=page.nextCursor;
    }
    if(cursor)throw Error("Catalogue exceeds sitemap capacity");
    const entries=basePages.map(path=>`<url><loc>${absolute(path)}</loc></url>`);
    const used=new Set();
    for(const p of rows){
      if(used.has(p.id))continue;used.add(p.id);
      const lastmod=Number.isFinite(p.updatedAt)&&p.updatedAt>0&&p.updatedAt<=Date.now()?'<lastmod>'+new Date(p.updatedAt).toISOString()+'</lastmod>':"";
      entries.push(`<url><loc>${absolute(pathFor(p.id))}</loc>${lastmod}</url>`);
    }
    return new Response(root+"\n"+entries.join("\n")+"\n</urlset>\n",{headers:{"Content-Type":"application/xml; charset=utf-8","Cache-Control":"public, max-age=0, s-maxage=300, must-revalidate","X-Content-Type-Options":"nosniff"}});
  }catch{return new Response("Catalogue sitemap temporarily unavailable. Please retry.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","Retry-After":"300"}});}
}
