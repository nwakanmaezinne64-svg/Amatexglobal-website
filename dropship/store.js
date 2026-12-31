const API="/api/dropship/products";
const $=id=>document.getElementById(id);
let products=[],cart=new Map(),activeRequest=null,submitting=false,orderReady=false;
const money=v=>{const n=Number(v);return Number.isFinite(n)?"$"+n.toFixed(2):"Price on request";};
function message(s,error=false){$("status").textContent=s;$("status").style.color=error?"#a21b1b":"#0b397a";}
function cleanText(v){return String(v??"").replace(/[<>]/g,"").slice(0,180);}
function destinationChanged(){const select=$("destination");const label=select.selectedOptions[0]?.textContent; $("delivery-status").textContent=select.value?`Delivery destination: ${label}. Browse the full approved catalogue. CJ shipping must be checked for each product, variant and address before an order can be accepted. Online checkout is disabled.` : "Choose your delivery destination. Shipping availability has not yet been verified for individual products. Online checkout is disabled.";updateRequestButton();}
function filtered(){const q=$("search").value.trim().toLowerCase(),country=$("country").value,sort=$("sort").value;let list=products.filter(p=>(!q||[p.name,p.sku,p.category].some(x=>String(x||"").toLowerCase().includes(q)))&&(!country||String(p.countryCode||"").toUpperCase()===country));if(sort==="price-low")list.sort((a,b)=>Number(a.price)-Number(b.price));if(sort==="price-high")list.sort((a,b)=>Number(b.price)-Number(a.price));return list;}
function render(){const root=$("products"),list=filtered();root.replaceChildren();$("count").textContent=list.length+" products";if(!list.length){const e=document.createElement("div");e.className="empty";e.textContent=products.length?"No products match your search.":"No approved products are available yet.";root.append(e);return;}for(const p of list){const card=document.createElement("article");card.className="product";const img=document.createElement("img");img.className="photo";img.loading="lazy";img.alt=cleanText(p.name);img.src=p.image||"";img.onerror=()=>img.remove();const body=document.createElement("div");body.className="productbody";const title=document.createElement("h3");title.textContent=cleanText(p.name);const price=document.createElement("div");price.className="price";price.textContent=money(p.price);const meta=document.createElement("div");meta.className="meta";meta.textContent=[p.category,p.sku].filter(Boolean).join(" · ");const add=document.createElement("button");add.className="btn";add.textContent="Add to basket";add.addEventListener("click",()=>{if(submitting)return;const quantity=cart.get(p.id)?.quantity||0;if(quantity>=5){orderMessage("A request can include up to five units of each product.",true);return;}if(!cart.has(p.id)&&cart.size>=10){orderMessage("A request can include up to ten different products.",true);return;}cart.set(p.id,{product:p,quantity:quantity+1});renderCart();orderMessage("Item added. Review your basket below.");});body.append(title,price,meta,add);if(img.src)card.append(img);card.append(body);root.append(card);}}
function renderCart(){const root=$("cart-items");root.replaceChildren();let count=0;for(const [id,row] of cart){count+=row.quantity;const line=document.createElement("div");line.className="cartrow";const label=document.createElement("span");label.textContent=row.product.name+" × "+row.quantity;const right=document.createElement("span");right.textContent=money(Number(row.product.price)*row.quantity)+" ";const remove=document.createElement("button");remove.type="button";remove.textContent="Remove";remove.addEventListener("click",()=>{if(submitting)return;cart.delete(id);renderCart();});right.append(remove);line.append(label,right);root.append(line);}if(!count)root.textContent="Your basket is empty."; $("cart-count").textContent="("+count+" items)";updateRequestButton();}
async function load(){message("Connecting to the AmatexGlobal catalogue…");try{const params=new URLSearchParams({page:"1",size:"48"});const q=$("search").value.trim();if(q)params.set("q",q);if($("country").value)params.set("countryCode",$("country").value);const res=await fetch(API+"?"+params,{headers:{Accept:"application/json"},cache:"no-store"});const contentType=res.headers.get("content-type")||"";if(!contentType.toLowerCase().includes("application/json")){const body=(await res.text()).slice(0,160);throw new Error("The catalogue API route is not connected to the Worker yet. It returned a web page instead of JSON. Check the Cloudflare route for amatexglobal.com/api/dropship/*."+(body.includes("404")?" (The returned page is a 404.)":""));}const data=await res.json();if(!res.ok)throw new Error(data.error||"Catalogue request failed (HTTP "+res.status+").");products=(data.products||[]).map(p=>({...p,id:String(p.id),name:p.name||"Product",price:Number(p.price),image:p.image||""}));message(data.connected?"Catalogue connected. "+products.length+" products loaded.": "Catalogue service responded, but supplier connection is pending.",!data.connected);render();}catch(e){products=[];render();message(e.message||"Unable to connect to the catalogue.",true);}}

async function checkOrderReadiness(){
  try{
    const response=await fetch("/api/dropship/orders/status",{headers:{Accept:"application/json"},cache:"no-store"});
    const data=await response.json();
    orderReady=response.ok&&data.ready===true;
  }catch{orderReady=false;}
  $("order-available").hidden=!orderReady;$("order-unavailable").hidden=orderReady;
  updateRequestButton();
}
function orderMessage(text,error=false){$("order-result").textContent=text;$("order-result").classList.toggle("error",error);}
function updateRequestButton(){$("order-send").disabled=!orderReady||submitting||cart.size===0||!$("destination").value;}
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
    const data=await res.json().catch(()=>({error:"Order service is not ready. Your basket has been kept."}));
    if(res.status===401)throw new Error("Sign into your AmatexGlobal account on the main site, then return to this tab and send the request again.");
    if(!res.ok||!data.ok||!data.orderId)throw new Error(data.error||"Unable to send your order request. Please try again.");
    orderMessage("Request received! Reference: "+data.orderId+". Merchandise estimate: "+money(data.itemTotalMinor/100)+" (shipping and taxes not included). No payment has been taken. Check your account email for follow-up from AmatexGlobal.");
    cart.clear();activeRequest=null;$("order-city").value="";$("order-notes").value="";renderCart();
  }catch(error){orderMessage(error.message||"Could not send your order request. Please try again.",true);}
  finally{submitting=false;for(const id of ["order-city","order-notes","destination"])$(id).disabled=false;updateRequestButton();}
});

$("search").value=(new URLSearchParams(location.search).get("q")||"").slice(0,80);
$("destination").addEventListener("change",destinationChanged);destinationChanged();
$("search-form").addEventListener("submit",e=>{e.preventDefault();load();});$("country").addEventListener("change",load);$("sort").addEventListener("change",render);$("year").textContent=new Date().getFullYear();renderCart();load();checkOrderReadiness();window.addEventListener("focus",()=>{if(!submitting)checkOrderReadiness();});