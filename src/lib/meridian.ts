import { parseAbi, type Address } from 'viem'
import { arcTestnet } from 'viem/chains'
import { buildAddressExplorerUrl, getUsdc } from '@/onchain-facts'

export const CHAIN_ID = arcTestnet.id

export type Symbol = 'USDC' | 'EURC'

export interface Token {
  symbol: Symbol
  name: string
  address: Address
  decimals: number
}

const usdcFact = getUsdc(CHAIN_ID)
if (!usdcFact) throw new Error('USDC is not registered for Arc Testnet')

export const MARKET_ADDRESS = import.meta.env.VITE_MERIDIAN_MARKET_ADDRESS as Address | undefined
const EURC_ADDRESS = import.meta.env.VITE_EURC_ADDRESS as Address | undefined

export const USDC: Token = {
  symbol: 'USDC',
  name: 'USD Coin',
  address: usdcFact.address as Address,
  decimals: usdcFact.decimals,
}

export const EURC: Token = {
  symbol: 'EURC',
  name: 'Euro Coin',
  address: (EURC_ADDRESS ?? '0x0000000000000000000000000000000000000000'),
  decimals: 6,
}

export const TOKENS: readonly Token[] = [USDC, EURC]

export const marketExplorerUrl = MARKET_ADDRESS ? buildAddressExplorerUrl(CHAIN_ID, MARKET_ADDRESS) : undefined

/** Protocol risk parameters, mirrored from the contract constants (1e18 scale). */
export const LTV = 0.8
export const LIQUIDATION_THRESHOLD = 0.85
export const LIQUIDATION_BONUS = 0.05
/** Interest rate model, mirrored from the contract constants. */
export const BASE_RATE = 0.02
export const SLOPE1 = 0.06
export const SLOPE2 = 0.6
export const KINK = 0.8
export const RESERVE_FACTOR = 0.1
export const DEPLOY_BLOCK = BigInt(String(import.meta.env.VITE_MERIDIAN_DEPLOY_BLOCK ?? '0'))

export function borrowRateAt(utilization: number): number {
  return utilization <= KINK
    ? BASE_RATE + (SLOPE1 * utilization) / KINK
    : BASE_RATE + SLOPE1 + (SLOPE2 * (utilization - KINK)) / (1 - KINK)
}

export function supplyRateAt(utilization: number): number {
  return borrowRateAt(utilization) * utilization * (1 - RESERVE_FACTOR)
}
export const WAD = 10n ** 18n

const positionComponents = [
  { name: 'suppliedAssets', type: 'uint256' },
  { name: 'collateral', type: 'uint256' },
  { name: 'debt', type: 'uint256' },
] as const

export const marketAbi = [
  ...parseAbi([
    'function supply(address asset, uint256 amount)',
    'function withdraw(address asset, uint256 amount)',
    'function depositCollateral(address asset, uint256 amount)',
    'function withdrawCollateral(address asset, uint256 amount)',
    'function borrow(address asset, uint256 amount)',
    'function repay(address asset, uint256 amount)',
    'function getMarket(address asset) view returns (uint256 supplyAssets, uint256 borrowAssets, uint256 utilization, uint256 supplyApr, uint256 borrowApr, uint256 liquidity)',
    'function maxWithdrawable(address user, address asset) view returns (uint256)',
    'function eurcPrice() view returns (uint256)',
    'function lastPriceUpdate() view returns (uint256)',
    'function paused() view returns (bool)',
    'function owner() view returns (address)',
    'function setEurcPrice(uint256 newPrice)',
    'function pause()',
    'function unpause()',
    'function collectReserves(address asset, address to)',
  ]),
  {
    type: 'function',
    name: 'getUserPosition',
    stateMutability: 'view',
    inputs: [{ name: 'user', type: 'address' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'usdcPosition', type: 'tuple', components: positionComponents },
          { name: 'eurcPosition', type: 'tuple', components: positionComponents },
          { name: 'totalCollateralValue', type: 'uint256' },
          { name: 'totalDebtValue', type: 'uint256' },
          { name: 'borrowCapacityValue', type: 'uint256' },
          { name: 'healthFactor', type: 'uint256' },
        ],
      },
    ],
  },
] as const

export type MarketAction =
  | 'supply'
  | 'withdraw'
  | 'depositCollateral'
  | 'withdrawCollateral'
  | 'borrow'
  | 'repay'

export interface AssetPosition {
  suppliedAssets: bigint
  collateral: bigint
  debt: bigint
}

export interface MarketSnapshot {
  supplyAssets: bigint
  borrowAssets: bigint
  utilization: bigint
  supplyApr: bigint
  borrowApr: bigint
  liquidity: bigint
}

export interface UserPosition {
  usdc: AssetPosition
  eurc: AssetPosition
  totalCollateralValue: bigint
  totalDebtValue: bigint
  borrowCapacityValue: bigint
  healthFactor: bigint
}

export const MAX_UINT256 = 2n ** 256n - 1n

/** Convert a raw token amount to its USDC-denominated value (6 decimals). */
export function toValue(symbol: Symbol, raw: bigint, eurcPrice: bigint): bigint {
  return symbol === 'USDC' ? raw : (raw * eurcPrice) / WAD
}

/** Convert a USDC-denominated value into raw token units. */
export function fromValue(symbol: Symbol, value: bigint, eurcPrice: bigint): bigint {
  if (symbol === 'USDC') return value
  return eurcPrice === 0n ? 0n : (value * WAD) / eurcPrice
}

export function positionOf(position: UserPosition, symbol: Symbol): AssetPosition {
  return symbol === 'USDC' ? position.usdc : position.eurc
}

/** Health factor as a plain number. Infinity when there is no debt. */
export function projectedHealth(collateralValue: bigint, debtValue: bigint): number {
  if (debtValue <= 0n) return Number.POSITIVE_INFINITY
  return (Number(collateralValue) * LIQUIDATION_THRESHOLD) / Number(debtValue)
}

export const marketEvents = parseAbi([
  'event Supplied(address indexed user, address indexed asset, uint256 amount, uint256 shares)',
  'event Withdrawn(address indexed user, address indexed asset, uint256 amount, uint256 shares)',
  'event CollateralDeposited(address indexed user, address indexed asset, uint256 amount)',
  'event CollateralWithdrawn(address indexed user, address indexed asset, uint256 amount)',
  'event Borrowed(address indexed user, address indexed asset, uint256 amount, uint256 shares)',
  'event Repaid(address indexed payer, address indexed borrower, address indexed asset, uint256 amount, uint256 shares)',
  'event Liquidated(address indexed liquidator, address indexed borrower, address indexed debtAsset, address collateralAsset, uint256 repaid, uint256 collateralSeized)',
])
