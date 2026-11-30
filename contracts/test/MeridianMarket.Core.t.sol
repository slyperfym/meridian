// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {MeridianMarket} from "../MeridianMarket.sol";
import {MockERC20} from "../test-helpers/MockERC20.sol";
import {MeridianTestBase} from "./MeridianMarket.Base.t.sol";

contract MeridianCoreTest is MeridianTestBase {
    // ---------------- deployment ----------------
    function test_Deploy_InitialState() public view {
        assertEq(market.usdc(), address(usdc));
        assertEq(market.eurc(), address(eurc));
        assertEq(market.owner(), owner);
        assertEq(market.eurcPrice(), INITIAL_PRICE);
        assertEq(market.lastPriceUpdate(), block.timestamp);
        assertFalse(market.paused());
    }

    function test_Deploy_RevertsOnBadConfig() public {
        MockERC20 dec18 = new MockERC20("X", "X", 18);
        vm.expectRevert(MeridianMarket.ZeroAddress.selector);
        new MeridianMarket(address(0), address(eurc), owner, INITIAL_PRICE);
        vm.expectRevert(MeridianMarket.ZeroAddress.selector);
        new MeridianMarket(address(usdc), address(0), owner, INITIAL_PRICE);
        vm.expectRevert(MeridianMarket.InvalidAssetConfiguration.selector);
        new MeridianMarket(address(usdc), address(usdc), owner, INITIAL_PRICE);
        vm.expectRevert(MeridianMarket.InvalidAssetConfiguration.selector);
        new MeridianMarket(address(usdc), makeAddr("eoa"), owner, INITIAL_PRICE);
        vm.expectRevert(MeridianMarket.InvalidAssetConfiguration.selector);
        new MeridianMarket(address(usdc), address(dec18), owner, INITIAL_PRICE);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
        new MeridianMarket(address(usdc), address(eurc), address(0), INITIAL_PRICE);
    }

    // ---------------- initialEurcPrice ----------------
    function _deployWithPrice(uint256 price) internal returns (MeridianMarket) {
        return new MeridianMarket(address(usdc), address(eurc), owner, price);
    }

    function test_Deploy_InitialPriceAcceptedAtLowerBound() public {
        MeridianMarket m = _deployWithPrice(0.8e18);
        assertEq(m.eurcPrice(), 0.8e18);
        assertEq(m.lastPriceUpdate(), block.timestamp);
    }

    function test_Deploy_InitialPriceAcceptedAtUpperBound() public {
        MeridianMarket m = _deployWithPrice(1.3e18);
        assertEq(m.eurcPrice(), 1.3e18);
    }

    function test_Deploy_InitialPriceRevertsJustBelowLowerBound() public {
        vm.expectRevert(MeridianMarket.InvalidInitialPrice.selector);
        _deployWithPrice(0.8e18 - 1);
    }

    function test_Deploy_InitialPriceRevertsJustAboveUpperBound() public {
        vm.expectRevert(MeridianMarket.InvalidInitialPrice.selector);
        _deployWithPrice(1.3e18 + 1);
    }

    function test_Deploy_InitialPriceRevertsOnZeroAndOldBoundRegion() public {
        vm.expectRevert(MeridianMarket.InvalidInitialPrice.selector);
        _deployWithPrice(0);
        vm.expectRevert(MeridianMarket.InvalidInitialPrice.selector);
        _deployWithPrice(type(uint256).max);
    }

    function test_Deploy_InitialPriceBelowOldMinimumNowAccepted() public {
        // 0.85e18 was below the old 0.9e18 floor; valid under the new 0.8e18 floor.
        MeridianMarket m = _deployWithPrice(0.85e18);
        assertEq(m.eurcPrice(), 0.85e18);
    }

    function test_Deploy_ConstantBounds() public view {
        assertEq(market.MIN_PRICE(), 0.8e18);
        assertEq(market.MAX_PRICE(), 1.3e18);
    }

    function testFuzz_Deploy_InitialPrice(uint256 price) public {
        if (price < MIN_PRICE || price > MAX_PRICE) {
            vm.expectRevert(MeridianMarket.InvalidInitialPrice.selector);
            _deployWithPrice(price);
        } else {
            assertEq(_deployWithPrice(price).eurcPrice(), price);
        }
    }

    function test_Deploy_AtLowerBoundCannotStepBelowButCanStepUp() public {
        MeridianMarket m = _deployWithPrice(0.8e18);
        skip(1 hours);
        vm.prank(owner);
        vm.expectRevert(MeridianMarket.InvalidPrice.selector);
        m.setEurcPrice(0.792e18);
        vm.prank(owner);
        m.setEurcPrice(0.808e18);
        assertEq(m.eurcPrice(), 0.808e18);
    }

    // ---------------- supply ----------------
    function test_Supply_HappyPath() public {
        uint256 amt = 1_000e6;
        vm.expectEmit(true, true, false, true, address(market));
        emit MeridianMarket.Supplied(lender, address(usdc), amt, amt * 1e6);
        vm.prank(lender);
        uint256 shares = market.supply(address(usdc), amt);

        assertEq(shares, amt * 1e6);
        assertEq(market.supplyShares(lender, address(usdc)), shares);
        assertEq(usdc.balanceOf(address(market)), amt);
        assertEq(usdc.balanceOf(lender), FUND - amt);
        assertEq(market.previewMarket(address(usdc)).totalSupplyAssets, amt);
    }

    function test_Supply_EurcMarketIsIndependent() public {
        _supply(lender, eurc, 500e6);
        assertEq(market.previewMarket(address(eurc)).totalSupplyAssets, 500e6);
        assertEq(market.previewMarket(address(usdc)).totalSupplyAssets, 0);
    }

    function test_Supply_Reverts() public {
        vm.prank(lender);
        vm.expectRevert(MeridianMarket.ZeroAmount.selector);
        market.supply(address(usdc), 0);

        address bad = makeAddr("badToken");
        vm.prank(lender);
        vm.expectRevert(abi.encodeWithSelector(MeridianMarket.UnsupportedAsset.selector, bad));
        market.supply(bad, 1e6);
    }

    // ---------------- withdraw ----------------
    function test_Withdraw_Partial() public {
        _supply(lender, usdc, 1_000e6);
        vm.expectEmit(true, true, false, false, address(market));
        emit MeridianMarket.Withdrawn(lender, address(usdc), 400e6, 0);
        vm.prank(lender);
        uint256 burned = market.withdraw(address(usdc), 400e6);

        assertGt(burned, 0);
        assertEq(market.supplyShares(lender, address(usdc)), 1_000e6 * 1e6 - burned);
        assertEq(usdc.balanceOf(lender), FUND - 600e6);
        assertEq(usdc.balanceOf(address(market)), 600e6);
    }

    function test_Withdraw_FullViaMaxWithdrawable() public {
        _supply(lender, usdc, 1_000e6);
        uint256 maxW = market.maxWithdrawable(lender, address(usdc));
        assertEq(maxW, 1_000e6);
        vm.prank(lender);
        market.withdraw(address(usdc), maxW);
        assertEq(usdc.balanceOf(lender), FUND);
        assertEq(market.supplyShares(lender, address(usdc)), 0);
    }

    function test_Withdraw_Reverts() public {
        _supply(lender, usdc, 1_000e6);
        vm.prank(lender);
        vm.expectRevert(MeridianMarket.ZeroAmount.selector);
        market.withdraw(address(usdc), 0);

        // someone with no supply shares
        vm.prank(other);
        vm.expectRevert(MeridianMarket.InsufficientSupply.selector);
        market.withdraw(address(usdc), 1e6);

        // more than own supply
        vm.prank(lender);
        vm.expectRevert(MeridianMarket.InsufficientSupply.selector);
        market.withdraw(address(usdc), 1_001e6);

        // liquidity: 900 borrowed, only 100 liquid
        _deposit(borrower, usdc, 2_000e6);
        _borrow(borrower, usdc, 900e6);
        vm.prank(lender);
        vm.expectRevert(MeridianMarket.InsufficientLiquidity.selector);
        market.withdraw(address(usdc), 200e6);
        // withdrawing within liquidity works
        vm.prank(lender);
        market.withdraw(address(usdc), 100e6);
    }

    // ---------------- collateral ----------------
    function test_DepositCollateral_HappyPath() public {
        vm.expectEmit(true, true, false, true, address(market));
        emit MeridianMarket.CollateralDeposited(borrower, address(eurc), 300e6);
        _deposit(borrower, eurc, 300e6);

        assertEq(market.collateralBalance(borrower, address(eurc)), 300e6);
        assertEq(eurc.balanceOf(address(market)), 300e6);
        // collateral does not count as supplied liquidity
        assertEq(market.previewMarket(address(eurc)).totalSupplyAssets, 0);
        MeridianMarket.UserPosition memory p = market.getUserPosition(borrower);
        assertEq(p.totalCollateralValue, 324e6); // 300 * 1.08
        assertEq(p.borrowCapacityValue, 259_200_000); // *0.8
        assertEq(p.healthFactor, type(uint256).max);
    }

    function test_DepositCollateral_Reverts() public {
        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.ZeroAmount.selector);
        market.depositCollateral(address(usdc), 0);
        vm.prank(borrower);
        vm.expectRevert(abi.encodeWithSelector(MeridianMarket.UnsupportedAsset.selector, other));
        market.depositCollateral(other, 1);
    }

    function test_WithdrawCollateral_HappyPathNoDebt() public {
        _deposit(borrower, usdc, 1_000e6);
        vm.expectEmit(true, true, false, true, address(market));
        emit MeridianMarket.CollateralWithdrawn(borrower, address(usdc), 1_000e6);
        vm.prank(borrower);
        market.withdrawCollateral(address(usdc), 1_000e6);
        assertEq(usdc.balanceOf(borrower), FUND);
        assertEq(market.collateralBalance(borrower, address(usdc)), 0);
    }

    function test_WithdrawCollateral_Reverts() public {
        _usdcLoan(10_000e6, 1_000e6, 800e6);

        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.ZeroAmount.selector);
        market.withdrawCollateral(address(usdc), 0);

        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.InsufficientCollateral.selector);
        market.withdrawCollateral(address(usdc), 1_001e6);

        // would leave 900*0.85 = 765 < 800 debt
        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.UnhealthyPosition.selector);
        market.withdrawCollateral(address(usdc), 100e6);

        // 950*0.85 = 807.5 >= 800: allowed (health, not LTV, gates withdrawals)
        vm.prank(borrower);
        market.withdrawCollateral(address(usdc), 50e6);
        assertEq(market.collateralBalance(borrower, address(usdc)), 950e6);
    }

    // ---------------- borrow ----------------
    function test_Borrow_HappyPath() public {
        _supply(lender, usdc, 10_000e6);
        _deposit(borrower, usdc, 1_000e6);
        vm.expectEmit(true, true, false, true, address(market));
        emit MeridianMarket.Borrowed(borrower, address(usdc), 500e6, 500e6 * 1e6);
        uint256 shares = _borrow(borrower, usdc, 500e6);

        assertEq(shares, 500e6 * 1e6);
        assertEq(market.borrowShares(borrower, address(usdc)), shares);
        assertEq(usdc.balanceOf(borrower), FUND - 1_000e6 + 500e6);
        MeridianMarket.UserPosition memory p = market.getUserPosition(borrower);
        assertEq(p.usdcPosition.debt, 500e6);
        assertEq(p.totalDebtValue, 500e6);
        assertEq(p.healthFactor, 1.7e18); // 1000*0.85/500
        assertEq(market.previewMarket(address(usdc)).totalBorrowAssets, 500e6);
    }

    function test_Borrow_AtExactLtvAllowed() public {
        _usdcLoan(10_000e6, 1_000e6, 800e6);
        assertEq(_debtOf(borrower, usdc), 800e6);
    }

    function test_Borrow_CrossAssetUsesPrice() public {
        _supply(lender, eurc, 10_000e6);
        _deposit(borrower, usdc, 1_000e6);
        // 740 EURC * 1.08 = 799.2 <= 800
        _borrow(borrower, eurc, 740e6);
        assertEq(eurc.balanceOf(borrower), FUND + 740e6);
        // +1 EURC => 800.28 > 800
        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.BorrowLimitExceeded.selector);
        market.borrow(address(eurc), 1e6);
    }

    function test_Borrow_Reverts() public {
        _supply(lender, usdc, 100e6);
        _deposit(borrower, usdc, 1_000e6);

        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.ZeroAmount.selector);
        market.borrow(address(usdc), 0);

        vm.prank(borrower);
        vm.expectRevert(abi.encodeWithSelector(MeridianMarket.UnsupportedAsset.selector, other));
        market.borrow(other, 1);

        // more than available liquidity
        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.InsufficientLiquidity.selector);
        market.borrow(address(usdc), 100e6 + 1);

        // no collateral at all
        vm.prank(other);
        vm.expectRevert(MeridianMarket.BorrowLimitExceeded.selector);
        market.borrow(address(usdc), 1e6);
    }

    function test_Borrow_OverLtvReverts() public {
        _supply(lender, usdc, 10_000e6);
        _deposit(borrower, usdc, 1_000e6);
        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.BorrowLimitExceeded.selector);
        market.borrow(address(usdc), 800e6 + 1);
    }

    // ---------------- repay ----------------
    function test_Repay_Partial() public {
        _usdcLoan(10_000e6, 1_000e6, 500e6);
        vm.expectEmit(true, true, true, false, address(market));
        emit MeridianMarket.Repaid(borrower, borrower, address(usdc), 200e6, 0);
        vm.prank(borrower);
        uint256 paid = market.repay(address(usdc), 200e6);
        assertEq(paid, 200e6);
        assertEq(_debtOf(borrower, usdc), 300e6);
        assertEq(usdc.balanceOf(borrower), FUND - 1_000e6 + 500e6 - 200e6);
    }

    function test_Repay_MaxUint_RepaysFullDebt() public {
        _usdcLoan(10_000e6, 1_000e6, 500e6);
        vm.prank(borrower);
        uint256 paid = market.repay(address(usdc), type(uint256).max);
        assertEq(paid, 500e6);
        assertEq(_debtOf(borrower, usdc), 0);
        assertEq(market.borrowShares(borrower, address(usdc)), 0);
        MeridianMarket.Market memory m = market.previewMarket(address(usdc));
        assertEq(m.totalBorrowAssets, 0);
        assertEq(m.totalBorrowShares, 0);
    }

    function test_Repay_AmountAboveDebtIsCapped() public {
        _usdcLoan(10_000e6, 1_000e6, 500e6);
        uint256 balBefore = usdc.balanceOf(borrower);
        vm.prank(borrower);
        uint256 paid = market.repay(address(usdc), 900e6);
        assertEq(paid, 500e6);
        assertEq(usdc.balanceOf(borrower), balBefore - 500e6);
    }

    function test_RepayFor_ThirdPartyPays() public {
        _usdcLoan(10_000e6, 1_000e6, 500e6);
        uint256 payerBefore = usdc.balanceOf(liquidator);
        vm.expectEmit(true, true, true, false, address(market));
        emit MeridianMarket.Repaid(liquidator, borrower, address(usdc), 100e6, 0);
        vm.prank(liquidator);
        uint256 paid = market.repayFor(address(usdc), 100e6, borrower);
        assertEq(paid, 100e6);
        assertEq(usdc.balanceOf(liquidator), payerBefore - 100e6);
        assertEq(_debtOf(borrower, usdc), 400e6);

        vm.prank(liquidator);
        paid = market.repayFor(address(usdc), type(uint256).max, borrower);
        assertEq(paid, 400e6);
        assertEq(_debtOf(borrower, usdc), 0);
    }

    function test_Repay_Reverts() public {
        _usdcLoan(10_000e6, 1_000e6, 500e6);
        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.ZeroAmount.selector);
        market.repay(address(usdc), 0);

        vm.prank(other);
        vm.expectRevert(MeridianMarket.NoDebt.selector);
        market.repay(address(usdc), 1e6);

        // borrower has USDC debt but no EURC debt
        vm.prank(borrower);
        vm.expectRevert(MeridianMarket.NoDebt.selector);
        market.repay(address(eurc), 1e6);

        vm.prank(liquidator);
        vm.expectRevert(MeridianMarket.ZeroAddress.selector);
        market.repayFor(address(usdc), 1e6, address(0));

        vm.prank(liquidator);
        vm.expectRevert(MeridianMarket.NoDebt.selector);
        market.repayFor(address(usdc), 1e6, other);

        vm.prank(borrower);
        vm.expectRevert(abi.encodeWithSelector(MeridianMarket.UnsupportedAsset.selector, other));
        market.repay(other, 1);
    }
}
