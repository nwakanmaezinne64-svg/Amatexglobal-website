// Read-only, public catalogue projection for search-engine pages.
// Never expose supplier costs, unpublished products, credentials or customer data.
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const projection="SELECT id,title AS name,sku,image_url AS image,category,country_code AS countryCode,price_minor/100.0 AS price,updated_at AS updatedAt FROM cj_store_products WHERE status='active' AND price_minor>0";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export async function seoCatalogue(request,env,url){
  if(request.method!=="GET")return json({error:"Method not allowed."},405);
  if(!env.DB)return json({error:"Catalogue temporarily unavailable."},503);
  const id=url.searchParams.get("id"),after=url.searchParams.get("after");
  if((id!==null&&!idPattern.test(id))||(after!==null&&!idPattern.test(after))||(id!==null&&after!==null))return json({error:"Invalid catalogue reference."},400);
  try{
    if(id!==null){
      const row=await env.DB.prepare(projection+" AND id=? LIMIT 1").bind(id).first();
      return row?json({product:row}):json({error:"Product not found."},404);
    }
    const limit=100;
    const statement=env.DB.prepare(projection+(after?" AND id>?":"")+" ORDER BY id LIMIT "+(limit+1));
    const result=await (after?statement.bind(after):statement).all();
    const rows=result.results||[];
    const products=rows.slice(0,limit);
    return json({products,nextCursor:rows.length>limit?products.at(-1).id:null});
  }catch{return json({error:"Catalogue temporarily unavailable."},503);}
}
