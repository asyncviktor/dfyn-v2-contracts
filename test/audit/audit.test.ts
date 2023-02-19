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

describe("Audit Patch Test", function () {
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

  function data(token0, token1, tickspacing) {
    return ethers.utils.defaultAbiCoder.encode(["address", "address", "uint24"], [token0, token1, tickspacing]);
  }

  describe("Valid actions", async () => {
    it("should not initialize again", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const prices = [0];
        const tickSpacing = 10;
        const tokens = ["0x16ECCfDbb4eE1A85A33f3A9B21175Cd7Ae753dB4", "0xC168E40227E4ebD8C1caE80F7a55a4F0e6D66C97"];
        const initializeData = data(tokens[0], tokens[1], 10);
        // expect(await pool.initialize(initializeData,await Dfyn.Instance.masterDeployer.address,await Dfyn.Instance.limitOrderManager.address,prices[0])).to.be.revertedWith('OnlyOwner()');
        await expect(
          pool.initialize(
            initializeData,
            await Dfyn.Instance.masterDeployer.address,
            await Dfyn.Instance.limitOrderManager.address,
            prices[0]
          )
        ).to.be.revertedWith(customError("OnlyOwner"));
      }
    });

    it("my test", async () => {
      for (const pool of dfyn.concentratedPools) {
        helper.reset();
        const priceAndTick = await pool.getPriceAndNearestTicks();
        helper.insert(priceAndTick._nearestTick);

        const tickSpacing = (await pool.getImmutables())._tickSpacing;
        const tickAtPrice = await getTickAtCurrentPrice(pool);
        const nearestValidTick = tickAtPrice - (tickAtPrice % tickSpacing);
        const nearestEvenValidTick =
          (nearestValidTick / tickSpacing) % 2 == 0 ? nearestValidTick : nearestValidTick + tickSpacing;

        let lower = nearestEvenValidTick - step;
        let upper = nearestEvenValidTick + step + tickSpacing;

        let addLiquidityParams = {
          pool: pool,
          amount0Desired: getBigNumber(100),
          amount1Desired: getBigNumber(100),
          native: false,
          lowerOld: helper.insert(lower),
          lower,
          upperOld: helper.insert(upper),
          upper,
          positionOwner: dfyn.concentratedPoolManager.address,
          recipient: defaultAddress,
        };
        await addLiquidityViaManager(addLiquidityParams);
        let lowrT = await pool.ticks(lower);
        let upprt = await pool.ticks(upper);
        console.log("Pool's liquidity", (await pool.liquidity()).toString());
        // console.log("--- ADDING LIQ IN RANGE 60 <-> 90")
        // addLiquidityParams.amount0Desired = addLiquidityParams.amount0Desired.mul(2);
        // addLiquidityParams.amount1Desired = addLiquidityParams.amount1Desired.mul(2);
        // addLiquidityParams = helper.setTicks(60, 90, addLiquidityParams);
        // await addLiquidityViaManager(addLiquidityParams);
        lowrT = await pool.ticks(-60);
        upprt = await pool.ticks(90);
        console.log("Pool's liquidity", (await pool.liquidity()).toString());
        console.log("lowrT", addLiquidityParams.lowerOld);
        console.log("upprt", upprt);
        const currentPrice = (await pool.getPriceAndNearestTicks())._price;
        const upperPrice = await dfyn.tickMath.getSqrtRatioAtTick(upper);
        // const maxDy = await getDy(await pool.liquidity(), currentPrice, upperPrice, false);
        console.log("nearestTick ", (await pool.getPriceAndNearestTicks())._nearestTick.toString());
        console.log("--- ADDING LIMIT ORDER AT TICK 60");
        await dfyn.limitOrderManager.createLimitOrder(pool.address, 60, 0, 10830, false, getBigNumber(150), true);
        console.log("price after LO added", (await pool.getPriceAndNearestTicks())._price.toString());
        console.log("nearestTick after L.O. added", (await pool.getPriceAndNearestTicks())._nearestTick.toString());
        console.log("60 LO Tick", (await pool.limitOrderTicks(60)).toString());
        console.log("--- SWAPPING TO CROSS");
        const swapTx = await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: getBigNumber(50),
          recipient: defaultAddress,
        });
        console.log("60 LO Tick", (await pool.limitOrderTicks(60)).toString());
        console.log("60 normal Tick", (await pool.ticks(60)).toString());
        console.log("price after swap", (await pool.getPriceAndNearestTicks())._price.toString());
        console.log("Pool's Liquidity", (await pool.liquidity()).toString());
        console.log("nearestTick after swap", (await pool.getPriceAndNearestTicks())._nearestTick.toString());
        console.log("--- ADDING LIQ IN RANGE 60 <-> 90");
        addLiquidityParams.amount0Desired = addLiquidityParams.amount0Desired.mul(2);
        addLiquidityParams.amount1Desired = addLiquidityParams.amount1Desired.mul(2);
        addLiquidityParams = helper.setTicks(60, 90, addLiquidityParams);
        // addLiquidityParams.upperOld=60
        await addLiquidityViaManager(addLiquidityParams);
        console.log("Pool's liquidity", (await pool.liquidity()).toString());
        console.log("nearestTick ", (await pool.getPriceAndNearestTicks())._nearestTick.toString());
        console.log("--- lets try to mint");
        await addLiquidityViaManager(addLiquidityParams);
        console.log("60 normal Tick after mint", (await pool.ticks(60)).toString());
        console.log("price after mint", (await pool.getPriceAndNearestTicks())._price.toString());
        console.log("Pool's Liquidity", (await pool.liquidity()).toString());
        console.log("nearestTick after mint", (await pool.getPriceAndNearestTicks())._nearestTick.toString());
        console.log("60 LO Tick after mint", (await pool.limitOrderTicks(60)).toString());
        console.log("swapping -------");
        await swapViaRouter({
          pool: pool,
          unwrapVault: true,
          zeroForOne: false,
          inAmount: getBigNumber(110),
          recipient: defaultAddress,
        });
        console.log("Pool's Liquidity", (await pool.liquidity()).toString());
        console.log("nearestTick after mint", (await pool.getPriceAndNearestTicks())._nearestTick.toString());
      }
    });
  });

  it("rebate cant be more than limitorderfee", async () => {
    for (const pool of dfyn.concentratedPools) {
      helper.reset();
      await Dfyn.Instance.limitOrderManager.setLimitOrderCharge(5, pool.address, true);
      await Dfyn.Instance.masterDeployer.setDfynFee(2, true);
      await expect(pool.updateProtocolFee()).to.be.revertedWith(customError("ExcessRebate"));
    }
  });
});
