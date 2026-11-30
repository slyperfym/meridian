// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {MeridianMarket} from "../MeridianMarket.sol";
import {MeridianTestBase} from "./MeridianMarket.Base.t.sol";

contract MeridianFuzzTest is MeridianTestBase {
    /// Supply then withdraw everything possible: never more than deposited.
    function testFuzz_SupplyWithdrawRoundTripNeverProfits(uint256 amount) public {
        amount = bound(amount, 1e6, 1e12);
        uint256 before = usdc.balanceOf(lender);
        _supply(lender, usdc, amount);

        uint256 maxW = market.maxWithdrawable(lender, address(usdc));
        assertLe(maxW, amount, "preview exceeds deposit");
        vm.prank(lender);
        market.withdraw(address(usdc), maxW);

        assertLe(usdc.balanceOf(lender), before, "round trip profited");
        assertGe(usdc.balanceOf(lender) + 1, before, "lost more than 1 wei-unit");
    }

    /// Same property with an existing pool carrying outstanding borrows (no time elapsed).
    function testFuzz_RoundTripWithExistingPool(uint256 seed, uint256 borrowed, uint256 amount) public {
        seed = bound(seed, 10e6, 1e12);
        borrowed = bound(borrowed, 1e6, seed / 2);
        amount = bound(amount, 1e6, 1e12);
        _supply(other, usdc, seed);
        _deposit(borrower, usdc, borrowed * 2);
        _borrow(borrower, usdc, borrowed);

        uint256 before = usdc.balanceOf(lender);
        _supply(lender, usdc, amount);
        uint256 maxW = market.maxWithdrawable(lender, address(usdc));
        assertLe(maxW, amount);
        vm.prank(lender);
        market.withdraw(address(usdc), maxW);
        assertLe(usdc.balanceOf(lender), before);
    }

    /// Withdrawing an amount strictly greater than the supplied balance always reverts.
    function testFuzz_CannotWithdrawMoreThanSupplied(uint256 amount, uint256 extra) public {
        amount = bound(amount, 1e6, 1e12);
        extra = bound(extra, 1, 1e12);
        _supply(lender, usdc, amount);
        _supply(other, usdc, 1e12); // plenty of liquidity so only the share check can fire
        vm.prank(lender);
        vm.expectRevert(MeridianMarket.InsufficientSupply.selector);
        market.withdraw(address(usdc), amount + extra + 1);
    }

    /// Borrow then immediately repay (max) costs exactly the principal and clears all debt.
    function testFuzz_BorrowRepayIsExactAtSameTimestamp(uint256 amount) public {
        amount = bound(amount, 1, 1e12);
        _supply(lender, usdc, 1e13);
        _deposit(borrower, usdc, amount * 2 + 1);
        _borrow(borrower, usdc, amount);
        vm.prank(borrower);
        uint256 paid = market.repay(address(usdc), type(uint256).max);
        assertEq(paid, amount);
        MeridianMarket.Market memory m = market.previewMarket(address(usdc));
        assertEq(m.totalBorrowAssets, 0);
        assertEq(m.totalBorrowShares, 0);
    }

    /// The LTV check: borrowing is allowed iff debt value <= 80% of collateral value.
    function testFuzz_BorrowLimitIsEightyPercent(uint256 coll, uint256 amount) public {
        coll = bound(coll, 1e6, 1e12);
        amount = bound(amount, 1, 2e12);
        _supply(lender, usdc, 1e13);
        _deposit(borrower, usdc, coll);
        vm.prank(borrower);
        if (amount > coll * 8 / 10) {
            vm.expectRevert(MeridianMarket.BorrowLimitExceeded.selector);
        }
        market.borrow(address(usdc), amount);
    }

    /// Interest never makes borrow < supply-side + reserves bookkeeping: S + R - B is conserved by accrual.
    function testFuzz_AccrualConservesNetLiquidity(uint256 borrowed, uint256 elapsed) public {
        borrowed = bound(borrowed, 1e6, 1e12);
        elapsed = bound(elapsed, 1, 5 * 365 days);
        _supply(lender, usdc, 1e12);
        _deposit(borrower, usdc, borrowed * 2);
        _borrow(borrower, usdc, borrowed);
        MeridianMarket.Market memory a = market.previewMarket(address(usdc));
        skip(elapsed);
        MeridianMarket.Market memory b = market.previewMarket(address(usdc));
        assertGe(b.totalBorrowAssets, a.totalBorrowAssets);
        // interest split: borrower's added debt == supplier gain + reserve gain
        assertEq(
            b.totalBorrowAssets - a.totalBorrowAssets,
            (b.totalSupplyAssets - a.totalSupplyAssets) + (b.reserves - a.reserves)
        );
    }
}
