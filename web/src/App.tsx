import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/Layout'
import Home from './pages/Home'
import Shop from './pages/Shop'
import ProductDetail from './pages/ProductDetail'
import Cart from './pages/Cart'
import Login from './pages/Login'
import Signup from './pages/Signup'
import { ForgotPage, ResetPage } from './pages/Password'
import NotFound from './pages/NotFound'
import Terms from './pages/Terms'
import Privacy from './pages/Privacy'
import Returns from './pages/Returns'
import Checkout from './pages/Checkout'
import { OrderComplete, OrderFail, PayMock } from './pages/PayResult'
import Account from './pages/Account'
import Support from './pages/Support'
import { EventDetail, EventList, NoticeDetail, NoticeList } from './pages/Board'

// 관리자 화면은 손님 화면과 따로 불러와요
const Admin = lazy(() => import('./pages/Admin'))

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/shop" element={<Shop />} />
        <Route path="/men" element={<Shop />} />
        <Route path="/women" element={<Shop />} />
        <Route path="/unisex" element={<Shop />} />
        <Route path="/product/:id" element={<ProductDetail />} />
        <Route path="/cart" element={<Cart />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/forgot" element={<ForgotPage />} />
        <Route path="/reset" element={<ResetPage />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/pay/mock/:orderNo" element={<PayMock />} />
        <Route path="/order/complete/:orderNo" element={<OrderComplete />} />
        <Route path="/order/fail" element={<OrderFail />} />
        <Route path="/account" element={<Account />} />
        <Route path="/account/orders" element={<Navigate to="/account" replace />} />
        <Route path="/support" element={<Support />} />
        <Route path="/notice" element={<NoticeList />} />
        <Route path="/notice/:id" element={<NoticeDetail />} />
        <Route path="/events" element={<EventList />} />
        <Route path="/events/:id" element={<EventDetail />} />
        <Route
          path="/admin/*"
          element={
            <Suspense fallback={<div className="min-h-[80svh]" />}>
              <Admin />
            </Suspense>
          }
        />
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/returns" element={<Returns />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Layout>
  )
}
