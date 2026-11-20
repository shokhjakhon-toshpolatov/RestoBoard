import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Home from './pages/Home'
import Login from './pages/Login'
import { RequireRole } from './auth'
import { t } from './i18n'

const Kitchen = lazy(() => import('./pages/Kitchen'))
const OrderPage = lazy(() => import('./pages/order/OrderPage'))
const Tracker = lazy(() => import('./pages/order/Tracker').then(m => ({ default: m.Tracker })))
const OnlinePage = lazy(() => import('./pages/online/OnlinePage'))
const Checkout = lazy(() => import('./pages/online/Checkout'))
const Account = lazy(() => import('./pages/online/Account'))
const Pay = lazy(() => import('./pages/online/Pay'))
const Shell = lazy(() => import('./pages/manage/Shell'))
const Overview = lazy(() => import('./pages/manage/Overview'))
const Orders = lazy(() => import('./pages/manage/Orders'))
const MenuPage = lazy(() => import('./pages/manage/Menu'))
const Ingredients = lazy(() => import('./pages/manage/Stock').then(m => ({ default: m.Ingredients })))
const Batches = lazy(() => import('./pages/manage/Stock').then(m => ({ default: m.Batches })))
const Movements = lazy(() => import('./pages/manage/Stock').then(m => ({ default: m.Movements })))
const SessionsPage = lazy(() => import('./pages/manage/Sessions'))
const Suppliers = lazy(() => import('./pages/manage/Procurement').then(m => ({ default: m.Suppliers })))
const PurchaseOrders = lazy(() => import('./pages/manage/Procurement').then(m => ({ default: m.PurchaseOrders })))
const StockCounts = lazy(() => import('./pages/manage/Procurement').then(m => ({ default: m.StockCounts })))
const ReportsPage = lazy(() => import('./pages/manage/Reports'))
const TablesPage = lazy(() => import('./pages/manage/Tables'))
const Assistant = lazy(() => import('./pages/manage/Assistant'))
const SettingsPage = lazy(() => import('./pages/manage/Settings'))

export default function App() {
  return (
    <Suspense fallback={<div className="state">{t('common:loading')}</div>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/order" element={<OrderPage />} />
        <Route path="/order/track/:id" element={<Tracker base="/order" />} />
        <Route path="/online" element={<OnlinePage />} />
        <Route path="/online/checkout" element={<Checkout />} />
        <Route path="/online/track/:id" element={<Tracker base="/online" />} />
        <Route path="/online/account" element={<Account />} />
        <Route path="/online/pay/:id" element={<Pay />} />
        <Route path="/kitchen" element={<RequireRole roles={['kitchen', 'manager']}><Kitchen /></RequireRole>} />
        <Route path="/manage" element={<RequireRole roles={['manager']}><Shell /></RequireRole>}>
          <Route index element={<Overview />} />
          <Route path="orders" element={<Orders />} />
          <Route path="menu" element={<MenuPage />} />
          <Route path="ingredients" element={<Ingredients />} />
          <Route path="batches" element={<Batches />} />
          <Route path="movements" element={<Movements />} />
          <Route path="sessions" element={<SessionsPage />} />
          <Route path="suppliers" element={<Suppliers />} />
          <Route path="purchase-orders" element={<PurchaseOrders />} />
          <Route path="stock-counts" element={<StockCounts />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="tables" element={<TablesPage />} />
          <Route path="assistant" element={<Assistant />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}
