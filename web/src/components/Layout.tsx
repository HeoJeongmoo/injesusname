import { useEffect, useState, type ReactNode } from 'react'
import Header from './Header'
import Footer from './Footer'
import CartDrawer from './CartDrawer'
import ScrollToTop from './ScrollToTop'
import { BAR_H, Popups, TopBanner, useSiteChrome } from './SiteChrome'

const BAR_CLOSED = 'ijn_bar_closed'

export default function Layout({ children }: { children: ReactNode }) {
  const { banners, popups } = useSiteChrome()
  const [barClosed, setBarClosed] = useState(() => {
    try {
      return sessionStorage.getItem(BAR_CLOSED) === '1'
    } catch {
      return false
    }
  })
  const bar = banners.length > 0 && !barClosed ? BAR_H : 0

  // 고정된 요소들(헤더·검색 막대 등)이 띠배너 높이만큼 내려가도록 알려 줘요
  useEffect(() => {
    document.documentElement.style.setProperty('--bar-h', `${bar}px`)
  }, [bar])

  const closeBar = () => {
    setBarClosed(true)
    try {
      sessionStorage.setItem(BAR_CLOSED, '1')
    } catch {
      /* 저장 불가 */
    }
  }

  return (
    <div className="grain flex flex-col min-h-screen">
      <ScrollToTop />
      {bar > 0 && <TopBanner banners={banners} onClose={closeBar} />}
      <Header offset={bar} />
      <main className="flex-1" style={bar ? { paddingTop: bar } : undefined}>
        {children}
      </main>
      <Footer />
      <CartDrawer />
      <Popups popups={popups} />
    </div>
  )
}
