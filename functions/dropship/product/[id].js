import { productPage, catalogueFetcher } from "../../_lib/store-seo.js";
export const onRequestGet=({params,env})=>productPage(params.id,catalogueFetcher(env));
