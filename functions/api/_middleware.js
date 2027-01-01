import { guardApi } from "../_lib/security.js";
export const onRequest=({request,env,next})=>guardApi(request,env,()=>next());
