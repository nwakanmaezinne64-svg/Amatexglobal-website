import {verifyForFulfilment} from "../_lib/live-payments.js";
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
export async function onRequest({request,env}){
  try{
    if(request.method!=="POST"||new URL(request.url).origin!=="https://amatexglobal.com"||!env.STORE_DB)return json({ok:false},403);
    const declared=Number(request.headers.get("Content-Length")||0);if(declared>512)return json({ok:false},413);
    const raw=await request.text();if(raw.length>512)return json({ok:false},413);
    const signature=request.headers.get("X-CJ-Bridge")||"";
    if(!/^[0-9a-f]{64}$/.test(signature))return json({ok:false},403);
    const {orderId,ts}=JSON.parse(raw);
    if(typeof ts!=="number"||Math.abs(Date.now()-ts)>60000||!(/^[0-9a-f-]{36}$/i.test(orderId)))return json({ok:false},403);
    const c=await env.STORE_DB.prepare("SELECT enabled,bridge_key FROM cj_fulfilment_config WHERE id=1").first();
    if(!c?.enabled||!(/^[0-9a-f]{64}$/.test(c.bridge_key)))return json({ok:false},403);
    const bytes=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
    const key=await crypto.subtle.importKey("raw",bytes(c.bridge_key),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    if(!await crypto.subtle.verify("HMAC",key,bytes(signature),new TextEncoder().encode(raw)))return json({ok:false},403);
    return json({ok:true,paid:await verifyForFulfilment(env,orderId)});
  }catch{return json({ok:false},503);}
}
