// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/// @title Meridian — isolated-custody collateral and two-asset lending on Arc Testnet
/// @notice Only the two constructor-supplied, six-decimal standard ERC-20s are accepted.
/// @dev No fee-on-transfer, rebasing, or malicious tokens are supported. Donations are not
///      accounted as deposits. Supply uses 1e6 virtual shares and one virtual asset.
///      Debt uses proportional shares, initially 1e6 shares per raw asset unit; unlike
///      supply, it has no donation/inflation surface and needs no virtual debt.
///      All asset/value amounts use six decimals; prices, rates, and ratios use 1e18.
///      The configured project compiler is 0.8.28; the source retains a ^0.8.20 floor.
contract MeridianMarket is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant WAD = 1e18;
    uint256 public constant MIN_PRICE = 0.8e18;
    uint256 public constant MAX_PRICE = 1.3e18;
    uint256 public constant LTV = 0.80e18;
    uint256 public constant LIQUIDATION_THRESHOLD = 0.85e18;
    uint256 public constant LIQUIDATION_BONUS = 0.05e18;
    uint256 public constant CLOSE_FACTOR = 0.50e18;
    uint256 public constant DUST_COLLATERAL_VALUE = 1000;
    uint256 public constant RESERVE_FACTOR = 0.10e18;
    uint256 public constant BASE_RATE = 0.02e18;
    uint256 public constant SLOPE1 = 0.06e18;
    uint256 public constant SLOPE2 = 0.60e18;
    uint256 public constant KINK = 0.80e18;
    uint256 public constant VIRTUAL_SHARES = 1e6;
    uint256 public constant YEAR = 365 days;

    address public immutable usdc;
    address public immutable eurc;

    /// @notice Trusted testnet-only, owner-operated EURC/USDC oracle. Replace with a real,
    ///         freshness-checked price feed before any mainnet use. Successive hourly
    ///         updates can still compound the 1% step limit.
    uint256 public eurcPrice;
    uint256 public lastPriceUpdate;

    struct Market {
        uint256 totalSupplyAssets;
        uint256 totalSupplyShares;
        uint256 totalBorrowAssets;
        uint256 totalBorrowShares;
        uint256 lastAccrual;
        uint256 reserves;
    }

    struct AssetPosition {
        uint256 suppliedAssets;
        uint256 collateral;
        uint256 debt;
    }

    struct UserPosition {
        AssetPosition usdcPosition;
        AssetPosition eurcPosition;
        uint256 totalCollateralValue;
        uint256 totalDebtValue;
        uint256 borrowCapacityValue;
        uint256 healthFactor;
    }

    mapping(address asset => Market) private _markets;
    mapping(address user => mapping(address asset => uint256)) private _supplyShares;
    mapping(address user => mapping(address asset => uint256)) private _borrowShares;
    mapping(address user => mapping(address asset => uint256)) private _collateral;

    error UnsupportedAsset(address asset);
    error InvalidAssetConfiguration();
    error ZeroAddress();
    error ZeroAmount();
    error AmountTooSmall();
    error InsufficientSupply();
    error InsufficientCollateral();
    error InsufficientLiquidity();
    error BorrowLimitExceeded();
    error UnhealthyPosition();
    error PositionNotLiquidatable();
    error NoDebt();
    error InvalidPrice();
    error InvalidInitialPrice();
    error PriceChangeTooLarge();
    error PriceUpdateTooSoon();
    error RenounceDisabled();
    error InsufficientCollateralOut();
    error NoCollectibleReserves();
    error NotResolvable();

    event Supplied(address indexed user, address indexed asset, uint256 amount, uint256 shares);
    event Withdrawn(address indexed user, address indexed asset, uint256 amount, uint256 shares);
    event CollateralDeposited(address indexed user, address indexed asset, uint256 amount);
    event CollateralWithdrawn(address indexed user, address indexed asset, uint256 amount);
    event Borrowed(address indexed user, address indexed asset, uint256 amount, uint256 shares);
    event Repaid(address indexed payer, address indexed borrower, address indexed asset, uint256 amount, uint256 shares);
    event Liquidated(address indexed liquidator, address indexed borrower, address indexed debtAsset, address collateralAsset, uint256 repaid, uint256 collateralSeized);
    event InterestAccrued(address indexed asset, uint256 interest, uint256 reserveInterest);
    event BadDebtWrittenOff(address indexed borrower, address indexed asset, uint256 debtAssets, uint256 shares);
    event ReservesCollected(address indexed asset, address indexed to, uint256 amount);
    event EurcPriceUpdated(uint256 oldPrice, uint256 newPrice);

    modifier supported(address asset) {
        _checkAsset(asset);
        _;
    }

    /// @dev Fixed two-market work, including on administrative state changes.
    modifier accrue() {
        _accrue(usdc);
        _accrue(eurc);
        _;
    }

    constructor(address usdc_, address eurc_, address owner_, uint256 initialEurcPrice) Ownable(owner_) {
        if (initialEurcPrice < MIN_PRICE || initialEurcPrice > MAX_PRICE) revert InvalidInitialPrice();
        eurcPrice = initialEurcPrice;
        if (usdc_ == address(0) || eurc_ == address(0)) revert ZeroAddress();
        if (usdc_ == eurc_ || usdc_.code.length == 0 || eurc_.code.length == 0) {
            revert InvalidAssetConfiguration();
        }
        if (IERC20Metadata(usdc_).decimals() != 6 || IERC20Metadata(eurc_).decimals() != 6) {
            revert InvalidAssetConfiguration();
        }
        usdc = usdc_;
        eurc = eurc_;
        _markets[usdc_].lastAccrual = block.timestamp;
        _markets[eurc_].lastAccrual = block.timestamp;
        lastPriceUpdate = block.timestamp;
    }

    function supply(address asset, uint256 amount)
        external supported(asset) nonReentrant whenNotPaused accrue returns (uint256 shares)
    {
        if (amount == 0) revert ZeroAmount();
        Market storage m = _markets[asset];
        shares = Math.mulDiv(amount, m.totalSupplyShares + VIRTUAL_SHARES, m.totalSupplyAssets + 1);
        if (shares == 0) revert AmountTooSmall();
        m.totalSupplyAssets += amount;
        m.totalSupplyShares += shares;
        _supplyShares[msg.sender][asset] += shares;
        IERC20(asset).safeTransferFrom(msg.sender, address(this), amount);
        emit Supplied(msg.sender, asset, amount, shares);
    }

    /// @notice Withdraw an exact amount, burning supply shares rounded up. Remains open while paused.
    function withdraw(address asset, uint256 amount)
        external supported(asset) nonReentrant accrue returns (uint256 shares)
    {
        if (amount == 0) revert ZeroAmount();
        Market storage m = _markets[asset];
        shares = Math.mulDiv(amount, m.totalSupplyShares + VIRTUAL_SHARES, m.totalSupplyAssets + 1, Math.Rounding.Ceil);
        if (shares > _supplyShares[msg.sender][asset]) revert InsufficientSupply();
        if (amount > _liquidity(m.totalSupplyAssets, m.totalBorrowAssets)) revert InsufficientLiquidity();
        _supplyShares[msg.sender][asset] -= shares;
        m.totalSupplyShares -= shares;
        m.totalSupplyAssets -= amount;
        IERC20(asset).safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, asset, amount, shares);
    }

    function depositCollateral(address asset, uint256 amount)
        external supported(asset) nonReentrant accrue
    {
        if (amount == 0) revert ZeroAmount();
        _collateral[msg.sender][asset] += amount;
        IERC20(asset).safeTransferFrom(msg.sender, address(this), amount);
        emit CollateralDeposited(msg.sender, asset, amount);
    }

    function withdrawCollateral(address asset, uint256 amount)
        external supported(asset) nonReentrant accrue
    {
        if (amount == 0) revert ZeroAmount();
        if (amount > _collateral[msg.sender][asset]) revert InsufficientCollateral();
        _collateral[msg.sender][asset] -= amount;
        if (_position(msg.sender).healthFactor < WAD) revert UnhealthyPosition();
        IERC20(asset).safeTransfer(msg.sender, amount);
        emit CollateralWithdrawn(msg.sender, asset, amount);
    }

    function borrow(address asset, uint256 amount)
        external supported(asset) nonReentrant whenNotPaused accrue returns (uint256 shares)
    {
        if (amount == 0) revert ZeroAmount();
        Market storage m = _markets[asset];
        if (amount > _liquidity(m.totalSupplyAssets, m.totalBorrowAssets)) revert InsufficientLiquidity();
        shares = m.totalBorrowShares == 0
            ? Math.mulDiv(amount, VIRTUAL_SHARES, 1)
            : Math.mulDiv(amount, m.totalBorrowShares, m.totalBorrowAssets, Math.Rounding.Ceil);
        m.totalBorrowAssets += amount;
        m.totalBorrowShares += shares;
        _borrowShares[msg.sender][asset] += shares;
        UserPosition memory p = _position(msg.sender);
        if (p.totalDebtValue > Math.mulDiv(p.totalCollateralValue, LTV, WAD)) revert BorrowLimitExceeded();
        IERC20(asset).safeTransfer(msg.sender, amount);
        emit Borrowed(msg.sender, asset, amount, shares);
    }

    function repay(address asset, uint256 amount)
        external supported(asset) nonReentrant accrue returns (uint256 paid)
    {
        paid = _repay(asset, amount, msg.sender);
    }

    function repayFor(address asset, uint256 amount, address borrower)
        external supported(asset) nonReentrant accrue returns (uint256 paid)
    {
        if (borrower == address(0)) revert ZeroAddress();
        paid = _repay(asset, amount, borrower);
    }

    /// @notice Repayment is capped by the requested amount, debt, 50% close factor,
    ///         and the selected collateral's repayable value including the 5% bonus.
    /// @param minCollateralOut Minimum raw collateral units accepted by the liquidator.
    /// @return paid Actual debt asset units paid after applying all caps.
    /// @return seized Actual collateral units delivered, rounded down.
    /// @dev Caps, partial debt-share burns, and seizure round down in the protocol's favor.
    ///      Reverts on dust if delivered collateral value would be less than payment value.
    ///      A one-raw-unit debt has a zero close limit until interest increases it.
    function liquidate(address borrower, address debtAsset, address collateralAsset, uint256 repayAmount, uint256 minCollateralOut)
        external supported(debtAsset) supported(collateralAsset) nonReentrant accrue
        returns (uint256 paid, uint256 seized)
    {
        if (repayAmount == 0) revert ZeroAmount();
        if (_position(borrower).healthFactor >= WAD) revert PositionNotLiquidatable();
        uint256 debt = _debt(_markets[debtAsset], _borrowShares[borrower][debtAsset]);
        uint256 limit = Math.mulDiv(debt, CLOSE_FACTOR, WAD);
        if (limit == 0) revert AmountTooSmall();
        uint256 collateralLimit = Math.mulDiv(
            _collateral[borrower][collateralAsset],
            _price(collateralAsset) * WAD,
            _price(debtAsset) * (WAD + LIQUIDATION_BONUS)
        );
        paid = Math.min(Math.min(repayAmount, limit), Math.min(debt, collateralLimit));
        seized = Math.mulDiv(
            paid, _price(debtAsset) * (WAD + LIQUIDATION_BONUS), _price(collateralAsset) * WAD
        );
        if (seized < minCollateralOut) revert InsufficientCollateralOut();
        if (seized == 0 || paid > Math.mulDiv(seized, _price(collateralAsset), _price(debtAsset))) {
            revert AmountTooSmall();
        }
        _reduceDebt(debtAsset, borrower, paid);
        _collateral[borrower][collateralAsset] -= seized;
        UserPosition memory p = _position(borrower);
        if (p.totalDebtValue != 0 && p.totalCollateralValue <= DUST_COLLATERAL_VALUE) {
            _sweepAndWriteOff(borrower);
        }
        IERC20(debtAsset).safeTransferFrom(msg.sender, address(this), paid);
        IERC20(collateralAsset).safeTransfer(msg.sender, seized);
        emit Liquidated(msg.sender, borrower, debtAsset, collateralAsset, paid, seized);
    }

    /// @notice Resolve unhealthy dust-collateral debt. Remains open while paused.
    function resolveBadDebt(address borrower) public nonReentrant accrue {
        UserPosition memory p = _position(borrower);
        if (
            p.healthFactor >= WAD || p.totalCollateralValue > DUST_COLLATERAL_VALUE
                || p.totalDebtValue == 0
        ) revert NotResolvable();
        _sweepAndWriteOff(borrower);
    }

    /// @notice Trusted testnet oracle only; replace with a real feed before any mainnet use.
    /// @dev Price must remain within [0.8e18, 1.3e18], change by at most 1%, and update at most hourly.
    function setEurcPrice(uint256 newPrice) external onlyOwner nonReentrant accrue {
        if (newPrice < MIN_PRICE || newPrice > MAX_PRICE) revert InvalidPrice();
        if (block.timestamp - lastPriceUpdate < 1 hours) revert PriceUpdateTooSoon();
        uint256 oldPrice = eurcPrice;
        uint256 change = newPrice > oldPrice ? newPrice - oldPrice : oldPrice - newPrice;
        if (change > Math.mulDiv(oldPrice, 0.01e18, WAD)) revert PriceChangeTooLarge();
        eurcPrice = newPrice;
        lastPriceUpdate = block.timestamp;
        emit EurcPriceUpdated(oldPrice, newPrice);
    }

    /// @notice Collect only realized, cash-backed reserves, never segregated collateral.
    /// @dev Unpaid borrower interest is not cash. Uncollectible reserves remain recorded.
    function collectReserves(address asset, address to)
        external supported(asset) onlyOwner nonReentrant accrue returns (uint256 amount)
    {
        if (to == address(0)) revert ZeroAddress();
        Market storage m = _markets[asset];
        uint256 cash = _liquidity(m.totalSupplyAssets + m.reserves, m.totalBorrowAssets);
        amount = Math.min(m.reserves, cash);
        if (amount == 0) revert NoCollectibleReserves();
        m.reserves -= amount;
        IERC20(asset).safeTransfer(to, amount);
        emit ReservesCollected(asset, to, amount);
    }

    function pause() external onlyOwner nonReentrant accrue { _pause(); }
    function unpause() external onlyOwner nonReentrant accrue { _unpause(); }

    function transferOwnership(address newOwner) public override onlyOwner nonReentrant accrue {
        super.transferOwnership(newOwner);
    }

    function acceptOwnership() public override nonReentrant accrue { super.acceptOwnership(); }

    function renounceOwnership() public pure override { revert RenounceDisabled(); }

    /// @notice Full market accounting including lazily accrued interest and reserves.
    function previewMarket(address asset) public view supported(asset) returns (Market memory) {
        (Market memory m,,) = _preview(_markets[asset]);
        return m;
    }

    function getMarket(address asset) external view supported(asset) returns (
        uint256 supplyAssets,
        uint256 borrowAssets,
        uint256 utilization,
        uint256 supplyApr,
        uint256 borrowApr,
        uint256 liquidity
    ) {
        Market memory m = previewMarket(asset);
        supplyAssets = m.totalSupplyAssets;
        borrowAssets = m.totalBorrowAssets;
        utilization = _utilization(supplyAssets, borrowAssets);
        borrowApr = _borrowRate(utilization);
        if (supplyAssets != 0) {
            // Use actual B/S here, even when utilization is capped for the rate model.
            uint256 grossSupplyApr = Math.mulDiv(borrowApr, borrowAssets, supplyAssets);
            supplyApr = Math.mulDiv(grossSupplyApr, WAD - RESERVE_FACTOR, WAD);
        }
        liquidity = _liquidity(supplyAssets, borrowAssets);
    }

    function getUserPosition(address user) external view returns (UserPosition memory) {
        return _position(user);
    }

    function supplyShares(address user, address asset) external view supported(asset) returns (uint256) {
        return _supplyShares[user][asset];
    }

    function borrowShares(address user, address asset) external view supported(asset) returns (uint256) {
        return _borrowShares[user][asset];
    }

    function collateralBalance(address user, address asset) external view supported(asset) returns (uint256) {
        return _collateral[user][asset];
    }

    function maxWithdrawable(address user, address asset) external view supported(asset) returns (uint256) {
        Market memory m = previewMarket(asset);
        return Math.min(
            Math.mulDiv(_supplyShares[user][asset], m.totalSupplyAssets + 1, m.totalSupplyShares + VIRTUAL_SHARES),
            _liquidity(m.totalSupplyAssets, m.totalBorrowAssets)
        );
    }

    function _repay(address asset, uint256 amount, address borrower) internal returns (uint256 paid) {
        if (amount == 0) revert ZeroAmount();
        uint256 debt = _debt(_markets[asset], _borrowShares[borrower][asset]);
        if (debt == 0) revert NoDebt();
        paid = Math.min(amount, debt);
        uint256 shares = _reduceDebt(asset, borrower, paid);
        IERC20(asset).safeTransferFrom(msg.sender, address(this), paid);
        emit Repaid(msg.sender, borrower, asset, paid, shares);
    }

    /// @dev Partial repayments burn shares DOWN. Full repayment burns all borrower shares.
    ///      Remove only the floor-valued debt represented by the burned shares; credit
    ///      the paid-minus-removed rounding dust to suppliers. This avoids erasing another
    ///      borrower's last asset unit, zero-asset/nonzero-share states, and repayment drift.
    function _reduceDebt(address asset, address borrower, uint256 paid) internal returns (uint256 shares) {
        Market storage m = _markets[asset];
        uint256 userShares = _borrowShares[borrower][asset];
        uint256 debt = _debt(m, userShares);
        shares = paid == debt
            ? userShares
            : Math.mulDiv(paid, m.totalBorrowShares, m.totalBorrowAssets);
        if (shares == 0) revert AmountTooSmall();
        uint256 removed = Math.mulDiv(shares, m.totalBorrowAssets, m.totalBorrowShares);
        _borrowShares[borrower][asset] = userShares - shares;
        m.totalBorrowShares -= shares;
        m.totalBorrowAssets -= removed;
        m.totalSupplyAssets += paid - removed;
    }

    /// @dev Reclassify already-held collateral as reserves without transferring cash.
    ///      Existing write-off accounting preserves supply + reserves - borrow cash backing.
    function _sweepAndWriteOff(address borrower) internal {
        uint256 usdcDust = _collateral[borrower][usdc];
        uint256 eurcDust = _collateral[borrower][eurc];
        _collateral[borrower][usdc] = 0;
        _collateral[borrower][eurc] = 0;
        _markets[usdc].reserves += usdcDust;
        _markets[eurc].reserves += eurcDust;
        _writeOff(borrower, usdc);
        _writeOff(borrower, eurc);
    }

    function _writeOff(address borrower, address asset) internal {
        uint256 shares = _borrowShares[borrower][asset];
        if (shares == 0) return;
        Market storage m = _markets[asset];
        uint256 loss = Math.mulDiv(shares, m.totalBorrowAssets, m.totalBorrowShares);
        _borrowShares[borrower][asset] = 0;
        m.totalBorrowShares -= shares;
        m.totalBorrowAssets -= loss;
        // Debt can exceed supplier assets due to accrued reserve interest. Socialize
        // losses to suppliers first, then cancel the reserve shortfall (never underflow).
        uint256 supplierLoss = Math.min(loss, m.totalSupplyAssets);
        m.totalSupplyAssets -= supplierLoss;
        m.reserves -= loss - supplierLoss;
        emit BadDebtWrittenOff(borrower, asset, loss, shares);
    }

    function _position(address user) internal view returns (UserPosition memory p) {
        p.usdcPosition = _assetPosition(user, usdc);
        p.eurcPosition = _assetPosition(user, eurc);
        p.totalCollateralValue = p.usdcPosition.collateral
            + Math.mulDiv(p.eurcPosition.collateral, eurcPrice, WAD);
        // Collateral values round down and debt values round up, conservatively.
        p.totalDebtValue = p.usdcPosition.debt
            + Math.mulDiv(p.eurcPosition.debt, eurcPrice, WAD, Math.Rounding.Ceil);
        uint256 capacity = Math.mulDiv(p.totalCollateralValue, LTV, WAD);
        p.borrowCapacityValue = capacity > p.totalDebtValue ? capacity - p.totalDebtValue : 0;
        p.healthFactor = p.totalDebtValue == 0
            ? type(uint256).max
            : Math.mulDiv(
                Math.mulDiv(p.totalCollateralValue, LIQUIDATION_THRESHOLD, WAD),
                WAD,
                p.totalDebtValue
            );
    }

    function _assetPosition(address user, address asset) internal view returns (AssetPosition memory p) {
        Market memory m = previewMarket(asset);
        p.suppliedAssets = Math.mulDiv(
            _supplyShares[user][asset], m.totalSupplyAssets + 1, m.totalSupplyShares + VIRTUAL_SHARES
        );
        p.collateral = _collateral[user][asset];
        p.debt = _debt(m, _borrowShares[user][asset]);
    }

    function _debt(Market memory m, uint256 shares) internal pure returns (uint256) {
        if (shares == 0) return 0;
        return Math.mulDiv(shares, m.totalBorrowAssets, m.totalBorrowShares, Math.Rounding.Ceil);
    }

    function _accrue(address asset) internal {
        (Market memory m, uint256 interest, uint256 reserveInterest) = _preview(_markets[asset]);
        _markets[asset] = m;
        if (interest != 0) emit InterestAccrued(asset, interest, reserveInterest);
    }

    function _preview(Market memory m) internal view returns (Market memory, uint256 interest, uint256 reserveInterest) {
        uint256 elapsed = block.timestamp - m.lastAccrual;
        if (elapsed != 0 && m.totalBorrowAssets != 0) {
            uint256 rate = _borrowRate(_utilization(m.totalSupplyAssets, m.totalBorrowAssets));
            interest = Math.mulDiv(m.totalBorrowAssets, rate * elapsed, WAD * YEAR);
            reserveInterest = Math.mulDiv(interest, RESERVE_FACTOR, WAD);
            m.totalBorrowAssets += interest;
            m.totalSupplyAssets += interest - reserveInterest;
            m.reserves += reserveInterest;
        }
        m.lastAccrual = block.timestamp;
        return (m, interest, reserveInterest);
    }

    function _utilization(uint256 supplied, uint256 borrowed) internal pure returns (uint256) {
        if (borrowed == 0) return 0;
        if (borrowed >= supplied) return WAD;
        return Math.mulDiv(borrowed, WAD, supplied);
    }

    function _borrowRate(uint256 utilization) internal pure returns (uint256) {
        if (utilization <= KINK) return BASE_RATE + Math.mulDiv(SLOPE1, utilization, KINK);
        return BASE_RATE + SLOPE1 + Math.mulDiv(SLOPE2, utilization - KINK, WAD - KINK);
    }

    function _liquidity(uint256 supplied, uint256 borrowed) internal pure returns (uint256) {
        return supplied > borrowed ? supplied - borrowed : 0;
    }

    function _price(address asset) internal view returns (uint256) {
        return asset == usdc ? WAD : eurcPrice;
    }

    function _checkAsset(address asset) internal view {
        if (asset != usdc && asset != eurc) revert UnsupportedAsset(asset);
    }
}
