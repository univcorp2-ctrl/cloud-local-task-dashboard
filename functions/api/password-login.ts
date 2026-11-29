import {passwordLogin,type PasswordEnv} from '../_lib/password-owner';
export const onRequestPost:PagesFunction<PasswordEnv>=({request,env})=>passwordLogin(request,env);
