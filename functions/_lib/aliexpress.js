// AliExpress Open Platform read-only Dropshipping catalogue adapter.
// See the AE-Dropshipper product-detail API reference and TOP HTTP signing guide:
// https://developer.alibaba.com/docs/api.htm?apiId=60452
// https://jaq-doc.alibaba.com/docs/doc.htm?articleId=108974&docType=1&treeId=762
// This deliberately never calls order, shipping, payment or publishing methods.
const METHOD = "aliexpress.ds.product.get";
const GATEWAY = "https://eco.taobao.com/router/rest";
const encoder = new TextEncoder();
const concat = (...parts) => {
  const all = new Uint8Array(parts.reduce((n,p)=>n+p.length,0));
  let offset = 0;
  for (const part of parts) { all.set(part, offset); offset += part.length; }
  return all;
};
const hex = b => Array.from(new Uint8Array(b), v=>v.toString(16).padStart(2,"0")).join("").toUpperCase();

// TOP requires HMAC-MD5 for sign_method=hmac. Cloudflare's Web Crypto MD5
// digest is a legacy-protocol extension. No MD5 is used for our own security.
export async function signTopParameters(params, secret, digest = async bytes =>
  new Uint8Array(await crypto.subtle.digest("MD5", bytes))) {
  const signed = Object.keys(params).filter(k=>k!=="sign"&&params[k]!=null&&String(params[k])!=="")
    .sort().map(k=>k+String(params[k])).join("");
  let key = encoder.encode(secret);
  if(key.length>64) key=await digest(key);
  const ipad = new Uint8Array(64), opad = new Uint8Array(64);
  ipad.fill(0x36); opad.fill(0x5c);
  for(let i=0;i<key.length;i++){ipad[i]^=key[i];opad[i]^=key[i];}
  return hex(await digest(concat(opad,await digest(concat(ipad,encoder.encode(signed))))));
}
export function configured(env){
  return ["ALIEXPRESS_APP_KEY","ALIEXPRESS_APP_SECRET","ALIEXPRESS_ACCESS_TOKEN"].every(k=>
    typeof env[k]==="string" && !!env[k].trim());
}

export function productId(input){
  if(typeof input!=="string" || input.length>1000)return "";
  const value=input.trim();
  if(/^[1-9]\d{4,19}$/.test(value))return value;
  try {
    const u=new URL(value);
    if(u.protocol!=="https:"||u.username||u.password||u.port||
      !(u.hostname==="aliexpress.com"||u.hostname.endsWith(".aliexpress.com")))return "";
    return u.pathname.match(/^\/item\/([1-9]\d{4,19})\.html\/?$/)?.[1]||"";
  } catch {return "";}
}

function idFromSupplier(v){
  if(typeof v==="number"&&!Number.isSafeInteger(v))return "";
  if(typeof v!=="string"&&typeof v!=="number")return "";
  const id=String(v);
  return /^[1-9]\d{4,19}$/.test(id)?id:"";
}
export function destination(input){
  const value=typeof input==="string"?input.trim().toUpperCase():"";
  return /^[A-Z]{2}$/.test(value)?value:"";
}
function moneyMinor(input){
  if(typeof input!=="string"&&typeof input!=="number")return null;
  const value=String(input).trim();
  if(!/^\d{1,6}(\.\d{1,4})?$/.test(value))return null;
  const n=Number(value);
  const cents=Math.round(n*100);
  return Number.isSafeInteger(cents)&&cents>0&&cents<=100000000?cents:null;
}
export function proposedRetail(input){
  if(input===null||input===undefined||input==="")return null;
  if(typeof input!=="number"&&typeof input!=="string")return undefined;
  if(!/^\d{1,6}(\.\d{1,2})?$/.test(String(input).trim()))return undefined;
  return moneyMinor(input)??undefined;
}
function text(v,max){return typeof v==="string"?v.trim().slice(0,max):"";}
function collection(v,...keys){
  if(Array.isArray(v))return v;
  for(const key of keys) if(Array.isArray(v?.[key]))return v[key];
  return [];
}
function image(v){
  // Do not direct clients to arbitrary hosts or untrusted HTTP image URLs.
  if(typeof v!=="string")return "";
  for(const part of v.split(";")){
    try{
      const u=new URL(part.trim());
      if(u.username||u.password||u.port)continue;
      if(!["https:","http:"].includes(u.protocol))continue;
      if(!["alicdn.com","aliexpress-media.com","aliexpress.com"].some(h=>
        u.hostname===h||u.hostname.endsWith("."+h)))continue;
      u.protocol="https:";
      if(u.href.length<=2000)return u.href;
    }catch{}
  }
  return "";
}
function stock(sku){
  for(const v of [sku.sku_available_stock,sku.ipm_sku_stock]){
    if(typeof v!=="string"&&typeof v!=="number")continue;
    if(!/^\d+$/.test(String(v)))continue;
    const count=Number(v);
    if(Number.isSafeInteger(count))return count>0;
  }
  return sku.sku_stock===true||sku.sku_stock==="true"?true:
    sku.sku_stock===false||sku.sku_stock==="false"?false:null;
}
export function normalizeProduct(payload,id,country){
  const envelope=payload?.aliexpress_ds_product_get_response;
  if(payload?.error_response||!envelope||!envelope.result)
    throw new Error("AliExpress did not confirm this product. Check app permissions, token, and product ID.");
  // A returned business error must not masquerade as a successful lookup.
  if(envelope.rsp_code!=null&&!["0","200"].includes(String(envelope.rsp_code)))
    throw new Error("AliExpress did not confirm this product. Check app permissions, token, and product ID.");
  const r=envelope.result, base=r.ae_item_base_info_dto;
  if(idFromSupplier(base?.product_id)!==id||base?.product_status_type!=="onSelling")
    throw new Error("AliExpress did not confirm that the requested product is on sale.");
  const title=text(base.subject,200);
  if(!title||String(base.currency_code||"").toUpperCase()!=="USD")
    throw new Error("AliExpress did not return a product title and USD price data.");
  const skus=collection(r.ae_item_sku_info_dtos,"ae_item_sku_info_d_t_o","ae_item_sku_info_dto");
  const variants=[];
  for(const s of skus.slice(0,2000)){
    if(!s||typeof s!=="object")continue;
    if(String(s.currency_code||base.currency_code).toUpperCase()!=="USD")continue;
    const variantId=text(s.id,250), price=moneyMinor(s.sku_price), available=stock(s);
    if(!variantId||price===null||available!==true)continue;
    const properties=collection(s.ae_sku_property_dtos,"ae_sku_property_d_t_o","ae_sku_property_dto")
      .slice(0,12).map(p=>[text(p?.sku_property_name,60),text(p?.property_value_definition_name,60)||text(p?.sku_property_value,60)].filter(Boolean).join(": "))
      .filter(Boolean);
    variants.push({id:variantId,supplierPriceMinor:price,options:properties});
  }
  if(!variants.length)throw new Error("AliExpress did not confirm an available variant with a USD supplier price.");
  const prices=variants.map(s=>s.supplierPriceMinor);
  return {
    id,title,country,currency:"USD",image:image(r.ae_multimedia_info_dto?.image_urls),
    minSupplierPriceMinor:Math.min(...prices),maxSupplierPriceMinor:Math.max(...prices),
    variantCount:variants.length,variants:variants.slice(0,100),
    // API lookup country is not a shipping guarantee or warehouse country.
    supplierUrl:"https://www.aliexpress.com/item/"+id+".html"
  };
}
export async function fetchProduct(env,id,country,fetcher=fetch,signer=signTopParameters){
  const params={
    method:METHOD,app_key:env.ALIEXPRESS_APP_KEY.trim(),session:env.ALIEXPRESS_ACCESS_TOKEN.trim(),
    // The documented TOP gateway expects GMT+8, not Unix milliseconds.
    timestamp:new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace("T"," "),
    format:"json",v:"2.0",sign_method:"hmac",
    product_id:id,ship_to_country:country,target_currency:"USD",target_language:"EN"
  };
  params.sign=await signer(params,env.ALIEXPRESS_APP_SECRET.trim());
  const response=await fetcher(GATEWAY,{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
    headers:{Accept:"application/json","Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},
    body:new URLSearchParams(params)
  });
  if(!response.ok)throw new Error("AliExpress did not accept the catalogue request. Check the approved app and token.");
  const payload=await response.json().catch(()=>null);
  return normalizeProduct(payload,id,country);
}
