// import { BigNumber } from "@ethersproject/bignumber";
// import { expect } from "chai";
// import { ethers, network } from "hardhat";
// import {
//   addLiquidityViaManager,
//   _addLiquidityViaManager,
//   removeLiquidityViaManager,
//   collectFees,
//   collectProtocolFee,
//   getDx,
//   getDy,
//   getTickAtCurrentPrice,
//   LinkedListHelper,
//   // swapViaRouter,
//   TWO_POW_128,
// } from "../harness/Concentrated";

// import {
//   swapViaRouter,
//   CreateLimitOrderViaManager,
//   ClaimLimitOrderViaManager,
//   CancelLimitOrderViaManager,
//   collectLimitOrderFee,
//   updateLimitOrderFee,
// } from "../harness/LimitOrder";
// import { findUpperValidTick, findUpperAndLower, findLowerValidTick } from "../utilities/ticklogics";
// import { getBigNumber, customError } from "../utilities";
// import { Dfyn } from "../harness/Dfyn";

// describe("Limit Order", function () {
//   let _snapshotId: string;
//   let snapshotId: string;
//   let dfyn: Dfyn;
//   let defaultAddress: string;
//   const helper = new LinkedListHelper(-887272);
//   const step = 10800; // 2^5 * 3^2 * 5^2 (nicely divisible number)

//   before(async () => {
//     _snapshotId = await ethers.provider.send("evm_snapshot", []);
//     dfyn = await Dfyn.Instance.init();
//     defaultAddress = dfyn.accounts[0].address;
//     snapshotId = await ethers.provider.send("evm_snapshot", []);
//   });

//   afterEach(async () => {
//     await network.provider.send("evm_revert", [snapshotId]);
//     snapshotId = await ethers.provider.send("evm_snapshot", []);
//   });

//   after(async () => {
//     await network.provider.send("evm_revert", [_snapshotId]);
//     _snapshotId = await ethers.provider.send("evm_snapshot", []);
//   });

//   describe("Efficiency Testing", async () => {
//     it.skip("Normal Liquidity ", async () => {
//       for (const pool of dfyn.concentratedPools) {
//         helper.reset();
const priceAndTick = await pool.getPriceAndNearestTicks();
helper.insert(priceAndTick._nearestTick);

//         const tickSpacing = (await pool.getImmutables())._tickSpacing;
//         const token0 = (await pool.getImmutables())._token0;
//         const token1 = (await pool.getImmutables())._token1;
//         const tokens = [token0, token1];
//         const tickAtPrice = await getTickAtCurrentPrice(pool);
//         const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
//         const nearestEvenValidTick =
//           (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

//         let lower = nearestEvenValidTick - 2 * tickSpacing;
//         let upper = nearestEvenValidTick + 3 * tickSpacing;

//         let addLiquidityParams = {
//           pool: pool,
//           amount0Desired: getBigNumber(10),
//           amount1Desired: getBigNumber(15),
//           native: false,
//           lowerOld: helper.insert(lower),
//           lower,
//           upperOld: helper.insert(upper),
//           upper,
//           positionOwner: dfyn.concentratedPoolManager.address,
//           recipient: defaultAddress,
//         };
//         const oldUserBalanceAddingliq = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const oldUserBalance0Addingliq0 = oldUserBalanceAddingliq[0].toString();
//         const oldUserBalance1Addingliq1 = oldUserBalanceAddingliq[1].toString();
//         // console.log('old user Balance  adding liq 0',oldUserBalance0Addingliq0)
//         // console.log('old user Balance  adding liq 1',oldUserBalance1Addingliq1)

//         await addLiquidityViaManager(addLiquidityParams);

//         const newUserBalanceAddingliq = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const newUserBalance0Addingliq0 = newUserBalanceAddingliq[0].toString();
//         const newUserBalance1Addingliq1 = newUserBalanceAddingliq[1].toString();
//         // console.log('new user Balance  adding liq 0',newUserBalance0Addingliq0)
//         // console.log('new user Balance  adding liq 1',newUserBalance1Addingliq1)

//         const token0Consumed = BigNumber.from(oldUserBalance0Addingliq0).sub(newUserBalance0Addingliq0);
//         console.log("Token0 consumed ", ethers.utils.formatEther(token0Consumed.toString()));
//         const token1Consumed = BigNumber.from(oldUserBalance1Addingliq1).sub(newUserBalance1Addingliq1);
//         console.log("Token1 consumed ", ethers.utils.formatEther(token1Consumed.toString()));

//         let tickCount = await pool.tickCount();
//         const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
//         const validTicks: any = [];
//         validTicksData.map((tickData: any) => {
//           validTicks.push(tickData.index);
//         });
//         // const TickExists = validTicks.includes(ValidTick);
//         // if (!TickExists) {
//         //   validTicks.push(ValidTick);
//         // }
//         //Including current ticks
//         //Sorting in ascending Order
//         validTicks.sort(function (a, b) {
//           return a - b;
//         });
//         console.log(validTicks);
//         // addLiquidityParams = helper.setTicks(lower - 10 * step, upper + 10 * step, addLiquidityParams);

//         // const lp = await addLiquidityViaManager(addLiquidityParams);
//         const nearestTick = await pool.nearestTick();

//         const currentPrice = (await pool.getPriceAndNearestTicks())._price;
//         const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
//         const maxDx = await Dfyn.Instance.dydxMathUI.getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
//         const nearestTickBeforeSwap = await pool.nearestTick();
//         console.log("nearest tick before swap", nearestTickBeforeSwap);

//         const oldUserBalance = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const oldUserBalance0 = oldUserBalance[0].toString();
//         const oldUserBalance1 = oldUserBalance[1].toString();
//         console.log("old user Balance 0", oldUserBalance0);
//         console.log("old user Balance 1", oldUserBalance1);

//         console.log("Swap In Amount", ethers.utils.formatEther(maxDx.toString()));
//         let swapTx = await swapViaRouter({
//           pool: pool,
//           unwrapVault: false,
//           zeroForOne: true,
//           inAmount: maxDx.mul(1),
//           recipient: defaultAddress,
//         });

//         const nearestTickAfterSwap = await pool.nearestTick();
//         console.log("nearest tick after swap", nearestTickAfterSwap);
//         const newUserBalance = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const newUserBalance0 = newUserBalance[0].toString();
//         const newUserBalance1 = newUserBalance[1].toString();
//         console.log("new user Balance 0", newUserBalance0);
//         console.log("new user Balance 1", newUserBalance1);

//         const token0ConsumedAfterswap = BigNumber.from(oldUserBalance0).sub(newUserBalance0);
//         const token1OutAfterSwap = BigNumber.from(newUserBalance1).sub(oldUserBalance1);
//         console.log("token0 consumed for swap", ethers.utils.formatEther(token0ConsumedAfterswap.toString()));
//         console.log("token1 out after swap", ethers.utils.formatEther(token1OutAfterSwap.toString()));
//         const liquidityloss = token1Consumed.sub(token1OutAfterSwap);
//         console.log("Liquidity loss", liquidityloss.toString());
//       }
//     });

//     it("normal liquidity with limitorder on lower ", async () => {
//       for (const pool of dfyn.concentratedPools) {
//         helper.reset();
const priceAndTick = await pool.getPriceAndNearestTicks();
helper.insert(priceAndTick._nearestTick);

//         const tickSpacing = (await pool.getImmutables())._tickSpacing;
//         const token0 = (await pool.getImmutables())._token0;
//         const token1 = (await pool.getImmutables())._token1;
//         const tokens = [token0, token1];
//         const tickAtPrice = await getTickAtCurrentPrice(pool);
//         const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
//         const nearestEvenValidTick =
//           (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

//         let lower = nearestEvenValidTick - 2 * tickSpacing;
//         let upper = nearestEvenValidTick + 3 * tickSpacing;

//         let addLiquidityParams = {
//           pool: pool,
//           amount0Desired: getBigNumber(10),
//           amount1Desired: getBigNumber(15),
//           native: false,
//           lowerOld: helper.insert(lower),
//           lower,
//           upperOld: helper.insert(upper),
//           upper,
//           positionOwner: dfyn.concentratedPoolManager.address,
//           recipient: defaultAddress,
//         };
//         const oldUserBalanceAddingliq = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const oldUserBalance0Addingliq0 = oldUserBalanceAddingliq[0].toString();
//         const oldUserBalance1Addingliq1 = oldUserBalanceAddingliq[1].toString();
//         // console.log('old user Balance  adding liq 0',oldUserBalance0Addingliq0)
//         // console.log('old user Balance  adding liq 1',oldUserBalance1Addingliq1)

//         await addLiquidityViaManager(addLiquidityParams);

//         const newUserBalanceAddingliq = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const newUserBalance0Addingliq0 = newUserBalanceAddingliq[0].toString();
//         const newUserBalance1Addingliq1 = newUserBalanceAddingliq[1].toString();
//         // console.log('new user Balance  adding liq 0',newUserBalance0Addingliq0)
//         // console.log('new user Balance  adding liq 1',newUserBalance1Addingliq1)

//         const token0Consumed = BigNumber.from(oldUserBalance0Addingliq0).sub(newUserBalance0Addingliq0);
//         console.log("Token0 consumed ", ethers.utils.formatEther(token0Consumed.toString()));
//         const token1Consumed = BigNumber.from(oldUserBalance1Addingliq1).sub(newUserBalance1Addingliq1);
//         console.log("Token1 consumed ", ethers.utils.formatEther(token1Consumed.toString()));
//         //LimitOrder Params
//         let limitOrdernative = false;
//         let limitOrderAmountIn = getBigNumber(10);
//         let zeroForOne = false;
//         let tickCount = await pool.tickCount();
//         let ValidTick = lower;
//         const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
//         const validTicks: any = [];
//         validTicksData.map((tickData: any) => {
//           validTicks.push(tickData.index);
//         });
//         const TickExists = validTicks.includes(ValidTick);
//         if (!TickExists) {
//           validTicks.push(ValidTick);
//         }
//         //Including current ticks
//         //Sorting in ascending Order
//         validTicks.sort(function (a, b) {
//           return a - b;
//         });
//         console.log(validTicks);
//         let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
//         let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
//         let tickdata = await pool.ticks(lowerOld);
//         // //Add Limit Order Liquidity
//         await dfyn.limitOrderManager.createLimitOrder(
//           pool.address,
//           ValidTick,
//           lowerOld,
//           upperOld,
//           limitOrdernative,
//           limitOrderAmountIn,
//           zeroForOne
//         );
//         const tokenId = await dfyn.limitOrderManager.limitOrderId();
//         const limitOrderDataBeforeSwap = await dfyn.limitOrderManager.limitOrders(tokenId);
//         console.log(limitOrderDataBeforeSwap);

//         const limitOrderAmountOut = limitOrderDataBeforeSwap.amountOut;
//         const nearestTick = await pool.nearestTick();

//         const currentPrice = (await pool.getPriceAndNearestTicks())._price;
//         const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
//         const maxDx = await Dfyn.Instance.dydxMathUI.getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
//         const nearestTickBeforeSwap = await pool.nearestTick();
//         console.log("nearest tick before swap", nearestTickBeforeSwap);

//         const oldUserBalance = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const oldUserBalance0 = oldUserBalance[0].toString();
//         const oldUserBalance1 = oldUserBalance[1].toString();
//         console.log("old user Balance 0", oldUserBalance0);
//         console.log("old user Balance 1", oldUserBalance1);

//         console.log("Swap In Amount", ethers.utils.formatEther(maxDx.add(limitOrderAmountOut).toString()));
//         let swapTx = await swapViaRouter({
//           pool: pool,
//           unwrapVault: false,
//           zeroForOne: true,
//           inAmount: maxDx.add(limitOrderAmountOut),
//           recipient: defaultAddress,
//         });

//         const limitOrderDataAfterSwap = await pool.limitOrderTicks(ValidTick);
//         console.log(limitOrderDataAfterSwap);
//         console.log("token1 liquidity after swap", limitOrderDataAfterSwap.token1Liquidity.toString());
//         const nearestTickAfterSwap = await pool.nearestTick();
//         console.log("nearest tick after swap", nearestTickAfterSwap);
//         const newUserBalance = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const newUserBalance0 = newUserBalance[0].toString();
//         const newUserBalance1 = newUserBalance[1].toString();
//         console.log("new user Balance 0", newUserBalance0);
//         console.log("new user Balance 1", newUserBalance1);

//         const token0ConsumedAfterswap = BigNumber.from(oldUserBalance0).sub(newUserBalance0);
//         const token1OutAfterSwap = BigNumber.from(newUserBalance1).sub(oldUserBalance1);
//         console.log("token0 consumed for swap", ethers.utils.formatEther(token0ConsumedAfterswap.toString()));
//         console.log("token1 out after swap", ethers.utils.formatEther(token1OutAfterSwap.toString()));
//         const liquidityloss = token1Consumed.add(limitOrderAmountIn).sub(token1OutAfterSwap);
//         console.log("Liquidity loss", liquidityloss.toString());
//       }
//     });

//     it("normal liquidity with limitorder Between ", async () => {
//       for (const pool of dfyn.concentratedPools) {
//         helper.reset();
const priceAndTick = await pool.getPriceAndNearestTicks();
helper.insert(priceAndTick._nearestTick);
//         const tickSpacing = (await pool.getImmutables())._tickSpacing;
//         const token0 = (await pool.getImmutables())._token0;
//         const token1 = (await pool.getImmutables())._token1;
//         const tokens = [token0, token1];
//         const tickAtPrice = await getTickAtCurrentPrice(pool);
//         const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
//         const nearestEvenValidTick =
//           (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick - tickSpacing;

//         let lower = nearestEvenValidTick - 2 * tickSpacing;
//         let upper = nearestEvenValidTick + 3 * tickSpacing;
//         let midpoint = (lower + upper) / 2;
//         let addLiquidityParams = {
//           pool: pool,
//           amount0Desired: getBigNumber(50),
//           amount1Desired: getBigNumber(50),
//           native: false,
//           lowerOld: helper.insert(lower),
//           lower,
//           upperOld: helper.insert(upper),
//           upper,
//           positionOwner: dfyn.concentratedPoolManager.address,
//           recipient: defaultAddress,
//         };
//         const oldUserBalanceAddingliq = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const oldUserBalance0Addingliq0 = oldUserBalanceAddingliq[0].toString();
//         const oldUserBalance1Addingliq1 = oldUserBalanceAddingliq[1].toString();
//         // console.log('old user Balance  adding liq 0',oldUserBalance0Addingliq0)
//         // console.log('old user Balance  adding liq 1',oldUserBalance1Addingliq1)

//         await addLiquidityViaManager(addLiquidityParams);

//         const newUserBalanceAddingliq = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const newUserBalance0Addingliq0 = newUserBalanceAddingliq[0].toString();
//         const newUserBalance1Addingliq1 = newUserBalanceAddingliq[1].toString();
//         // console.log('new user Balance  adding liq 0',newUserBalance0Addingliq0)
//         // console.log('new user Balance  adding liq 1',newUserBalance1Addingliq1)

//         const token0Consumed = BigNumber.from(oldUserBalance0Addingliq0).sub(newUserBalance0Addingliq0);
//         console.log("Token0 consumed ", ethers.utils.formatEther(token0Consumed.toString()));
//         const token1Consumed = BigNumber.from(oldUserBalance1Addingliq1).sub(newUserBalance1Addingliq1);
//         console.log("Token1 consumed ", ethers.utils.formatEther(token1Consumed.toString()));

//         //LimitOrder Params
//         let tick = midpoint;
//         let limitOrdernative = false;
//         let limitOrderAmountIn = getBigNumber(10);
//         let zeroForOne = true;
//         let tickCount = await pool.tickCount();
//         let ValidTick = await findUpperValidTick(tick, tickSpacing);
//         const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
//         const validTicks: any = [];
//         validTicksData.map((tickData: any) => {
//           validTicks.push(tickData.index);
//         });
//         const TickExists = validTicks.includes(ValidTick);
//         if (!TickExists) {
//           validTicks.push(ValidTick);
//         }
//         //Including current ticks
//         //Sorting in ascending Order
//         validTicks.sort(function (a, b) {
//           return a - b;
//         });
//         console.log(validTicks);
//         let lowerOld = findUpperAndLower(validTicks, ValidTick).lower;
//         let upperOld = findUpperAndLower(validTicks, ValidTick).upper;
//         let tickdata = await pool.ticks(lowerOld);
//         //Add Limit Order Liquidity
//         await dfyn.limitOrderManager.createLimitOrder(
//           pool.address,
//           ValidTick,
//           lowerOld,
//           upperOld,
//           limitOrdernative,
//           limitOrderAmountIn,
//           zeroForOne
//         );
//         const tokenId = await dfyn.limitOrderManager.limitOrderId();
//         const limitOrderDataBeforeSwap = await dfyn.limitOrderManager.limitOrders(tokenId);
//         console.log(limitOrderDataBeforeSwap);

//         const limitOrderAmountOut = limitOrderDataBeforeSwap.amountOut;
//         const nearestTick = await pool.nearestTick();
//         console.log("near", nearestTick);
//         const currentPrice = (await pool.getPriceAndNearestTicks())._price;
//         console.log("current price", currentPrice.toString());
//         const currentTick = await dfyn.tickMath.getTickAtSqrtRatio(currentPrice);
//         console.log("currentTick", currentTick);
//         const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
//         console.log("upperprice", upperPrice.toString());
//         let maxDy = await Dfyn.Instance.dydxMathUI.getDy(await pool.liquidity(), currentPrice, upperPrice, false);
//         maxDy = maxDy.add(limitOrderAmountOut);
//         const nearestTickBeforeSwap = await pool.nearestTick();
//         console.log("nearest tick before swap", nearestTickBeforeSwap);

//         const oldUserBalance = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const oldUserBalance0 = oldUserBalance[0].toString();
//         const oldUserBalance1 = oldUserBalance[1].toString();
//         console.log("old user Balance 0", oldUserBalance0);
//         console.log("old user Balance 1", oldUserBalance1);

//         console.log("Swap In Amount", ethers.utils.formatEther(maxDy.add(limitOrderAmountOut).toString()));
//         await swapViaRouter({
//           pool: pool,
//           unwrapVault: false,
//           zeroForOne: false,
//           inAmount: maxDy,
//           recipient: defaultAddress,
//         });
//         const limitOrderDataAfterSwap = await pool.limitOrderTicks(ValidTick);
//         console.log(limitOrderDataAfterSwap);
//         console.log("token1 liquidity after swap", limitOrderDataAfterSwap.token1Liquidity.toString());
//         const nearestTickAfterSwap = await pool.nearestTick();
//         console.log("nearest tick after swap", nearestTickAfterSwap);
//         const newUserBalance = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
//         const newUserBalance0 = newUserBalance[0].toString();
//         const newUserBalance1 = newUserBalance[1].toString();
//         console.log("new user Balance 0", newUserBalance0);
//         console.log("new user Balance 1", newUserBalance1);

//         const token0ConsumedAfterswap = BigNumber.from(oldUserBalance0).sub(newUserBalance0);
//         const token1OutAfterSwap = BigNumber.from(newUserBalance1).sub(oldUserBalance1);
//         console.log("token0 consumed for swap", ethers.utils.formatEther(token0ConsumedAfterswap.toString()));
//         console.log("token1 out after swap", ethers.utils.formatEther(token1OutAfterSwap.toString()));
//         const liquidityloss = token1Consumed.add(limitOrderAmountIn).sub(token1OutAfterSwap);
//         console.log("Liquidity loss", ethers.utils.formatEther(liquidityloss.toString()));
//       }
//     });
//   });
// });
