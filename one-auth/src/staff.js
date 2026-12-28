const COOKIE="__Host-one_session";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
function cookieValue(req,name){for(const p of (req.headers.get("Cookie")||"").split(";")){const i=p.indexOf("=");if(i>0&&p.slice(0,i).trim()===name)return p.slice(i+1).trim();}return null;}
async function digest(v){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v));let s="";for(const x of new Uint8Array(b))s+=String.fromCharCode(x);return btoa(s).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
async function currentUser(req,env){const t=cookieValue(req,COOKIE);if(!t)return null;return env.DB.prepare("SELECT u.id,u.email,u.display_name AS name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND s.revoked_at IS NULL AND u.status='active' LIMIT 1").bind(await digest(t),Math.floor(Date.now()/1000)).first();}
export async function handleStaffRequest(req,env,url){
 if(!env.DB)return json({error:"staff_database_unavailable"},503);
 if(req.method!=="GET"&&req.method!=="POST")return json({error:"method_not_allowed"},405);
 const origin=req.headers.get("Origin");if(req.method==="POST"&&origin&&origin!==(env.APP_ORIGIN||url.origin))return json({error:"origin_rejected"},403);
 const user=await currentUser(req,env);if(!user)return json({error:"sign_in_required"},401);
 const owner=Boolean(env.ADMIN_EMAIL)&&user.email.toLowerCase()===env.ADMIN_EMAIL.toLowerCase();
 const rows=await env.DB.prepare("SELECT a.role_id,r.title,r.department,r.rank FROM staff_assignments a JOIN staff_roles r ON r.id=a.role_id WHERE a.user_id=? AND a.status='active'").bind(user.id).all();
 const assignments=rows.results||[];
 const coadmin=assignments.some(x=>x.role_id==="administration-1");
 if(!owner&&!coadmin)return json({error:"staff_admin_access_required"},403);
 if(req.method==="GET"){
  const [positions,people]=await Promise.all([
   env.DB.prepare("SELECT id,department,department_name,title,position_no,rank FROM staff_roles ORDER BY position_no").all(),
   env.DB.prepare("SELECT u.id AS user_id,u.email,u.display_name,a.id AS assignment_id,a.role_id,r.title,r.department,r.department_name,a.status,a.appointed_at FROM users u LEFT JOIN staff_assignments a ON a.user_id=u.id AND a.status='active' LEFT JOIN staff_roles r ON r.id=a.role_id ORDER BY u.created_at DESC LIMIT 300").all()
  ]);
  return json({ok:true,viewer:{email:user.email,owner,coadmin},positions:positions.results||[],members:people.results||[]});
 }
 let body;try{body=await req.json();}catch{return json({error:"invalid_json"},400);}
 const action=String(body.action||"assign");
 const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
 if(!email||email.length>254||!email.includes("@"))return json({error:"valid_member_email_required"},400);
 const target=await env.DB.prepare("SELECT id,email FROM users WHERE email=? AND status='active'").bind(email).first();
 if(!target)return json({error:"member_not_found; ask the member to create/sign in to their account first"},404);
 const now=Math.floor(Date.now()/1000);
 if(action==="revoke"){
  const id=String(body.assignmentId||"");
  const assignment=await env.DB.prepare("SELECT a.id,a.role_id,r.rank FROM staff_assignments a JOIN staff_roles r ON r.id=a.role_id WHERE a.id=? AND a.user_id=? AND a.status='active'").bind(id,target.id).first();
  if(!assignment)return json({error:"active_assignment_not_found"},404);
  if(!owner&&(assignment.role_id==="administration-1"||assignment.rank<8))return json({error:"owner_only_action"},403);
  await env.DB.prepare("UPDATE staff_assignments SET status='revoked',revoked_by=?,revoked_at=? WHERE id=?").bind(user.id,now,id).run();
  await env.DB.prepare("INSERT INTO staff_audit_log (id,actor_id,target_user_id,action,role_id,details,created_at) VALUES (?,?,?,?,?,?,?)").bind(crypto.randomUUID(),user.id,target.id,"revoke",assignment.role_id,"Staff appointment revoked",now).run();
  return json({ok:true,message:"Appointment revoked."});
 }
 const roleId=String(body.roleId||"");
 const role=await env.DB.prepare("SELECT id,title,rank FROM staff_roles WHERE id=?").bind(roleId).first();
 if(!role)return json({error:"position_not_found"},404);
 if(!owner&&(roleId==="administration-1"||role.rank<8))return json({error:"owner_approval_required_for_this_position"},403);
 const existing=await env.DB.prepare("SELECT id FROM staff_assignments WHERE user_id=? AND role_id=? AND status='active'").bind(target.id,roleId).first();
 if(existing)return json({error:"member_already_has_this_position"},409);
 const id=crypto.randomUUID();
 await env.DB.prepare("INSERT INTO staff_assignments (id,user_id,role_id,status,appointed_by,appointed_at,notes) VALUES (?,?,?,'active',?,?,?)").bind(id,target.id,roleId,user.id,now,String(body.notes||"").slice(0,500)||null).run();
 await env.DB.prepare("INSERT INTO staff_audit_log (id,actor_id,target_user_id,action,role_id,details,created_at) VALUES (?,?,?,?,?,?,?)").bind(crypto.randomUUID(),user.id,target.id,"appoint",roleId,"Appointment created",now).run();
 return json({ok:true,assignmentId:id,message:"Position assigned."},201);
}