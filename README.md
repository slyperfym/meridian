# Meridian

A lending market for USDC and EURC on Arc Testnet, with a built-in swap.

Built with [Arc Studio](https://studio.arc.io)

**Live demo:** https://kaleidoscopic-manatee-838ceb.netlify.app

> Testnet MVP. The contracts are unaudited. Do not use real funds.

## What it does

Meridian lets people earn interest on stablecoins and borrow against them. Lenders supply USDC or EURC to a shared pool and earn interest. Borrowers post collateral and borrow the other asset, up to 80% of their collateral value. The app tracks health factor, supply and borrow rates, and each user's positions. Positions that fall below a health factor of 1.00 can be liquidated by anyone.

## Main features

- Supply and withdraw USDC or EURC and earn interest.
- Add and remove collateral, then borrow and repay.
- Live health factor, loan-to-value bar, liquidation buffer, and net APY.
- Interest rate curve per asset, with a draggable readout of rates at any utilization.
- Market activity feed with links to the block explorer.
- Swap between USDC and EURC with a live quote, adjustable slippage, and swap history.
- Admin tab for the market owner: update the EURC price, pause the market, collect reserves, and seed the pool.
- Light and dark themes, and a layout that works on desktop and phones.

## Tech stack

- React, Vite, TypeScript, Tailwind CSS
- wagmi, viem, ConnectKit
- Circle App Kit (swaps)
- Solidity 0.8.28, Foundry, OpenZeppelin
- Bun

## Deployed contracts (Arc Testnet, chain ID 5042002)

| Contract | Address |
| --- | --- |
| MeridianMarket | [`0x10311a7778f12f4a23c9e252358784f56b3d0e99`](https://explorer.testnet.arc.io/address/0x10311a7778f12f4a23c9e252358784f56b3d0e99) |
| USDC | [`0x3600000000000000000000000000000000000000`](https://explorer.testnet.arc.io/address/0x3600000000000000000000000000000000000000) |
| EURC | [`0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a`](https://explorer.testnet.arc.io/address/0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a) |

- Network: Arc Testnet, chain ID `5042002`, RPC `https://rpc.testnet.arc.io`, explorer `https://explorer.testnet.arc.io`.
- Market owner: `0xaA7aa6D54c28C8aFb639389197ca2a900B6171c3`.
- Deployed at block `71754878`.
- An earlier deployment at `0x6b98fa923e2d79962354a34e71637acf736f880f` is retired and not used by the app.

Market parameters: max loan-to-value 80%, liquidation threshold 85%, liquidation bonus 5%, close factor 50%, reserve factor 10%. Borrow rate: 2% base, rising to 8% at 80% utilization, then steeply above.

## Run it locally

Prerequisites: [Bun](https://bun.sh). [Foundry](https://getfoundry.sh) is only needed for the contracts.

1. Clone the repository and go into the folder.

   ```bash
   git clone <your-repo-url>
   cd <your-repo-folder>
   ```

2. Install dependencies.

   ```bash
   bun install
   ```

3. Create your environment file.

   ```bash
   cp .env.example .env
   ```

4. Fill in the frontend values in `.env`.

   ```
   VITE_MERIDIAN_MARKET_ADDRESS=0x10311a7778f12f4a23c9e252358784f56b3d0e99
   VITE_EURC_ADDRESS=0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a
   VITE_MERIDIAN_DEPLOY_BLOCK=71754878
   ```

   The other variables in `.env.example` are optional and can stay empty.

5. Start the app.

   ```bash
   bun run dev
   ```

   Open the address Vite prints, usually http://localhost:5173.

Other commands:

```bash
bun run build            # production build into dist/
bun run preview          # serve the production build locally
bun run check            # lint and typecheck
bun run contracts:build  # compile the contracts
bun run contracts:test   # run the contract tests
```

To build or test the contracts, install the Foundry test library once (it is not stored in this repository): `forge install foundry-rs/forge-std`.

The `scripts/` folder holds deployment helpers for Arc Studio. They are not needed to run the app.

## Try it with a wallet and testnet USDC

1. Install a browser wallet such as MetaMask and connect it to Arc Testnet (chain ID 5042002, RPC `https://rpc.testnet.arc.io`).
2. Open the [Circle faucet](https://faucet.circle.com), choose Arc Testnet, and request testnet USDC and EURC. USDC is also the gas token on Arc, so keep some for fees.
3. Open the app and click **Connect wallet**.
4. On **Markets**, supply some USDC.
5. Add EURC as collateral, then borrow USDC and watch your health factor change.
6. Repay and withdraw to close the position.
7. On **Swap**, enter an amount, review the quote, and confirm.

## Known limitations

- Testnet only. The app and contract are configured for Arc Testnet.
- The contracts are unaudited. They have automated tests and static analysis, but no independent security audit.
- The EURC price used for collateral is set by the market owner within fixed bounds (0.8 to 1.3, at most 1% per hour). It is not a live price feed.
- The market owner is a single wallet, with no multisig or timelock.
- There is no cap on total deposits.
- There is no liquidations page, so liquidating a position requires calling the contract directly.
- Swaps are routed through a third-party provider via Circle App Kit and are estimates until confirmed.
- Reads use the public Arc Testnet RPC, which can be rate limited.

## Roadmap

- Price feed for EURC in place of the owner-set price.
- Liquidations page and a liquidation bot.
- Deposit caps and a timelock for owner actions.
- Multisig ownership.
- Independent security audit.
- Bridge USDC into Arc from other chains.
- Transaction history and CSV export.
- Mainnet launch after the items above.
