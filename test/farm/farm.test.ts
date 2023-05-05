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

describe("Farm Test", function () {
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
    it("Create Farm", async () => {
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

        console.log("currentTick", currentNearestTick);
        console.log("lower", lower);
        console.log("upper", upper);
        console.log("lowerold", addLiquidityParams.lowerOld);
        console.log("upperold", addLiquidityParams.upperOld);

        await addLiquidityViaManager(addLiquidityParams);
        const tokens = await pool.getAssets();

        const positionData = await Dfyn.Instance.concentratedPoolManager.positions(1);

        const blockNumBefore = await ethers.provider.getBlockNumber();
        const blockBefore = await ethers.provider.getBlock(blockNumBefore);
        const startTime = blockBefore.timestamp + 3;
        console.log("StartTime", startTime);
        let endTime = startTime + 172800;
        const expiry = startTime + 10368000;

        const farmData = {
          owner: defaultAddress,
          token: tokens[1],
          startTime: startTime,
          endTime: endTime,
          secondsClaimed: 0,
          expiry: expiry,
          rewardsUnclaimed: getBigNumber(100),
        };

        //Create Farm
        await Dfyn.Instance.farm.addIncentive(pool.address, farmData);

        //Start Farm
        await network.provider.send("evm_increaseTime", [3600]);
        await network.provider.send("evm_mine");

        const blockNumAfter = await ethers.provider.getBlockNumber();
        const blockAfter = await ethers.provider.getBlock(blockNumAfter);
        console.log("blocknumber", blockAfter.timestamp);

        // Stake
        await Dfyn.Instance.farm.subscribe([1], [1]);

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
          inAmount: maxDx,
          recipient: defaultAddress,
        });

        await swapViaRouter({
          pool: pool,
          unwrapVault: false,
          zeroForOne: false,
          inAmount: swapTx.output,
          recipient: defaultAddress,
        });
      }

      const rewardCollected = await Dfyn.Instance.farm.getReward(1, 0);
      console.log("reward Collected", ethers.utils.formatEther(rewardCollected[0].toString()));

      //Claim
      await Dfyn.Instance.farm.claimRewards([1], [1], defaultAddress, true);
    });
  });
});
