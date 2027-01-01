import { findSessionMember } from "../_lib/auth.js";
import { handleSecurity } from "../_lib/security.js";
export const onRequest=({request,env})=>handleSecurity(request,env,async(req,e)=>{
  try{
    const m=await findSessionMember(req,e.DB);
    const owner=String(e.ADMIN_EMAIL||"nwakanmaezinne64@gmail.com").toLowerCase();
    return m?.role==="admin"&&String(m.email||"").toLowerCase()===owner?m:null;
  }catch{return null;}
});
