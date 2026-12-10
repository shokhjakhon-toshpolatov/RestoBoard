import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Landing from './pages/landing/Landing'
import Login from './pages/Login'
import { RequireRole } from './auth'
import { FinanceHub, InteractionsHub, InventoryHub, MenuHub, OrdersHub, PurchasingHub, SettingsHub } from './components/shell/Hub'
import { t } from './i18n'
import PageScrollbar from './components/ui/PageScrollbar'

const Kitchen = lazy(() => import('./pages/Kitchen'))
const KitchenStock = lazy(() => import('./pages/KitchenStock'))
const CourierApp = lazy(() => import('./pages/courier/CourierApp'))
const CourierRegister = lazy(() => import('./pages/courier/Register'))
const WaiterApp = lazy(() => import('./pages/waiter/WaiterApp'))
const WaiterRegister = lazy(() => import('./pages/waiter/Register'))
const StaffPage = lazy(() => import('./pages/manage/Staff'))
const OrderPage = lazy(() => import('./pages/order/OrderPage'))
const Tracker = lazy(() => import('./pages/order/Tracker').then(m => ({ default: m.Tracker })))
const OnlinePage = lazy(() => import('./pages/online/OnlinePage'))
const Checkout = lazy(() => import('./pages/online/Checkout'))
const Account = lazy(() => import('./pages/online/Account'))
const Pay = lazy(() => import('./pages/online/Pay'))
// customer ordering v2
const DineInShop = lazy(() => import('./shop/pages').then(m => ({ default: m.DineInShop })))
const OnlineShop = lazy(() => import('./shop/pages').then(m => ({ default: m.OnlineShop })))
const Tracking = lazy(() => import('./shop/Tracking').then(m => ({ default: m.Tracking })))
const CheckoutV2 = lazy(() => import('./shop/Checkout').then(m => ({ default: m.Checkout })))
const PayV2 = lazy(() => import('./shop/Checkout').then(m => ({ default: m.Pay })))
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
const FinanceOverview = lazy(() => import('./pages/manage/Finance').then(m => ({ default: m.FinanceOverview })))
const FinanceExpenses = lazy(() => import('./pages/manage/Finance').then(m => ({ default: m.FinanceExpenses })))
const FinanceCashup = lazy(() => import('./pages/manage/Finance').then(m => ({ default: m.FinanceCashup })))
const FinanceBudgets = lazy(() => import('./pages/manage/Finance').then(m => ({ default: m.FinanceBudgets })))
const TablesPage = lazy(() => import('./pages/manage/Tables'))
const Assistant = lazy(() => import('./pages/manage/Assistant'))
const SettingsPage = lazy(() => import('./pages/manage/Settings'))
const PromosPage = lazy(() => import('./pages/manage/Promos'))
const Complaints = lazy(() => import('./pages/manage/Interactions').then(m => ({ default: m.Complaints })))
const ChatArchive = lazy(() => import('./pages/manage/Interactions').then(m => ({ default: m.ChatArchive })))

export default function App() {
  return (
    <>
    <PageScrollbar />
    <Suspense fallback={<div className="state">{t('common:loading')}</div>}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/start" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<Login />} />
        <Route path="/order" element={<DineInShop />} />
        <Route path="/order/track/:id" element={<Tracking base="/order" />} />
        <Route path="/online" element={<OnlineShop />} />
        <Route path="/online/checkout" element={<CheckoutV2 />} />
        <Route path="/online/track/:id" element={<Tracking base="/online" />} />
        <Route path="/online/account" element={<Account />} />
        <Route path="/online/pay/:id" element={<PayV2 />} />
        {/* classic (v1) customer screens, kept for comparison */}
        <Route path="/v1/order" element={<OrderPage />} />
        <Route path="/v1/order/track/:id" element={<Tracker base="/v1/order" />} />
        <Route path="/v1/online" element={<OnlinePage />} />
        <Route path="/v1/online/checkout" element={<Checkout />} />
        <Route path="/v1/online/track/:id" element={<Tracker base="/v1/online" />} />
        <Route path="/v1/online/pay/:id" element={<Pay />} />
        <Route path="/kitchen" element={<RequireRole roles={['kitchen', 'manager']}><Kitchen /></RequireRole>} />
        <Route path="/kitchen/stock" element={<RequireRole roles={['kitchen', 'manager']}><KitchenStock /></RequireRole>} />
        <Route path="/courier/register" element={<CourierRegister />} />
        <Route path="/waiter/register" element={<WaiterRegister />} />
        <Route path="/waiter" element={<RequireRole roles={['waiter']}><WaiterApp /></RequireRole>} />
        <Route path="/courier" element={<RequireRole roles={['courier']}><CourierApp /></RequireRole>} />
        <Route path="/manage" element={<RequireRole roles={['manager']}><Shell /></RequireRole>}>
          <Route index element={<Overview />} />
          <Route element={<OrdersHub />}>
            <Route path="orders" element={<Orders />} />
            <Route path="sessions" element={<SessionsPage />} />
          </Route>
          <Route element={<InteractionsHub />}>
            <Route path="interactions" element={<Complaints />} />
            <Route path="interactions/chats" element={<ChatArchive />} />
          </Route>
          <Route element={<MenuHub />}>
            <Route path="menu" element={<MenuPage />} />
            <Route path="promos" element={<PromosPage />} />
          </Route>
          <Route element={<InventoryHub />}>
            <Route path="ingredients" element={<Ingredients />} />
            <Route path="batches" element={<Batches />} />
            <Route path="movements" element={<Movements />} />
            <Route path="stock-counts" element={<StockCounts />} />
          </Route>
          <Route element={<PurchasingHub />}>
            <Route path="purchase-orders" element={<PurchaseOrders />} />
            <Route path="suppliers" element={<Suppliers />} />
          </Route>
          <Route path="finance" element={<FinanceHub />}>
            <Route index element={<FinanceOverview />} />
            <Route path="expenses" element={<FinanceExpenses />} />
            <Route path="cashup" element={<FinanceCashup />} />
            <Route path="budgets" element={<FinanceBudgets />} />
          </Route>
          <Route path="reports" element={<ReportsPage />} />
          <Route path="assistant" element={<Assistant />} />
          <Route path="staff" element={<StaffPage />} />
          <Route element={<SettingsHub />}>
            <Route path="settings" element={<SettingsPage />} />
            <Route path="tables" element={<TablesPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
    </>
  )
}
