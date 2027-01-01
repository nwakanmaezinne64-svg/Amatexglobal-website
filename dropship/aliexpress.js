const $=id=>document.getElementById(id),API="/api/admin-aliexpress";
let selected=null, busy=false, verified=false;
function status(message,kind=""){ $("status").textContent=message;$("status").className="status"+(kind?" "+kind:""); }
function clearPreview(){selected=null;$("preview").hidden=true;$("preview-row").replaceChildren();$("retail").value="";}
function money(v){return "$"+(Number(v)/100).toFixed(2);}
function price(min,max){return money(min)+(min===max?"":" – "+money(max));}
function make(tag,content){const el=document.createElement(tag);el.textContent=content;return el;}
async function api(options){
  const res=await fetch(API,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json","Content-Type":"application/json"},...options});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(data.error||"The AliExpress supplier catalogue is unavailable.");
  return data;
}
function setBusy(value){busy=value;$("item").disabled=value;$("country").disabled=value;$("retail").disabled=value;$("preview-btn").disabled=value;$("import-btn").disabled=value;$("refresh").disabled=value;$("check-setup").disabled=value;}
function renderDrafts(products){
  const root=$("drafts");root.replaceChildren();
  if(!products?.length){root.append(make("p","No AliExpress drafts imported yet."));return;}
  for(const p of products){
    const row=document.createElement("article");row.className="draft";
    row.append(make("h3",p.title),make("p","DRAFT • "+p.product_id+" • Destination "+p.destination_country),
      make("p","Supplier item price: "+price(p.supplier_min_minor,p.supplier_max_minor)+" USD • "+p.variant_count+" supplier-reported available variants"),
      make("p",p.proposed_retail_minor?"Proposed retail price: "+money(p.proposed_retail_minor)+" USD":"Proposed retail price: not set"));
    root.append(row);
  }
}
async function loadDrafts({initial=false}={}){
  const data=await api();
  $("setup").hidden=data.configured;
  $("workspace").hidden=!data.configured;
  $("drafts-panel").hidden=false;
  if(!data.configured){verified=false;clearPreview();}
  renderDrafts(data.products);
  if(initial||!verified)status(data.message,data.configured?"":"error");
}
function renderPreview(p){
  $("preview-row").replaceChildren();
  if(p.image){const img=document.createElement("img");img.src=p.image;img.alt=p.title;img.referrerPolicy="no-referrer";$("preview-row").append(img);}
  const content=document.createElement("div");content.className="preview-details";
  content.append(make("h3",p.title),make("p","Supplier product "+p.id+" • Destination "+p.country),
    make("p","Supplier item price: "+price(p.minSupplierPriceMinor,p.maxSupplierPriceMinor)+" USD"),
    make("p",p.variantCount+" supplier-reported available variants"));
  const link=make("a","View original item on AliExpress");link.href=p.supplierUrl;link.target="_blank";link.rel="noopener noreferrer";content.append(link);
  if(p.variants?.length){const details=document.createElement("details");details.append(make("summary","Review available options"));
    const list=document.createElement("ul");for(const v of p.variants.slice(0,30))list.append(make("li",(v.options.join(" • ")||v.id)+" — "+money(v.supplierPriceMinor)));details.append(list);content.append(details);}
  $("preview-row").append(content);$("preview").hidden=false;
}
function post(body){return api({method:"POST",body:JSON.stringify(body)});}
$("lookup").addEventListener("submit",async e=>{
  e.preventDefault();if(busy)return;clearPreview();setBusy(true);verified=false;
  try{
    const data=await post({action:"preview",productId:$("item").value,country:$("country").value});
    if(data.connected!==true||!data.product)throw new Error("The AliExpress connection was not verified.");
    selected={id:data.product.id,country:data.product.country};verified=true;
    renderPreview(data.product);status("AliExpress connected. Product lookup succeeded; no order or payment was created.","good");
  }catch(e){status(e.message,"error");}finally{setBusy(false);}
});
$("item").addEventListener("input",clearPreview);
$("country").addEventListener("input",clearPreview);
$("import-btn").addEventListener("click",async()=>{
  if(!selected||busy)return;setBusy(true);
  try{
    const data=await post({action:"import",productId:selected.id,country:selected.country,retailPrice:$("retail").value});
    clearPreview();await loadDrafts();status(data.message,"good");
  }catch(e){status(e.message,"error");}finally{setBusy(false);}
});
async function refresh(){if(busy)return;setBusy(true);try{await loadDrafts({initial:true});}catch(e){status(e.message,"error");}finally{setBusy(false);}}
$("refresh").addEventListener("click",refresh);$("check-setup").addEventListener("click",refresh);
refresh();
