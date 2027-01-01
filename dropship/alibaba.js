const $=id=>document.getElementById(id),API="/api/admin-alibaba";
let busy=false,selected=null;
function status(v,kind=""){$("status").textContent=v;$("status").className="status"+(kind?" "+kind:"");}
function el(tag,v){const e=document.createElement(tag);e.textContent=v;return e;}
function dollars(v){return v==null?"Not recorded":"$"+(Number(v)/100).toFixed(2)+" USD";}
function link(url){const a=el("a","Open supplier product page");a.href=url;a.target="_blank";a.rel="noopener noreferrer";return a;}
function setBusy(v){busy=v;for(const input of document.querySelectorAll("button,input,textarea"))input.disabled=v;if(selected?.orderableReported===false)$("import-btn").disabled=true;}
function clear(){selected=null;$("preview").hidden=true;$("preview-data").replaceChildren();$("api-retail").value="";}
async function request(options={}){const r=await fetch(API,{credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json",Accept:"application/json"},...options});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"Alibaba sourcing workspace is unavailable.");return d;}
function post(body){return request({method:"POST",body:JSON.stringify(body)});}
function renderDrafts(products){const root=$("drafts");root.replaceChildren();
  if(!products?.length){root.append(el("p","No Alibaba sourcing drafts yet."));return;}
  for(const d of products){
    const card=document.createElement("article");card.className="draft";const badge=el("span",d.source==="api"?"API-sourced at import · private draft":"MANUAL · unverified private draft");badge.className="pill";
    card.append(badge,el("h3",d.title),el("p","Item "+d.product_id+(d.supplier?" • "+d.supplier:"")),el("p","Supplier minimum: "+d.moq+" "+d.unit+" • Unit price: "+dollars(d.supplier_unit_price_minor)),el("p","Proposed retail price: "+dollars(d.proposed_retail_minor)));
    if(d.source==="api")card.append(el("p","Orderability reported at lookup: "+(d.orderable_reported?"Yes":"No")+". Shipping and supplier terms not confirmed."));
    if(d.notes)card.append(el("p",d.notes));
    if(d.source_url)card.append(link(d.source_url));root.append(card);
  }}
async function load({showStatus=true}={}){
  const d=await request();
  $("setup").hidden=false;$("manual-panel").hidden=false;$("drafts-panel").hidden=false;$("lookup-panel").hidden=!d.configured;
  $("api-state").textContent=d.configured?"Credentials configured · API not yet verified":"API not connected / credentials absent";
  if(!d.configured)clear();renderDrafts(d.products);
  if(showStatus)status(d.message,d.configured?"":"error");
}
async function refresh(){if(busy)return;setBusy(true);try{await load();}catch(e){status(e.message,"error");}finally{setBusy(false);}}
$("refresh").addEventListener("click",refresh);$("refresh-setup").addEventListener("click",refresh);
$("item").addEventListener("input",clear);
$("lookup").addEventListener("submit",async e=>{
  e.preventDefault();if(busy)return;clear();setBusy(true);
  try{
    const d=await post({action:"preview",productId:$("item").value});
    if(d.connected!==true||!d.product)throw new Error("Alibaba API connection was not verified.");
    selected=d.product;const p=d.product,root=$("preview-data");
    const header=el("h3",p.title);root.append(header);
    if(p.image){const img=document.createElement("img");img.src=p.image;img.alt=p.title;img.referrerPolicy="no-referrer";root.append(img);}
    root.append(el("p","Supplier minimum: "+p.minOrderQuantity+" "+p.unit+" • Price per "+p.unit+": "+dollars(p.unitPriceMinor)),
      el("p","Supplier orderability signal: "+(p.orderableReported?"Yes":"No")+". This is not a delivery guarantee."));
    if(p.sourceUrl)root.append(link(p.sourceUrl));
    if(p.variants?.length){const detail=document.createElement("details"),ul=document.createElement("ul");detail.append(el("summary","Supplier SKU / quantity tier information"));for(const v of p.variants.slice(0,30)){
      const stock=v.stockByCountry.map(x=>x.dispatchCountry+": "+x.reportedStock).join(", "),tiers=v.tiers.map(x=>x.minQuantity+"–"+(x.maxQuantity??"more")+" units: "+dollars(x.unitPriceMinor)).join("; ");
      ul.append(el("li",v.options.join(" • ")||"SKU "+v.id),el("li","Reported stock: "+(stock||"not supplied")+" | Tiers: "+(tiers||"not supplied")));}detail.append(ul);root.append(detail);}
    $("preview").hidden=false;$("api-state").textContent="API verified by real product lookup";status("Alibaba API lookup succeeded. No order, payment or public listing was created.","good");
  }catch(e){$("api-state").textContent="API verification failed";status(e.message,"error");}finally{setBusy(false);}
});
$("import-btn").addEventListener("click",async()=>{if(!selected||!selected.orderableReported||busy)return;setBusy(true);
  try{const d=await post({action:"import",productId:selected.id,retailPrice:$("api-retail").value});clear();await load({showStatus:false});$("api-state").textContent="API verified by product lookup and import";status(d.message,"good");}catch(e){status(e.message,"error");}finally{setBusy(false);}
});
$("manual").addEventListener("submit",async e=>{e.preventDefault();if(busy)return;setBusy(true);
  const body={action:"manual",productId:$("manual-item").value,title:$("manual-title").value,supplier:$("manual-supplier").value,minOrderQuantity:$("manual-moq").value,unit:$("manual-unit").value,unitPrice:$("manual-price").value,retailPrice:$("manual-retail").value,notes:$("manual-notes").value};
  try{const d=await post(body);$("manual").reset();await load({showStatus:false});status(d.message,"good");}catch(e){status(e.message,"error");}finally{setBusy(false);}
});
refresh();