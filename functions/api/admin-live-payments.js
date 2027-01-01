import {findSessionMember} from "../_lib/auth.js";
import {handleLive} from "../_lib/live-payments.js";
export async function onRequest({request,env}){
  let member;try{
    if(env.DB){const m=await findSessionMember(request,env.DB);if(m?.role==="admin"&&String(m.email).toLowerCase()===String(env.ADMIN_EMAIL||"nwakanmaezinne64@gmail.com").toLowerCase())member=m;}
  }catch{}
  return handleLive(request,env,{member,isAdmin:true});
}
