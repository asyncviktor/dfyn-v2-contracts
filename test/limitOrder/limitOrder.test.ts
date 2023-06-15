import { BigNumber } from "@ethersproject/bignumber";
import { expect } from "chai";
import { ethers, network } from "hardhat";
import {
  addLiquidityViaManager,
  _addLiquidityViaManager,
  removeLiquidityViaManager,
  collectFees,
  collectProtocolFee,
  getDx,
  getDy,
  getTickAtCurrentPrice,
  LinkedListHelper,
  // swapViaRouter,
  TWO_POW_128,
  swapViaRouter,
  CreateLimitOrderViaManager,
  ClaimLimitOrderViaManager,
  CancelLimitOrderViaManager,
  collectLimitOrderFee,
  updateLimitOrderFee,
} from "../harness/Concentrated";

// import {
//   swapViaRouter,
//   CreateLimitOrderViaManager,
//   ClaimLimitOrderViaManager,
//   CancelLimitOrderViaManager,
//   collectLimitOrderFee,
//   updateLimitOrderFee,
// } from "../harness/LimitOrder";
import { findUpperValidTick, findUpperAndLower, findLowerValidTick } from "../utilities/ticklogics";
import { getBigNumber, customError } from "../utilities";
import { Dfyn } from "../harness/Dfyn";

let _snapshotId: string;
let snapshotId: string;
let dfyn: Dfyn;
let defaultAddress: string;
const helper = new LinkedListHelper(-887272);
const step = 10800; // 2^5 * 3^2 * 5^2 (nicely divisible number)
describe("Limit Order", function () {
  before(async () => {
    // _snapshotId = await ethers.provider.send("evm_snapshot", []);
    dfyn = await Dfyn.Instance.init();
    defaultAddress = dfyn.accounts[0].address;
    snapshotId = await ethers.provider.send("evm_snapshot", []);
  });

  afterEach(async () => {
    await network.provider.send("evm_revert", [snapshotId]);
    snapshotId = await ethers.provider.send("evm_snapshot", []);
  });

  // after(async () => {
  //   await network.provider.send("evm_revert", [_snapshotId]);
  //   _snapshotId = await ethers.provider.send("evm_snapshot", []);
  // });

  describe("Valid actions", async () => {
    it.only("Should Create LimitOrder And Claim (Partial Liquidation)-ZeroForOne", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        // console.log((await pool.limitOrderFee()).toString());
        // await dfyn.limitOrderManager.setLimitOrderCharge("800", pool.address, true);
        await dfyn.masterDeployer.setLimitOrderRebate("800");
        await pool.updateProtocolFee();

        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);
        const poolinitcodehash = await Dfyn.Instance.concentratedPoolDeployer.poolInitCode();
        console.log(poolinitcodehash);
        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

        let midpoint = (lower + upper) / 2;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        let native = false;
        // normal mint
        await addLiquidityViaManager(addLiquidityParams);
        //LimitOrder Params
        let tick = midpoint;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        // console.log("valid Tick", ValidTick);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);

        await dfyn.limitOrderManager.authorizeForwarder(dfyn.accounts[1].address, "100", true);

        const token = await dfyn.limitOrderManager.limitOrderToken();
        const LimitOrderToken = await ethers.getContractFactory("LimitOrderToken");
        // await dfyn.limitOrderManager.setLimitOrderCharge("800", pool.address, true);
        await dfyn.masterDeployer.setLimitOrderRebate("800");
        await dfyn.masterDeployer.setLimitOrderCharge("100");
        // await dfyn.limitOrderManager.setLimitOrderCharge("100", pool.address, false);
        await pool.updateProtocolFee();
        const forwarder = dfyn.accounts[1];
        const managerAddress = await Dfyn.Instance.limitOrderManager.address;

        const tokens = await pool.getAssets();

        const lmtoken = zeroForOne ? tokens[0] : tokens[1];
        const xtoken = zeroForOne ? tokens[1] : tokens[0];

        await Dfyn.Instance.vault.transfer(lmtoken, dfyn.accounts[0].address, dfyn.accounts[1].address, amountIn);

        await Dfyn.Instance.vault
          .connect(forwarder)
          .setMasterContractApproval(
            forwarder.address,
            managerAddress,
            true,
            "0",
            "0x0000000000000000000000000000000000000000000000000000000000000000",
            "0x0000000000000000000000000000000000000000000000000000000000000000"
          );
        //Add Limit Order Liquidity

        // await dfyn.limitOrderManager
        await dfyn.limitOrderManager
          .connect(dfyn.accounts[1])
          .createLimitOrder(
            pool.address,
            ValidTick,
            lowerOld,
            upperOld,
            limitOrdernative,
            amountIn,
            zeroForOne,
            defaultAddress
          );

        const userBalance = await dfyn.vault.balanceOf(xtoken, dfyn.accounts[1].address);
        console.log("userBalance", userBalance.toString());
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        // const expectedOutput = await dfyn.limitOrderManager.limitOrders
        let limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        console.log("chargeAmount", limitOrderdata.chargeAmount.toString());
        console.log("rebateAmount", limitOrderdata.rebateAmount.toString());
        // console.log("limitOrderData", JSON.stringify(limitOrderdata, null, 2))
        const amountOut = limitOrderdata.amountOut;
        const rebateAmount = limitOrderdata.rebateAmount;
        const exactOut = amountOut.add(rebateAmount).sub(limitOrderdata.chargeAmount);
        console.log(exactOut.toString());
        let currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(ValidTick);
        let maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
        maxDy = maxDy.add(limitOrderdata.amountOut.div(2));
        console.log(await pool.getPriceAndNearestTicks());

        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy,
          recipient: defaultAddress,
        });
        console.log(await pool.getPriceAndNearestTicks());
        currentPrice = (await pool.getPriceAndNearestTicks())._price;
        // maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
        // maxDy = limitOrderdata.amountOut.div(2)
        // // maxDy = maxDy.add(limitOrderdata.amountOut);

        // swapTx = await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: true,
        //   zeroForOne: false,
        //   inAmount: maxDy,
        //   recipient: defaultAddress,
        // });
        let limitOrderTickData = await pool.limitOrderTicks(ValidTick);

        let claimableAmount = limitOrderTickData.token1Claimable;

        // claim limitOrder
        let amountToClaim = claimableAmount;
        console.log(amountToClaim, amountToClaim.toString());
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        await ClaimLimitOrderViaManager(claimParams);
        const unwrapCancel = false;
        let cancelParams = {
          pool,
          tokenId,
          unwrapCancel,
          recipient: defaultAddress,
        };
        await CancelLimitOrderViaManager(cancelParams);

        let limitOrderdata2 = await dfyn.limitOrderManager.limitOrders(tokenId);
        console.log("chargeAmount", limitOrderdata2.chargeAmount.toString());
        console.log("rebateAmount", limitOrderdata2.rebateAmount.toString());

        let userBalanceUpdate = await dfyn.vault.balanceOf(xtoken, dfyn.accounts[1].address);
        console.log("userBalance", userBalanceUpdate.toString());

        // maxDy = limitOrderdata.amountOut
        // // // // maxDy = maxDy.add(limitOrderdata.amountOut);

        // swapTx = await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: true,
        //   zeroForOne: false,
        //   inAmount: maxDy,
        //   recipient: defaultAddress,
        // });

        // limitOrderTickData = await pool.limitOrderTicks(ValidTick);
        // console.log(limitOrderTickData)
        // claimableAmount = limitOrderTickData.token1Claimable;
        // amountToClaim = claimableAmount;
        // console.log(amountToClaim, amountToClaim.toString())

        // unwrapClaim = false;
        // claimParams = {
        //   pool,
        //   tokenId,
        //   amountToClaim: claimableAmount,
        //   unwrapClaim,
        //   recipient: dfyn.accounts[1].address,
        // };
        // await ClaimLimitOrderViaManager(claimParams);
        // let limitOrderdata1 = await dfyn.limitOrderManager.limitOrders(tokenId);

        // userBalanceUpdate = await dfyn.vault.balanceOf(xtoken, dfyn.accounts[1].address)

        // console.log("userBalance", userBalanceUpdate.toString())
        // console.log("chargeAmount", limitOrderdata1.chargeAmount.toString())
        // console.log("rebateAmount", limitOrderdata1.rebateAmount.toString())
      }
    });
    // it("Should Create LimitOrder then swap to Partial Liquidation and then swap in reverse -ZeroForOne", async () => {
    //   for (const pool of dfyn.concentratedPools) {
    //     helper.reset();
    // const priceAndTick = await pool.getPriceAndNearestTicks()
    // helper.insert(priceAndTick._nearestTick);

    //     const tickSpacing = (await pool.getImmutables())._tickSpacing;
    //     const tickAtPrice = await getTickAtCurrentPrice(pool);
    //     const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
    //     const nearestEvenValidTick =
    //       (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

    //     // assume increasing tick value by one step brings us to a valid tick
    //     // satisfy "lower even" & "upper odd" conditions
    //     let lower = nearestEvenValidTick - step;
    //     let upper = nearestEvenValidTick + step + tickSpacing;

    //     let midpoint = (lower + upper) / 2;
    //     // console.log("midpoint", midpoint);

    //     let addLiquidityParams = {
    //       pool: pool,
    //       amount0Desired: getBigNumber(5000),
    //       amount1Desired: getBigNumber(5000),
    //       native: true,
    //       lowerOld: helper.insert(lower),
    //       lower,
    //       upperOld: helper.insert(upper),
    //       upper,
    //       positionOwner: dfyn.concentratedPoolManager.address,
    //       recipient: defaultAddress,
    //     };

    //     let native = false;
    //     // normal mint
    //     await addLiquidityViaManager(addLiquidityParams);
    //     //LimitOrder Params
    //     let tick = midpoint;
    //     let limitOrdernative = false;
    //     let amountIn = getBigNumber(1000000);
    //     let zeroForOne = true;
    //     let tickCount = await pool.tickCount();
    //     let ValidTick = await findUpperValidTick(tick, tickSpacing);
    //     // console.log("valid Tick", ValidTick);
    //     const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
    //     const validTicks: any = [];
    //     validTicksData.map((tickData: any) => {
    //       validTicks.push(tickData.index);
    //     });
    //     const TickExists = validTicks.includes(ValidTick);
    //     if (!TickExists) {
    //       validTicks.push(ValidTick);
    //     }
    //     //Sorting in ascending Order
    //     validTicks.sort(function (a, b) {
    //       return a - b;
    //     });
    //     let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
    //     let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
    //     let tickdata = await pool.ticks(lowerOld);
    //     //Add Limit Order Liquidity
    //     await dfyn.limitOrderManager.createLimitOrder(
    //       pool.address,
    //       ValidTick,
    //       lowerOld,
    //       upperOld,
    //       limitOrdernative,
    //       amountIn,
    //       zeroForOne
    //     );
    //     const tokenId1 = await dfyn.limitOrderManager.limitOrderId();
    //     await dfyn.limitOrderManager.createLimitOrder(
    //       pool.address,
    //       ValidTick,
    //       lowerOld,
    //       upperOld,
    //       limitOrdernative,
    //       amountIn,
    //       false
    //     );
    //     const tokenId2 = await dfyn.limitOrderManager.limitOrderId();
    //     const currentPrice = (await pool.getPriceAndNearestTicks())._price;
    //     const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
    //     const maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
    //     await swapViaRouter({
    //       pool: pool,
    //       unwrapVault: true,
    //       zeroForOne: false,
    //       inAmount: maxDy.mul(1),
    //       recipient: defaultAddress,
    //     });
    //     // console.log((await pool.getPriceAndNearestTicks())._nearestTick.toString());
    //     const newcurrentPrice = (await pool.getPriceAndNearestTicks())._price;
    //     const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
    //     const maxDx = await getDx(await pool.liquidity(), lowerPrice, newcurrentPrice, false);
    //     await swapViaRouter({
    //       pool: pool,
    //       unwrapVault: true,
    //       zeroForOne: true,
    //       inAmount: maxDx,
    //       recipient: defaultAddress,
    //     });

    //     const limitOrderTickData = await pool.limitOrderTicks(ValidTick);
    //     const claimableAmount = limitOrderTickData.token1Claimable;
    //     // claim limitOrder
    //     let amountToClaim = claimableAmount;
    //     let unwrapClaim = false;
    //     let claimParams = {
    //       pool,
    //       tokenId: tokenId1,
    //       amountToClaim: claimableAmount,
    //       unwrapClaim,
    //       recipient: defaultAddress,
    //     };
    //     await ClaimLimitOrderViaManager(claimParams);
    //   }
    // });
    it("Should Create LimitOrder And Claim (Partial Liquidation)-ZeroForOne-False", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };
        await addLiquidityViaManager(addLiquidityParams);
        // addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);
        // const lp = await addLiquidityViaManager(addLiquidityParams);

        let limitOrderTick = lower;
        let tick = limitOrderTick;
        let limitOrdernative = false;
        let amountIn = getBigNumber(100);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        await dfyn.limitOrderManager.authorizeForwarder(dfyn.accounts[1].address, "500", true);

        const token = await dfyn.limitOrderManager.limitOrderToken();
        const LimitOrderToken = await ethers.getContractFactory("LimitOrderToken");
        await dfyn.masterDeployer.setLimitOrderRebate("300");
        await dfyn.masterDeployer.setLimitOrderCharge("1000");
        await pool.updateProtocolFee();
        // await dfyn.limitOrderManager.setLimitOrderCharge("300", pool.address, true);
        // await dfyn.limitOrderManager.setLimitOrderCharge("1000", pool.address, false);

        // console.log((await pool.limitOrderFee()).toString());
        // console.log((await pool.rebateRate()).toString());
        // console.log((await pool.limitOrderCharge()).toString());
        // console.log(dfyn.accounts[1].address);

        const forwarder = dfyn.accounts[1];
        const managerAddress = await Dfyn.Instance.limitOrderManager.address;

        const tokens = await pool.getAssets();

        const lmtoken = zeroForOne ? tokens[0] : tokens[1];

        await Dfyn.Instance.vault.transfer(lmtoken, dfyn.accounts[0].address, dfyn.accounts[1].address, amountIn);

        await Dfyn.Instance.vault
          .connect(forwarder)
          .setMasterContractApproval(
            forwarder.address,
            managerAddress,
            true,
            "0",
            "0x0000000000000000000000000000000000000000000000000000000000000000",
            "0x0000000000000000000000000000000000000000000000000000000000000000"
          );

        //   Add Limit Order Liquidity
        await dfyn.limitOrderManager
          .connect(dfyn.accounts[1])
          .createLimitOrder(
            pool.address,
            ValidTick,
            lowerOld,
            upperOld,
            limitOrdernative,
            amountIn,
            zeroForOne,
            dfyn.accounts[1].address
          );

        const tokenId = await dfyn.limitOrderManager.limitOrderId();

        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        let currentPrice = (await pool.getPriceAndNearestTicks())._price;
        let nearestTick = await pool.nearestTick();
        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(nearestTick);
        let maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
        maxDx = maxDx.add(limitOrderdata.amountOut.div(2));
        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx,
          recipient: defaultAddress,
        });
        nearestTick = await pool.nearestTick();
        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);
        const claimableAmount = limitOrderTickData.token0Claimable;
        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        await ClaimLimitOrderViaManager(claimParams);
        expect(nearestTick).to.be.eq(ValidTick, "Nearest Tick Update Failed");
      }
    });
    it("Should Create LimitOrder And Claim After Full Liquidation-ZeroForOne", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        let tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

        let midpoint = (lower + upper) / 2;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        let native = false;
        // normal mint
        await addLiquidityViaManager(addLiquidityParams);
        // addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);

        // const lp = await addLiquidityViaManager(addLiquidityParams);

        tickAtPrice = await getTickAtCurrentPrice(pool);

        //LimitOrder Params
        let tick = upper;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);

        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });

        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);

        await dfyn.limitOrderManager.authorizeForwarder(dfyn.accounts[1].address, "400", true);

        const token = await dfyn.limitOrderManager.limitOrderToken();
        const LimitOrderToken = await ethers.getContractFactory("LimitOrderToken");

        await dfyn.masterDeployer.setLimitOrderRebate("400");
        await dfyn.masterDeployer.setLimitOrderCharge("1000");

        await pool.updateProtocolFee();
        // await dfyn.limitOrderManager.setLimitOrderCharge("400", pool.address, true);
        // await dfyn.limitOrderManager.setLimitOrderCharge("1000", pool.address, false);

        // console.log((await pool.limitOrderFee()).toString());
        // console.log((await pool.rebateRate()).toString());
        // console.log((await pool.limitOrderCharge()).toString());
        // console.log("forwarder", dfyn.accounts[1].address);

        const forwarder = dfyn.accounts[1];
        const managerAddress = await Dfyn.Instance.limitOrderManager.address;

        const tokens = await pool.getAssets();

        const lmtoken = zeroForOne ? tokens[0] : tokens[1];

        await Dfyn.Instance.vault.transfer(lmtoken, dfyn.accounts[0].address, dfyn.accounts[1].address, amountIn);

        await Dfyn.Instance.vault
          .connect(forwarder)
          .setMasterContractApproval(
            forwarder.address,
            managerAddress,
            true,
            "0",
            "0x0000000000000000000000000000000000000000000000000000000000000000",
            "0x0000000000000000000000000000000000000000000000000000000000000000"
          );

        //Add Limit Order Liquidity
        await dfyn.limitOrderManager
          .connect(dfyn.accounts[1])
          .createLimitOrder(
            pool.address,
            ValidTick,
            lowerOld,
            upperOld,
            limitOrdernative,
            amountIn,
            zeroForOne,
            defaultAddress
          );
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);

        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        let maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);

        maxDy = maxDy.add(limitOrderdata.amountOut);

        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy,
          recipient: defaultAddress,
        });

        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);
        const claimableAmount = limitOrderTickData.token1Claimable;
        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        await ClaimLimitOrderViaManager(claimParams);
        const limitOrderData = await dfyn.limitOrderManager.limitOrders(tokenId);
        // expect(limitOrderData.claimedAmount).to.be.eq(limitOrderData.amountOut, "Didnt Claim Expected Amount");
      }
    });

    it("Should Create LimitOrder And Claim (Full Liquidation)-ZeroForOne-False", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;
        let mid = lower + upper;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(1000),
          amount1Desired: getBigNumber(1000),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        await addLiquidityViaManager(addLiquidityParams);
        const tickAtPrice1 = await getTickAtCurrentPrice(pool);

        let nearestTick = await pool.nearestTick();

        //LimitOrder Params
        // let tick = mid;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        let ValidTick = lower;

        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Including current ticks
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        nearestTick = await pool.nearestTick();
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        let maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
        maxDx = maxDx.add(limitOrderdata.amountOut);
        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx,
          recipient: defaultAddress,
        });

        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);

        const claimableAmount = limitOrderTickData.token0Claimable;
        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        // await ClaimLimitOrderViaManager(claimParams);
        // const limitOrderData = await dfyn.limitOrderManager.limitOrders(tokenId);
        // expect(limitOrderData.claimedAmount).to.be.eq(limitOrderData.amountOut, "Didnt Claim Expected Amount");
      }
    });
    it("Should Create Limit Order And Cancel(Before Liquidation)-ZeroForOne", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

        let midpoint = (lower + upper) / 2;
        // console.log("midpoint", midpoint);

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        let native = false;
        // normal mint
        await addLiquidityViaManager(addLiquidityParams);
        //LimitOrder Params
        let tick = midpoint;
        let limitOrdernative = false;
        let amountIn = getBigNumber(100);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        //Including current ticks
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);

        let LimitOrderParams = {
          pool: pool,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          recipient: defaultAddress,
        };

        await CreateLimitOrderViaManager(LimitOrderParams);
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const unwrapCancel = false;
        let cancelParams = {
          pool,
          tokenId,
          unwrapCancel,
          recipient: defaultAddress,
        };

        await CancelLimitOrderViaManager(cancelParams);
      }
    });
    it("Should Create Limit Order And Cancel(Before Liquidation)-ZeroForOne-False", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(1000),
          amount1Desired: getBigNumber(1000),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        await addLiquidityViaManager(addLiquidityParams);

        addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);

        const lp = await addLiquidityViaManager(addLiquidityParams);
        const nearestTick = await pool.nearestTick();

        //LimitOrder Params
        let tick = lower;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        let ValidTick = await findLowerValidTick(tick, tickSpacing);

        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Including current ticks
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );

        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const unwrapCancel = false;
        let cancelParams = {
          pool,
          tokenId,
          unwrapCancel,
          recipient: defaultAddress,
        };

        await CancelLimitOrderViaManager(cancelParams);
      }
    });

    // it("Should Create Multiple Limit Orders on same Tick ", async () => {
    //   for (const pool of dfyn.concentratedPools) {
    //     helper.reset();
    // const priceAndTick = await pool.getPriceAndNearestTicks()
    // helper.insert(priceAndTick._nearestTick);

    //     const tickSpacing = (await pool.getImmutables())._tickSpacing;
    //     const tickAtPrice = await getTickAtCurrentPrice(pool);
    //     const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
    //     const nearestEvenValidTick =
    //       (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

    //     // assume increasing tick value by one step brings us to a valid tick
    //     // satisfy "lower even" & "upper odd" conditions
    //     let lower = nearestEvenValidTick - step;
    //     let upper = nearestEvenValidTick + step + tickSpacing;

    //     let midpoint = (lower + upper) / 2;
    //     // console.log("midpoint", midpoint);

    //     let addLiquidityParams = {
    //       pool: pool,
    //       amount0Desired: getBigNumber(50),
    //       amount1Desired: getBigNumber(50),
    //       native: true,
    //       lowerOld: helper.insert(lower),
    //       lower,
    //       upperOld: helper.insert(upper),
    //       upper,
    //       positionOwner: dfyn.concentratedPoolManager.address,
    //       recipient: defaultAddress,
    //     };

    //     let native = false;
    //     // normal mint
    //     await addLiquidityViaManager(addLiquidityParams);
    //     //LimitOrder Params
    //     let tick = midpoint;
    //     let limitOrdernative = false;
    //     let amountIn = getBigNumber(100);
    //     let zeroForOne = true;
    //     let tickCount = await pool.tickCount();
    //     let ValidTick = await findUpperValidTick(tick, tickSpacing);
    //     const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
    //     const validTicks: any = [];
    //     validTicksData.map((tickData: any) => {
    //       validTicks.push(tickData.index);
    //     });
    //     //Including current ticks
    //     const TickExists = validTicks.includes(ValidTick);
    //     if (!TickExists) {
    //       validTicks.push(ValidTick);
    //     }
    //     //Sorting in ascending Order
    //     validTicks.sort(function (a, b) {
    //       return a - b;
    //     });
    //     let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
    //     let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
    //     let tickdataOld = await pool.limitOrderTicks(ValidTick);

    //     let LimitOrderParams = {
    //       pool: pool,
    //       ValidTick,
    //       lowerOld,
    //       upperOld,
    //       limitOrdernative,
    //       amountIn,
    //       zeroForOne,
    //       recipient: defaultAddress,
    //     };

    //     await CreateLimitOrderViaManager(LimitOrderParams);

    //     await CreateLimitOrderViaManager(LimitOrderParams);

    //     LimitOrderParams.zeroForOne = false;

    //     await CreateLimitOrderViaManager(LimitOrderParams);
    //     let tickdataNew = await pool.limitOrderTicks(ValidTick);

    //     expect(tickdataNew.token0Liquidity).to.be.eq(
    //       tickdataOld.token0Liquidity.add(amountIn.mul(2)),
    //       "Liquidity didnt add up"
    //     );
    //     expect(tickdataNew.token1Liquidity).to.be.eq(
    //       tickdataOld.token1Liquidity.add(amountIn),
    //       "Liquidity didnt add up"
    //     );
    //   }
    // });

    it("Should Create Multiple Limit Orders At Different Ticks and Swap ", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

        let midpoint1 = (lower + upper) / 4;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };
        let native = false;
        // normal mint
        await addLiquidityViaManager(addLiquidityParams);
        //LimitOrder Params
        let tick = midpoint1;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();

        let ValidTick1 = await findUpperValidTick(tick, tickSpacing);
        let validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        let validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        //Including current ticks
        let TickExists = validTicks.includes(ValidTick1);
        if (!TickExists) {
          validTicks.push(ValidTick1);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });

        let lowerOld = findUpperAndLower(validTicks, ValidTick1).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick1).upper;
        let tickdataOld = await pool.limitOrderTicks(ValidTick1);

        let LimitOrderParams = {
          pool: pool,
          ValidTick: ValidTick1,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          recipient: defaultAddress,
        };

        await CreateLimitOrderViaManager(LimitOrderParams);
        const tokenId1 = await dfyn.limitOrderManager.limitOrderId();

        //LimitOrder Params
        tick = upper;
        limitOrdernative = false;
        amountIn = getBigNumber(10);
        zeroForOne = true;
        tickCount = await pool.tickCount();

        let ValidTick2 = await findUpperValidTick(tick, tickSpacing);
        validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        validTicks = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        //Including current ticks
        TickExists = validTicks.includes(ValidTick2);
        if (!TickExists) {
          validTicks.push(ValidTick2);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        // console.log(validTicks);
        lowerOld = findUpperAndLower(validTicks, ValidTick2).lower;
        upperOld = findUpperAndLower(validTicks, ValidTick2).upper;
        tickdataOld = await pool.limitOrderTicks(ValidTick2);

        LimitOrderParams = {
          pool: pool,
          ValidTick: ValidTick2,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          recipient: defaultAddress,
        };

        await CreateLimitOrderViaManager(LimitOrderParams);
        const tokenId2 = await dfyn.limitOrderManager.limitOrderId();

        const limitOrderdata1 = await dfyn.limitOrderManager.limitOrders(tokenId1);
        const limitOrderdata2 = await dfyn.limitOrderManager.limitOrders(tokenId2);

        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        let maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
        maxDy = maxDy.add(limitOrderdata1.amountOut).add(limitOrderdata2.amountOut);
        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy,
          recipient: defaultAddress,
        });
        let tickdataNew = await pool.limitOrderTicks(ValidTick1);
        // console.log(tickdataNew)

        let tickdataNew2 = await pool.limitOrderTicks(ValidTick2);
        // console.log(tickdataNew2)

        let claimParams1 = {
          pool,
          tokenId: tokenId1,
          amountToClaim: tickdataNew.token1Claimable,
          unwrapClaim: false,
          recipient: defaultAddress,
        };
        await ClaimLimitOrderViaManager(claimParams1);

        // let claimParams2 = {
        //   pool,
        //   tokenId: tokenId2,
        //   amountToClaim: tickdataNew2.token1Claimable,
        //   unwrapClaim: false,
        //   recipient: defaultAddress,
        // };
        // await ClaimLimitOrderViaManager(claimParams2);
      }
    });

    it("Should Collect correct fees on limit order(Full Liquidation)-ZeroForOne", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);
        const immutables = await pool.getImmutables();
        const tickSpacing = immutables._tickSpacing;
        const token0 = immutables._token0;
        const token1 = immutables._token1;
        const barFeeTo = immutables._dfynFeeTo;

        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

        let midpoint = (lower + upper) / 2;
        // console.log("midpoint", midpoint);

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        let native = false;
        // normal mint
        await addLiquidityViaManager(addLiquidityParams);
        //LimitOrder Params
        let tick = midpoint;
        let limitOrdernative = false;
        let amountIn = getBigNumber(50);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        // console.log("valid Tick", ValidTick);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        const maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);

        await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy.mul(1),
          recipient: defaultAddress,
        });
        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);
        const claimableAmount = limitOrderTickData.token1Claimable;
        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        await ClaimLimitOrderViaManager(claimParams);
        const oldBarFeeToBalanceToken0 = await dfyn.vault.balanceOf(token0, barFeeTo);
        const oldBarFeeToBalanceToken1 = await dfyn.vault.balanceOf(token1, barFeeTo);
        const { token0LimitOrderFee, token1LimitOrderFee } = await collectLimitOrderFee({ pool: pool });
        const barFeeToBalanceToken0 = await dfyn.vault.balanceOf(token0, barFeeTo);
        const barFeeToBalanceToken1 = await dfyn.vault.balanceOf(token1, barFeeTo);

        expect(barFeeToBalanceToken0.toString()).to.be.eq(
          oldBarFeeToBalanceToken0.add(token0LimitOrderFee),
          "didn't send the correct amount of token0 protocol fee to bar fee to"
        );
        expect(barFeeToBalanceToken1.toString()).to.be.eq(
          oldBarFeeToBalanceToken1.add(token1LimitOrderFee),
          "didn't send the correct amount of token1 protocol fee to bar fee to"
        );
      }
    });
    it("Should Collect correct fees on limit order(Full Liquidation)-ZeroForOne-false", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const immutables = await pool.getImmutables();
        const tickSpacing = immutables._tickSpacing;
        const token0 = immutables._token0;
        const token1 = immutables._token1;
        const barFeeTo = immutables._dfynFeeTo;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(1000),
          amount1Desired: getBigNumber(1000),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        await addLiquidityViaManager(addLiquidityParams);

        addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);

        const lp = await addLiquidityViaManager(addLiquidityParams);
        const nearestTick = await pool.nearestTick();

        //LimitOrder Params
        let tick = lower;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        let ValidTick = await findLowerValidTick(tick, tickSpacing);

        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Including current ticks
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity

        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        const maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);

        await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx.mul(3),
          recipient: defaultAddress,
        });

        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);

        const claimableAmount = limitOrderTickData.token0Claimable;
        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        await ClaimLimitOrderViaManager(claimParams);
        const oldBarFeeToBalanceToken0 = await dfyn.vault.balanceOf(token0, barFeeTo);
        const oldBarFeeToBalanceToken1 = await dfyn.vault.balanceOf(token1, barFeeTo);
        const { token0LimitOrderFee, token1LimitOrderFee } = await collectLimitOrderFee({ pool: pool });
        const barFeeToBalanceToken0 = await dfyn.vault.balanceOf(token0, barFeeTo);
        const barFeeToBalanceToken1 = await dfyn.vault.balanceOf(token1, barFeeTo);

        expect(barFeeToBalanceToken0.toString()).to.be.eq(
          oldBarFeeToBalanceToken0.add(token0LimitOrderFee),
          "didn't send the correct amount of token0 protocol fee to bar fee to"
        );
        expect(barFeeToBalanceToken1.toString()).to.be.eq(
          oldBarFeeToBalanceToken1.add(token1LimitOrderFee),
          "didn't send the correct amount of token1 protocol fee to bar fee to"
        );
      }
    });
    it("Should Collect correct fees on limit order(Partial Liquidation)-ZeroForOne", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const immutables = await pool.getImmutables();
        const tickSpacing = immutables._tickSpacing;
        const token0 = immutables._token0;
        const token1 = immutables._token1;
        const barFeeTo = immutables._dfynFeeTo;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

        let midpoint = (lower + upper) / 2;
        // console.log("midpoint", midpoint);

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        let native = false;
        // normal mint
        await addLiquidityViaManager(addLiquidityParams);
        //LimitOrder Params
        let tick = midpoint;
        let limitOrdernative = false;
        let amountIn = getBigNumber(100);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        // console.log("valid Tick", ValidTick);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        const maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);

        await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy.mul(2),
          recipient: defaultAddress,
        });
        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);
        const claimableAmount = limitOrderTickData.token1Claimable;
        // claim limitOrder
        let amountToClaim = claimableAmount;
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        await ClaimLimitOrderViaManager(claimParams);
        const oldBarFeeToBalanceToken0 = await dfyn.vault.balanceOf(token0, barFeeTo);
        const oldBarFeeToBalanceToken1 = await dfyn.vault.balanceOf(token1, barFeeTo);
        const { token0LimitOrderFee, token1LimitOrderFee } = await collectLimitOrderFee({ pool: pool });
        const barFeeToBalanceToken0 = await dfyn.vault.balanceOf(token0, barFeeTo);
        const barFeeToBalanceToken1 = await dfyn.vault.balanceOf(token1, barFeeTo);

        expect(barFeeToBalanceToken0.toString()).to.be.eq(
          oldBarFeeToBalanceToken0.add(token0LimitOrderFee),
          "didn't send the correct amount of token0 protocol fee to bar fee to"
        );
        expect(barFeeToBalanceToken1.toString()).to.be.eq(
          oldBarFeeToBalanceToken1.add(token1LimitOrderFee),
          "didn't send the correct amount of token1 protocol fee to bar fee to"
        );
      }
    });
    it("Should Collect correct fees on limit order(Partial Liquidation)-ZeroForOne-false", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const immutables = await pool.getImmutables();
        const tickSpacing = immutables._tickSpacing;
        const token0 = immutables._token0;
        const token1 = immutables._token1;
        const barFeeTo = immutables._dfynFeeTo;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };
        let currentPrice = (await pool.getPriceAndNearestTicks())._price;
        await addLiquidityViaManager(addLiquidityParams);
        let nearestTick = await pool.nearestTick();
        // addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);
        // const lp = await addLiquidityViaManager(addLiquidityParams);
        let limitOrderTick = (lower + addLiquidityParams.lower) / 2;
        let tick = limitOrderTick;
        let limitOrdernative = false;
        let amountIn = getBigNumber(100);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //   Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        nearestTick = await pool.nearestTick();
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        currentPrice = (await pool.getPriceAndNearestTicks())._price;
        // currentPrice = (await pool.getPriceAndNearestTicks())._price;
        let cp = await dfyn.tickMath.getSqrtRatioAtTick((await pool.ticks(nearestTick)).nextTick);
        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(nearestTick);
        const maxDx = await getDx(await pool.liquidity(), lowerPrice, cp, false);
        const maxDxToeth = ethers.utils.formatEther(maxDx.toString());
        // console.log(maxDx.toString());
        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx.mul(2),
          recipient: defaultAddress,
        });
        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);
        const claimableAmount = limitOrderTickData.token0Claimable;
        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        await ClaimLimitOrderViaManager(claimParams);
        const oldBarFeeToBalanceToken0 = await dfyn.vault.balanceOf(token0, barFeeTo);
        const oldBarFeeToBalanceToken1 = await dfyn.vault.balanceOf(token1, barFeeTo);
        const { token0LimitOrderFee, token1LimitOrderFee } = await collectLimitOrderFee({ pool: pool });
        const barFeeToBalanceToken0 = await dfyn.vault.balanceOf(token0, barFeeTo);
        const barFeeToBalanceToken1 = await dfyn.vault.balanceOf(token1, barFeeTo);

        expect(barFeeToBalanceToken0.toString()).to.be.eq(
          oldBarFeeToBalanceToken0.add(token0LimitOrderFee),
          "didn't send the correct amount of token0 protocol fee to bar fee to"
        );
        expect(barFeeToBalanceToken1.toString()).to.be.eq(
          oldBarFeeToBalanceToken1.add(token1LimitOrderFee),
          "didn't send the correct amount of token1 protocol fee to bar fee to"
        );
      }
    });
    it("Should Update Fees", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);
        await updateLimitOrderFee({ pool, newFees: 1010 });
      }
    });
  });

  describe("Invalid actions", async () => {
    it("Should Create LimitOrder And Cancel After Partial Liquidation", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);
        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        let tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;
        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;
        let midpoint = (lower + upper) / 2;
        // console.log("midpoint", midpoint);
        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        let native = false;
        // normal mint
        await addLiquidityViaManager(addLiquidityParams);

        tickAtPrice = await getTickAtCurrentPrice(pool);

        // console.log(tickAtPrice)
        //LimitOrder Params
        let tick = upper;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        //Including current ticks
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });

        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        let LimitOrderParams = {
          pool: pool,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          recipient: defaultAddress,
        };
        await CreateLimitOrderViaManager(LimitOrderParams);
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        let maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
        maxDy = maxDy.add(limitOrderdata.amountOut);
        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy,
          recipient: defaultAddress,
        });
        await expect(dfyn.limitOrderManager.cancelLimitOrder(tokenId, false)).to.be.revertedWith("E3");
      }
    });
    it("Should Create LimitOrder And Cancel After Partial Liquidation-ZeroForOne-false", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        await addLiquidityViaManager(addLiquidityParams);

        // addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);
        // const lp = await addLiquidityViaManager(addLiquidityParams);
        let limitOrderTick = (lower + addLiquidityParams.lower) / 2;

        let tick = limitOrderTick;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        // let ValidTick = await findUpperValidTick(tick, tickSpacing);
        let nearestTick = await pool.nearestTick();
        let ValidTick = (await pool.ticks(nearestTick)).previousTick;
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        // console.log(validTicksData)
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        // console.log(validTicks);

        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        // console.log("limit",ValidTick, lowerOld, upperOld)
        let tickdata = await pool.ticks(lowerOld);
        //   Add Limit Order Liquidity

        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        // console.log("nearestTick", nearestTick)
        let currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(nearestTick);
        let cp = await dfyn.tickMath.getSqrtRatioAtTick((await pool.ticks(nearestTick)).previousTick);
        let maxDx = await getDx(await pool.liquidity(), cp, lowerPrice, false);
        maxDx = maxDx.add(limitOrderdata.amountOut);
        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx,
          recipient: defaultAddress,
        });
        await expect(dfyn.limitOrderManager.cancelLimitOrder(tokenId, false)).to.be.revertedWith("E3");
      }
    });
    it("Should Create LimitOrder And Cancel After Full Liquidation but before claim", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);
        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;
        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;
        let midpoint = (lower + upper) / 2;
        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };
        await addLiquidityViaManager(addLiquidityParams);
        //LimitOrder Params
        let tick = upper;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        //Including current ticks
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        // let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        let LimitOrderParams = {
          pool: pool,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          recipient: defaultAddress,
        };
        await CreateLimitOrderViaManager(LimitOrderParams);
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        let maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
        maxDy = maxDy.add(limitOrderdata.amountOut);
        await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy,
          recipient: defaultAddress,
        });
        await expect(dfyn.limitOrderManager.cancelLimitOrder(tokenId, false)).to.be.revertedWith("E3");
      }
    });
    it("Should Create LimitOrder And Cancel After Full Liquidation but before claim-ZeroForOne-false", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(1000),
          amount1Desired: getBigNumber(1000),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        await addLiquidityViaManager(addLiquidityParams);

        // addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);

        // const lp = await addLiquidityViaManager(addLiquidityParams);
        const nearestTick = await pool.nearestTick();

        //LimitOrder Params
        let tick = lower;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        let ValidTick = await findLowerValidTick(tick, tickSpacing);

        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Including current ticks
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);

        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        let maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);

        maxDx = maxDx.add(limitOrderdata.amountOut);

        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx,
          recipient: defaultAddress,
        });
        await expect(dfyn.limitOrderManager.cancelLimitOrder(tokenId, false)).to.be.revertedWith("E3");
      }
    });
    it("Should Create LimitOrder And Cancel After Full Liquidation and claiming", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);
        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;
        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;
        let midpoint = (lower + upper) / 2;
        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };
        await addLiquidityViaManager(addLiquidityParams);
        //LimitOrder Params
        let tick = midpoint;
        let limitOrdernative = false;
        let amountIn = getBigNumber(50);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        //Including current ticks
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        // let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        let LimitOrderParams = {
          pool: pool,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          recipient: defaultAddress,
        };
        await CreateLimitOrderViaManager(LimitOrderParams);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        const maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
        await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy.mul(1),
          recipient: defaultAddress,
        });
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);
        const claimableAmount = limitOrderTickData.token1Claimable;
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        // claiming limitOrder
        await ClaimLimitOrderViaManager(claimParams);
        const limitOrderData = await dfyn.limitOrderManager.limitOrders(tokenId);
        expect(limitOrderData.claimedAmount).to.be.eq(limitOrderData.amountOut, "Didnt Claim Expected Amount");
        await expect(dfyn.limitOrderManager.cancelLimitOrder(tokenId, false)).to.be.revertedWith("NOT_ID_OWNER");
      }
    });
    it("Should Create LimitOrder And Cancel After Full Liquidation and claiming-ZeroForOne-false", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        await addLiquidityViaManager(addLiquidityParams);

        // addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);

        // const lp = await addLiquidityViaManager(addLiquidityParams);
        const nearestTick = await pool.nearestTick();

        //LimitOrder Params
        let tick = lower;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        let ValidTick = await findLowerValidTick(tick, tickSpacing);

        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Including current ticks
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        let maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
        // console.log("maxdx", maxDx.toString());
        const fee = await pool.getImmutables();
        const feeLimit = await pool.limitOrderFee();

        maxDx = BigNumber.from("1000000")
          .mul(maxDx)
          .div(BigNumber.from(BigNumber.from("1000000").sub(fee._swapFee)));
        // console.log(maxDx.toString());
        const amtOut = BigNumber.from("1000000")
          .mul(limitOrderdata.amountOut)
          .div(BigNumber.from(BigNumber.from("1000000").sub(feeLimit)));
        // console.log("=================", amtOut.toString());
        // console.log(maxDx.toString());
        maxDx = maxDx.add(amtOut);
        // maxDx = maxDx.add(limitOrderdata.amountOut);
        // console.log("test", maxDx.toString());
        // console.log(limitOrderdata.amountOut.toString());
        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx,
          recipient: defaultAddress,
        });
        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);

        const claimableAmount = limitOrderTickData.token0Claimable;
        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        await ClaimLimitOrderViaManager(claimParams);
        const limitOrderData = await dfyn.limitOrderManager.limitOrders(tokenId);
        // console.log("expected amount out");
        expect(limitOrderData.claimedAmount).to.be.eq(limitOrderData.amountOut, "Didnt Claim Expected Amount");
        // await expect(dfyn.limitOrderManager.cancelLimitOrder(tokenId, false)).to.be.revertedWith(
        //   "ERC721: owner query for nonexistent token"
        // );
      }
    });
    it("Should Create LimitOrder And Claim More After Full Liquidation-ZeroForOne", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

        let midpoint = (lower + upper) / 2;
        // console.log("midpoint", midpoint);

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: true,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        let native = false;
        // normal mint
        await addLiquidityViaManager(addLiquidityParams);
        //LimitOrder Params
        let tick = upper;
        let limitOrdernative = false;
        let amountIn = getBigNumber(50);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = await findUpperValidTick(tick, tickSpacing);
        // console.log("valid Tick", ValidTick);
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        let maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
        maxDy = maxDy.add(limitOrderdata.amountOut);
        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy,
          recipient: defaultAddress,
        });
        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);
        const claimableAmount = limitOrderTickData.token1Claimable;
        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        Dfyn.Instance.limitOrderManager.claimLimitOrder(tokenId, unwrapClaim);
        // await expect(
        // ).to.be.revertedWith("Amount Exceeds Claimable Amount");
      }
    });
    it("Should Create LimitOrder And Claim More (Full Liquidation)-ZeroForOne-False", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        await addLiquidityViaManager(addLiquidityParams);

        // addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);

        // const lp = await addLiquidityViaManager(addLiquidityParams);

        const nearestTick = await pool.nearestTick();

        //LimitOrder Params
        let tick = lower;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        let ValidTick = await findLowerValidTick(tick, tickSpacing);

        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Including current ticks
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        let maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);

        maxDx = maxDx.add(limitOrderdata.amountOut);

        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx,
          recipient: defaultAddress,
        });

        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);

        const claimableAmount = limitOrderTickData.token0Claimable.add(getBigNumber(10000));
        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };
        Dfyn.Instance.limitOrderManager.claimLimitOrder(tokenId, unwrapClaim);
        // await expect(
        // ).to.be.revertedWith("Amount Exceeds Claimable Amount");
      }
    });
    it("Should not Update Fees More than limit", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);
        await expect(Dfyn.Instance.masterDeployer.setDfynFee(100001, true)).to.be.revertedWith(
          customError("InvalidDfynFee")
        );
      }
    });

    it("Should Create Multiple Limit Orders on same Tick  ", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

        let lower = nearestEvenValidTick - 2 * tickSpacing;
        let upper = nearestEvenValidTick + 3 * tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(50),
          amount1Desired: getBigNumber(50),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };

        await addLiquidityViaManager(addLiquidityParams);
        const nearestTick = await pool.nearestTick();
        //LimitOrder Params
        let tick = lower;
        let limitOrdernative = false;
        let amountIn = getBigNumber(10);
        let zeroForOne = false;
        let tickCount = await pool.tickCount();
        let ValidTick = await findLowerValidTick(tick, tickSpacing);

        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        const TickExists = validTicks.includes(ValidTick);
        if (!TickExists) {
          validTicks.push(ValidTick);
        }
        //Including current ticks
        //Sorting in ascending Order
        validTicks.sort(function (a, b) {
          return a - b;
        });
        // console.log(validTicks);
        let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
        let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
        let tickdata = await pool.ticks(lowerOld);
        //Add Limit Order Liquidity
        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );

        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
        let currentPrice = (await pool.getPriceAndNearestTicks())._price;
        let nearestTick1 = (await pool.getPriceAndNearestTicks())._nearestTick;
        // console.log("near", nearestTick);
        let lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        let maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
        maxDx = maxDx.add(limitOrderdata.amountOut);
        let swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx,
          recipient: defaultAddress,
        });

        nearestTick1 = (await pool.getPriceAndNearestTicks())._nearestTick;
        let upper1 = (await pool.ticks(nearestTick1)).nextTick;
        // console.log("near2", nearestTick1);
        let currentprice = (await pool.getPriceAndNearestTicks())._price;
        let upperprice = await dfyn.tickMath.getSqrtRatioAtTick((await pool.ticks(upper1)).nextTick);

        let maxDy = await getDy(await pool.liquidity(), currentPrice, upperprice, false);

        let swapTx2 = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: maxDy,
          recipient: defaultAddress,
        });

        nearestTick1 = (await pool.getPriceAndNearestTicks())._nearestTick;

        // console.log("near3", nearestTick1);

        await dfyn.limitOrderManager.createLimitOrder(
          pool.address,
          ValidTick,
          lowerOld,
          upperOld,
          limitOrdernative,
          amountIn,
          zeroForOne,
          defaultAddress
        );
        const limitOrderTickData = await pool.limitOrderTicks(ValidTick);

        const claimableAmount = limitOrderTickData.token0Claimable;
        const tokenId2 = await dfyn.limitOrderManager.limitOrderId();

        // claim limitOrder
        let unwrapClaim = false;
        let claimParams = {
          pool,
          tokenId2,
          amountToClaim: claimableAmount,
          unwrapClaim,
          recipient: defaultAddress,
        };

        let swapTx3 = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx.add(claimableAmount),
          recipient: defaultAddress,
        });
        await Dfyn.Instance.limitOrderManager.claimLimitOrder(tokenId2, unwrapClaim);
        await Dfyn.Instance.limitOrderManager.claimLimitOrder(tokenId, unwrapClaim);
      }
    });
  });
});
