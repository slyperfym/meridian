// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {MeridianMarket} from "../MeridianMarket.sol";
import {MockERC20} from "../test-helpers/MockERC20.sol";

contract MeridianHandler is Test {
    MeridianMarket public market;
    MockERC20 public usdc;
    MockERC20 public eurc;
    address public owner;
    address[] public actors;
    uint256 public liqOk;
    uint256 public badDebtOk;
    uint256 public borrowOk;

    constructor(MeridianMarket m, MockERC20 u, MockERC20 e, address owner_) {
        market = m;
        usdc = u;
        eurc = e;
        owner = owner_;
        for (uint256 i; i < 3; ++i) {
            address a = makeAddr(string.concat("actor", vm.toString(i)));
            actors.push(a);
            u.mint(a, 1e15);
            e.mint(a, 1e15);
            vm.startPrank(a);
            u.approve(address(m), type(uint256).max);
            e.approve(address(m), type(uint256).max);
            vm.stopPrank();
        }
        // seed liquidity so borrows are possible
        vm.startPrank(actors[0]);
        m.supply(address(u), 100_000e6);
        m.supply(address(e), 100_000e6);
        vm.stopPrank();
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function _a(uint256 s) internal view returns (address) {
        return actors[s % actors.length];
    }

    function _t(uint256 s) internal view returns (address) {
        return s % 2 == 0 ? address(usdc) : address(eurc);
    }

    function supply(uint256 a, uint256 t, uint256 amt) external {
        amt = bound(amt, 1, 5_000e6);
        vm.startPrank(_a(a));
        try market.supply(_t(t), amt) {} catch {}
        vm.stopPrank();
    }

    function withdraw(uint256 a, uint256 t, uint256 amt) external {
        address u = _a(a);
        uint256 maxW = market.maxWithdrawable(u, _t(t));
        if (maxW == 0) return;
        amt = bound(amt, 1, maxW);
        vm.startPrank(u);
        try market.withdraw(_t(t), amt) {} catch {}
        vm.stopPrank();
    }

    function depositCollateral(uint256 a, uint256 t, uint256 amt) external {
        amt = bound(amt, 1, 5_000e6);
        vm.startPrank(_a(a));
        try market.depositCollateral(_t(t), amt) {} catch {}
        vm.stopPrank();
    }

    function withdrawCollateral(uint256 a, uint256 t, uint256 amt) external {
        address u = _a(a);
        uint256 c = market.collateralBalance(u, _t(t));
        if (c == 0) return;
        amt = bound(amt, 1, c);
        vm.startPrank(u);
        try market.withdrawCollateral(_t(t), amt) {} catch {}
        vm.stopPrank();
    }

    function borrow(uint256 a, uint256 t, uint256 amt, bool maxOut) external {
        address u = _a(a);
        address asset = _t(t);
        (,,,,, uint256 liq) = market.getMarket(asset);
        uint256 capValue = market.getUserPosition(u).borrowCapacityValue;
        uint256 capAssets = asset == address(usdc) ? capValue : capValue * 1e18 / market.eurcPrice();
        uint256 hi = liq < capAssets ? liq : capAssets;
        if (hi == 0) return;
        amt = maxOut ? hi : bound(amt, 1, hi);
        vm.startPrank(u);
        try market.borrow(asset, amt) { borrowOk++; } catch {}
        vm.stopPrank();
    }

    function repay(uint256 a, uint256 t, uint256 amt, bool all) external {
        address u = _a(a);
        MeridianMarket.UserPosition memory p = market.getUserPosition(u);
        uint256 debt = _t(t) == address(usdc) ? p.usdcPosition.debt : p.eurcPosition.debt;
        if (debt == 0) return;
        amt = all ? type(uint256).max : bound(amt, 1, debt);
        vm.startPrank(u);
        try market.repay(_t(t), amt) {} catch {}
        vm.stopPrank();
    }

    function liquidate(uint256 a, uint256 b, uint256 d, uint256 c, uint256 amt) external {
        amt = bound(amt, 1, 50_000e6);
        vm.startPrank(_a(a));
        try market.liquidate(_a(b), _t(d), _t(c), amt, 0) { liqOk++; } catch {}
        vm.stopPrank();
    }

    /// Open a max-leverage EURC-collateralised USDC loan so price moves / time can make it liquidatable.
    function openRiskyLoan(uint256 a, uint256 collAmt) external {
        address u = _a(a);
        collAmt = bound(collAmt, 100e6, 5_000e6);
        vm.startPrank(u);
        try market.depositCollateral(address(eurc), collAmt) {} catch {}
        vm.stopPrank();
        uint256 capValue = market.getUserPosition(u).borrowCapacityValue;
        (,,,,, uint256 liq) = market.getMarket(address(usdc));
        uint256 amt = capValue < liq ? capValue : liq;
        if (amt == 0) return;
        vm.startPrank(u);
        try market.borrow(address(usdc), amt) { borrowOk++; } catch {}
        vm.stopPrank();
    }

    function resolveBadDebt(uint256 b) external {
        try market.resolveBadDebt(_a(b)) { badDebtOk++; } catch {}
    }

    function collectReserves(uint256 t) external {
        vm.startPrank(owner);
        try market.collectReserves(_t(t), owner) {} catch {}
        vm.stopPrank();
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 120 days));
    }

    function movePrice(bool up) external {
        vm.warp(block.timestamp + 1 hours);
        uint256 p = market.eurcPrice();
        uint256 step = p / 100;
        uint256 n = up ? p + step : p - step;
        vm.startPrank(owner);
        try market.setEurcPrice(n) {} catch {}
        vm.stopPrank();
    }
}

contract MeridianInvariantTest is Test {
    MeridianMarket internal market;
    MockERC20 internal usdc;
    MockERC20 internal eurc;
    MeridianHandler internal handler;
    address internal owner = makeAddr("owner");

    function setUp() public {
        usdc = new MockERC20("Mock USDC", "mUSDC", 6);
        eurc = new MockERC20("Mock EURC", "mEURC", 6);
        market = new MeridianMarket(address(usdc), address(eurc), owner, 1.08e18);
        handler = new MeridianHandler(market, usdc, eurc, owner);
        targetContract(address(handler));
        bytes4[] memory sels = new bytes4[](14);
        sels[0] = MeridianHandler.supply.selector;
        sels[1] = MeridianHandler.withdraw.selector;
        sels[2] = MeridianHandler.depositCollateral.selector;
        sels[3] = MeridianHandler.withdrawCollateral.selector;
        sels[4] = MeridianHandler.borrow.selector;
        sels[5] = MeridianHandler.repay.selector;
        sels[6] = MeridianHandler.liquidate.selector;
        sels[7] = MeridianHandler.resolveBadDebt.selector;
        sels[8] = MeridianHandler.collectReserves.selector;
        sels[9] = MeridianHandler.warp.selector;
        sels[10] = MeridianHandler.movePrice.selector;
        sels[11] = MeridianHandler.openRiskyLoan.selector;
        sels[12] = MeridianHandler.movePrice.selector;
        sels[13] = MeridianHandler.warp.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: sels}));
    }

    function _collateralSum(address asset) internal view returns (uint256 sum) {
        uint256 n = handler.actorCount();
        for (uint256 i; i < n; ++i) {
            sum += market.collateralBalance(handler.actors(i), asset);
        }
    }

    function _check(MockERC20 t) internal view {
        MeridianMarket.Market memory m = market.previewMarket(address(t));
        // token balance >= supply - borrow + reserves + sum(collateral)   (rearranged to avoid underflow)
        assertGe(
            t.balanceOf(address(market)) + m.totalBorrowAssets,
            m.totalSupplyAssets + m.reserves + _collateralSum(address(t)),
            "token balance does not cover liabilities"
        );
    }

    function invariant_TokenBalanceCoversLiabilities() public view {
        _check(usdc);
        _check(eurc);
    }

    function invariant_ShareTotalsMatchUserShares() public view {
        address[2] memory assets = [address(usdc), address(eurc)];
        for (uint256 k; k < 2; ++k) {
            uint256 s;
            uint256 b;
            for (uint256 i; i < handler.actorCount(); ++i) {
                s += market.supplyShares(handler.actors(i), assets[k]);
                b += market.borrowShares(handler.actors(i), assets[k]);
            }
            MeridianMarket.Market memory m = market.previewMarket(assets[k]);
            assertEq(s, m.totalSupplyShares, "supply shares");
            assertEq(b, m.totalBorrowShares, "borrow shares");
        }
    }

    function invariant_NoStrandedDebtOrShares() public view {
        address[2] memory assets = [address(usdc), address(eurc)];
        for (uint256 k; k < 2; ++k) {
            MeridianMarket.Market memory m = market.previewMarket(assets[k]);
            if (m.totalBorrowShares == 0) assertEq(m.totalBorrowAssets, 0, "assets without shares");
            if (m.totalBorrowAssets == 0) assertEq(m.totalBorrowShares, 0, "shares without assets");
        }
    }
}
