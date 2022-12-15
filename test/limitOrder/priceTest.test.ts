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
//   TWO_POW_96,
//   TEN_POW_6,
// } from "../harness/Concentrated";

// import {
//   swapViaRouter,
//   CreateLimitOrderViaManager,
//   ClaimLimitOrderViaManager,
//   CancelLimitOrderViaManager,
//   collectLimitOrderFee,
//   updateLimitOrderFee,
// } from "../harness/LimitOrder";
// import {
//   findUpperValidTick,
//   findUpperAndLower,
//   findLowerValidTick,
//   upperTickFromPrice,
//   lowerTickFromPrice,
// } from "../utilities/ticklogics";
// import { getBigNumber, customError } from "../utilities";
// import { Dfyn } from "../harness/Dfyn";

// describe("Limit Order-PriceTests", function () {
//   let _snapshotId: string;
//   let snapshotId: string;
//   let dfyn: Dfyn;
//   let defaultAddress: string;
//   const helper = new LinkedListHelper(-887272);
//   const step = 10800; // 2^5 * 3^2 * 5^2 (nicely divisible number)
//   const tenpov6 = Math.pow(10, 6);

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

//   describe("Valid actions", async () => {
//     it("Should Create LimitOrder And Claim (Partial Liquidation)-ZeroForOne", async () => {
//       for (const pool of dfyn.concentratedPools) {
//         helper.reset();
const priceAndTick = await pool.getPriceAndNearestTicks();
helper.insert(priceAndTick._nearestTick);

//         const tickSpacing = (await pool.getImmutables())._tickSpacing;
//         const tickAtPrice = await getTickAtCurrentPrice(pool);
//         console.log("currentTick", tickAtPrice);
//         const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
//         const nearestEvenValidTick =
//           (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

//         // assume increasing tick value by one step brings us to a valid tick
//         // satisfy "lower even" & "upper odd" conditions
//         // let lower = nearestEvenValidTick - step;
//         // let upper = nearestEvenValidTick + step + tickSpacing;
//         let desiredlowerprice = 1;
//         let desiredupperPrice = 150;

//         let lower = await lowerTickFromPrice(desiredlowerprice, tickSpacing);
//         let upper = await upperTickFromPrice(desiredupperPrice, tickSpacing);

//         console.log("lower", lower);
//         console.log("upper", upper);

//         let addLiquidityParams = {
//           pool: pool,
//           amount0Desired: getBigNumber(50),
//           amount1Desired: getBigNumber(50),
//           native: true,
//           lowerOld: helper.insert(lower),
//           lower,
//           upperOld: helper.insert(upper),
//           upper,
//           positionOwner: dfyn.concentratedPoolManager.address,
//           recipient: defaultAddress,
//         };

//         let native = false;
//         // normal mint
//         const lp = await addLiquidityViaManager(addLiquidityParams);
//         let desiredPrice = 1;
//         let desiredSqrtPrice = await dfyn.dfynMathUI.sqrtPriceFromPrice(TWO_POW_96, desiredPrice);
//         let desiredTick = await dfyn.tickMath.getTickAtSqrtRatio(desiredSqrtPrice);
//         console.log("desired Tick", desiredTick.toString());

//         //LimitOrder Params
//         let tick = desiredTick;
//         let limitOrdernative = false;
//         let amountIn = getBigNumber(10);
//         let zeroForOne = true;
//         let tickCount = await pool.tickCount();
//         let ValidTick = await findUpperValidTick(tick, tickSpacing);
//         console.log("Actual Tick", ValidTick);
//         let actualSqrtPrice = await dfyn.tickMath.getSqrtRatioAtTick(ValidTick);
//         let actualPrice = await dfyn.dfynMathUI.priceFromSqrtprice(TWO_POW_96, actualSqrtPrice);
//         actualPrice = BigNumber.from(actualPrice).div(TEN_POW_6);

//         console.log("Actual Price", actualPrice.toString());

//         // console.log("valid Tick", ValidTick);
//         const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
//         const validTicks: any = [];
//         validTicksData.map((tickData: any) => {
//           validTicks.push(tickData.index);
//         });
//         const TickExists = validTicks.includes(ValidTick);
//         if (!TickExists) {
//           validTicks.push(ValidTick);
//         }
//         //Sorting in ascending Order
//         validTicks.sort(function (a, b) {
//           return a - b;
//         });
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
//           amountIn,
//           zeroForOne
//         );
//         const tokenId = await dfyn.limitOrderManager.limitOrderId();
//         const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
//         const currentPrice = (await pool.getPriceAndNearestTicks())._price;
//         const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
//         let maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
//         maxDy = maxDy.add(limitOrderdata.amountOut.div(2));

//         let swapTx = await swapViaRouter({
//           pool: pool,
//           unwrapVault: true,
//           zeroForOne: false,
//           inAmount: maxDy,
//           recipient: defaultAddress,
//         });

//         const limitOrderTickData = await pool.limitOrderTicks(ValidTick);
//         const claimableAmount = limitOrderTickData.token1Claimable;

//         // claim limitOrder
//         let amountToClaim = claimableAmount;
//         let unwrapClaim = false;
//         let claimParams = {
//           pool,
//           tokenId,
//           amountToClaim: claimableAmount,
//           unwrapClaim,
//           recipient: defaultAddress,
//         };
//         await ClaimLimitOrderViaManager(claimParams);
//       }
//     });
//   });
// });
