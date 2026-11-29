import {googleStart,type GoogleEnv} from '../../_lib/google-owner';
export const onRequestGet:PagesFunction<GoogleEnv>=({request,env})=>googleStart(request,env);
