// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {MeridianMarket} from "../MeridianMarket.sol";
import {MeridianTestBase} from "./MeridianMarket.Base.t.sol";

contract MeridianAdminTest is MeridianTestBase {
    // ---------------- setEurcPrice ----------------
    function test_SetEurcPrice_NonOwnerReverts() public {
        skip(1 hours);
        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, other));
        market.setEurcPrice(1.09e18);
    }

    function test_SetEurcPrice_HappyPathAtExactOnePercent() public {
        skip(1 hours);
        vm.expectEmit(false, false, false, true, address(market));
        emit MeridianMarket.EurcPriceUpdated(1.08e18, 1.0908e18);
        vm.prank(owner);
        market.setEurcPrice(1.0908e18);
        assertEq(market.eurcPrice(), 1.0908e18);
        assertEq(market.lastPriceUpdate(), block.timestamp);
    }

    function test_SetEurcPrice_DownOnePercent() public {
        skip(1 hours);
        vm.prank(owner);
        market.setEurcPrice(1.0692e18);
        assertEq(market.eurcPrice(), 1.0692e18);
    }

    function test_SetEurcPrice_StepTooLarge() public {
        skip(1 hours);
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.PriceChangeTooLarge.selector);
        market.setEurcPrice(1.0908e18 + 1);
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.PriceChangeTooLarge.selector);
        market.setEurcPrice(1.0692e18 - 1);
    }

    function test_SetEurcPrice_BoundsRevert() public {
        skip(1 hours);
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.InvalidPrice.selector);
        market.setEurcPrice(0.8e18 - 1);
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.InvalidPrice.selector);
        market.setEurcPrice(1.3e18 + 1);
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.InvalidPrice.selector);
        market.setEurcPrice(0);
    }

    function test_SetEurcPrice_ReachesLowerAndUpperBounds() public {
        _setPrice(0.8e18);
        assertEq(market.eurcPrice(), 0.8e18);
        assertEq(market.MIN_PRICE(), 0.8e18);
        _setPrice(1.3e18);
        assertEq(market.eurcPrice(), 1.3e18);
    }

    function test_SetEurcPrice_IntervalEnforced() public {
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.PriceUpdateTooSoon.selector);
        market.setEurcPrice(1.09e18);

        skip(1 hours - 1);
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.PriceUpdateTooSoon.selector);
        market.setEurcPrice(1.09e18);

        skip(1);
        vm.prank(owner);
        market.setEurcPrice(1.09e18);

        // immediately again -> too soon
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.PriceUpdateTooSoon.selector);
        market.setEurcPrice(1.09e18);
    }

    // ---------------- ownership ----------------
    function test_RenounceOwnership_AlwaysReverts() public {
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.RenounceDisabled.selector);
        market.renounceOwnership();
        vm.prank(other);
        vm.expectRevert(MeridianMarket.RenounceDisabled.selector);
        market.renounceOwnership();
        assertEq(market.owner(), owner);
    }

    function test_TwoStepOwnershipTransfer() public {
        vm.prank(owner);
        market.transferOwnership(other);
        assertEq(market.owner(), owner);
        assertEq(market.pendingOwner(), other);
        vm.prank(other);
        market.acceptOwnership();
        assertEq(market.owner(), other);

        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, owner));
        market.pause();
    }

    function test_TransferOwnership_NonOwnerReverts() public {
        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, other));
        market.transferOwnership(other);
    }

    // ---------------- pause ----------------
    function test_Pause_OnlyOwner() public {
        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, other));
        market.pause();

        vm.prank(owner);
        market.pause();
        assertTrue(market.paused());

        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, other));
        market.unpause();

        vm.prank(owner);
        market.unpause();
        assertFalse(market.paused());
    }

    function test_Pause_BlocksSupplyAndBorrow() public {
        _usdcLoan(10_000e6, 1_000e6, 100e6);
        vm.prank(owner);
        market.pause();

        vm.prank(lender);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        market.supply(address(usdc), 1e6);

        vm.prank(borrower);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        market.borrow(address(usdc), 1e6);

        // resumes after unpause
        vm.prank(owner);
        market.unpause();
        _supply(lender, usdc, 1e6);
        _borrow(borrower, usdc, 1e6);
    }

    function test_Pause_AllowsRepayWithdrawAndCollateralOps() public {
        _usdcLoan(10_000e6, 1_000e6, 500e6);
        vm.prank(owner);
        market.pause();

        vm.prank(borrower);
        market.repay(address(usdc), 100e6);
        assertEq(_debtOf(borrower, usdc), 400e6);

        vm.prank(liquidator);
        market.repayFor(address(usdc), 100e6, borrower);
        assertEq(_debtOf(borrower, usdc), 300e6);

        vm.prank(lender);
        market.withdraw(address(usdc), 100e6);

        _deposit(borrower, eurc, 10e6);
        assertEq(market.collateralBalance(borrower, address(eurc)), 10e6);

        vm.prank(borrower);
        market.withdrawCollateral(address(eurc), 10e6);
        assertEq(market.collateralBalance(borrower, address(eurc)), 0);

        vm.prank(borrower);
        market.repay(address(usdc), type(uint256).max);
        assertEq(_debtOf(borrower, usdc), 0);
    }

    // ---------------- interest accrual & split ----------------
    function test_Interest_AccrualAndReserveSplit() public {
        // util = 50% -> rate = 2% + 6% * 0.5/0.8 = 5.75% APR
        _usdcLoan(1_000e6, 1_000e6, 500e6);
        skip(365 days);

        MeridianMarket.Market memory m = market.previewMarket(address(usdc));
        uint256 interest = 28_750_000; // 500e6 * 5.75%
        uint256 reserveCut = 2_875_000; // 10%
        assertEq(m.totalBorrowAssets, 500e6 + interest);
        assertEq(m.totalSupplyAssets, 1_000e6 + interest - reserveCut);
        assertEq(m.reserves, reserveCut);
        assertEq(_debtOf(borrower, usdc), 500e6 + interest);

        // realised on next state change; event emitted
        vm.expectEmit(true, false, false, true, address(market));
        emit MeridianMarket.InterestAccrued(address(usdc), interest, reserveCut);
        _supply(other, usdc, 1e6);
        m = market.previewMarket(address(usdc));
        assertEq(m.reserves, reserveCut);
        assertEq(m.lastAccrual, block.timestamp);
    }

    function test_Interest_SupplierEarnsNetOfReserve() public {
        _usdcLoan(1_000e6, 1_000e6, 500e6);
        skip(365 days);
        // 1000 + 25.875 supplier share
        // liquidity-limited: (1000 + 25.875) - 528.75 borrowed
        assertEq(market.maxWithdrawable(lender, address(usdc)), 497_125_000);
        vm.prank(borrower);
        market.repay(address(usdc), type(uint256).max);
        uint256 w = market.maxWithdrawable(lender, address(usdc));
        assertApproxEqAbs(w, 1_025_875_000, 1);
    }

    function test_GetMarket_RatesAtFiftyPercent() public {
        _usdcLoan(1_000e6, 1_000e6, 500e6);
        (uint256 s, uint256 b, uint256 u, uint256 sApr, uint256 bApr, uint256 liq) = market.getMarket(address(usdc));
        assertEq(s, 1_000e6);
        assertEq(b, 500e6);
        assertEq(u, 0.5e18);
        assertEq(bApr, 0.0575e18);
        assertEq(sApr, 0.0575e18 * 5 / 10 * 9 / 10);
        assertEq(liq, 500e6);
    }

    // ---------------- collectReserves ----------------
    function test_CollectReserves_HappyPath() public {
        _usdcLoan(1_000e6, 1_000e6, 500e6);
        skip(365 days);
        vm.prank(borrower);
        market.repay(address(usdc), type(uint256).max);

        uint256 before = usdc.balanceOf(owner);
        vm.expectEmit(true, true, false, true, address(market));
        emit MeridianMarket.ReservesCollected(address(usdc), owner, 2_875_000);
        vm.prank(owner);
        uint256 got = market.collectReserves(address(usdc), owner);
        assertEq(got, 2_875_000);
        assertEq(usdc.balanceOf(owner) - before, 2_875_000);
        assertEq(market.previewMarket(address(usdc)).reserves, 0);
    }

    function test_CollectReserves_Reverts() public {
        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, other));
        market.collectReserves(address(usdc), other);

        vm.prank(owner);
        vm.expectRevert(MeridianMarket.ZeroAddress.selector);
        market.collectReserves(address(usdc), address(0));

        vm.prank(owner);
        vm.expectRevert(MeridianMarket.NoCollectibleReserves.selector);
        market.collectReserves(address(usdc), owner);

        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(MeridianMarket.UnsupportedAsset.selector, other));
        market.collectReserves(other, owner);
    }

    function test_CollectReserves_NeverTouchesCollateral() public {
        // reserves exist but cash (supply+reserves-borrow) is the only collectible amount
        _usdcLoan(1_000e6, 5_000e6, 800e6);
        skip(365 days);
        vm.prank(owner);
        market.collectReserves(address(usdc), owner);
        // collateral still fully backed
        assertGe(usdc.balanceOf(address(market)), 5_000e6);
    }
}
