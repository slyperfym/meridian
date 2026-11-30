import { ConnectKitProvider } from 'connectkit'
import { useTheme } from '@/lib/theme'

export function ThemedConnectKit({ children }: { children: React.ReactNode }) {
  const theme = useTheme()
  return (
    <ConnectKitProvider
      mode={theme}
      customTheme={{
        '--ck-font-family': "'DM Sans', sans-serif",
        '--ck-border-radius': '14px',
        '--ck-primary-button-background': theme === 'dark' ? '#f3f1ea' : '#122d45',
        '--ck-primary-button-color': theme === 'dark' ? '#0d1b2f' : '#ffffff',
      }}
    >
      {children}
    </ConnectKitProvider>
  )
}
