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
  swapViaRouter,
  TWO_POW_128,
} from "../harness/Concentrated";
import { getBigNumber, customError } from "../utilities";
import { Dfyn } from "../harness/Dfyn";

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

        console.log("currentTick", currentNearestTick);
        console.log("lower", lower);
        console.log("upper", upper);
        console.log("lowerold", addLiquidityParams.lowerOld);
        console.log("upperold", addLiquidityParams.upperOld);

        await addLiquidityViaManager(addLiquidityParams);

        const lowerPrice = await dfyn.tickMath.getSqrtRatioAtTick(lower);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const maxDx = await getDx(await pool.liquidity(), lowerPrice, currentPrice, false);
        console.log("maxDx", maxDx.toString());
        const poolInitcodehash = await Dfyn.Instance.concentratedPoolDeployer.poolInitCode();
        console.log("pool init code", poolInitcodehash);

        // swap back and forth
        const swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: true,
          inAmount: maxDx.div(6),
          recipient: defaultAddress,
        });

        await swapViaRouter({
          pool: pool,
          unwrapVault: false,
          zeroForOne: false,
          inAmount: swapTx.output,
          recipient: defaultAddress,
        });

        const tokens = await pool.getAssets();
        // bool unWrapVault;
        // address tokenIn;
        // address tokenOut;
        // address recipient;
        // uint256 deadline;
        // uint256 amountOut;
        // uint256 amountInMaximum;
        const params = {
          unWrapVault: true,
          tokenIn: tokens[0],
          tokenOut: tokens[1],
          recipient: defaultAddress,
          deadline: 0,
          amountOut: getBigNumber(10),
          amountInMaximum: getBigNumber(1000),
        };

        const tokenbalance1 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        console.log(tokenbalance1);
        const amountIn = await Dfyn.Instance.router.exactOutputSingle(params);
        const tokenbalance2 = await Dfyn.Instance.getTokenBalance(tokens, defaultAddress, false);
        console.log(tokenbalance2);

        // console.log(amountIn.toString())
      }
    });
  });
});
