const MARKET_API = "/api/market";
const marketStatus = document.getElementById("market-status");
const listingForm = document.getElementById("market-listing-form");
const listingList = document.getElementById("market-listings");
const orderList = document.getElementById("market-orders");
const refreshMarket = document.getElementById("market-refresh");
const searchInput = document.getElementById("market-search");
const countryInput = document.getElementById("market-country");
const categorySelect = document.getElementById("market-category");
const sortSelect = document.getElementById("market-sort");
const cartRoot = document.getElementById("market-cart");
let allListings = [];
const basket = new Map();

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
function money(currency, minor) {
  const amount = Number(minor || 0) / 100;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return currency + " " + amount.toFixed(2);
  }
}
async function marketRequest(path, options={}) {
  const response = await fetch(MARKET_API + path, {
    credentials: "same-origin",
    headers: { "Accept":"application/json", ...(options.body ? {"Content-Type":"application/json"} : {}), ...(options.headers||{}) },
    ...options
  });
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("The marketplace API is not connected to this website yet. The ONE Worker route /api/market/* must be deployed.");
  }
  const data = await response.json().catch(()=>({error:"The marketplace returned an unreadable response."}));
  if (!response.ok) throw new Error(data.error || "Marketplace request failed.");
  return data;
}
function filteredListings() {
  const query = (searchInput?.value || "").trim().toLowerCase();
  const country = (countryInput?.value || "").trim().toLowerCase();
  const category = categorySelect?.value || "";
  const items = allListings.filter(item => {
    const matchesQuery = !query || [item.title,item.description,item.category,item.seller_name].some(value => String(value || "").toLowerCase().includes(query));
    const matchesCountry = !country || String(item.country || "").toLowerCase().includes(country);
    const matchesCategory = !category || item.category === category;
    return matchesQuery && matchesCountry && matchesCategory;
  });
  const sort = sortSelect?.value || "newest";
  items.sort((a,b) => {
    if (sort === "price-low") return a.price_minor - b.price_minor;
    if (sort === "price-high") return b.price_minor - a.price_minor;
    if (sort === "name") return a.title.localeCompare(b.title);
    return b.created_at - a.created_at;
  });
  return items;
}
function refreshCategoryOptions() {
  if (!categorySelect) return;
  const selected = categorySelect.value;
  const categories = [...new Set(allListings.map(item => item.category).filter(Boolean))].sort();
  categorySelect.replaceChildren(element("option","","All categories"));
  categorySelect.options[0].value = "";
  categories.forEach(category => {
    const option = element("option","",category);
    option.value = category;
    categorySelect.append(option);
  });
  categorySelect.value = categories.includes(selected) ? selected : "";
}
function renderListings() {
  if (!listingList) return;
  const items = filteredListings();
  listingList.replaceChildren();
  if (!items.length) {
    listingList.append(element("p","notice",allListings.length ? "No products match these filters. Try a different search." : "No active products yet. Sellers can publish the first listing below."));
    return;
  }
  for (const item of items) {
    const card = element("article","feature");
    if (item.image_url) {
      const img = element("img","tile-photo");
      img.src = item.image_url;
      img.alt = item.title;
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error",()=>img.remove(),{once:true});
      card.append(img);
    }
    card.append(element("b","",item.title));
    card.append(element("p","",item.description));
    card.append(element("p","",money(item.currency,item.price_minor) + " · " + item.country + " · " + item.quantity + " available"));
    card.append(element("small","notice","Seller: " + (item.seller_name || "ONE seller") + " · " + item.category));
    const controls = element("div","");
    controls.style.display = "flex";
    controls.style.gap = "8px";
    controls.style.alignItems = "center";
    controls.style.marginTop = "10px";
    const qty = element("input","");
    qty.type = "number";
    qty.min = "1";
    qty.max = String(item.quantity);
    qty.value = String(Math.min(basket.get(item.id)?.quantity || 1,item.quantity));
    qty.required = true;
    qty.setAttribute("aria-label","Quantity for " + item.title);
    qty.style.width = "78px";
    qty.style.padding = "9px";
    qty.style.border = "1px solid #dce5f2";
    qty.style.borderRadius = "9px";
    const add = element("button","action",basket.has(item.id) ? "Update basket" : "Add to basket");
    add.type = "button";
    add.addEventListener("click",()=>{
      const quantity = Number(qty.value);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > item.quantity) {
        marketMessage("Choose a quantity between 1 and the available stock.",true);
        return;
      }
      basket.set(item.id,{item,quantity});
      renderCart();
      add.textContent = "Added";
      marketMessage("Product added to your basket. Review it below when ready.");
    });
    controls.append(qty,add);
    card.append(controls);
    listingList.append(card);
  }
}
function renderCart() {
  if (!cartRoot) return;
  cartRoot.replaceChildren();
  const heading = element("b","","Your basket (" + basket.size + " products)");
  cartRoot.append(heading);
  if (!basket.size) {
    cartRoot.append(element("p","notice","Your basket is empty. Add a product to begin."));
    return;
  }
  const items = [...basket.values()];
  const totals = new Map();
  for (const entry of items) {
    const currency = entry.item.currency;
    totals.set(currency,(totals.get(currency)||0) + entry.item.price_minor * entry.quantity);
    const row = element("div","feature");
    row.append(element("b","",entry.item.title));
    row.append(element("p","",money(currency,entry.item.price_minor) + " × " + entry.quantity));
    const remove = element("button","back","Remove");
    remove.type = "button";
    remove.addEventListener("click",()=>{basket.delete(entry.item.id);renderCart();});
    row.append(remove);
    cartRoot.append(row);
  }
  for (const [currency,total] of totals) cartRoot.append(element("p","", "Subtotal (" + currency + "): " + money(currency,total)));
  cartRoot.append(element("small","plan-note","Shipping, taxes and final availability are not included. This basket is temporary and clears when the page is refreshed."));
  const submit = element("button","action","Submit unpaid order requests");
  submit.type = "button";
  submit.addEventListener("click",submitOrderRequests);
  cartRoot.append(submit);
  cartRoot.append(element("small","plan-note","No payment is collected. Each product is sent to its seller as a separate order request for confirmation."));
}
async function submitOrderRequests(event) {
  const button = event.currentTarget;
  button.disabled = true;
  const entries = [...basket.values()];
  let sent = 0;
  const failures = [];
  for (const entry of entries) {
    try {
      await marketRequest("/orders",{method:"POST",body:JSON.stringify({listingId:entry.item.id,quantity:entry.quantity})});
      basket.delete(entry.item.id);
      sent++;
    } catch(error) {
      failures.push(entry.item.title + ": " + error.message);
    }
  }
  renderCart();
  await loadOrdersOnly();
  if (failures.length) {
    marketMessage(sent + " order request(s) submitted. " + failures.length + " remain in your basket: " + failures.join(" | "),true);
  } else {
    marketMessage(sent + " unpaid order request(s) submitted. Sellers must confirm availability and delivery; no payment was taken.");
  }
  button.disabled = false;
}
function renderOrders(items, userId, events=[]) {
  if (!orderList) return;
  orderList.replaceChildren();
  if (!items.length) {
    orderList.append(element("p","notice","Your orders and delivery updates will appear here after you sign in and place or receive an order."));
    return;
  }
  for (const order of items) {
    const card = element("article","feature");
    card.append(element("b","",order.listing_title));
    card.append(element("p","", "Order " + order.id.slice(0,8) + " · " + order.status + " · Qty " + order.quantity + " · " + money(order.currency,order.unit_price_minor) + " each"));
    if (order.tracking_carrier || order.tracking_reference) card.append(element("p","", "Delivery: " + (order.tracking_carrier || "Carrier not specified") + " · " + (order.tracking_reference || "Tracking reference pending")));
    const history = events.filter(event => event.order_id === order.id);
    if (history.length) {
      const list = element("ul","");
      list.style.paddingLeft = "20px";
      for (const event of history) list.append(element("li","",event.status + (event.note ? " — " + event.note : "")));
      card.append(list);
    }
    if (order.seller_id === userId) {
      const form = element("form","");
      form.style.display = "grid";
      form.style.gap = "8px";
      form.style.marginTop = "10px";
      const status = element("select","");
      for (const value of ["accepted","preparing","shipped","delivered","cancelled"]) {
        const option = element("option","",value[0].toUpperCase()+value.slice(1));
        option.value = value;
        status.append(option);
      }
      status.value = order.status === "requested" ? "accepted" : order.status;
      const carrier = element("input","");
      carrier.placeholder = "Delivery company (optional)";
      carrier.maxLength = 80;
      carrier.value = order.tracking_carrier || "";
      const tracking = element("input","");
      tracking.placeholder = "Tracking reference (optional)";
      tracking.maxLength = 120;
      tracking.value = order.tracking_reference || "";
      const save = element("button","action","Update order");
      save.type = "submit";
      form.append(status,carrier,tracking,save);
      form.addEventListener("submit",async event=>{
        event.preventDefault();
        save.disabled = true;
        try {
          await marketRequest("/orders/" + encodeURIComponent(order.id),{method:"PATCH",body:JSON.stringify({status:status.value,carrier:carrier.value,trackingReference:tracking.value})});
          marketMessage("Order and delivery status updated.");
          await loadOrdersOnly();
        } catch(error) {
          marketMessage(error.message,true);
        } finally {
          save.disabled = false;
        }
      });
      card.append(form);
    }
    orderList.append(card);
  }
}
async function loadOrdersOnly() {
  try {
    const orders = await marketRequest("/orders");
    renderOrders(orders.orders || [],orders.userId || null,orders.events || []);
  } catch(error) {
    renderOrders([],null);
    if (error.message.includes("Sign in")) marketMessage("Sign in with Google to view your orders.",true);
    else marketMessage(error.message,true);
  }
}
async function loadMarket() {
  try {
    const listings = await marketRequest("/listings");
    allListings = listings.listings || [];
    refreshCategoryOptions();
    renderListings();
    await loadOrdersOnly();
    marketMessage("Marketplace connected. Add products to your basket; order requests are unpaid.");
  } catch(error) {
    allListings = [];
    renderListings();
    renderOrders([],null);
    marketMessage(error.message,true);
  }
}
if (listingForm) listingForm.addEventListener("submit",async event=>{
  event.preventDefault();
  const submit = listingForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  const data = Object.fromEntries(new FormData(listingForm).entries());
  data.price = Number(data.price);
  data.quantity = Number(data.quantity);
  try {
    await marketRequest("/listings",{method:"POST",body:JSON.stringify(data)});
    listingForm.reset();
    marketMessage("Your product listing has been published.");
    await loadMarket();
  } catch(error) {
    marketMessage(error.message,true);
  } finally {
    submit.disabled = false;
  }
});
if (refreshMarket) refreshMarket.addEventListener("click",loadMarket);
[searchInput,countryInput,categorySelect,sortSelect].filter(Boolean).forEach(control=>{
  control.addEventListener(control.tagName === "INPUT" ? "input" : "change",renderListings);
});
if (document.getElementById("market")) {
  renderCart();
  loadMarket();
}
document.querySelectorAll('[data-page="market"]').forEach(button=>button.addEventListener("click",()=>setTimeout(loadMarket,0)));
