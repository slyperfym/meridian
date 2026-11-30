import { ConnectKitButton } from 'connectkit'
import { motion } from 'framer-motion'
import { Moon, Sun } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { shortAddress } from '@/lib/format'
import { setTheme, useTheme } from '@/lib/theme'

export type Tab = 'markets' | 'swap' | 'admin'

const TABS: { id: Tab; label: string }[] = [
  { id: 'markets', label: 'Markets' },
  { id: 'swap', label: 'Swap' },
  { id: 'admin', label: 'Admin' },
]

const GLASS = { background: 'rgba(255,255,255,0.08)', color: 'var(--on-navy)', border: '1px solid rgba(255,255,255,0.16)' }

export function Header({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
  const theme = useTheme()

  return (
    <header className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pt-4 sm:px-6">
      <Brand />

      <nav aria-label="Sections" className="order-3 flex w-full gap-1 sm:order-none sm:w-auto">
        {TABS.map(({ id, label }) => {
          const active = tab === id
          return (
            <button
              key={id}
              onClick={() => onTab(id)}
              aria-current={active ? 'page' : undefined}
              className="relative min-h-11 px-3.5 text-sm font-semibold transition-colors hover:text-[var(--on-navy)]"
              style={{ color: active ? 'var(--on-navy)' : 'var(--on-navy-muted)' }}
            >
              {label}
              {active && (
                <motion.span
                  layoutId="tab-underline"
                  className="absolute inset-x-3 bottom-0 h-0.5 rounded-full"
                  style={{ background: 'var(--on-navy)' }}
                  transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                />
              )}
            </button>
          )
        })}
      </nav>

      <div className="flex items-center gap-2">
        <button
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="flex size-9 items-center justify-center rounded-full transition-colors hover:bg-white/15"
          style={GLASS}
        >
          {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>

        <ConnectKitButton.Custom>
          {({ isConnected, show, address }) => (
            <button
              onClick={show}
              className="btn btn-sm"
              style={isConnected ? GLASS : { background: 'var(--on-navy)', color: 'var(--navy)' }}
            >
              {isConnected && address ? (
                <>
                  <span className="size-1.5 rounded-full" style={{ background: '#6fd08c' }} />
                  <span className="mono">{shortAddress(address)}</span>
                </>
              ) : (
                'Connect wallet'
              )}
            </button>
          )}
        </ConnectKitButton.Custom>
      </div>
    </header>
  )
}
