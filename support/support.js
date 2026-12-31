const $=id=>document.getElementById(id);
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const api="/api/support";
let account=null,thread=null,offset=0,query="",mode="login",version=0,refreshing=false,sending=false,history=[],hasOlder=false;
const drafts=new Map(),attempts=new Map();
const time=t=>new Date(t).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
function notice(text,error=false){$("notice").textContent=text;$("notice").classList.toggle("error",error);}
async function request(url,options={}){
 const r=await fetch(url,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json","Content-Type":"application/json"},...options});
 const d=await r.json().catch(()=>null);
 if(!r.ok||!d){const e=new Error(d?.error||"Messaging service unavailable.");e.status=r.status;throw e;}return d;
}
function authMode(next){
 mode=next;const register=next==="register",form=$("auth-form");$("name-label").hidden=!register;form.elements.fullName.required=register;form.elements.password.minLength=register?12:1;form.elements.password.autocomplete=register?"new-password":"current-password";$("login-mode").classList.toggle("selected",!register);$("register-mode").classList.toggle("selected",register);$("auth-submit").textContent=register?"Create customer account":"Sign in";
}
function signedOut(message="Sign in to open your private inbox."){
 version++;account=null;thread=null;history=[];drafts.clear();attempts.clear();$("auth").hidden=false;$("desk").hidden=true;$("logout").hidden=true;$("refresh").hidden=true;$("inbox").hidden=true;$("compose").hidden=true;$("heading").textContent="Customer support";$("subtitle").textContent="Speak privately with the AmatexGlobal team.";$("thread-list").replaceChildren();$("messages").replaceChildren();$("message").value="";notice(message);
}
function setDraft(){if(thread){drafts.set(thread.id,$("message").value);}count();}
function count(){$("count").textContent=$("message").value.length+" / 2000";}
function renderMessages({scrollBottom=false,prepend=false}={}){
 const root=$("messages"),oldHeight=root.scrollHeight,oldTop=root.scrollTop,nearBottom=oldHeight-oldTop-root.clientHeight<100;
 const frag=document.createDocumentFragment();
 for(const m of history){
  const mine=m.role===account.role,bubble=make("article",undefined,"message"+(mine?" mine":""));
  const info=make("div",undefined,"message-info");info.append(make("span",mine?"You":m.role==="admin"?"AmatexGlobal team":thread.name),make("time",time(m.createdAt)));bubble.append(info,make("p",m.text));frag.append(bubble);
 }
 root.replaceChildren(frag);$("empty").hidden=history.length>0;$("empty").textContent=thread?"No messages yet. Start the conversation.":"Choose a customer from the inbox.";
 $("older").hidden=!thread||!hasOlder;
 if(prepend)root.scrollTop=oldTop+root.scrollHeight-oldHeight;else if(scrollBottom||nearBottom)root.scrollTop=root.scrollHeight;else root.scrollTop=oldTop;
}
function showThread(customer){
 setDraft();thread=customer;version++;history=[];hasOlder=false;
 $("thread-title").textContent=account.role==="admin"?customer.name:"AmatexGlobal team";
 $("thread-subtitle").textContent=account.role==="admin"?(customer.email||"Customer account"):"Private conversation";
 $("avatar").textContent=(account.role==="admin"?customer.name:"AmatexGlobal").slice(0,1).toUpperCase();
 $("chat-state").textContent=customer.status==="active"?"Private inbox":"Inactive account";$("compose").hidden=customer.status!=="active";
 $("message").value=drafts.get(customer.id)||"";count();renderMessages({scrollBottom:true});
 for(const b of $("thread-list").querySelectorAll("button[data-thread]"))b.setAttribute("aria-current",String(b.dataset.thread===customer.id));
}
async function loadThread({older=false,first=false}={}){
 if(!thread)return;
 const stamp=version,id=thread.id;
 const params=new URLSearchParams({thread:id});if(older&&history.length){params.set("beforeTime",String(history[0].createdAt));params.set("beforeId",history[0].id);}
 const data=await request(api+"?"+params);
 if(stamp!==version||thread?.id!==id)return;
 const map=new Map(history.map(m=>[m.id,m]));for(const m of data.messages)map.set(m.id,m);
 const next=[...map.values()].sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id));
 const changed=next.length!==history.length||next.at(-1)?.id!==history.at(-1)?.id;
 history=next.length>1000?next.slice(-1000):next; // Keep database history intact; fetch older again after reopening.
 if(older||first||history.length<=100)hasOlder=data.hasOlder;
 thread={...thread,...data.thread};$("compose").hidden=thread.status!=="active";
 if(changed||first||older)renderMessages({scrollBottom:first,prepend:older});
}
function renderInbox(data){
 const root=$("thread-list");root.replaceChildren();
 if(!data.threads.length)root.append(make("p",query?"No matching conversations.":"No customer messages yet.","empty"));
 for(const t of data.threads){
  const b=make("button",undefined,"thread-button");b.type="button";b.dataset.thread=t.id;b.setAttribute("aria-current",String(thread?.id===t.id));
  const top=make("div",undefined,"thread-top");top.append(make("span",t.name,"thread-name"));if(t.lastRole==="member")top.append(make("span","Awaiting reply","waiting"));
  b.append(top,make("div",t.lastText,"thread-preview"),make("div",time(t.updatedAt),"muted"));
  b.addEventListener("click",async()=>{if(sending)return;showThread(t);try{await loadThread({first:true});notice("Customer conversation opened.");}catch(e){handleError(e);}});root.append(b);
 }
 $("prev").disabled=offset===0;$("next").disabled=!data.hasMore;
}
async function loadInbox(){
 const ticket=version,requestedOffset=offset,requestedQuery=query;
 const data=await request(api+"?"+new URLSearchParams({view:"inbox",offset:String(offset),q:query}));
 if(ticket!==version||requestedOffset!==offset||requestedQuery!==query)return;
 renderInbox(data);
}
function handleError(e){if(e.status===401){signedOut("Your session ended. Sign in again.");return;}notice(e.message,true);}
async function showAccount(data){
 version++;account=data.account;$("auth").hidden=true;$("desk").hidden=false;$("logout").hidden=false;$("refresh").hidden=false;
 const admin=account.role==="admin";$("desk").classList.toggle("admin",admin);$("inbox").hidden=!admin;
 $("heading").textContent=admin?"Customer inbox":"Customer support";$("subtitle").textContent=admin?"Manage private customer conversations.":"Signed in as "+account.name+".";
 if(admin){thread=null;history=[];$("thread-title").textContent="Select a customer";$("thread-subtitle").textContent="Messages appear when a conversation is opened.";$("avatar").textContent="A";$("compose").hidden=true;$("chat-state").textContent="Administrator";renderMessages();await loadInbox();}
 else{const topic=(new URLSearchParams(location.search).get("topic")||"").trim().slice(0,100);if(topic&&!drafts.has(account.id))drafts.set(account.id,"Enquiry: "+topic+"\n");showThread({id:account.id,name:account.name,status:"active"});await loadThread({first:true});}
 notice("Signed in. Messages refresh every 20 seconds while this page is open.");
}
async function init(){
 try{await showAccount(await request(api+"?view=account"));}catch(e){if(e.status===401)signedOut();else{signedOut("Messaging unavailable. You can try signing in again.");notice(e.message,true);}}
}
async function refresh(){
 if(refreshing||!account||sending)return;refreshing=true;
 const stamp=version;
 try{if(account.role==="admin")await loadInbox();if(stamp===version&&thread)await loadThread();if(stamp===version)notice("Up to date · "+new Date().toLocaleTimeString());}catch(e){if(stamp===version)handleError(e);}finally{refreshing=false;}
}
$("login-mode").addEventListener("click",()=>authMode("login"));$("register-mode").addEventListener("click",()=>authMode("register"));
$("auth-form").addEventListener("submit",async e=>{
 e.preventDefault();const form=e.currentTarget,button=$("auth-submit");if(button.disabled)return;
 button.disabled=true;const pwd=form.elements.password;
 try{const data={email:form.elements.email.value.trim(),password:pwd.value};if(mode==="register")data.fullName=form.elements.fullName.value.trim();
  await request(mode==="register"?"/api/register":"/api/login",{method:"POST",body:JSON.stringify(data)});pwd.value="";await showAccount(await request(api+"?view=account"));
 }catch(error){notice(error.message,true);}finally{pwd.value="";button.disabled=false;}
});
$("logout").addEventListener("click",async()=>{try{await request("/api/logout",{method:"POST",body:"{}"});signedOut();}catch(e){handleError(e);}});
$("refresh").addEventListener("click",refresh);
$("message").addEventListener("input",setDraft);
$("older").addEventListener("click",async()=>{const b=$("older");b.disabled=true;try{await loadThread({older:true});}catch(e){handleError(e);}finally{b.disabled=false;}});
$("compose").addEventListener("submit",async e=>{
 e.preventDefault();if(!thread||!account||sending)return;
 const text=$("message").value.trim(),id=thread.id,stamp=version;if(!text)return;
 let attempt=attempts.get(id);if(!attempt||attempt.text!==text){attempt={text,requestId:crypto.randomUUID()};attempts.set(id,attempt);}
 sending=true;$("send").disabled=true;notice("Sending message…");
 try{
  const data=await request(api,{method:"POST",body:JSON.stringify({thread:id,text,requestId:attempt.requestId})});
  if(stamp!==version||thread?.id!==id)return;
  if(!history.some(m=>m.id===data.message.id)){history.push(data.message);history.sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id));}
  if($("message").value.trim()===text){$("message").value="";drafts.delete(id);}else setDraft();
  attempts.delete(id);count();renderMessages({scrollBottom:true});notice("Message sent.");
  if(account.role==="admin")await loadInbox();
 }catch(e){if(stamp===version)handleError(e);}finally{sending=false;$("send").disabled=false;}
});
let debounce;
$("search").addEventListener("input",()=>{clearTimeout(debounce);debounce=setTimeout(async()=>{query=$("search").value.trim();offset=0;try{await loadInbox();}catch(e){handleError(e);}},250);});
$("prev").addEventListener("click",async()=>{offset=Math.max(0,offset-50);try{await loadInbox();}catch(e){handleError(e);}});
$("next").addEventListener("click",async()=>{offset+=50;try{await loadInbox();}catch(e){handleError(e);}});
setInterval(()=>{if(!document.hidden)refresh();},20000);window.addEventListener("focus",()=>{if(account)refresh();else init();});authMode("login");init();
