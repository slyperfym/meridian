# Meridian

> Built with Arc Studio - money-powered apps in minutes

This is the **project memory** - what Arc Studio remembers about building this app. It helps future agents (or humans) understand and extend the project.

---

## What This App Does

Meridian is a lending market for USDC and EURC on Arc Testnet (chain ID 5042002). Users supply stablecoins, post collateral, borrow against it, and swap between the two assets. The app shows health factor, supply and borrow rates, and positions.

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry. Sources in `contracts/`, unit tests in `contracts/test/*.t.sol`. Build with `bun run contracts:build` (`forge build`), test with `bun run contracts:test` (`forge test`).
- Wallet: injected (MetaMask, etc.)
- Chain: Arc Testnet (Chain ID: 5042002, imported from `viem/chains`)
- Token: USDC (6 decimals) (Address: 0x3600000000000000000000000000000000000000, Chain: Arc Testnet)
- Toasts: Sonner

## Key Files

- `src/App.tsx` - Main application logic
- `src/components/` - UI components
- `src/config.ts` - wagmi config (chains, connectors, transports)

## Share links

- Starter apps already ship `getShareBase`, `buildShareLink` and `installShareSync` in `src/lib/share.ts`; import them instead of rewriting them.
- Keep shareable state in the URL path or query, not in the `#fragment`.
- Never put a secret (private key, claim secret, seed phrase, session token, API key) in the URL path or query, encoded or not: every in-app path and query is mirrored to the visitor's studio.arc.io address bar and browser history and reaches servers. A bearer claim secret goes only in the `#fragment` appended to the share link (`` `${await buildShareLink('/claim')}#${secret}` ``) and is read from `location.hash` on load. A link to the app's own share URL shown inside the app must be copy-only or open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Build every link a user copies or sends with `buildShareLink()` from `src/lib/share.ts`.
- Keep the `installShareSync()` call in `src/main.tsx` when editing it; it keeps the Studio address bar in step with in-app navigation.
- Navigate inside the app with relative links.

## To Run

```bash
bun install
bun run dev
```

## Meridian (current app)

- Meridian is a two-asset (USDC, EURC) money market plus a swap tab. Name: Meridian.
- Contract: `contracts/MeridianMarket.sol`, deployed to Arc Testnet at `0x10311a7778f12f4a23c9e252358784f56b3d0e99`. Owner is the user's wallet 0xaA7aa6D54c28C8aFb639389197ca2a900B6171c3 (constructor arg). Constructor takes initialEurcPrice (deployed at 0.905, matching the Circle swap quote). Previous deployment (platform-owned, 1.08 price) at 0x6b98fa92...880f is retired.
- Address and EURC token come from `.env` (`VITE_MERIDIAN_MARKET_ADDRESS`, `VITE_EURC_ADDRESS`); restart the dev server after changing them.
- Risk params: LTV 80%, liquidation threshold 85%, bonus 5%, close factor 50%, reserve factor 10%.
- EURC price is a trusted owner-set testnet oracle (bounds 0.8 to 1.3, 1% step, 1h interval). Needs a real feed for mainnet.
- Swaps use Circle App Kit on Arc_Testnet (lazy-loaded in `src/components/SwapPanel.tsx`), quoted before the user confirms.
- USDC is also gas on Arc, so USDC max buttons keep 1 USDC back.
- Tests: `contracts/test/MeridianMarket.*.t.sol` (73 passing).

## Added later

- Markets tab also shows `RateCurve` (model constants mirrored in `src/lib/meridian.ts`) and `ActivityFeed` (event logs, 2,000-block chunks, measured limit on the Arc Testnet RPC; stops at `VITE_MERIDIAN_DEPLOY_BLOCK`).
- Admin tab (`AdminPanel`): read-only for non-owners; owner can set EURC price, pause/unpause, collect reserves. When the market is redeployed, update `VITE_MERIDIAN_MARKET_ADDRESS` and `VITE_MERIDIAN_DEPLOY_BLOCK`, then restart the dev server.

## Design (current)

- Light editorial theme: navy hero band, white panels, hairline borders. Tokens and shared classes (`panel`, `field`, `btn`, `chip`, `cap`, `num`) live in `src/index.css`. Keep copy short; no explanatory paragraphs.
- Markets page: `Hero` (total, CTAs, stat grid), `PositionStrip` (health gauge, collateral, debt, LTV bar, net APY), full-width `MarketsTable` (Supply/Borrow open the `ActionSheet` drawer; connected users get a per-asset position line), `RateCurve` (measures its container width), `ActivityFeed`. Swap page shows balances and swap history beside the swap card. Tested at 1920, 1440, 1366 and 390px, light and dark. Note: the screenshot viewer caches by file path, so copy screenshots to a new name before reading.
- Swap history is stored client-side in localStorage (`meridian-swaps`).

## Theme

- Light and dark tokens live in `src/index.css` (`:root` and `:root[data-theme='dark']`); never hardcode colors in components, use the vars (`--soft`, `--track`, `--raised`, `--on-ink`, ...). Theme is chosen before paint by a script in `index.html` and stored under `meridian-theme`; toggle lives in `Header`, state in `src/lib/theme.ts`.
