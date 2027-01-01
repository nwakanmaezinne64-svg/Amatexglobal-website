// Independent Alibaba.com ICBU-DropShipping adapter; not AliExpress.
// Official product contract: https://developer.alibaba.com/docs/api.htm?apiId=54717
// Only this read-only method is implemented. No payment, ordering or scraping.
import {signTopParameters,proposedRetail} from "./aliexpress.js";
const GATEWAY="https://eco.taobao.com/router/rest";
const METHOD="alibaba.dropshipping.product.get";
const numericId=v=>typeof v==="string"&&/^[1-9]\d{4,15}$/.test(v)&&Number.isSafeInteger(Number(v))?v:"";
const asId=v=>typeof v==="string"?numericId(v):Number.isSafeInteger(v)?numericId(String(v)):"";
const string=(v,max)=>typeof v==="string"?v.trim().slice(0,max):"";
function itemURL(value){
  if(typeof value!=="string"||value.length>1800)return null;
  try{
    const u=new URL(value.trim());
    if(u.protocol!=="https:"||u.username||u.password||u.port||!(u.hostname==="alibaba.com"||u.hostname.endsWith(".alibaba.com")))return null;
    const match=u.pathname.match(/^\/(?:product-detail|pla)\/[^/]+_([1-9]\d{4,15})\.html\/?$/);
    if(!match||!numericId(match[1]))return null;
    u.search="";u.hash="";
    return {id:match[1],url:u.href};
  }catch{return null;}
}
export function item(input){
  if(typeof input!=="string")return null;
  const id=numericId(input.trim());
  return id?{id,url:null}:itemURL(input);
}
function img(value){
  if(typeof value!=="string"||value.length>2000)return null;
  try{
    const u=new URL(value);
    if(u.protocol!=="https:"||u.username||u.password||u.port||
      !(u.hostname==="alicdn.com"||u.hostname.endsWith(".alicdn.com")))return null;
    return u.href;
  }catch{return null;}
}
const list=(v,key)=>Array.isArray(v)?v:Array.isArray(v?.[key])?v[key]:[];
function whole(v,max=100000000){
  if((typeof v!=="number"&&typeof v!=="string")||!/^\d+$/.test(String(v)))return null;
  const n=Number(v);return Number.isSafeInteger(n)&&n>=0&&n<=max?n:null;
}
function amount(v){
  if((typeof v!=="number"&&typeof v!=="string")||!/^\d{1,6}(\.\d{1,4})?$/.test(String(v)))return null;
  const n=Math.round(Number(v)*100);return Number.isSafeInteger(n)&&n>0&&n<=100000000?n:null;
}
function usd(v){return String(v?.currency||"").toUpperCase()==="USD"?amount(v.amount):null;}
export function configured(env){
  return ["ALIBABA_APP_KEY","ALIBABA_APP_SECRET","ALIBABA_ACCESS_TOKEN"].every(k=>typeof env[k]==="string"&&!!env[k].trim());
}
export function parseProduct(payload,requested){
  const envelope=payload?.alibaba_dropshipping_product_get_response;
  if(payload?.error_response||!envelope)throw new Error("Alibaba did not confirm the lookup.");
  const entries=list(envelope.value,"distribution_sale_product"),matches=entries.filter(p=>asId(p?.product_id)===requested);
  if(matches.length!==1)throw new Error("Alibaba did not confirm the requested item.");
  const p=matches[0],title=string(p.name,220),moq=whole(p.moq_and_price?.min_order_quantity),unit=string(p.moq_and_price?.unit,60);
  const unitPrice=usd(p.moq_and_price?.moq_unit_price);
  if(!title||!moq||!unit||unitPrice===null)throw new Error("Alibaba did not return a USD minimum-order price, quantity and unit.");
  const reported=p.is_can_place_order;
  if(![true,false,"true","false"].includes(reported))throw new Error("Alibaba did not report orderability.");
  const productUrl=itemURL(p.detail_url);
  const variants=[];
  for(const sku of list(p.product_sku_list,"product_sku").slice(0,100)){
    const id=String(sku?.sku_id??"");if(!/^[1-9]\d{0,15}$/.test(id)||!Number.isSafeInteger(Number(id)))continue;
    const stockByCountry=[];
    for(const inv of list(sku.inventory_list,"inventory").slice(0,12)){
      const dispatch=string(inv?.dispatch_country,2).toUpperCase(),stock=whole(inv?.inventory);
      if(!/^[A-Z]{2}$/.test(dispatch)||stock===null)continue;
      stockByCountry.push({dispatchCountry:dispatch,reportedStock:stock});
    }
    const tiers=[];
    for(const tier of list(sku.ladder_price_list,"ladder_price").slice(0,20)){
      const min=whole(tier?.min_quantity),max=String(tier?.max_quantity)==="-1"?null:whole(tier?.max_quantity);
      const price=usd(tier?.price);
      if(!min||price===null||(max===null&&String(tier?.max_quantity)!=="-1")||(max!==null&&max<min))continue;
      tiers.push({minQuantity:min,maxQuantity:max,unitPriceMinor:price});
    }
    const options=list(sku.sku_name_value_list,"product_sku_name_value").slice(0,12).map(v=>[string(v?.attr_value_desc,60),string(v?.attr_name_desc,60)].filter(Boolean).join(": ")).filter(Boolean);
    variants.push({id,options,stockByCountry,tiers});
  }
  return {id:requested,title,sourceUrl:productUrl?.id===requested?productUrl.url:null,image:img(p.main_image_url),
    minOrderQuantity:moq,unit,unitPriceMinor:unitPrice,currency:"USD",
    orderableReported:reported===true||reported==="true",variants};
}
export async function fetchProduct(env,id,fetcher=fetch,signer=signTopParameters){
  if(!numericId(id))throw new Error("Invalid item ID.");
  const params={method:METHOD,app_key:env.ALIBABA_APP_KEY.trim(),session:env.ALIBABA_ACCESS_TOKEN.trim(),
    timestamp:new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace("T"," "),sign_method:"hmac",format:"json",v:"2.0",
    param_distribution_sale_product_request:JSON.stringify({product_ids:[Number(id)]})};
  params.sign=await signer(params,env.ALIBABA_APP_SECRET.trim());
  const response=await fetcher(GATEWAY,{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8",Accept:"application/json"},body:new URLSearchParams(params)});
  if(!response.ok)throw new Error("Alibaba did not accept the catalogue request.");
  return parseProduct(await response.json().catch(()=>null),id);
}
export function manualDraft(body){
  const product=item(body?.productId),title=string(body?.title,220),supplier=string(body?.supplier,220);
  const minOrderQuantity=whole(body?.minOrderQuantity),unit=string(body?.unit,60);
  const unitPriceMinor=proposedRetail(body?.unitPrice),retail=proposedRetail(body?.retailPrice);
  if(!product||!title||!supplier||!minOrderQuantity||!unit||unitPriceMinor===undefined||retail===undefined)return null;
  return {id:product.id,title,supplier,sourceUrl:product.url,minOrderQuantity,unit,unitPriceMinor,retail,
    notes:string(body?.notes,1000),image:null,orderableReported:null,variants:[]};
}
