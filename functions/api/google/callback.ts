import {googleCallback,type GoogleEnv} from '../../_lib/google-owner';
export const onRequestGet:PagesFunction<GoogleEnv>=({request,env})=>googleCallback(request,env);
