import {json,findSessionMember} from "../_lib/auth.js";
import {configured,item,fetchProduct,manualDraft} from "../_lib/alibaba.js";
import {proposedRetail} from "../_lib/aliexpress.js";
const ORIGIN="https://amatexglobal.com";
const TABLE="alibaba_supplier_drafts";
const CREATE="CREATE TABLE IF NOT EXISTS "+TABLE+" (id TEXT PRIMARY KEY,product_id TEXT NOT NULL,title TEXT NOT NULL,supplier TEXT,source_url TEXT,image_url TEXT,source TEXT NOT NULL CHECK(source IN ('api','manual')),moq INTEGER NOT NULL,unit TEXT NOT NULL,supplier_unit_price_minor INTEGER,proposed_retail_minor INTEGER,orderable_reported INTEGER,variant_json TEXT NOT NULL,notes TEXT,status TEXT NOT NULL DEFAULT 'draft' CHECK(status='draft'),updated_at INTEGER NOT NULL, UNIQUE(product_id,source))";
const reply=(data,status=200)=>json(data,status,{"X-Robots-Tag":"noindex, nofollow"});
const fail=(error,status)=>reply({connected:false,error},status);
export async function handleAlibaba({request,env},lookup=fetchProduct){
  let member;
  try{
    if(!env.DB)return fail("The member database is unavailable.",503);
    member=await findSessionMember(request,env.DB);
  }catch{return fail("Could not verify your administrator session.",503);}
  if(!member)return fail("Sign in with the authorized AmatexGlobal administrator account.",401);
  const owner=String(env.ADMIN_EMAIL||"nwakanmaezinne64@gmail.com").toLowerCase();
  if(member.role!=="admin"||String(member.email||"").toLowerCase()!==owner)return fail("Store owner access required.",403);
  if(!["GET","POST"].includes(request.method))return fail("Method not allowed.",405);
  if(request.method==="POST"&&(new URL(request.url).origin!==ORIGIN||request.headers.get("Origin")!==ORIGIN))return fail("Request origin not allowed.",403);
  const db=env.STORE_DB;if(!db)return fail("The private supplier catalogue database is unavailable.",503);
  try{
    await db.prepare(CREATE).run();
    if(request.method==="GET"){
      const rows=await db.prepare("SELECT id,product_id,title,supplier,source_url,image_url,source,moq,unit,supplier_unit_price_minor,proposed_retail_minor,orderable_reported,notes,status,updated_at FROM "+TABLE+" ORDER BY updated_at DESC LIMIT 100").all();
      return reply({ok:true,configured:configured(env),connected:false,products:rows.results||[],message:configured(env)?"Credentials configured. Verify access with a real Alibaba item.":"Alibaba API credentials not configured. Manual sourcing drafts are available."});
    }
  }catch{return fail("The private supplier catalogue database is unavailable.",503);}
  const body=await request.json().catch(()=>null);
  if(!["preview","import","manual"].includes(body?.action))return fail("Choose product lookup, API import or manual sourcing draft.",400);
  let product,retail,source;
  if(body.action==="manual"){
    product=manualDraft(body);
    if(!product)return fail("Enter a valid Alibaba item ID or product URL, product title, supplier, minimum order quantity and unit. USD prices must be valid if provided.",400);
    retail=product.retail;source="manual";
  }else{
    if(!configured(env))return fail("Approved Alibaba app credentials and authorized buyer token are not configured.",503);
    const selected=item(body?.productId);retail=proposedRetail(body?.retailPrice);
    if(!selected||retail===undefined)return fail("Enter an Alibaba item ID or product URL and an optional valid USD retail price.",400);
    try{product=await lookup(env,selected.id);}
    catch{return fail("Alibaba did not confirm this item and its USD minimum-order price. Check approved API permission, token and item ID. No draft was saved.",502);}
    if(body.action==="preview")return reply({ok:true,connected:true,product});
    if(product.orderableReported!==true)return fail("Alibaba reports the item cannot currently be ordered; no API draft was saved.",409);
    source="api";
  }
  try{
    const result=await db.prepare("INSERT INTO "+TABLE+" (id,product_id,title,supplier,source_url,image_url,source,moq,unit,supplier_unit_price_minor,proposed_retail_minor,orderable_reported,variant_json,notes,status,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'draft',?) ON CONFLICT(product_id,source) DO NOTHING")
      .bind(crypto.randomUUID(),product.id,product.title,product.supplier||null,product.sourceUrl||null,product.image||null,source,product.minOrderQuantity,product.unit,product.unitPriceMinor,retail,
        product.orderableReported===null?null:product.orderableReported?1:0,JSON.stringify(product.variants),product.notes||null,Date.now()).run();
    const added=result.meta?.changes===1;
    return reply({ok:true,connected:source==="api",added,message:added?(source==="api"?"Alibaba product saved as a private API-sourced draft.":"Manual sourcing note saved as an unverified private draft. No API connection was made."):"This product already has a draft from that source; the existing record was preserved."},added?201:200);
  }catch{return fail("The private Alibaba draft could not be saved.",503);}
}
export const onRequest=handleAlibaba;
