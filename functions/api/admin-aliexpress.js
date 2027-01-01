import {json,findSessionMember} from "../_lib/auth.js";
import {configured,productId,destination,proposedRetail,fetchProduct} from "../_lib/aliexpress.js";
const ORIGIN="https://amatexglobal.com";
const TABLE="aliexpress_supplier_drafts";
const CREATE="CREATE TABLE IF NOT EXISTS "+TABLE+" (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, destination_country TEXT NOT NULL, title TEXT NOT NULL, image_url TEXT, supplier_min_minor INTEGER NOT NULL, supplier_max_minor INTEGER NOT NULL, variant_count INTEGER NOT NULL, variant_json TEXT NOT NULL, proposed_retail_minor INTEGER, status TEXT NOT NULL DEFAULT 'draft' CHECK(status='draft'), updated_at INTEGER NOT NULL, UNIQUE(product_id,destination_country))";
const headers={"X-Robots-Tag":"noindex, nofollow"};
const reply=(data,status=200)=>json(data,status,headers);
const fail=(error,status)=>reply({connected:false,error},status);

// This private staging table is deliberately not cj_store_products: the
// live checkout and automated supplier-order paths are CJ-only.
export async function handleAliExpress({request,env},lookup=fetchProduct){
  let member;
  try{
    if(!env.DB)return fail("The member database is unavailable.",503);
    member=await findSessionMember(request,env.DB);
  }catch{return fail("Could not verify your administrator session.",503);}
  if(!member)return fail("Sign in with the authorized AmatexGlobal administrator account.",401);
  const owner=String(env.ADMIN_EMAIL||"nwakanmaezinne64@gmail.com").toLowerCase();
  if(member.role!=="admin"||String(member.email||"").toLowerCase()!==owner)
    return fail("Store owner access required.",403);
  if(!["GET","POST"].includes(request.method))return fail("Method not allowed.",405);
  if(request.method==="POST"&&(new URL(request.url).origin!==ORIGIN||request.headers.get("Origin")!==ORIGIN))
    return fail("Request origin not allowed.",403);
  if(!env.STORE_DB)return fail("The private supplier catalogue database is unavailable.",503);

  const db=env.STORE_DB;
  try{
    await db.prepare(CREATE).run();
    if(request.method==="GET"){
      const rows=await db.prepare("SELECT id,product_id,destination_country,title,image_url,supplier_min_minor,supplier_max_minor,variant_count,proposed_retail_minor,status,updated_at FROM "+TABLE+" ORDER BY updated_at DESC LIMIT 100").all();
      return reply({ok:true,configured:configured(env),connected:false,products:rows.results||[],
        message:configured(env)?"Credentials configured. Verify access by looking up a real product.":"AliExpress credentials are not configured."});
    }
  }catch{return fail("The private supplier catalogue database is unavailable.",503);}
  if(!configured(env))return fail("AliExpress credentials are not configured. Approved app credentials and an authorized token are required.",503);
  const body=await request.json().catch(()=>null);
  if(!["preview","import"].includes(body?.action))return fail("Choose Preview or Import as draft.",400);
  const id=productId(body?.productId),country=destination(body?.country),retail=proposedRetail(body?.retailPrice);
  if(!id||!country)return fail("Enter a valid AliExpress item ID or HTTPS item URL and two-letter destination.",400);
  if(retail===undefined)return fail("Enter a valid optional USD retail price.",400);
  let product;
  try{product=await lookup(env,id,country);}
  catch{return fail("AliExpress did not confirm an available USD product. Check approved API permissions, token validity, and item ID; no draft was saved.",502);}
  if(body.action==="preview")return reply({ok:true,connected:true,product});
  try{
    const r=await db.prepare("INSERT INTO "+TABLE+" (id,product_id,destination_country,title,image_url,supplier_min_minor,supplier_max_minor,variant_count,variant_json,proposed_retail_minor,status,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'draft',?) ON CONFLICT(product_id,destination_country) DO NOTHING")
      .bind(crypto.randomUUID(),product.id,product.country,product.title,product.image||null,
        product.minSupplierPriceMinor,product.maxSupplierPriceMinor,product.variantCount,JSON.stringify(product.variants),retail,Date.now()).run();
    const added=r.meta?.changes===1;
    return reply({ok:true,connected:true,added,message:added?"AliExpress product saved as a private draft. It is not published.":"This item and destination are already imported; the existing draft was preserved."},added?201:200);
  }catch{return fail("The product was verified but could not be saved to the private catalogue.",503);}
}
export const onRequest=handleAliExpress;
