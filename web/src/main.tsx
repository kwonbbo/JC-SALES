import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './lib/auth';
import { AppShell } from './components/AppShell';
import { Login } from './pages/Login';
import { SalesBoard } from './pages/SalesBoard';
import { Activities } from './pages/Activities';
import { Calendar } from './pages/Calendar';
import { Privacy } from './pages/Privacy';
import { Journal } from './pages/Journal';
import { Docs } from './pages/Docs';
import { Logistics } from './pages/Logistics';
import { Revenue } from './pages/Revenue';
import { Settings } from './pages/Settings';
import { Erp } from './pages/Erp';
import { Master } from './pages/Master';
import { Orders } from './pages/Orders';
import { Account } from './pages/Account';
import { Search, Items } from './pages/Search';
import { Margin } from './pages/Margin';
import './styles/tokens.css';
import './styles/base.css';

document.documentElement.dataset.theme = localStorage.getItem('jc-theme') === 'dark' ? 'dark' : 'light';
const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, refetchOnWindowFocus: true, retry: 1 } } });

function Gate() {
  const { loading, session, allowed, email } = useAuth();
  if (window.location.pathname === '/privacy') return <Privacy />;   // 로그인 없이 보이는 페이지
  if (loading) return <div className="login"><div className="cap">불러오는 중…</div></div>;
  if (!session) return <Login />;
  if (!allowed) return <Login denied email={email} />;
  return <Routes>
    <Route element={<AppShell />}>
      <Route index element={<Navigate to="/sales" replace />} />
      <Route path="/sales" element={<SalesBoard />} />
      <Route path="/activities" element={<Activities />} />
      <Route path="/calendar" element={<Calendar />} />
      <Route path="/journal" element={<Journal />} />
      <Route path="/docs" element={<Docs />} />
      <Route path="/logistics" element={<Logistics />} />
      <Route path="/revenue" element={<Revenue />} />
      <Route path="/margin" element={<Margin />} />
      <Route path="/search" element={<Search />} />
      <Route path="/items" element={<Items />} />
      <Route path="/account" element={<Account />} />
      <Route path="/orders" element={<Orders />} />
      <Route path="/master" element={<Master />} />
      <Route path="/erp" element={<Erp />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="*" element={<Navigate to="/sales" replace />} />
    </Route>
  </Routes>;
}

createRoot(document.getElementById('root')!).render(<StrictMode>
  <QueryClientProvider client={qc}><AuthProvider><BrowserRouter><Gate /></BrowserRouter></AuthProvider></QueryClientProvider>
</StrictMode>);
