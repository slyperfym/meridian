// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {MeridianMarket} from "../MeridianMarket.sol";
import {MockERC20} from "../test-helpers/MockERC20.sol";

abstract contract MeridianTestBase is Test {
    MeridianMarket internal market;
    MockERC20 internal usdc;
    MockERC20 internal eurc;

    address internal owner = makeAddr("owner");
    address internal lender = makeAddr("lender");
    address internal borrower = makeAddr("borrower");
    address internal liquidator = makeAddr("liquidator");
    address internal other = makeAddr("other");

    uint256 internal constant FUND = 1e15; // raw units per actor per token
    uint256 internal constant INITIAL_PRICE = 1.08e18;
    uint256 internal constant MIN_PRICE = 0.8e18;
    uint256 internal constant MAX_PRICE = 1.3e18;

    function setUp() public virtual {
        usdc = new MockERC20("Mock USDC", "mUSDC", 6);
        eurc = new MockERC20("Mock EURC", "mEURC", 6);
        market = new MeridianMarket(address(usdc), address(eurc), owner, INITIAL_PRICE);

        address[4] memory actors = [lender, borrower, liquidator, other];
        for (uint256 i; i < actors.length; ++i) {
            usdc.mint(actors[i], FUND);
            eurc.mint(actors[i], FUND);
            vm.startPrank(actors[i]);
            usdc.approve(address(market), type(uint256).max);
            eurc.approve(address(market), type(uint256).max);
            vm.stopPrank();
        }
    }

    // ---------- helpers ----------
    function _supply(address who, MockERC20 t, uint256 amt) internal returns (uint256 shares) {
        vm.prank(who);
        shares = market.supply(address(t), amt);
    }

    function _deposit(address who, MockERC20 t, uint256 amt) internal {
        vm.prank(who);
        market.depositCollateral(address(t), amt);
    }

    function _borrow(address who, MockERC20 t, uint256 amt) internal returns (uint256 shares) {
        vm.prank(who);
        shares = market.borrow(address(t), amt);
    }

    function _debtOf(address who, MockERC20 t) internal view returns (uint256) {
        MeridianMarket.UserPosition memory p = market.getUserPosition(who);
        return address(t) == address(usdc) ? p.usdcPosition.debt : p.eurcPosition.debt;
    }

    /// Step the EURC price toward `target` by <=1% per hour.
    function _setPrice(uint256 target) internal {
        uint256 p = market.eurcPrice();
        while (p != target) {
            skip(1 hours);
            uint256 step = p / 100;
            uint256 next;
            if (target > p) next = target - p > step ? p + step : target;
            else next = p - target > step ? p - step : target;
            vm.prank(owner);
            market.setEurcPrice(next);
            p = next;
        }
    }

    /// lender supplies `supplied` USDC, borrower posts `coll` USDC collateral and borrows `amt` USDC.
    function _usdcLoan(uint256 supplied, uint256 coll, uint256 amt) internal {
        _supply(lender, usdc, supplied);
        _deposit(borrower, usdc, coll);
        _borrow(borrower, usdc, amt);
    }
}
