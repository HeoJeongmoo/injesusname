import { useCallback, useEffect, useState } from 'react'
import { api } from './api'

/** GET 한 번 불러오기 — 주소가 바뀌면 다시 불러와요. reload() 로 새로고침 */
export function useGet<T>(path: string | null) {
  const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({ data: null, error: null, loading: Boolean(path) })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!path) return
    let dead = false
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState((s) => ({ ...s, loading: true, error: null }))
    api<T>(path)
      .then((data) => !dead && setState({ data, error: null, loading: false }))
      .catch((error: Error) => !dead && setState({ data: null, error, loading: false }))
    return () => {
      dead = true
    }
  }, [path, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}
