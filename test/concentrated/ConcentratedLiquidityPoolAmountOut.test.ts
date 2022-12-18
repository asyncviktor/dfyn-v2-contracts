import { BigNumber } from "@ethersproject/bignumber";
import { expect } from "chai";
import { ethers, network } from "hardhat";
import {
  addLiquidityViaManager,
  _addLiquidityViaManager,
  getDx,
  getDy,
  getTickAtCurrentPrice,
  LinkedListHelper,
} from "../harness/Concentrated";
import { getBigNumber, customError } from "../utilities";
import { createCLRPool } from "../router/helpers/createCLRPool";
import { Dfyn } from "../harness/Dfyn";
import { CreateLimitOrderViaManager } from "../harness/LimitOrder";
import { findUpperValidTick, findUpperAndLower, findLowerValidTick } from "../utilities/ticklogics";
describe("Concentrated Liquidity Product Pool", function () {
  let _snapshotId: string;
  let snapshotId: string;
  let dfyn: Dfyn;
  let defaultAddress: string;
  const helper = new LinkedListHelper(-887272);
  const step = 10800; // 2^5 * 3^2 * 5^2 (nicely divisible number)

  before(async () => {
    _snapshotId = await ethers.provider.send("evm_snapshot", []);
    dfyn = await Dfyn.Instance.init();
    defaultAddress = dfyn.accounts[0].address;
    snapshotId = await ethers.provider.send("evm_snapshot", []);
  });

  afterEach(async () => {
    await network.provider.send("evm_revert", [snapshotId]);
    snapshotId = await ethers.provider.send("evm_snapshot", []);
  });

  after(async () => {
    await network.provider.send("evm_revert", [_snapshotId]);
    _snapshotId = await ethers.provider.send("evm_snapshot", []);
  });

  describe("Valid actions", async () => {
    it("Should add liquidity and swap (without crossing)", async () => {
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
        const currentNearestTick = (await pool.getPriceAndNearestTicks())._nearestTick;

        // //console.log("currentTick", currentNearestTick);
        // //console.log("lower", lower);
        // //console.log("upper", upper);
        // //console.log("lowerold", addLiquidityParams.lowerOld);
        // //console.log("upperold", addLiquidityParams.upperOld);

        await addLiquidityViaManager(addLiquidityParams);

        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
        //console.log("maxDx", maxDx.toString());
        const poolInitcodehash = await Dfyn.Instance.concentratedPoolDeployer.poolInitCode();
        //console.log("pool init code", poolInitcodehash);

        // swap back and forth
        // const swapTx = await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: true,
        //   zeroForOne: true,
        //   inAmount: maxDx.div(6),
        //   recipient: defaultAddress,
        // });

        // await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: false,
        //   zeroForOne: false,
        //   inAmount: swapTx.output,
        //   recipient: defaultAddress,
        // });

        const tokens = await pool.getAssets();
        // bool unWrapVault;
        // address tokenIn;
        // address tokenOut;
        // address recipient;
        // uint256 deadline;
        // uint256 amountOut;
        const routePool = await createCLRPool(pool);
        const predictedInput = routePool.calcInByOut(parseInt(getBigNumber(10).toString()), true);
        // console.log(predictedInput.inp.toString())
        // uint256 amountInMaximum;
        const params = {
          unWrapVault: false,
          tokenIn: tokens[1],
          tokenOut: tokens[0],
          recipient: defaultAddress,
          deadline: 0,
          amountOut: getBigNumber(10),
          amountInMaximum: getBigNumber(1000),
        };
        // //console.log(tokens)
        // console.log(params)
        const tokenbalance1 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        //console.log(tokenbalance1.map(x => x.toString()));
        const amountIn = await Dfyn.Instance.router.callStatic.exactOutputSingle(params);
        // console.log({ amountIn: amountIn.toString() })
        expect(Math.abs(parseInt(amountIn.toString()) / predictedInput.inp - 1)).lessThan(1e-12);
        const tokenbalance2 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        //console.log(tokenbalance2.map(x => x.toString()));

        //console.log(amountIn.toString())
      }
    });
    it("Should add liquidity and swap (crossing && zeroForOne)", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        let tickSpacing = (await pool.getImmutables())._tickSpacing;
        let tickAtPrice = await getTickAtCurrentPrice(pool);
        let nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        let nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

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
        let currentNearestTick = await pool.getPriceAndNearestTicks();

        //console.log("currentTick", currentNearestTick._nearestTick);
        //console.log("currentPrice", currentNearestTick._price.toString());
        //console.log("lower", lower);
        //console.log("upper", upper);
        //console.log("lowerold", addLiquidityParams.lowerOld);
        //console.log("upperold", addLiquidityParams.upperOld);

        await addLiquidityViaManager(addLiquidityParams);
        addLiquidityParams = helper.setTicks(lower - step * 2, upper - step * 2, addLiquidityParams);
        const tokenIdC = (await addLiquidityViaManager(addLiquidityParams)).tokenId;
        addLiquidityParams = helper.setTicks(lower + step * 2, upper + step * 2, addLiquidityParams);
        const tokenIdB = (await addLiquidityViaManager(addLiquidityParams)).tokenId;
        currentNearestTick = await pool.getPriceAndNearestTicks();

        //console.log("currentTick", currentNearestTick._nearestTick);
        //console.log("currentPrice", currentNearestTick._price.toString());
        //console.log("lower", lower);
        //console.log("upper", upper);
        //console.log("lowerold", addLiquidityParams.lowerOld);
        //console.log("upperold", addLiquidityParams.upperOld);

        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        const priceAtTick = await dfyn.tickMath.getSqrtRatioAtTick(currentNearestTick._nearestTick);
        const priceAtTick2 = await dfyn.tickMath.getSqrtRatioAtTick(
          (
            await pool.ticks(currentNearestTick._nearestTick)
          ).previousTick
        );
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
        const maxDy = await getDy(await pool.liquidity(), lowerPrice, currentPrice, false);
        const maxDyNew = await getDy(await pool.liquidity(), priceAtTick2, currentPrice, false);
        const maxDxNew = await getDx(await pool.liquidity(), priceAtTick, currentPrice, false);
        const maxDxNew2 = await getDx(
          BigNumber.from("4984245375947739071914"),
          BigNumber.from("46240625250249122324347077794"),
          BigNumber.from("46240625250249123913918949527"),
          false
        );

        //console.log("liquidity", (await pool.liquidity()).toString());
        //console.log("maxDxNew2", maxDxNew2.toString());
        //console.log("maxDx", maxDx.toString());
        //console.log("maxDy", maxDy.toString());
        const poolInitcodehash = await Dfyn.Instance.concentratedPoolDeployer.poolInitCode();
        //console.log("pool init code", poolInitcodehash);

        // swap back and forth
        // const swapTx = await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: true,
        //   zeroForOne: true,
        //   inAmount: maxDx.div(6),
        //   recipient: defaultAddress,
        // });

        // await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: false,
        //   zeroForOne: false,
        //   inAmount: swapTx.output,
        //   recipient: defaultAddress,
        // });
        const routePool = await createCLRPool(pool);
        const predictedInput = routePool.calcInByOut(parseInt(maxDyNew.add(100000).toString()), true);

        const tokens = await pool.getAssets();
        // bool unWrapVault;
        // address tokenIn;
        // address tokenOut;
        // address recipient;
        // uint256 deadline;
        // uint256 amountOut;
        // uint256 amountInMaximum;
        let amountInExpected = maxDxNew.add(maxDxNew.mul(10).div(1000000 - 10));
        let amountInExpected2 = maxDxNew2.add(maxDxNew2.mul(10).div(1000000 - 10)).add(amountInExpected);
        //console.log(amountInExpected2.toString())
        const tokenbalance1 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        //console.log("TEST", maxDy.toString())
        const params = {
          unWrapVault: false,
          tokenIn: tokens[0],
          tokenOut: tokens[1],
          recipient: defaultAddress,
          deadline: 0,
          amountOut: maxDyNew.add(100000),
          amountInMaximum: tokenbalance1[0],
        };
        // //console.log(tokens)
        // //console.log(params)
        //console.log(tokenbalance1.map(x => x.toString()));
        const amountIn = await Dfyn.Instance.router.callStatic.exactOutputSingle(params);
        // console.log("amountIn: ", amountIn.toString());
        // console.log("maxDyNew: ", maxDyNew.add(100000).toString());
        expect(Math.abs(parseInt(amountIn.toString()) / predictedInput.inp - 1)).lessThan(1e-12);
        const tokenbalance2 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        //console.log(tokenbalance2.map(x => x.toString()));

        //console.log(amountIn.toString())
      }
    });
    it("Should add liquidity and swap (crossing && !zeroForOne)", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        let tickSpacing = (await pool.getImmutables())._tickSpacing;
        let tickAtPrice = await getTickAtCurrentPrice(pool);
        let nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        let nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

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
        let currentNearestTick = await pool.getPriceAndNearestTicks();

        //console.log("currentTick", currentNearestTick._nearestTick);
        //console.log("currentPrice", currentNearestTick._price.toString());
        //console.log("lower", lower);
        //console.log("upper", upper);
        //console.log("lowerold", addLiquidityParams.lowerOld);
        //console.log("upperold", addLiquidityParams.upperOld);

        await addLiquidityViaManager(addLiquidityParams);
        // addLiquidityParams = helper.setTicks(lower + step * 2, upper + step * 2, addLiquidityParams);
        // const tokenIdC = (await addLiquidityViaManager(addLiquidityParams)).tokenId;
        addLiquidityParams = helper.setTicks(lower + step * 2, upper + step * 2, addLiquidityParams);
        const tokenIdB = (await addLiquidityViaManager(addLiquidityParams)).tokenId;
        currentNearestTick = await pool.getPriceAndNearestTicks();

        //console.log("currentTick", currentNearestTick._nearestTick);
        //console.log("currentPrice", currentNearestTick._price.toString());
        //console.log("lower", lower);
        //console.log("upper", upper);
        //console.log("lowerold", addLiquidityParams.lowerOld);
        //console.log("upperold", addLiquidityParams.upperOld);

        const nextActiveTick = (await pool.ticks(currentNearestTick._nearestTick)).nextTick;

        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        const priceAtTick = await dfyn.tickMath.getSqrtRatioAtTick(nextActiveTick);
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
        const maxDy = await getDy(await pool.liquidity(), lowerPrice, currentPrice, false);
        const maxDyNew = await getDy(await pool.liquidity(), currentPrice, priceAtTick, false);
        const maxDxNew = await getDx(await pool.liquidity(), currentPrice, priceAtTick, false);
        const maxDxNew2 = await getDx(
          BigNumber.from("4984245375947739071914"),
          BigNumber.from("46240625250249122324347077794"),
          BigNumber.from("46240625250249123913918949527"),
          false
        );

        //console.log({ nextActiveTick })
        //console.log("liquidity", (await pool.liquidity()).toString());
        //console.log("maxDyNew", maxDyNew.toString());
        //console.log("maxDxNew", maxDxNew.toString());
        //console.log("priceAtTick", priceAtTick.toString());
        //console.log("maxDxNew2", maxDxNew2.toString());
        //console.log("maxDx", maxDx.toString());
        //console.log("maxDy", maxDy.toString());
        const poolInitcodehash = await Dfyn.Instance.concentratedPoolDeployer.poolInitCode();
        //console.log("pool init code", poolInitcodehash);

        // swap back and forth
        // const swapTx = await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: true,
        //   zeroForOne: true,
        //   inAmount: maxDx.div(6),
        //   recipient: defaultAddress,
        // });

        // await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: false,
        //   zeroForOne: false,
        //   inAmount: swapTx.output,
        //   recipient: defaultAddress,
        // });

        const tokens = await pool.getAssets();
        // bool unWrapVault;
        // address tokenIn;
        // address tokenOut;
        // address recipient;
        // uint256 deadline;
        // uint256 amountOut;
        // uint256 amountInMaximum;
        let amountInExpected = maxDyNew.add(maxDyNew.mul(10).div(1000000 - 10));
        const routePool = await createCLRPool(pool);
        const predictedInput = routePool.calcInByOut(parseInt(maxDxNew.add(10).toString()), false);

        // let amountInExpected2 = maxDxNew2.add(maxDxNew2.mul(10).div(1000000 - 10)).add(amountInExpected)
        //console.log(amountInExpected.toString())
        const tokenbalance1 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        // //console.log("TEST", maxDy.toString())
        const params = {
          unWrapVault: false,
          tokenIn: tokens[1],
          tokenOut: tokens[0],
          recipient: defaultAddress,
          deadline: 0,
          amountOut: maxDxNew.add(10),
          amountInMaximum: tokenbalance1[1],
        };
        // //console.log(tokens)
        // //console.log(params)
        //console.log(tokenbalance1.map(x => x.toString()));
        const amountIn = await Dfyn.Instance.router.callStatic.exactOutputSingle(params);
        expect(Math.abs(parseInt(amountIn.toString()) / predictedInput.inp - 1)).lessThan(1e-12);
        const tokenbalance2 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        //console.log(tokenbalance2.map(x => x.toString()));

        //console.log(amountIn.toString())
      }
    });
    // it("Should add liquidity and swap (crossing && zeroForOne) cross limit", async () => {
    //   for (const pool of dfyn.concentratedPools) {
    //     helper.reset();
    //   const priceAndTick = await pool.getPriceAndNearestTicks()
    //   helper.insert(priceAndTick._nearestTick);

    //     let tickSpacing = (await pool.getImmutables())._tickSpacing;
    //     let tickAtPrice = await getTickAtCurrentPrice(pool);
    //     let nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
    //     let nearestEvenValidTick =
    //       (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

    //     // assume increasing tick value by one step brings us to a valid tick
    //     // satisfy "lower even" & "upper odd" conditions
    //     let lower = nearestEvenValidTick - step;
    //     let upper = nearestEvenValidTick + step + tickSpacing;

    //     let addLiquidityParams = {
    //       pool: pool,
    //       amount0Desired: getBigNumber(1000),
    //       amount1Desired: getBigNumber(1000),
    //       native: false,
    //       lowerOld: helper.insert(lower),
    //       lower,
    //       upperOld: helper.insert(upper),
    //       upper,
    //       positionOwner: dfyn.concentratedPoolManager.address,
    //       recipient: defaultAddress,
    //     };
    //     let currentNearestTick = await pool.getPriceAndNearestTicks();

    //     //console.log("currentTick", currentNearestTick._nearestTick);
    //     //console.log("currentPrice", currentNearestTick._price.toString());
    //     //console.log("lower", lower);
    //     //console.log("upper", upper);
    //     //console.log("lowerold", addLiquidityParams.lowerOld);
    //     //console.log("upperold", addLiquidityParams.upperOld);

    //     await addLiquidityViaManager(addLiquidityParams);
    //     // addLiquidityParams = helper.setTicks(lower - step * 2, upper - step * 2, addLiquidityParams);
    //     // const tokenIdC = (await addLiquidityViaManager(addLiquidityParams)).tokenId;
    //     // addLiquidityParams = helper.setTicks(lower + step * 2, upper + step * 2, addLiquidityParams);
    //     // const tokenIdB = (await addLiquidityViaManager(addLiquidityParams)).tokenId;

    //     // Add limit order
    //     let tick = lower;
    //     let limitOrdernative = false;
    //     let amountInLimit = getBigNumber(50);
    //     let zeroForOne = false;
    //     let tickCount = await pool.tickCount();
    //     let ValidTick = lower;
    //     //console.log({ tick })
    //     //console.log({ ValidTick })
    //     const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
    //     //console.log({ validTicksData })
    //     const validTicks: any = [];
    //     validTicksData.map((tickData: any) => {
    //       validTicks.push(tickData.index);
    //     });
    //     //console.log({ validTicks })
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
    //     // let tickdata = await pool.ticks(lowerOld);
    //     //Add Limit Order Liquidity
    //     let LimitOrderParams = {
    //       pool: pool,
    //       ValidTick,
    //       lowerOld,
    //       upperOld,
    //       limitOrdernative,
    //       amountIn: amountInLimit,
    //       zeroForOne,
    //       recipient: defaultAddress,
    //     };
    //     await CreateLimitOrderViaManager(LimitOrderParams);
    //     const tokenId = await dfyn.limitOrderManager.limitOrderId();
    //     const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);
    //     currentNearestTick = await pool.getPriceAndNearestTicks();

    //     //console.log("amountIn", limitOrderdata.amountOut.toString());
    //     //console.log("currentTick", currentNearestTick._nearestTick);
    //     //console.log("currentPrice", currentNearestTick._price.toString());
    //     //console.log("lower", lower);
    //     //console.log("upper", upper);
    //     //console.log("lowerold", addLiquidityParams.lowerOld);
    //     //console.log("upperold", addLiquidityParams.upperOld);

    //     const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
    //     const priceAtTick = await dfyn.tickMath.getSqrtRatioAtTick(currentNearestTick._nearestTick);
    //     const limitPrice = await dfyn.tickMath.getSqrtRatioAtTick(ValidTick);
    //     const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
    //     const currentPrice = (await pool.getPriceAndNearestTicks())._price;
    //     const maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
    //     const maxDy = await getDy(await pool.liquidity(), lowerPrice, currentPrice, false);
    //     const maxDyNew = await getDy(await pool.liquidity(), priceAtTick, currentPrice, false);
    //     const maxDxNew = await getDx(await pool.liquidity(), priceAtTick, currentPrice, false);
    //     const maxDxNew2 = await getDx(
    //       BigNumber.from("4984245375947739071914"),
    //       BigNumber.from("46240625250249122324347077794"),
    //       BigNumber.from("46240625250249123913918949527"),
    //       false
    //     );

    //     //console.log("liquidity", (await pool.liquidity()).toString());
    //     //console.log("maxDyNew", maxDyNew.toString());
    //     // //console.log("maxDxNew2", maxDxNew2.toString());
    //     //console.log("maxDx", maxDx.toString());
    //     //console.log("maxDy", maxDy.toString());
    //     const poolInitcodehash = await Dfyn.Instance.concentratedPoolDeployer.poolInitCode();
    //     //console.log("pool init code", poolInitcodehash);

    //     // swap back and forth
    //     // const swapTx = await swapViaRouter({
    //     //   pool: pool,
    //     //   unwrapVault: true,
    //     //   zeroForOne: true,
    //     //   inAmount: maxDx.div(6),
    //     //   recipient: defaultAddress,
    //     // });

    //     // await swapViaRouter({
    //     //   pool: pool,
    //     //   unwrapVault: false,
    //     //   zeroForOne: false,
    //     //   inAmount: swapTx.output,
    //     //   recipient: defaultAddress,
    //     // });

    //     const tokens = await pool.getAssets();
    //     // bool unWrapVault;
    //     // address tokenIn;
    //     // address tokenOut;
    //     // address recipient;
    //     // uint256 deadline;
    //     // uint256 amountOut;
    //     // uint256 amountInMaximum;
    //     let immutable = await pool.getImmutables();
    //     const fee = immutable._swapFee;
    //     let amountInExpected = maxDxNew.add(maxDxNew.mul(fee).div(BigNumber.from(1000000).sub(fee)));
    //     // console.log({ amountInExpected: amountInExpected.toString() })
    //     let amountInExp = limitOrderdata.amountOut.add(limitOrderdata.amountOut.mul(10).div(1000000 - 10));
    //     let amountInExpected2 = maxDxNew2.add(maxDxNew2.mul(10).div(1000000 - 10)).add(amountInExpected);
    //     //console.log("EXPECTED IN", amountInExpected.add(amountInExp).toString())
    //     const tokenbalance1 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
    //     //console.log("TEST", maxDy.toString())
    //     const params = {
    //       unWrapVault: false,
    //       tokenIn: tokens[0],
    //       tokenOut: tokens[1],
    //       recipient: defaultAddress,
    //       deadline: 0,
    //       amountOut: maxDyNew.add(getBigNumber(10)),
    //       amountInMaximum: tokenbalance1[0],
    //     };
    //     // //console.log(tokens)
    //     // //console.log(params)
    //     //console.log(tokenbalance1.map(x => x.toString()));
    //     const amountIn = await Dfyn.Instance.router.callStatic.exactOutputSingle(params);
    //     const tokenbalance2 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
    //     const limitFee = await pool.limitOrderFee();
    //     //console.log(tokenbalance2.map(x => x.toString()));
    //     let partial = getBigNumber(10)
    //       .mul(BigNumber.from(2).pow(96))
    //       .div(limitPrice)
    //       .mul(BigNumber.from(2).pow(96))
    //       .div(limitPrice);
    //     // console.log({ partial: partial.toString() })
    //     // console.log({ limitPrice: limitPrice.toString() })
    //     partial = partial.add(partial.mul(limitFee).div(BigNumber.from(1000000).sub(limitFee)));
    //     // console.log({ partial: partial.toString() })
    //     expect(amountInExpected.add(partial)).to.be.eq(amountIn);
    //     // expect(amountInExpected.add(amountInExp)).to.be.eq(amountIn)
    //     //console.log("EXPECTED IN", amountInExpected.add(amountInExp).toString())
    //     //console.log(amountIn.toString())
    //   }
    // });
    it("Should add liquidity and swap (crossing && !zeroForOne) cross limit", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        let immutable = await pool.getImmutables();
        let tickSpacing = immutable._tickSpacing;
        let tickAtPrice = await getTickAtCurrentPrice(pool);
        let nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        let nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        // assume increasing tick value by one step brings us to a valid tick
        // satisfy "lower even" & "upper odd" conditions
        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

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
        let currentNearestTick = await pool.getPriceAndNearestTicks();

        //console.log("currentTick", currentNearestTick._nearestTick);
        //console.log("currentPrice", currentNearestTick._price.toString());
        //console.log("lower", lower);
        //console.log("upper", upper);
        //console.log("lowerold", addLiquidityParams.lowerOld);
        //console.log("upperold", addLiquidityParams.upperOld);

        await addLiquidityViaManager(addLiquidityParams);

        let tick = lower;
        let limitOrdernative = false;
        let amountInLimit = getBigNumber(50);
        let zeroForOne = true;
        let tickCount = await pool.tickCount();
        let ValidTick = upper;
        //console.log({ tick })
        //console.log({ ValidTick })
        const validTicksData = await dfyn.concentratedPoolHelper.getTickState(pool.address, tickCount);
        //console.log({ validTicksData })
        const validTicks: any = [];
        validTicksData.map((tickData: any) => {
          validTicks.push(tickData.index);
        });
        //console.log({ validTicks })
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
          amountIn: amountInLimit,
          zeroForOne,
          recipient: defaultAddress,
        };
        await CreateLimitOrderViaManager(LimitOrderParams);
        const tokenId = await dfyn.limitOrderManager.limitOrderId();
        const limitOrderdata = await dfyn.limitOrderManager.limitOrders(tokenId);

        // addLiquidityParams = helper.setTicks(lower + step * 2, upper + step * 2, addLiquidityParams);
        // const tokenIdC = (await addLiquidityViaManager(addLiquidityParams)).tokenId;
        // addLiquidityParams = helper.setTicks(lower + step * 2, upper + step * 2, addLiquidityParams);
        // const tokenIdB = (await addLiquidityViaManager(addLiquidityParams)).tokenId;
        currentNearestTick = await pool.getPriceAndNearestTicks();

        //console.log("currentTick", currentNearestTick._nearestTick);
        //console.log("currentPrice", currentNearestTick._price.toString());
        //console.log("lower", lower);
        //console.log("upper", upper);
        //console.log("lowerold", addLiquidityParams.lowerOld);
        //console.log("upperold", addLiquidityParams.upperOld);

        const nextActiveTick = (await pool.ticks(currentNearestTick._nearestTick)).nextTick;

        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        const priceAtTick = await dfyn.tickMath.getSqrtRatioAtTick(nextActiveTick);
        const limitPrice = await dfyn.tickMath.getSqrtRatioAtTick(ValidTick);
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
        const maxDy = await getDy(await pool.liquidity(), lowerPrice, currentPrice, false);
        const maxDyNew = await getDy(await pool.liquidity(), currentPrice, priceAtTick, false);
        const maxDxNew = await getDx(await pool.liquidity(), currentPrice, priceAtTick, false);
        const maxDxNew2 = await getDx(
          BigNumber.from("4984245375947739071914"),
          BigNumber.from("46240625250249122324347077794"),
          BigNumber.from("46240625250249123913918949527"),
          false
        );

        //console.log({ nextActiveTick })
        //console.log("liquidity", (await pool.liquidity()).toString());
        //console.log("maxDyNew", maxDyNew.toString());
        //console.log("maxDxNew", maxDxNew.toString());
        //console.log("priceAtTick", priceAtTick.toString());
        //console.log("maxDxNew2", maxDxNew2.toString());
        //console.log("maxDx", maxDx.toString());
        //console.log("maxDy", maxDy.toString());
        const poolInitcodehash = await Dfyn.Instance.concentratedPoolDeployer.poolInitCode();
        //console.log("pool init code", poolInitcodehash);

        // swap back and forth
        // const swapTx = await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: true,
        //   zeroForOne: true,
        //   inAmount: maxDx.div(6),
        //   recipient: defaultAddress,
        // });

        // await swapViaRouter({
        //   pool: pool,
        //   unwrapVault: false,
        //   zeroForOne: false,
        //   inAmount: swapTx.output,
        //   recipient: defaultAddress,
        // });

        const tokens = await pool.getAssets();
        // bool unWrapVault;
        // address tokenIn;
        // address tokenOut;
        // address recipient;
        // uint256 deadline;
        // uint256 amountOut;
        const fee = immutable._swapFee;
        // uint256 amountInMaximum;
        let amountInExpected = maxDyNew.add(maxDyNew.mul(fee).div(BigNumber.from(1000000).sub(fee)));
        // console.log(amountInExpected.toString())
        // let amountInExpected2 = maxDxNew2.add(maxDxNew2.mul(10).div(1000000 - 10)).add(amountInExpected)
        //console.log(amountInExpected.toString())
        const tokenbalance1 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        // //console.log("TEST", maxDy.toString())
        const params = {
          unWrapVault: false,
          tokenIn: tokens[1],
          tokenOut: tokens[0],
          recipient: defaultAddress,
          deadline: 0,
          amountOut: maxDxNew.add(getBigNumber(10)),
          amountInMaximum: tokenbalance1[1],
        };
        // //console.log(tokens)
        // //console.log(params)
        //console.log(tokenbalance1.map(x => x.toString()));
        const amountIn = await Dfyn.Instance.router.callStatic.exactOutputSingle(params);
        const tokenbalance2 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        //console.log(tokenbalance2.map(x => x.toString()));
        let amountInExp = limitOrderdata.amountOut.add(limitOrderdata.amountOut.mul(10).div(1000000 - 10));
        // console.log(fee.toString())
        const limitFee = await pool.limitOrderFee();
        let partial = getBigNumber(10)
          .mul(limitPrice)
          .div(BigNumber.from(2).pow(96))
          .mul(limitPrice)
          .div(BigNumber.from(2).pow(96));
        partial = partial.add(partial.mul(limitFee).div(BigNumber.from(1000000).sub(limitFee)));
        expect(amountInExpected.add(partial)).to.be.eq(amountIn);

        //console.log(amountIn.toString())
      }
    });
  });
});

// CP 46240625250249123913918949527
// NP 46171319769694569613085784773
// UP 46240625250249122324347077794
