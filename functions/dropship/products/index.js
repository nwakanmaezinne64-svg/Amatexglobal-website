import { directoryPage, catalogueFetcher } from "../../_lib/store-seo.js";
export const onRequestGet=({request,env})=>directoryPage(request,catalogueFetcher(env));
