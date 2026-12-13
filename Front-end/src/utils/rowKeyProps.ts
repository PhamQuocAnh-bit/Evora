import type { KeyboardEvent } from 'react'

/** Hàng bấm được cũng mở được bằng bàn phím (Tab tới hàng, Enter / Space) – bỏ qua phím bấm trong nút con */
export const rowKeyProps = (open: () => void) => ({
  tabIndex: 0,
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    open()
  },
})
