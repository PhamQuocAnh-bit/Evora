import { useSyncExternalStore } from 'react'

const media = window.matchMedia('(max-width: 639px)')
const subscribe = (notify: () => void) => {
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}

/** Màn hình điện thoại (dưới mốc `sm` của Tailwind) */
export const useIsPhone = () => useSyncExternalStore(subscribe, () => media.matches)
