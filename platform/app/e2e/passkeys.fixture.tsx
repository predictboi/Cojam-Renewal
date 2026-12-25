// Browser-only test host, outside all build entry points. Use only loopback.
import {useState} from 'react';
import {requestPasskey} from '../src/wallet/returnLogin';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {LoginOptions} from '../src/wallet/LoginOptions';
import {PasskeySettings} from '../src/wallet/PasskeySettings';
import {passkeyManager} from '../src/wallet/passkeys';
import {useWalletStore} from '../src/wallet/wallet';
import {SheetRoot,Toasts} from '../src/ui/kit';
import '../src/styles/tokens.css';
import '../src/styles/components.css';
import '../src/styles/app.css';
import '../src/styles/daily.css';
import '../src/styles/header.css';

if(location.origin!=='http://localhost:4127') throw Error('Test origin only');
const operations:string[]=[];
Object.assign(window,{operations});
const user={id:'test',linkedAccounts:[] as import('@privy-io/react-auth').User['linkedAccounts']};
const challenge=()=>crypto.getRandomValues(new Uint8Array(32));
const manager=()=>passkeyManager(user.linkedAccounts,true,()=>useWalletStore.getState().authenticated,
  async()=>{
    const credential=await navigator.credentials.create({publicKey:{
      rp:{name:'Local test'}, user:{id:challenge(),name:'test',displayName:'Test'},
      challenge:challenge(),pubKeyCredParams:[{type:'public-key',alg:-7}],
      authenticatorSelection:{userVerification:'required',residentKey:'required'}
    }});
    if(!credential)throw Error();
    user.linkedAccounts.push({type:'passkey',credentialId:credential.id,firstVerifiedAt:new Date(),
      latestVerifiedAt:new Date(),enrolledInMfa:false,authenticatorName:'Test device'});
    operations.push('link');
    useWalletStore.setState({passkeys:manager()});
  },
  async id=>{
    user.linkedAccounts=user.linkedAccounts.filter(a=>a.type!=='passkey'||a.credentialId!==id);
    operations.push('unlink');
    useWalletStore.setState({passkeys:manager()});
    return user;
  },user.id);
useWalletStore.setState({
  kind:'privy',ready:true,authenticated:true,address:'0x1',passkeys:manager(),
  loginPasskey:async()=>{
    if(!operations.includes('cancel')){
      operations.push('cancel');
      throw new DOMException('','NotAllowedError');
    }
    const c=await navigator.credentials.get({publicKey:{challenge:challenge(),userVerification:'required'}});
    if(!c||!user.linkedAccounts.some(a=>a.type==='passkey'&&a.credentialId===c.id))throw Error();
    operations.push('login');
  }
});
function Example() {
  const [open,setOpen]=useState(false);
  const authed=useWalletStore(s=>s.authenticated);
  return <>
    <main className="app" style={{padding:16}}>
      {authed?<section className="sec"><PasskeySettings/><button id="signout" onClick={()=>useWalletStore.setState({authenticated:false})}>Test sign out</button></section>
        :!open?<button id="start" onClick={event=>{requestPasskey(event);setOpen(true)}}>Sign in</button>
        :<><button id="back" onClick={()=>setOpen(false)}>Back</button><LoginOptions disabled={false} onBusy={()=>{}} onSuccess={()=>{setOpen(false);useWalletStore.setState({authenticated:true})}}/></>}
    </main>
    <SheetRoot/><Toasts/>
  </>;
}
createRoot(document.getElementById('root')!).render(<BrowserRouter><Example/></BrowserRouter>);
