(() => {
  "use strict";
  const $ = id => document.getElementById(id), base = "/api/dropship/admin/printify/";
  let authorized = false, page = 1, lastPage = 1, selected = "";
  const text = (el, value) => { el.textContent = value; return el; };
  const element = (tag, value, className) => {
    const n = document.createElement(tag); if (className) n.className = className;
    if (value !== undefined) n.textContent = value; return n;
  };
  async function api(path, body) {
    const res = await fetch(base + path, {
      credentials: "same-origin", cache: "no-store", headers: {Accept:"application/json", ...(body ? {"Content-Type":"application/json"} : {})},
      ...(body ? {method:"POST",body:JSON.stringify(body)} : {})
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok !== true) throw Error(data.error || "Printify integration unavailable. Please try again.");
    return data;
  }
  function makeCard(p, draft) {
    const card = element("article", undefined, "card");
    if (p.image) {
      try {
        const u = new URL(p.image);
        if (u.protocol==="https:"&&u.hostname==="images.printify.com"&&!u.username&&!u.password&&!u.port){
          const img=element("img");img.alt="Printify product mockup";img.src=u.href;img.loading="lazy";img.referrerPolicy="no-referrer";card.append(img);
        }
      } catch {}
    }
    card.append(element("h3",p.title),element("span",draft?"Private draft":"Printify source product","badge"),
      element("p",p.availableCount+" of "+p.enabledCount+" enabled variants supplier-reported available","hint"),
      element("p","Product ID: "+p.id+" · Shop: "+p.shopId,"hint"));
    if (draft) card.append(element("p","Imported "+new Date(draft.importedAt).toLocaleString(),"hint"));
    const details = element("details"), summary = element("summary","Review "+p.variants.length+" source variants"), list=element("ul",undefined,"variant-list");
    for(const v of p.variants){
      const state=v.enabled?(v.available?"reported available":"reported out of stock"):"not enabled";
      const cost=v.costMinor===null?"not reported":String(v.costMinor)+" cents";
      const price=v.printifyPriceMinor===null?"not reported":String(v.printifyPriceMinor)+" cents";
      list.append(element("li",v.title+(v.sku?" · "+v.sku:"")+" · Cost: "+cost+" · Source price: "+price+" · "+state));
    }
    details.append(summary,list);card.append(details);
    if (!draft) {
      const label=element("label"),check=element("input");check.type="checkbox";
      label.append(check,document.createTextNode("I own or have permission to sell this artwork and use these mockups."));
      const button=element("button","Import private draft");button.disabled=true;
      check.addEventListener("change",()=>{button.disabled=!check.checked||!p.image;});
      if(!p.image)card.append(element("p","Verified mockup not available; review source product before importing.","hint"));
      button.addEventListener("click",async()=>{
        button.disabled=true;check.disabled=true;
        try{
          const r=await api("drafts",{shopId:p.shopId,productId:p.id,confirmRights:check.checked===true});
          text($("status"),r.message);await loadDrafts();button.textContent="Draft saved";
        }catch(e){text($("status"),e.message);check.disabled=false;button.disabled=!check.checked;}
      });
      card.append(label,button);
    }
    return card;
  }
  async function loadDrafts() {
    try{
      const data=await api("drafts");authorized=true;
      $("test").disabled=false;$("refresh").disabled=false;
      $("drafts").replaceChildren(...data.drafts.map(d=>makeCard(d.product,d)));
      text($("draft-count"),"("+data.drafts.length+")");
      if(!data.drafts.length)$("drafts").append(element("p","No Printify drafts imported yet."));
    }catch(e){text($("status"),e.message);}
  }
  async function connect(){
    if(!authorized)return;
    $("test").disabled=true;$("load").disabled=true;$("shops").disabled=true;
    $("products").replaceChildren();text($("product-status"),"");$("prev").disabled=$("next").disabled=true;text($("page"),"");selected="";
    $("shops").replaceChildren(new Option("Testing connection…",""));text($("connection"),"Checking Printify account…");
    try{
      const data=await api("shops");
      text($("connection"),data.shops.length?"Printify authenticated. "+data.shops.length+" shop(s) returned. Select the store intended for AmatexGlobal.":"Printify authenticated, but no shops returned. Create an API shop in Printify first.");
      $("shops").replaceChildren(new Option("Choose a shop",""),...data.shops.map(s=>new Option(s.title+" · "+s.salesChannel+" (#"+s.id+")",String(s.id))));
      $("shops").disabled=!data.shops.length;
    }catch(e){text($("connection"),e.message);$("shops").replaceChildren(new Option("Connection unavailable",""));}
    finally{$("test").disabled=false;}
  }
  async function loadProducts(nextPage){
    const shop=$("shops").value;if(!shop)return;
    selected=shop;$("load").disabled=$("prev").disabled=$("next").disabled=$("shops").disabled=$("test").disabled=true;
    $("products").replaceChildren();text($("page"),"");text($("product-status"),"Loading products…");
    try{
      const data=await api("products?"+new URLSearchParams({shopId:shop,page:String(nextPage)}));
      if(selected!==shop)return;
      page=data.page;lastPage=data.lastPage;
      $("products").replaceChildren(...data.products.map(p=>makeCard(p)));
      text($("product-status"),(data.products.length?"Found "+data.products.length+" product(s) on this page.":"No eligible source products on this page.")+(data.skipped?" "+data.skipped+" incomplete product(s) omitted.":""));
      text($("page"),"Page "+page+" of "+lastPage);
      $("prev").disabled=page<=1;$("next").disabled=page>=lastPage;
    }catch(e){text($("product-status"),e.message);}
    finally{$("shops").disabled=$("test").disabled=false;$("load").disabled=!$("shops").value;}
  }
  $("test").addEventListener("click",connect);
  $("shops").addEventListener("change",()=>{$("load").disabled=!$("shops").value;$("products").replaceChildren();text($("page"),"");text($("product-status"),"");$("next").disabled=$("prev").disabled=true;});
  $("load").addEventListener("click",()=>loadProducts(1));$("prev").addEventListener("click",()=>loadProducts(page-1));$("next").addEventListener("click",()=>loadProducts(page+1));$("refresh").addEventListener("click",loadDrafts);
  loadDrafts().then(()=>{if(authorized)text($("status"),"Administrator access verified. Private Printify draft workflow ready.");});
})();
