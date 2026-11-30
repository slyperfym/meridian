// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {MeridianMarket} from "../MeridianMarket.sol";
import {MeridianTestBase} from "./MeridianMarket.Base.t.sol";

contract MeridianLiquidationTest is MeridianTestBase {
    /// Borrower: 1000 EURC collateral, 860 USDC debt. EURC price then falls to 0.9.
    function _unhealthyEurcCollateral() internal {
        _supply(lender, usdc, 10_000e6);
        _supply(lender, eurc, 10_000e6);
        _deposit(borrower, eurc, 1_000e6);
        _borrow(borrower, usdc, 860e6); // cap = 1080 * 0.8 = 864
        _setPrice(0.9e18);
    }

    /// Fully-utilised loan (68% APR at 100% util) left for 470 days => debt ~1500 > collateral ~1000.
    function _insolvent() internal {
        _supply(lender, usdc, 800e6);
        _deposit(borrower, usdc, 1_000e6 + 7);
        _borrow(borrower, usdc, 800e6);
        skip(470 days);
    }

    // ---------------- reverts ----------------
    function test_Liquidate_HealthyReverts() public {
        _supply(lender, usdc, 10_000e6);
        _deposit(borrower, eurc, 1_000e6);
        _borrow(borrower, usdc, 860e6);
        vm.prank(liquidator);
        vm.expectRevert(MeridianMarket.PositionNotLiquidatable.selector);
        market.liquidate(borrower, address(usdc), address(eurc), 100e6, 0);
    }

    function test_Liquidate_NoDebtAccountReverts() public {
        vm.prank(liquidator);
        vm.expectRevert(MeridianMarket.PositionNotLiquidatable.selector);
        market.liquidate(other, address(usdc), address(eurc), 1e6, 0);
    }

    function test_Liquidate_ZeroAmountAndUnsupported() public {
        _unhealthyEurcCollateral();
        vm.prank(liquidator);
        vm.expectRevert(MeridianMarket.ZeroAmount.selector);
        market.liquidate(borrower, address(usdc), address(eurc), 0, 0);
        vm.prank(liquidator);
        vm.expectRevert(abi.encodeWithSelector(MeridianMarket.UnsupportedAsset.selector, other));
        market.liquidate(borrower, other, address(eurc), 1e6, 0);
        vm.prank(liquidator);
        vm.expectRevert(abi.encodeWithSelector(MeridianMarket.UnsupportedAsset.selector, other));
        market.liquidate(borrower, address(usdc), other, 1e6, 0);
    }

    // ---------------- close factor & bonus ----------------
    function test_Liquidate_CloseFactorCapsRepayment() public {
        _unhealthyEurcCollateral();
        uint256 debt = _debtOf(borrower, usdc);
        uint256 collBefore = market.collateralBalance(borrower, address(eurc));
        uint256 liqUsdc = usdc.balanceOf(liquidator);
        uint256 liqEurc = eurc.balanceOf(liquidator);

        vm.prank(liquidator);
        (uint256 paid, uint256 seized) = market.liquidate(borrower, address(usdc), address(eurc), type(uint256).max, 0);

        assertEq(paid, debt / 2, "50% close factor");
        assertEq(seized, paid * 1.05e18 / 0.9e18, "5% bonus at EURC=0.9");
        assertEq(usdc.balanceOf(liquidator), liqUsdc - paid);
        assertEq(eurc.balanceOf(liquidator), liqEurc + seized);
        assertEq(market.collateralBalance(borrower, address(eurc)), collBefore - seized);
        assertApproxEqAbs(_debtOf(borrower, usdc), debt - paid, 1);
    }

    function test_Liquidate_EmitsEventAndPartialAmount() public {
        _unhealthyEurcCollateral();
        uint256 expectedSeized = uint256(100e6) * 1.05e18 / 0.9e18; // 116_666_666
        vm.expectEmit(true, true, true, true, address(market));
        emit MeridianMarket.Liquidated(
            liquidator, borrower, address(usdc), address(eurc), 100e6, expectedSeized
        );
        vm.prank(liquidator);
        (uint256 paid, uint256 seized) = market.liquidate(borrower, address(usdc), address(eurc), 100e6, 0);
        assertEq(paid, 100e6);
        assertEq(seized, expectedSeized);
        assertEq(expectedSeized, 116_666_666);
    }

    function test_Liquidate_BonusMakesLiquidatorProfitable() public {
        _unhealthyEurcCollateral();
        vm.prank(liquidator);
        (uint256 paid, uint256 seized) = market.liquidate(borrower, address(usdc), address(eurc), 200e6, 0);
        // seized EURC value (0.9) must exceed paid USDC by ~5%
        uint256 seizedValue = seized * 0.9e18 / 1e18;
        assertGe(seizedValue, paid);
        assertApproxEqRel(seizedValue, paid * 105 / 100, 1e12);
    }

    function test_Liquidate_MinCollateralOutReverts() public {
        _unhealthyEurcCollateral();
        vm.prank(liquidator);
        vm.expectRevert(MeridianMarket.InsufficientCollateralOut.selector);
        market.liquidate(borrower, address(usdc), address(eurc), 100e6, 116_666_667);

        vm.prank(liquidator);
        (, uint256 seized) = market.liquidate(borrower, address(usdc), address(eurc), 100e6, 116_666_666);
        assertEq(seized, 116_666_666);
    }

    // ---------------- pause ----------------
    function test_Liquidate_AllowedWhilePaused() public {
        _unhealthyEurcCollateral();
        vm.prank(owner);
        market.pause();
        vm.prank(liquidator);
        (uint256 paid,) = market.liquidate(borrower, address(usdc), address(eurc), 50e6, 0);
        assertEq(paid, 50e6);
    }

    // ---------------- capped by collateral + dust write-off ----------------
    function test_Liquidate_RepaymentCappedByCollateral_AndDustWrittenOff() public {
        _insolvent();
        uint256 collateral = 1_000e6 + 7;

        // 1st liquidation: bound by the 50% close factor
        uint256 debt1 = _debtOf(borrower, usdc);
        assertGt(debt1, 1_400e6);
        vm.prank(liquidator);
        (uint256 paid1, uint256 seized1) = market.liquidate(borrower, address(usdc), address(usdc), type(uint256).max, 0);
        assertEq(paid1, debt1 / 2);
        assertEq(seized1, paid1 * 1.05e18 / 1e18);
        uint256 collLeft = collateral - seized1;
        assertEq(market.collateralBalance(borrower, address(usdc)), collLeft);
        uint256 debt2 = _debtOf(borrower, usdc);
        assertApproxEqAbs(debt2, debt1 - paid1, 1);

        // 2nd: close-factor limit exceeds what collateral can back -> capped by collateral
        uint256 expectedPaid = collLeft * 1e18 / 1.05e18;
        uint256 expectedSeized = expectedPaid * 1.05e18 / 1e18;
        assertLt(expectedPaid, debt2 / 2);
        vm.prank(liquidator);
        (uint256 paid2, uint256 seized2) = market.liquidate(borrower, address(usdc), address(usdc), type(uint256).max, 0);
        assertEq(paid2, expectedPaid);
        assertEq(seized2, expectedSeized);
        assertLe(seized2, collLeft);
        // non-divisible collateral: a sliver is left that the sweep must clear
        assertGt(collLeft - seized2, 0, "scenario leaves a non-divisible remainder");

        // fully written off: no stranded debt or collateral
        assertEq(market.collateralBalance(borrower, address(usdc)), 0);
        assertEq(market.borrowShares(borrower, address(usdc)), 0);
        assertEq(_debtOf(borrower, usdc), 0);
        MeridianMarket.Market memory m = market.previewMarket(address(usdc));
        assertEq(m.totalBorrowAssets, 0);
        assertEq(m.totalBorrowShares, 0);
        MeridianMarket.UserPosition memory p = market.getUserPosition(borrower);
        assertEq(p.totalDebtValue, 0);
        assertEq(p.healthFactor, type(uint256).max);
    }

    function test_BadDebt_ReservesRemainBackedByCash_AndCollectable() public {
        _insolvent();
        vm.startPrank(liquidator);
        market.liquidate(borrower, address(usdc), address(usdc), type(uint256).max, 0);
        market.liquidate(borrower, address(usdc), address(usdc), type(uint256).max, 0);
        vm.stopPrank();

        MeridianMarket.Market memory m = market.previewMarket(address(usdc));
        assertEq(m.totalBorrowAssets, 0);
        assertGt(m.reserves, 60e6); // 10% of ~700e6 interest (+ swept dust)
        // all remaining liabilities are cash-backed
        assertGe(usdc.balanceOf(address(market)), m.totalSupplyAssets + m.reserves);

        // owner collects the full reserve
        uint256 before = usdc.balanceOf(owner);
        vm.prank(owner);
        uint256 got = market.collectReserves(address(usdc), owner);
        assertEq(got, m.reserves);
        assertEq(usdc.balanceOf(owner) - before, m.reserves);

        // and the supplier can still exit in full
        uint256 maxW = market.maxWithdrawable(lender, address(usdc));
        assertGt(maxW, 0);
        vm.prank(lender);
        market.withdraw(address(usdc), maxW);
        MeridianMarket.Market memory m2 = market.previewMarket(address(usdc));
        assertGe(usdc.balanceOf(address(market)), m2.totalSupplyAssets + m2.reserves);
        // supplier absorbed the bad debt (<= 800 + their interest share)
        assertLt(maxW, 1_300e6);
    }

    // ---------------- resolveBadDebt ----------------
    /// 1000 raw-unit collateral (value == dust threshold), 800 raw-unit debt, compounding for 10y.
    function _dustPosition() internal {
        _supply(lender, usdc, 1_000e6);
        _deposit(borrower, usdc, 1_000);
        _borrow(borrower, usdc, 800);
        skip(10 * 365 days);
    }

    function test_ResolveBadDebt_DustPositionWrittenOff() public {
        _dustPosition();
        assertLt(market.getUserPosition(borrower).healthFactor, 1e18);

        vm.expectEmit(true, true, false, false, address(market));
        emit MeridianMarket.BadDebtWrittenOff(borrower, address(usdc), 0, 0);
        vm.prank(other);
        market.resolveBadDebt(borrower);

        assertEq(market.borrowShares(borrower, address(usdc)), 0);
        assertEq(market.collateralBalance(borrower, address(usdc)), 0);
        MeridianMarket.Market memory m = market.previewMarket(address(usdc));
        assertEq(m.totalBorrowAssets, 0);
        assertEq(m.totalBorrowShares, 0);
        assertGe(usdc.balanceOf(address(market)), m.totalSupplyAssets + m.reserves);
    }

    function test_ResolveBadDebt_AllowedWhilePaused() public {
        _dustPosition();
        vm.prank(owner);
        market.pause();
        vm.prank(other);
        market.resolveBadDebt(borrower);
        assertEq(market.borrowShares(borrower, address(usdc)), 0);
    }

    function test_ResolveBadDebt_NotResolvable() public {
        // no debt
        vm.expectRevert(MeridianMarket.NotResolvable.selector);
        market.resolveBadDebt(other);

        // healthy
        _supply(lender, usdc, 1_000e6);
        _deposit(borrower, usdc, 1_000e6);
        _borrow(borrower, usdc, 100e6);
        vm.expectRevert(MeridianMarket.NotResolvable.selector);
        market.resolveBadDebt(borrower);
    }

    function test_ResolveBadDebt_NotResolvableWhenCollateralAboveDust() public {
        _supply(lender, usdc, 1_000e6);
        _deposit(borrower, usdc, 1_001); // value > 1000
        _borrow(borrower, usdc, 800);
        skip(10 * 365 days);
        assertLt(market.getUserPosition(borrower).healthFactor, 1e18);
        vm.expectRevert(MeridianMarket.NotResolvable.selector);
        market.resolveBadDebt(borrower);
    }
}
