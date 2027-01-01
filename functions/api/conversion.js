import {json,requireDatabase,findSessionMember} from "../_lib/auth.js";
const DAY=86400000;
export async function onRequest({request,env}){
 if(request.method!=="GET")return json({error:"Method not allowed."},405,{Allow:"GET"});
 try{
  const db=requireDatabase(env),m=await findSessionMember(request,db);
  if(!m)return json({error:"Sign in with your owner account."},401);
  if(m.role!=="admin"||String(m.email).toLowerCase()!==String(env.ADMIN_EMAIL||"nwakanmaezinne64@gmail.com").toLowerCase())return json({error:"Owner access required."},403);
  const days=Number(new URL(request.url).searchParams.get("days")||30);
  if(![1,7,30,90].includes(days))return json({error:"Invalid period."},400);
  const since=new Date(Date.now()-(days-1)*DAY).toISOString().slice(0,10),start=Date.parse(since+"T00:00:00Z");
  await db.prepare("CREATE TABLE IF NOT EXISTS ag_conversion_daily (day TEXT NOT NULL,stage TEXT NOT NULL,n INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,stage))").run();
  let analytics=null,engagement=null,registrations=null,orders=null,payments=null;
  try{analytics=await db.prepare("SELECT COALESCE(SUM(views),0) views,COALESCE(SUM(sessions),0) sessions,COALESCE(SUM(CASE WHEN section IN ('Store','Product catalogue','Product detail') THEN views ELSE 0 END),0) store_views FROM ag_insights_daily WHERE day>=?").bind(since).first();}catch{}
  try{engagement=await db.prepare("SELECT COALESCE(SUM(CASE WHEN stage='cart_added' THEN n ELSE 0 END),0) carts,COALESCE(SUM(CASE WHEN stage='checkout_started' THEN n ELSE 0 END),0) checkouts FROM ag_conversion_daily WHERE day>=?").bind(since).first();}catch{}
  try{registrations=await db.prepare("SELECT COUNT(*) AS total FROM members WHERE role='member' AND created_at>=?").bind(new Date(start).toISOString()).first();}catch{}
  const store=env.STORE_DB;
  if(store){
   try{orders=await store.prepare("SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END),0) cancelled,COALESCE(SUM(CASE WHEN status='fulfilled' THEN 1 ELSE 0 END),0) fulfilled FROM cj_order_requests WHERE created_at>=?").bind(start).first();}catch{}
   try{payments=await store.prepare("SELECT COUNT(*) orders,COUNT(DISTINCT member_id) buyers,COALESCE(SUM(total_minor),0) gross_minor FROM cj_live_payments WHERE status='paid' AND paypal_status='COMPLETED' AND capture_id IS NOT NULL AND capture_id<>'' AND verified_at IS NOT NULL AND paid_at>=?").bind(start).first();}catch{}
  }
  let paymentEnabled=null;try{if(store){const c=await store.prepare("SELECT enabled FROM cj_live_config WHERE id=1").first();paymentEnabled=Boolean(c?.enabled&&String(env.PAYPAL_ENV||"live").toLowerCase()==="live"&&env.PAYPAL_CLIENT_ID&&env.PAYPAL_CLIENT_SECRET);}}catch{}
  return json({ok:true,since,analytics,engagement,registrations,orders,payments,paymentEnabled});
 }catch{return json({error:"Conversion report unavailable. Please refresh."},503);}
}