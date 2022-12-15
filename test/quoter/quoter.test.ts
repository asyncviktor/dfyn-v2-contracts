import { BigNumber } from "@ethersproject/bignumber";
import { pack } from "@ethersproject/solidity";
import { expect } from "chai";
import { ethers, network } from "hardhat";
import { concat } from "@ethersproject/bytes";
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
  swapViaRouter,
  TWO_POW_128,
} from "../harness/Concentrated";
import { getBigNumber, customError } from "../utilities";
import { Dfyn } from "../harness/Dfyn";
import { defaultAbiCoder } from "@ethersproject/abi";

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
      console.log("Init Code: ", await Dfyn.Instance.concentratedPoolDeployer.poolInitCode());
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

        await addLiquidityViaManager(addLiquidityParams);
        const token0 = (await pool.getImmutables())._token0;
        const token1 = (await pool.getImmutables())._token1;

        // const quoteInData = {
        //   zeroForOne: false,
        //   recipient: defaultAddress,
        //   unwrapVault: true,
        //   amountIn: getBigNumber(5),
        // };

        console.log("Pool Address in Test :", pool.address);

        const path = pack(["address", "address"], [token0, token1]);

        console.log("Token addresses in Test", token0, token1);

        // const deployData = defaultAbiCoder.encode(
        //   ["bool", "address", "bool", "uint256"],
        //   [false, defaultAddress, true, getBigNumber(5)]
        // );

        //console.log(pack(["address","address"],[token0,token1]));

        // const quote = await Dfyn.Instance.quoter.callStatic.quoteExactInputSingle(token0, token1, quoteInData);

        // console.log({
        //   amountOut: quote.amountOut.toString(),
        //   sqrtPriceX96After: quote.sqrtPriceX96After.toString(),
        //   initializedTicksCrossed: quote.initializedTicksCrossed,
        //   gasEstimate: quote.gasEstimate.toString(),
        // });
        // abi.encode(zeroForOne, recipient, unWrapVault, amountIn.toInt256())
        // path string
        const quote = await Dfyn.Instance.quoter.callStatic.quoteExactInput(path, getBigNumber(5));
        const quoteOut = await Dfyn.Instance.quoter.callStatic.quoteExactOutput(path, getBigNumber(5));

        console.log({
          amountOut: quote.amountOut.toString(),
          sqrtPriceX96After: quote.sqrtPriceX96AfterList.toString(),
          initializedTicksCrossed: quote.initializedTicksCrossedList.toString(),
          gasEstimate: quote.gasEstimate.toString(),
        });
        console.log({
          amountOut: quoteOut.amountIn.toString(),
          sqrtPriceX96After: quoteOut.sqrtPriceX96AfterList.toString(),
          initializedTicksCrossed: quoteOut.initializedTicksCrossedList.toString(),
          gasEstimate: quoteOut.gasEstimate.toString(),
        });
      }
    });

    /*it("Should return amountOut for Multihop swap", async () => {
      console.log("Init Code: ", await Dfyn.Instance.concentratedPoolDeployer.poolInitCode());
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
      const priceAndTick = await pool.getPriceAndNearestTicks()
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

        await addLiquidityViaManager(addLiquidityParams);
        const token0 = (await pool.getImmutables())._token0;
        const token1 = (await pool.getImmutables())._token1;

        console.log("Pool Address in Test :", pool.address);

        const path = pack(["address", "address"], [token0, token1]);

        console.log("Token addresses in Test", token0, token1);
      }
    });
    */
  });
});
