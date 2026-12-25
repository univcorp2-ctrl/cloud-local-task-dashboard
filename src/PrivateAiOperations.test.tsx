import {cleanup,render,screen,fireEvent} from '@testing-library/react';
import {afterEach,it,expect,vi} from 'vitest';
import PrivateAiOperations from './PrivateAiOperations';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('anonymous response exposes no destination; offers existing owner login',async()=>{
 const login=vi.fn();
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{}',{status:401})));
 render(<PrivateAiOperations onConnect={login}/>);
 fireEvent.click(await screen.findByRole('button',{name:'本人ログインして全AI運用を開く'}));
 expect(login).toHaveBeenCalledOnce();
 expect(screen.queryByRole('link')).not.toBeInTheDocument();
});
it('authorized response exposes only a safe authenticated destination without a referrer',async()=>{
 const url='https://test-operations.example.chatgpt.site/dispatch/';
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({state:'available',url})));
 render(<PrivateAiOperations onConnect={()=>{}}/>);
 const link=await screen.findByRole('link',{name:/全AI運用を開く/});
 expect(link).toHaveAttribute('href',url);
 expect(link).toHaveAttribute('rel','noopener noreferrer');
});
