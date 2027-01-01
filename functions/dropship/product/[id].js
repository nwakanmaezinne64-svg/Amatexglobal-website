import { productPage } from "../../_lib/store-seo.js";
export const onRequestGet=({params})=>productPage(params.id);
