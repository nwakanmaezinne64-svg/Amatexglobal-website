const SESSION_COOKIE = "__Host-one_session";
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});}
function cookieValue(request,name){for(const part of (request.headers.get("Cookie")||"").split(";")){const i=part.indexOf("=");if(i>0&&part.slice(0,i).trim()===name)return decodeURIComponent(part.slice(i+1).trim());}return null;}
async function digest(value){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));let raw="";for(const b of new Uint8Array(bytes))raw+=String.fromCharCode(b);return btoa(raw).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
function sameOrigin(request,env){const origin=request.headers.get("Origin");return !origin||origin===(env.APP_ORIGIN||new URL(request.url).origin);}
async function member(request,env){const token=cookieValue(request,SESSION_COOKIE);if(!token)return null;return env.DB.prepare("SELECT u.id,u.email,u.display_name AS name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND s.revoked_at IS NULL AND u.status='active' LIMIT 1").bind(await digest(token),Math.floor(Date.now()/1000)).first();}
function validImage(value){if(!value)return null;try{const u=new URL(value);return ["https:","http:"].includes(u.protocol)&&value.length<=1000?u.toString():false;}catch{return false;}}
export async function handleMarketRequest(request,env,url){
 if(!env.DB)return json({error:"ONE marketplace database is not configured."},503);
 const path=url.pathname.replace(/^\/api\/market\/?/,"");
 if(path==="listings"&&request.method==="GET"){
  const q=(url.searchParams.get("q")||"").trim().slice(0,80);
  const country=(url.searchParams.get("country")||"").trim().slice(0,80);
  let sql="SELECT l.id,l.title,l.description,l.category,l.country,l.currency,l.price_minor,l.quantity,l.image_url,l.created_at,u.display_name AS seller_name FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE l.status='active' AND l.quantity>0";
  const args=[];
  if(q){sql+=" AND (l.title LIKE ? OR l.description LIKE ? OR l.category LIKE ?)";args.push("%"+q+"%","%"+q+"%","%"+q+"%");}
  if(country){sql+=" AND l.country LIKE ?";args.push("%"+country+"%");}
  sql+=" ORDER BY l.created_at DESC LIMIT 60";
  const result=await env.DB.prepare(sql).bind(...args).all();
  return json({listings:result.results||[]});
 }
 if(path==="listings"&&request.method==="POST"){
  if(!sameOrigin(request,env))return json({error:"Request origin not allowed."},403);
  const user=await member(request,env);if(!user)return json({error:"Sign in with Google before publishing a listing."},401);
  let body;try{body=await request.json();}catch{return json({error:"Send valid listing details."},400);}
  const title=typeof body.title==="string"?body.title.trim():"";
  const description=typeof body.description==="string"?body.description.trim():"";
  const category=typeof body.category==="string"?body.category.trim():"";
  const country=typeof body.country==="string"?body.country.trim():"";
  const currency=String(body.currency||"USD").toUpperCase();
  const price=Number(body.price),quantity=Number(body.quantity);
  const image=validImage(typeof body.imageUrl==="string"?body.imageUrl.trim():"");
  if(title.length<3||title.length>120||description.length<10||description.length>2000||category.length<2||category.length>60||country.length<2||country.length>80)return json({error:"Complete the title, description, category and country fields."},400);
  if(!Number.isFinite(price)||price<0.01||price>100000000||!Number.isInteger(quantity)||quantity<1||quantity>100000)return json({error:"Enter a valid price and stock quantity."},400);
  if(!["USD","EUR","GBP","NGN","LYD"].includes(currency))return json({error:"Choose a supported listing currency."},400);
  if(image===false)return json({error:"Use a valid HTTP or HTTPS image URL."},400);
  const now=Math.floor(Date.now()/1000),id=crypto.randomUUID();
  await env.DB.prepare("INSERT INTO market_listings (id,seller_id,title,description,category,country,currency,price_minor,quantity,image_url,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'active',?,?)").bind(id,user.id,title,description,category,country,currency,Math.round(price*100),quantity,image,now,now).run();
  return json({ok:true,id,message:"Listing published."},201);
 }
 if(path==="orders"&&request.method==="GET"){
  const user=await member(request,env);if(!user)return json({error:"Sign in to view your orders."},401);
  const result=await env.DB.prepare("SELECT id,listing_id,buyer_id,seller_id,listing_title,unit_price_minor,currency,quantity,status,tracking_carrier,tracking_reference,created_at,updated_at FROM market_orders WHERE buyer_id=? OR seller_id=? ORDER BY created_at DESC LIMIT 60").bind(user.id,user.id).all();
  const orders=result.results||[]; let events=[];
  if(orders.length){const marks=orders.map(()=>"?").join(",");const eventResult=await env.DB.prepare("SELECT order_id,status,note,created_at FROM market_order_events WHERE order_id IN ("+marks+") ORDER BY created_at ASC").bind(...orders.map(o=>o.id)).all();events=eventResult.results||[];}
  return json({orders,events,userId:user.id});
 }
 if(path==="orders"&&request.method==="POST"){
  if(!sameOrigin(request,env))return json({error:"Request origin not allowed."},403);
  const user=await member(request,env);if(!user)return json({error:"Sign in with Google before requesting an order."},401);
  let body;try{body=await request.json();}catch{return json({error:"Send a valid order request."},400);}
  const listingId=String(body.listingId||"");const quantity=Number(body.quantity);
  if(!/^[0-9a-f-]{36}$/i.test(listingId)||!Number.isInteger(quantity)||quantity<1||quantity>1000)return json({error:"Choose a valid listing and quantity."},400);
  const listing=await env.DB.prepare("SELECT id,seller_id,title,currency,price_minor,quantity,status FROM market_listings WHERE id=?").bind(listingId).first();
  if(!listing||listing.status!=="active"||listing.quantity<quantity)return json({error:"This listing is unavailable or has insufficient stock."},409);
  if(listing.seller_id===user.id)return json({error:"You cannot order your own listing."},400);
  const now=Math.floor(Date.now()/1000),id=crypto.randomUUID();
  const update=await env.DB.prepare("UPDATE market_listings SET quantity=quantity-?,updated_at=? WHERE id=? AND status='active' AND quantity>=?").bind(quantity,now,listingId,quantity).run();
  if(!update.meta||update.meta.changes!==1)return json({error:"Stock changed. Refresh the listings and try again."},409);
  try{
   await env.DB.prepare("INSERT INTO market_orders (id,listing_id,buyer_id,seller_id,listing_title,unit_price_minor,currency,quantity,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,'requested',?,?)").bind(id,listingId,user.id,listing.seller_id,listing.title,listing.price_minor,listing.currency,quantity,now,now).run();
   await env.DB.prepare("INSERT INTO market_order_events (id,order_id,actor_id,status,note,created_at) VALUES (?,?,?,'requested','Order request created; no payment collected.',?)").bind(crypto.randomUUID(),id,user.id,now).run();
  }catch(error){await env.DB.prepare("UPDATE market_listings SET quantity=quantity+?,updated_at=? WHERE id=?").bind(quantity,now,listingId).run();throw error;}
  return json({ok:true,id,message:"Order request created. No payment was collected."},201);
 }
 const match=path.match(/^orders\/([0-9a-f-]{36})$/i);
 if(match&&request.method==="PATCH"){
  if(!sameOrigin(request,env))return json({error:"Request origin not allowed."},403);
  const user=await member(request,env);if(!user)return json({error:"Sign in to update an order."},401);
  let body;try{body=await request.json();}catch{return json({error:"Send valid order updates."},400);}
  const order=await env.DB.prepare("SELECT * FROM market_orders WHERE id=?").bind(match[1]).first();
  if(!order)return json({error:"Order not found."},404);
  const status=String(body.status||order.status);
  if(!["accepted","preparing","shipped","delivered","cancelled"].includes(status))return json({error:"Choose a valid order status."},400);
  const carrier=typeof body.carrier==="string"?body.carrier.trim().slice(0,80):order.tracking_carrier;
  const tracking=typeof body.trackingReference==="string"?body.trackingReference.trim().slice(0,120):order.tracking_reference;
  const isSeller=order.seller_id===user.id,isBuyer=order.buyer_id===user.id;
  if(!isSeller&&!(isBuyer&&order.status==="requested"&&status==="cancelled"))return json({error:"Only the seller can update delivery progress. A buyer may cancel a request before it is accepted."},403);
  if(isBuyer&&status!=="cancelled")return json({error:"Buyer can only cancel a request that has not been accepted."},403);
  if(order.status==="delivered"||order.status==="cancelled")return json({error:"This order is already closed."},409);
  if(status==="shipped"&&!tracking)return json({error:"Add a tracking reference before marking the order shipped."},400);
  const now=Math.floor(Date.now()/1000);
  await env.DB.prepare("UPDATE market_orders SET status=?,tracking_carrier=?,tracking_reference=?,updated_at=? WHERE id=?").bind(status,carrier||null,tracking||null,now,order.id).run();
  const note=status==="shipped"?(carrier?carrier+" · ":"")+"Tracking: "+(tracking||"pending"):null;
  await env.DB.prepare("INSERT INTO market_order_events (id,order_id,actor_id,status,note,created_at) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(),order.id,user.id,status,note,now).run();
  if(isBuyer&&status==="cancelled")await env.DB.prepare("UPDATE market_listings SET quantity=quantity+?,updated_at=? WHERE id=?").bind(order.quantity,now,order.listing_id).run();
  return json({ok:true,message:"Order status updated."});
 }
 return json({error:"Marketplace endpoint not found."},404);
}
