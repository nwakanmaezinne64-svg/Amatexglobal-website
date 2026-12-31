// Administrator-only checkout rehearsal. NEVER submits live payments or CJ orders.
const APP="https://amatexglobal.com";
const PP="https://api-m.sandbox.paypal.com";
const TABLE="CREATE TABLE IF NOT EXISTS cj_checkout_tests (id TEXT PRIMARY KEY, admin_email TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, quote_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'quoted', paypal_order_id TEXT UNIQUE, approval_url TEXT, capture_id TEXT)";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
class CheckoutError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const reject=(message,status)=>{throw new CheckoutError(message,status);};
const idOK=v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,200}$/.test(v);
const countryOK=v=>typeof v==="string"&&/^[A-Z]{2}$/.test(v);
const str=(v,max=200)=>typeof v==="string"?v.trim().slice(0,max):"";
const minor=v=>{if((typeof v!=="number"&&typeof v!=="string")||!/^\d+(\.\d{1,4})?$/.test(String(v)))return null;const n=Math.round(Number(v)*100);return Number.isSafeInteger(n)&&n>=0&&n<=100000000?n:null;};
const dollars=n=>(n/100).toFixed(2);
const eq=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase();
const sandboxReady=env=>Boolean(str(env.PAYPAL_SANDBOX_CLIENT_ID)&&str(env.PAYPAL_SANDBOX_CLIENT_SECRET));
function cleanText(value,max){const s=str(value,max+1);if(!s||s.length>max||/[\x00-\x1f\x7f]/.test(s))reject("Enter valid synthetic shipping address details.");return s;}
async function product(db,id){
  if(!idOK(id))reject("Choose a published store product.");
  const row=await db.prepare("SELECT id,cj_product_id,title,sku,country_code,price_minor FROM cj_store_products WHERE id=? AND status='active' AND price_minor>0").bind(id).first();
  if(!row||!idOK(row.cj_product_id)||!Number.isSafeInteger(row.price_minor)||row.price_minor<1)reject("This product is not available for checkout.",404);
  return row;
}
function summary(v){return {vid:v.vid,name:str(v.variantKey||v.variantNameEn||v.variantSku,180),sku:str(v.variantSku,100)};}
async function variant(cjGet,env,row,vid){
  if(!idOK(vid))reject("Choose a CJ product variant.");
  const data=await cjGet(env,"/product/variant/queryByVid?"+new URLSearchParams({vid,features:"enable_inventory"}));
  if(!data||!eq(data.vid,vid)||!eq(data.pid,row.cj_product_id))reject("The selected variant does not belong to the published product.");
  return data;
}
export function parseInventory(v){
  if(!Array.isArray(v?.inventories))return [];
  return v.inventories.filter(x=>countryOK(x.countryCode)&&Number.isInteger(Number(x.totalInventory))&&Number(x.totalInventory)>0).map(x=>({country:x.countryCode,available:Number(x.totalInventory),verified:Number(x.verifiedWarehouse)===1}));
}
export function parseFreight(raw){
  if(!Array.isArray(raw))return [];
  return raw.flatMap(x=>{const shipping=minor(x?.logisticPrice),name=str(x?.logisticName,100);
    if(shipping===null||!name)return [];
    return [{name,shippingMinor:shipping,days:str(String(x.logisticAging??""),50),reportedTaxesMinor:minor(x.taxesFee),reportedClearanceMinor:minor(x.clearanceOperationFee)}];
  }).sort((a,b)=>a.shippingMinor-b.shippingMinor||a.name.localeCompare(b.name));
}
function validAddress(data){
  const a=data?.address;
  if(!countryOK(a?.country))reject("Select a destination country.");
  return {country:a.country,postal:cleanText(a.postal,30),line1:cleanText(a.line1,120),city:cleanText(a.city,100),region:cleanText(a.region,100)};
}
async function createQuote(env,db,admin,body,cjGet,cjPost){
  const row=await product(db,body.productId);
  const qty=body.quantity;
  if(!Number.isInteger(qty)||qty<1||qty>5||!countryOK(body.origin))reject("Use a valid stock country and quantity of 1 to 5.");
  const address=validAddress(body);
  const v=await variant(cjGet,env,row,body.vid);
  const stock=parseInventory(v).find(i=>i.country===body.origin&&i.available>=qty);
  if(!stock)reject("CJ has not confirmed enough inventory for this variant and origin.",409);
  if(row.country_code&&row.country_code!==body.origin)reject("Choose the warehouse country approved for this listing.",409);
  const freight=parseFreight(await cjPost(env,"/logistic/freightCalculate",{
    startCountryCode:body.origin,endCountryCode:address.country,zip:address.postal,
    products:[{quantity:qty,vid:v.vid}]
  }));
  if(!freight.length)reject("CJ returned no usable shipping estimates for this destination.",409);
  const selected=freight[0];
  const itemMinor=row.price_minor*qty;
  const totalMinor=itemMinor+selected.shippingMinor;
  if(!Number.isSafeInteger(totalMinor)||totalMinor<1||totalMinor>10000000)reject("Total is outside the checkout test limit.");
  const q={productId:row.id,title:row.title,variant:summary(v),origin:body.origin,stock,quantity:qty,address,
    itemMinor,priceMinor:row.price_minor,shipping:selected,supplierUnitMinor:minor(v.variantSellPrice),totalMinor};
  const id=crypto.randomUUID(),now=Date.now();
  await db.prepare(TABLE).run();
  await db.prepare("INSERT INTO cj_checkout_tests (id,admin_email,created_at,expires_at,quote_json) VALUES (?,?,?,?,?)").bind(id,admin.email,now,now+600000,JSON.stringify(q)).run();
  return json({ok:true,quoteId:id,expiresAt:now+600000,quote:q,mode:"sandbox-only",taxNote:"Supplier freight is an estimate. Retail taxes, duties, and clearance treatment require separate review; the sandbox total includes merchandise and quoted freight only."});
}
async function lookup(db,admin,where,value){
  if(!idOK(value))reject("Invalid checkout test reference.");
  await db.prepare(TABLE).run();
  const row=await db.prepare("SELECT * FROM cj_checkout_tests WHERE "+where+"=? AND admin_email=? LIMIT 1").bind(value,admin.email).first();
  if(!row)reject("Checkout test not found for your administrator session.",404);
  return row;
}
async function paypalToken(env){
  if(!sandboxReady(env))reject("Add PAYPAL_SANDBOX_CLIENT_ID and PAYPAL_SANDBOX_CLIENT_SECRET to the CJ backend Worker. Live credentials are never used by this test.",503);
  const r=await fetch(PP+"/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+btoa(env.PAYPAL_SANDBOX_CLIENT_ID.trim()+":"+env.PAYPAL_SANDBOX_CLIENT_SECRET.trim()),"Content-Type":"application/x-www-form-urlencoded",Accept:"application/json"},body:"grant_type=client_credentials",redirect:"error",signal:AbortSignal.timeout(12000)});
  const data=await r.json().catch(()=>null);
  if(!r.ok||typeof data?.access_token!=="string"||String(data.token_type).toLowerCase()!=="bearer")reject("PayPal sandbox authentication failed. Check sandbox credentials.",502);
  return data.access_token;
}
async function paypal(token,path,method="GET",body,requestId){
  const headers={Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json",Prefer:"return=representation"};
  if(requestId)headers["PayPal-Request-Id"]=requestId;
  const r=await fetch(PP+path,{method,headers,body:method==="POST"?JSON.stringify(body??{}):undefined,redirect:"error",signal:AbortSignal.timeout(15000)});
  const data=await r.json().catch(()=>null);
  if(!r.ok||!data)reject("PayPal sandbox request was not completed. Retry this same test; do not create a live transaction.",502);
  return data;
}
const usd=v=>({currency_code:"USD",value:dollars(v)});
export function orderPayload(id,q){
  const a=q.address;
  return {intent:"CAPTURE",purchase_units:[{
    reference_id:id,custom_id:id,invoice_id:"TEST-"+id,description:"AMATEXGLOBAL sandbox test",
    amount:{...usd(q.totalMinor),breakdown:{item_total:usd(q.itemMinor),shipping:usd(q.shipping.shippingMinor)}},
    items:[{name:str(q.title,127),sku:str(q.variant.sku,127)||q.variant.vid.slice(0,127),quantity:String(q.quantity),unit_amount:usd(q.priceMinor),category:"PHYSICAL_GOODS"}],
    shipping:{name:{full_name:"AmatexGlobal Sandbox Buyer"},address:{address_line_1:a.line1,admin_area_2:a.city,admin_area_1:a.region,postal_code:a.postal,country_code:a.country}}
  }],payment_source:{paypal:{experience_context:{brand_name:"AMATEXGLOBAL",shipping_preference:"SET_PROVIDED_ADDRESS",user_action:"PAY_NOW",return_url:APP+"/payments/checkout-test?result=approved",cancel_url:APP+"/payments/checkout-test?result=cancelled"}}}};
}
function approvalLink(data){
  const link=data.links?.find(x=>["payer-action","approve"].includes(x.rel))?.href;
  try{const u=new URL(link);if(u.protocol==="https:"&&["www.sandbox.paypal.com","sandbox.paypal.com"].includes(u.hostname)&&!u.username&&!u.password)return u.href;}catch{}
  reject("PayPal did not provide a verified sandbox approval link.",502);
}
function amountMatches(a,expected){return a?.currency_code==="USD"&&minor(a.value)===expected;}
export function orderMatches(data,id,q,paypalId){
  const units=data?.purchase_units;
  return data?.id===paypalId&&data?.intent==="CAPTURE"&&Array.isArray(units)&&units.length===1&&units[0].reference_id===id&&units[0].custom_id===id&&amountMatches(units[0].amount,q.totalMinor);
}
export function completedCapture(data,q){
  const c=data?.purchase_units?.[0]?.payments?.captures;
  return data?.status==="COMPLETED"&&Array.isArray(c)&&c.length===1&&c[0].status==="COMPLETED"&&idOK(c[0].id)&&amountMatches(c[0].amount,q.totalMinor)?c[0].id:null;
}
async function createOrder(env,db,admin,id){
  const row=await lookup(db,admin,"id",id);
  const q=JSON.parse(row.quote_json);
  if(row.capture_id)return json({ok:true,alreadyCaptured:true,orderId:row.paypal_order_id,captureId:row.capture_id,mode:"sandbox"});
  if(row.paypal_order_id&&row.approval_url)return json({ok:true,orderId:row.paypal_order_id,approvalUrl:row.approval_url,mode:"sandbox"});
  if(row.expires_at<Date.now())reject("This freight estimate expired. Obtain a fresh estimate.",409);
  const current=await product(db,q.productId);
  if(current.price_minor!==q.priceMinor)reject("The published price changed. Obtain a new quote.",409);
  const token=await paypalToken(env);
  const data=await paypal(token,"/v2/checkout/orders","POST",orderPayload(id,q),"o-"+id);
  if(!idOK(data.id))reject("PayPal did not provide a valid sandbox order ID.",502);
  const approvalUrl=approvalLink(data);
  await db.prepare("UPDATE cj_checkout_tests SET paypal_order_id=?,approval_url=?,status='created' WHERE id=? AND admin_email=? AND (paypal_order_id IS NULL OR paypal_order_id=?)").bind(data.id,approvalUrl,id,admin.email,data.id).run();
  const saved=await lookup(db,admin,"id",id);
  if(saved.paypal_order_id!==data.id)reject("Could not safely record this sandbox order.",409);
  return json({ok:true,orderId:data.id,approvalUrl,mode:"sandbox"});
}
export async function captureOrder(env,db,admin,orderId){
  const row=await lookup(db,admin,"paypal_order_id",orderId);
  if(row.capture_id)return json({ok:true,captureId:row.capture_id,orderId,status:"sandbox_completed",mode:"sandbox"});
  const q=JSON.parse(row.quote_json),token=await paypalToken(env);
  const path="/v2/checkout/orders/"+encodeURIComponent(orderId);
  let details=await paypal(token,path);
  if(!orderMatches(details,row.id,q,orderId))reject("Sandbox order details do not match the recorded quote.",409);
  if(details.status==="APPROVED"){
    await paypal(token,path+"/capture","POST",{},"c-"+row.id);
    details=await paypal(token,path);
  }
  if(!orderMatches(details,row.id,q,orderId))reject("Sandbox order verification failed.",409);
  const captureId=completedCapture(details,q);
  if(!captureId)reject("Sandbox capture has not been confirmed complete. No order is marked paid.",409);
  await db.prepare("UPDATE cj_checkout_tests SET status='sandbox_completed',capture_id=? WHERE id=? AND admin_email=? AND (capture_id IS NULL OR capture_id=?)").bind(captureId,row.id,admin.email,captureId).run();
  const saved=await lookup(db,admin,"id",row.id);
  if(saved.capture_id!==captureId)reject("Capture needs reconciliation; retry the same sandbox order.",409);
  return json({ok:true,captureId,orderId,status:"sandbox_completed",mode:"sandbox"});
}
export async function handleCheckout(request,env,url,admin,cjGet,cjPost){
  try{
    if(!env.DB)reject("Catalogue database is unavailable.",503);
    const path=url.pathname.split("/").pop(),method=request.method,db=env.DB;
    if(method!=="GET"&&request.headers.get("Origin")!==APP)reject("Request origin not allowed.",403);
    if(method==="GET"&&path==="status")return json({ok:true,sandboxConfigured:sandboxReady(env),liveEnabled:false});
    if(method==="GET"&&path==="variants"){
      const row=await product(db,url.searchParams.get("productId"));
      const data=await cjGet(env,"/product/variant/query?"+new URLSearchParams({pid:row.cj_product_id}));
      if(!Array.isArray(data))reject("CJ returned no confirmed variants.",502);
      return json({ok:true,variants:data.filter(v=>idOK(v.vid)&&eq(v.pid,row.cj_product_id)).map(summary),country:row.country_code||""});
    }
    if(method==="GET"&&path==="inventory"){
      const row=await product(db,url.searchParams.get("productId"));
      const v=await variant(cjGet,env,row,url.searchParams.get("vid"));
      return json({ok:true,inventory:parseInventory(v).filter(i=>!row.country_code||row.country_code===i.country),supplierUnitMinor:minor(v.variantSellPrice)});
    }
    if(method!=="POST")reject("Checkout test endpoint not found.",404);
    const declared=Number(request.headers.get("Content-Length")||0);
    if(declared>12000)reject("Request too large.",413);
    const raw=await request.text();
    if(raw.length>12000)reject("Request too large.",413);
    let body;try{body=JSON.parse(raw);}catch{reject("Invalid checkout test request.");}
    if(!body||typeof body!=="object")reject("Invalid checkout test request.");
    if(path==="quote")return await createQuote(env,db,admin,body,cjGet,cjPost);
    if(path==="create")return await createOrder(env,db,admin,body.quoteId);
    if(path==="capture")return await captureOrder(env,db,admin,body.orderId);
    reject("Checkout test endpoint not found.",404);
  }catch(e){return json({ok:false,error:e instanceof CheckoutError?e.message:"CJ, PayPal sandbox, or catalogue database unavailable. No live payment was attempted."},e instanceof CheckoutError?e.status:502);}
}

