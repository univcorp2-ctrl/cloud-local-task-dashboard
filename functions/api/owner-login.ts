import {propertyLoginPage} from '../_lib/property-login';
import {ownerView} from '../_lib/owner-login-target';

export const onRequestGet:PagesFunction=({request})=>{
 const url=new URL(request.url);
 return propertyLoginPage({requestUrl:url,controlCenterView:ownerView(url.searchParams.get('view'))});
};
