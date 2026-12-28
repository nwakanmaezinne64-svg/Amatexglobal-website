const MARKET_API = "/api/market";
const marketStatus = document.getElementById("market-status");
const listingForm = document.getElementById("market-listing-form");
const listingList = document.getElementById("market-listings");
const orderList = document.getElementById("market-orders");
const refreshMarket = document.getElementById("market-refresh");

function marketMessage(message, isError=false) {
  if (!marketStatus) return;
  marketStatus.textContent = message;
  marketStatus.style.color = isError ? "#b42318" : "#0b397a";
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
async function marketRequest(path, options={}) {
  const response = await fetch(MARKET_API + path, {
    credentials: "same-origin",
    headers: { "Accept":"application/json", ...(options.body ? {"Content-Type":"application/json"} : {}), ...(options.headers||{}) },
    ...options
  });
  const data = await response.json().catch(()=>({error:"Unexpected server response."}));
  if (!response.ok) throw new Error(data.error || "Marketplace request failed.");
  return data;
}
function renderListings(items) {
  if (!listingList) return;
  listingList.replaceChildren();
  if (!items.length) {
    listingList.append(element("p","notice","No active listings yet. Sellers can add the first product below."));
    return;
  }
  for (const item of items) {
    const card=element("article","feature");
    if (item.image_url) {
      const img=element("img","tile-photo");
      img.src=item.image_url; img.alt=item.title; img.loading="lazy"; img.referrerPolicy="no-referrer";
      card.append(img);
    }
    card.append(element("b","",item.title));
    card.append(element("p","",item.description));
    card.append(element("p","",`${item.currency} ${(item.price_minor/100).toFixed(2)} · ${item.country} · ${item.quantity} available`));
    card.append(element("small","notice",`Seller: ${item.seller_name || "ONE seller"} · ${item.category}`));
    const form=element("form","");
    form.style.display="flex"; form.style.gap="8px"; form.style.alignItems="center"; form.style.marginTop="10px";
    const qty=element("input","");
    qty.type="number"; qty.min="1"; qty.max=String(item.quantity); qty.value="1"; qty.required=true;
    qty.setAttribute("aria-label","Quantity"); qty.style.width="78px"; qty.style.padding="9px"; qty.style.border="1px solid #dce5f2"; qty.style.borderRadius="9px";
    const buy=element("button","action","Request order");
    buy.type="submit";
    form.append(qty,buy);
    form.addEventListener("submit",async event=>{
      event.preventDefault(); buy.disabled=true;
      try {
        await marketRequest("/orders",{method:"POST",body:JSON.stringify({listingId:item.id,quantity:Number(qty.value)})});
        marketMessage("Order request created. No payment was taken.");
        await loadMarket();
      } catch(error) { marketMessage(error.message,true); }
      finally { buy.disabled=false; }
    });
    card.append(form); listingList.append(card);
  }
}
function renderOrders(items, userId, events=[]) {
  if (!orderList) return;
  orderList.replaceChildren();
  if (!items.length) {
    orderList.append(element("p","notice","Your orders and delivery updates will appear here after you sign in and place or receive an order."));
    return;
  }
  for (const order of items) {
    const card=element("article","feature");
    card.append(element("b","",order.listing_title));
    card.append(element("p","",`Order ${order.id.slice(0,8)} · ${order.status} · Qty ${order.quantity} · ${order.currency} ${(order.unit_price_minor/100).toFixed(2)} each`));
    if (order.tracking_carrier || order.tracking_reference) card.append(element("p","",`Delivery: ${order.tracking_carrier||"Carrier not specified"} · ${order.tracking_reference||"Tracking reference pending"}`));
    const history=events.filter(event=>event.order_id===order.id);
    if(history.length){const list=element("ul","");list.style.paddingLeft="20px";for(const event of history){list.append(element("li","",event.status+(event.note?" — "+event.note:"")));}card.append(list);}
    if (order.seller_id === userId) {
      const form=element("form","");
      form.style.display="grid"; form.style.gap="8px"; form.style.marginTop="10px";
      const status=element("select","");
      for (const value of ["accepted","preparing","shipped","delivered","cancelled"]) {
        const option=element("option","",value[0].toUpperCase()+value.slice(1)); option.value=value; status.append(option);
      }
      status.value=order.status==="requested"?"accepted":order.status;
      const carrier=element("input",""); carrier.placeholder="Delivery company (optional)"; carrier.maxLength=80; carrier.value=order.tracking_carrier||"";
      const tracking=element("input",""); tracking.placeholder="Tracking reference (optional)"; tracking.maxLength=120; tracking.value=order.tracking_reference||"";
      const save=element("button","action","Update order");
      save.type="submit"; form.append(status,carrier,tracking,save);
      form.addEventListener("submit",async event=>{
        event.preventDefault(); save.disabled=true;
        try {
          await marketRequest("/orders/"+encodeURIComponent(order.id),{method:"PATCH",body:JSON.stringify({status:status.value,carrier:carrier.value,trackingReference:tracking.value})});
          marketMessage("Order and delivery status updated.");
          await loadMarket();
        } catch(error) { marketMessage(error.message,true); }
        finally { save.disabled=false; }
      });
      card.append(form);
    }
    orderList.append(card);
  }
}
async function loadMarket() {
  try {
    const [listings, orders] = await Promise.all([
      marketRequest("/listings"),
      marketRequest("/orders").catch(()=>({orders:[]}))
    ]);
    renderListings(listings.listings||[]);
    renderOrders(orders.orders||[],orders.userId||null,orders.events||[]);
    marketMessage("Marketplace connected. Orders are requests only; payments are not enabled.");
  } catch(error) {
    renderListings([]);
    renderOrders([],null);
    marketMessage(error.message+" If this is a setup error, the ONE marketplace database migration and /api/market/* Worker route still need to be enabled.",true);
  }
}
if (listingForm) listingForm.addEventListener("submit",async event=>{
  event.preventDefault();
  const submit=listingForm.querySelector('button[type="submit"]');
  submit.disabled=true;
  const data=Object.fromEntries(new FormData(listingForm).entries());
  data.price=Number(data.price); data.quantity=Number(data.quantity);
  try {
    await marketRequest("/listings",{method:"POST",body:JSON.stringify(data)});
    listingForm.reset();
    marketMessage("Your listing is now published.");
    await loadMarket();
  } catch(error) { marketMessage(error.message,true); }
  finally { submit.disabled=false; }
});
if (refreshMarket) refreshMarket.addEventListener("click",loadMarket);
if (document.getElementById("market")) loadMarket();
document.querySelectorAll('[data-page="market"]').forEach(button=>button.addEventListener("click",()=>setTimeout(loadMarket,0)));
