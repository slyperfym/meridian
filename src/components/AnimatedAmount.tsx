import { useEffect, useRef, useState } from 'react'
import { animate } from 'framer-motion'

interface Props {
  raw?: bigint
  decimals: number
  digits?: number
}

/** Tweens between live values so balances glide instead of jumping. */
export function AnimatedAmount({ raw, decimals, digits = 2 }: Props) {
  const value = raw === undefined ? undefined : Number(raw) / 10 ** decimals
  const [shown, setShown] = useState<number | undefined>(value)
  const last = useRef<number | undefined>(value)

  useEffect(() => {
    if (value === undefined) return
    const controls = animate(last.current ?? value, value, {
      duration: 0.8,
      ease: 'easeOut',
      onUpdate: (v) => {
        last.current = v
        setShown(v)
      },
    })
    return () => controls.stop()
  }, [value])

  if (shown === undefined) return <span className="skeleton inline-block h-[0.8em] w-[3.2em] align-middle" aria-label="Loading" />
  return (
    <>
      {shown.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}
    </>
  )
}
