import {findSessionMember,json} from "../_lib/auth.js";
import {handleLive} from "../_lib/live-payments.js";
export async function onRequest({request,env}){
  let member;try{if(env.DB)member=await findSessionMember(request,env.DB);}catch{}
  return handleLive(request,env,{member,isAdmin:false});
}
