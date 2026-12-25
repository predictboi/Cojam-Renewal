import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import '../src/styles/tokens.css';
import '../src/styles/components.css';
import '../src/styles/app.css';
import '../src/styles/daily.css';
import '../src/styles/upgrade.css';
import '../src/styles/v15.css';
import {useWalletStore} from '../src/wallet/wallet';
import Operations from '../src/screens/Operations';
import MemberSupport from '../src/screens/MemberSupport';

useWalletStore.setState({kind:'privy',ready:true,authenticated:true,address:'fixture',getAccessToken:async()=>'fixture'});
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter>
    {location.pathname==='/support'?<MemberSupport/>:<Operations/>}
  </MemoryRouter></QueryClientProvider>
);
