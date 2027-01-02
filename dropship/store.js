const API="/api/dropship/products";
const $=id=>document.getElementById(id);
let products=[],cart=new Map(),activeRequest=null,submitting=false,orderReady=false;
const CART_KEY="amatexglobal-store-cart-v1";
const money=v=>{const n=Number(v);return Number.isFinite(n)?"$"+n.toFixed(2):"Price on request";};
function message(s,error=false){$("status").textContent=s;$("status").style.color=error?"#a21b1b":"#0b397a";}
function cleanText(v){return String(v??"").replace(/[<>]/g,"").slice(0,180);}
function destinationChanged(){
  const select=$("destination"),label=select.selectedOptions[0]?.textContent;
  $("delivery-status").textContent=select.value?`Delivery destination: ${label}. Shipping eligibility and final charges are confirmed before payment.`:"Choose your delivery destination. Shipping eligibility and final charges are confirmed before payment.";
  $("checkout-destination").textContent=select.value?label:"Choose a country";
  saveCart();updateRequestButton();
}
function saveCart(){
  try{sessionStorage.setItem(CART_KEY,JSON.stringify({destination:$("destination").value,items:[...cart.values()].map(({product,quantity})=>({id:product.id,name:product.name,price:product.price,quantity}))}));}catch{}
}
function restoreCart(){
  try{
    const saved=JSON.parse(sessionStorage.getItem(CART_KEY)||"null");
    if(!saved||!Array.isArray(saved.items))return;
    for(const item of saved.items.slice(0,10)){
      if(!item||typeof item.id!=="string"||!item.id||item.id.length>200||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>5||!Number.isFinite(item.price)||item.price<=0)continue;
      cart.set(item.id,{product:{id:item.id,name:cleanText(item.name)||"Product",price:item.price},quantity:item.quantity});
    }
    if([...$("destination").options].some(option=>option.value===saved.destination))$("destination").value=saved.destination;
  }catch{}
}
function openCheckout(){
  $("checkout").scrollIntoView({block:"start",behavior:"smooth"});
  $("checkout-heading").focus({preventScroll:true});
  if(!cart.size){orderMessage("Add a product to your cart to start checkout.");return;}
  window.agConversion?.("checkout_started");
  if(!orderReady){orderMessage("Order checkout is not available right now. Your cart is kept.",true);return;}
  if(!$("destination").value)orderMessage("Choose your delivery country to continue.");
  else orderMessage("Review your cart and submit your order request below.");
}
function addProduct(p){
  if(submitting)return false;
  const quantity=cart.get(p.id)?.quantity||0;
  if(quantity>=5){orderMessage("A request can include up to five units of each product.",true);return false;}
  if(!cart.has(p.id)&&cart.size>=10){orderMessage("A request can include up to ten different products.",true);return false;}
  cart.set(p.id,{product:p,quantity:quantity+1});
  window.agConversion?.("cart_added");
  renderCart();orderMessage("Item added. Select Checkout when you are ready.");return true;
}
function filtered(){const q=$("search").value.trim().toLowerCase(),country=$("country").value,sort=$("sort").value;let list=products.filter(p=>(!q||[p.name,p.sku,p.category].some(x=>String(x||"").toLowerCase().includes(q)))&&(!country||String(p.countryCode||"").toUpperCase()===country));if(sort==="price-low")list.sort((a,b)=>Number(a.price)-Number(b.price));if(sort==="price-high")list.sort((a,b)=>Number(b.price)-Number(a.price));return list;}
function renderCard(p,root){const card=document.createElement("article");card.className="product";const img=document.createElement("img");img.className="photo";img.loading="lazy";img.alt=cleanText(p.name);img.src=p.image||"";img.onerror=()=>img.remove();const body=document.createElement("div");body.className="productbody";const title=document.createElement("h3");const productLink=document.createElement("a");productLink.href="/dropship/product/"+encodeURIComponent(p.id);productLink.textContent=cleanText(p.name);title.append(productLink);const price=document.createElement("div");price.className="price";price.textContent=money(p.price);const meta=document.createElement("div");meta.className="meta";meta.textContent=[p.category,p.sku].filter(Boolean).join(" · ");const actions=document.createElement("div");actions.className="product-actions";
  const add=document.createElement("button");add.type="button";add.className="btn secondary";add.textContent="Add to cart";add.addEventListener("click",()=>addProduct(p));
  const checkout=document.createElement("button");checkout.type="button";checkout.className="btn";checkout.textContent="Checkout";checkout.setAttribute("aria-label","Checkout "+cleanText(p.name));checkout.addEventListener("click",()=>{if(submitting)return;if(cart.has(p.id)||addProduct(p))openCheckout();});
  actions.append(add,checkout);body.append(title,price,meta,actions);if(img.src)card.append(img);card.append(body);root.append(card);}
const FEATURED_IDS=["8127f2b0-c6bc-4e95-a908-bff5f280236c","417f96fe-1c05-4f4c-be75-1388760e2aed","4cc7c24c-49ef-429e-b22d-23288e769607"];
function render(){
  const root=$("products"),list=filtered(),featured=$("featured-products"),section=$("featured-picks");
  root.replaceChildren();$("count").textContent=list.length+" products";
  const canFeature=!$("search").value.trim()&&!$("country").value&&$("sort").value==="featured";
  const picks=canFeature?FEATURED_IDS.map(id=>list.find(p=>p.id===id&&Number.isFinite(p.price)&&p.price>0)).filter(Boolean):[];
  if(featured&&section){featured.replaceChildren();section.hidden=!picks.length;for(const p of picks)renderCard(p,featured);}
  if(!list.length){const e=document.createElement("div");e.className="empty";e.textContent=products.length?"No products match your search.":"No approved products are available yet.";root.append(e);return;}
  const featuredIds=new Set(picks.map(p=>p.id));const ordered=[...picks,...list.filter(p=>!featuredIds.has(p.id))];
  for(const p of ordered)renderCard(p,root);
}
function renderCart(){
  const root=$("cart-items");root.replaceChildren();let count=0,totalMinor=0;
  for(const [id,row] of cart){
    count+=row.quantity;totalMinor+=Math.round(Number(row.product.price)*100)*row.quantity;
    const line=document.createElement("div");line.className="cartrow";
    const label=document.createElement("span");label.textContent=row.product.name+" × "+row.quantity;
    const right=document.createElement("span");right.textContent=money(row.product.price*row.quantity)+" ";
    const remove=document.createElement("button");remove.type="button";remove.textContent="Remove";remove.setAttribute("aria-label","Remove "+row.product.name);
    remove.addEventListener("click",()=>{if(submitting)return;cart.delete(id);renderCart();});
    right.append(remove);line.append(label,right);root.append(line);
  }
  if(!count){root.textContent="Your cart is empty.";$("restore-notice").hidden=true;}
  $("cart-count").textContent="("+count+" items)";
  $("nav-cart-count").textContent=String(count);
  $("nav-cart-count").classList.toggle("filled",count>0);
  $("nav-checkout").setAttribute("aria-label","Cart, "+count+" item"+(count===1?"":"s"));
  $("cart-subtotal").textContent=money(totalMinor/100);
  $("bar-summary").textContent=count+" item"+(count===1?"":"s")+" · "+money(totalMinor/100);
  $("checkout-bar").hidden=!count;
  document.body.classList.toggle("has-cart",Boolean(count));
  $("checkout-button").disabled=!count||submitting;
  $("bar-checkout").disabled=submitting;
  saveCart();updateRequestButton();
}
async function load(){message("Connecting to the AmatexGlobal catalogue…");try{const params=new URLSearchParams({page:"1",size:"48"});const q=$("search").value.trim();if(q)params.set("q",q);if($("country").value)params.set("countryCode",$("country").value);const res=await fetch(API+"?"+params,{headers:{Accept:"application/json"},cache:"no-store"});const contentType=res.headers.get("content-type")||"";if(!contentType.toLowerCase().includes("application/json")){const body=(await res.text()).slice(0,160);throw new Error("The catalogue API route is not connected to the Worker yet. It returned a web page instead of JSON. Check the Cloudflare route for amatexglobal.com/api/dropship/*."+(body.includes("404")?" (The returned page is a 404.)":""));}const data=await res.json();if(!res.ok)throw new Error(data.error||"Catalogue request failed (HTTP "+res.status+").");products=(data.products||[]).map(p=>({...p,id:String(p.id),name:p.name||"Product",price:Number(p.price),image:p.image||""}));message(data.connected?"Catalogue connected. "+products.length+" products loaded.": "Catalogue service responded, but supplier connection is pending.",!data.connected);for(const p of products){const row=cart.get(p.id);if(row)row.product=p;}render();renderCart();}catch(e){products=[];render();message(e.message||"Unable to connect to the catalogue.",true);}}

async function checkOrderReadiness(){
  try{
    const response=await fetch("/api/dropship/orders/status",{headers:{Accept:"application/json"},cache:"no-store"});
    const data=await response.json();
    orderReady=response.ok&&data.ready===true;
  }catch{orderReady=false;}
  $("order-available").hidden=!orderReady;$("order-unavailable").hidden=orderReady;$("order-unavailable").textContent=orderReady?"":"Order requests are temporarily unavailable. Your cart is kept; try again later.";
  updateRequestButton();
}
function orderMessage(text,error=false){$("order-result").textContent=text;$("order-result").classList.toggle("error",error);}
function updateRequestButton(){$("order-send").disabled=!orderReady||submitting||cart.size===0||!$("destination").value;$("checkout-button").disabled=submitting||cart.size===0;$("bar-checkout").disabled=submitting;}
$("order-form").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!orderReady||submitting||!cart.size)return;
  const destinationCountry=$("destination").value;
  if(!destinationCountry){orderMessage("Choose a delivery country above.",true);return;}
  const input={destinationCountry,deliveryCity:$("order-city").value.trim(),optionNotes:$("order-notes").value.trim(),items:[...cart.values()].map(row=>({productId:row.product.id,quantity:row.quantity})).sort((a,b)=>a.productId.localeCompare(b.productId))};
  const signature=JSON.stringify(input);
  if(!activeRequest||activeRequest.signature!==signature)activeRequest={signature,key:crypto.randomUUID()};
  submitting=true;for(const id of ["order-city","order-notes","destination"])$(id).disabled=true;updateRequestButton();orderMessage("Sending your unpaid request…");
  try{
    const res=await fetch("/api/dropship/orders",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({...input,requestKey:activeRequest.key})});
    const data=await res.json().catch(()=>({error:"Order service is not ready. Your cart has been kept."}));
    if(res.status===401)throw new Error("Sign in or create a free customer account using the link above, then return here and submit again. Your cart is saved.");
    if(!res.ok||!data.ok||!data.orderId)throw new Error(data.error||"Unable to send your order request. Please try again.");
    orderMessage("Order request received! Reference: "+data.orderId+". Merchandise estimate: "+money(data.itemTotalMinor/100)+" (shipping and taxes not included). No payment has been taken. Open My orders & payments to add your delivery address and review the final quote.");
    const link=document.createElement("a");link.href="/dropship/payments?order="+encodeURIComponent(data.orderId);link.textContent=" Enter delivery address and view order";$("order-result").append(link);
    cart.clear();$("restore-notice").hidden=true;activeRequest=null;$("order-city").value="";$("order-notes").value="";renderCart();
  }catch(error){orderMessage(error.message||"Could not send your order request. Please try again.",true);}
  finally{submitting=false;for(const id of ["order-city","order-notes","destination"])$(id).disabled=false;updateRequestButton();}
});

$("search").value=(new URLSearchParams(location.search).get("q")||"").slice(0,80);
restoreCart();
$("restore-notice").hidden=!cart.size;
$("destination").addEventListener("change",destinationChanged);destinationChanged();
$("nav-checkout").addEventListener("click",event=>{event.preventDefault();$("cart").scrollIntoView({block:"start",behavior:"smooth"});});
$("checkout-button").addEventListener("click",openCheckout);
$("bar-checkout").addEventListener("click",openCheckout);
$("change-destination").addEventListener("click",event=>{event.preventDefault();$("destination").scrollIntoView({block:"center",behavior:"smooth"});$("destination").focus({preventScroll:true});});
$("search-form").addEventListener("submit",e=>{e.preventDefault();load();});$("country").addEventListener("change",load);$("sort").addEventListener("change",render);$("year").textContent=new Date().getFullYear();renderCart();load();checkOrderReadiness();window.addEventListener("focus",()=>{if(!submitting)checkOrderReadiness();});
