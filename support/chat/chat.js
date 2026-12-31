const $=id=>document.getElementById(id),api="/api/dropship/support-ai";
const allowedLinks=new Set(["/","/dropship/","/support/","/#academy","/#platforms","https://wa.me/218920828233"]);
let previous=[],busy=false;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
function addMessage(role,text,links=[]){
 const root=$("messages"),bubble=el("article",undefined,"bubble"+(role==="You"?" you":""));
 bubble.append(el("p",role,"bubble-label"),el("p",text,"bubble-content"));
 const safe=links.filter(x=>x&&allowedLinks.has(x.path)&&typeof x.label==="string");
 if(safe.length){const wrap=el("div",undefined,"bubble-links");for(const link of safe){const a=el("a",link.label);a.href=link.path;if(link.path.startsWith("https:")){a.target="_blank";a.rel="noopener noreferrer";}wrap.append(a);}bubble.append(wrap);}
 root.append(bubble);root.scrollTop=root.scrollHeight;
}
const human=[{label:"Private support inbox",path:"/support/"},{label:"WhatsApp",path:"https://wa.me/218920828233"}];
function start(){previous=[];$("messages").replaceChildren();$("question").value="";$("characters").textContent="0 / 500";addMessage("AmatexGlobal customer care","Hello! I’m the automated customer-care assistant. Ask me about AmatexGlobal’s store, services, Academy or how to contact our team. I cannot access your private account or verify payments.");}
function count(){$("characters").textContent=$("question").value.length+" / 500";}
async function status(){
 try{const r=await fetch(api+"/status",{headers:{Accept:"application/json"},cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok)throw Error();
 $("availability").textContent=d.aiConfigured?"AI service configured":"General guidance available";$("availability").classList.toggle("active",d.aiConfigured===true);}
 catch{$("availability").textContent="Connection pending";$("availability").classList.remove("active");}
}
async function send(q){
 q=String(q).trim().slice(0,500);if(!q||busy)return;
 busy=true;const sendButton=$("send");sendButton.disabled=true;$("clear").disabled=true;for(const b of document.querySelectorAll("[data-question]"))b.disabled=true;
 $("question").value="";count();addMessage("You",q);$("chat-status").textContent="Preparing a reply…";
 try{
  const response=await fetch(api,{method:"POST",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({question:q,previous})});
  const data=await response.json();if(!response.ok||data.ok!==true||typeof data.reply!=="string")throw Error(data.error||"Chat service unavailable.");
  addMessage(data.mode==="ai"?"AmatexGlobal AI":data.mode==="unavailable"||data.mode==="limit"?"Service notice":"AmatexGlobal guidance",data.reply,data.links||[]);
  // Only model-processed questions are kept for the next reply, so contact or
  // payment details rejected by the server are never re-sent as history.
  if(data.mode==="ai")previous=[...previous,q].slice(-2);
  if(data.mode==="ai"){$("availability").textContent="AI online";$("availability").classList.add("active");}
  else if(data.mode==="unavailable"||data.mode==="limit"){$("availability").textContent=data.mode==="limit"?"AI usage limit reached":"AI temporarily unavailable";$("availability").classList.remove("active");}
  $("chat-status").textContent="AI answers may be incorrect. Do not share personal, security or payment details.";
 }catch(e){addMessage("Service notice","The chat service could not respond. Please use the private customer inbox or WhatsApp.",human);$("availability").textContent="Chat connection unavailable";$("availability").classList.remove("active");$("chat-status").textContent="Please try again later.";}
 finally{busy=false;sendButton.disabled=false;$("clear").disabled=false;for(const b of document.querySelectorAll("[data-question]"))b.disabled=false;$("question").focus();}
}
$("question").addEventListener("input",count);
$("chat-form").addEventListener("submit",e=>{e.preventDefault();send($("question").value);});
$("clear").addEventListener("click",()=>{if(busy)return;start();status();});
for(const b of document.querySelectorAll("[data-question]"))b.addEventListener("click",()=>send(b.dataset.question));
start();status();
