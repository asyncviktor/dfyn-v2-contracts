import { task } from "hardhat/config";
import { TaskArguments } from "hardhat/types";
import { BigNumber } from "@ethersproject/bignumber";
import { encodeSqrtRatioX96 } from "@uniswap/v3-sdk";
import { Fraction } from "fractional";
import {
  getSqrtX96FromPrice,
  nearestValidTick,
  findLowerValidTick,
  findUpperValidTick,
  oldTickFinder,
  getBigNumber,
} from "../utils/math";

const contractDetails = require("../../contractdetail.json");

task("addliquidity").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();

  const contractDetail = contractDetails[chainId];
  console.log(contractDetail);
  let tokenA = "0x999D86E29A04B4354d5149aBdB32c6A766894438";
  let tokenB = "0x528BC890512D07f95D42D8249bAF55E3Bc3B3B8f";
  let pool = "0x44C822Df330A10a777E2319Dfa082cdF2d7E0ae7";
  let lowerPrice = 50;
  let upperPrice = 60;
  let amount0 = getBigNumber("100");
  let amount1 = getBigNumber("100");
  let native = true;
  let minliquidity = 0;
  let positionid = 0;
  let PoolManager = contractDetail.concentratedpoolmanager;
  let tickMathAddress = contractDetail.tickMath;
  let dydx = contractDetail.dydx;
  let ticks = contractDetail.ticks;
  let dfynMathAddress = contractDetail.dfynMathMock;
  let poolHelperAddress = contractDetail.concentratedLiquidityPoolHelper;

  const poolContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPool", {
    libraries: {
      DyDxMath: dydx,
      Ticks: ticks,
    },
  });
  const twoX96 = BigNumber.from(2).pow(96);
  const tenX6 = BigNumber.from(10).pow(6);
  const poolInst = await poolContract.attach(pool);
  const dfynMathContract = await hre.ethers.getContractFactory("DfynMathUI");
  const dfynMathInst = await dfynMathContract.attach(dfynMathAddress);
  const poolHelperContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolHelper");
  const poolHelper = await poolHelperContract.attach(poolHelperAddress);
  const price = (await poolInst.getPriceAndNearestTicks())._price;
  const nearestTick = (await poolInst.getPriceAndNearestTicks())._nearestTick;
  const _tickSpacing = (await poolInst.getImmutables())._tickSpacing;

  const tickMathContract = await hre.ethers.getContractFactory("TickMathUI");
  const tickMath = await tickMathContract.attach(tickMathAddress);
  const cpTick = await tickMath.getTickAtSqrtRatio(price.toString());
  console.log("cptick", cpTick);
  const sqprice = await dfynMathInst.priceFromSqrtprice(twoX96.toString(), price.toString());
  const cp = sqprice / 10 ** 6;
  console.log("current price", cp.toString());
  const currentTick = await tickMath.getTickAtSqrtRatio(price._price);
  console.log("current tick: ", currentTick);

  //Lower Price calculation
  //converting price to fraction

  const desiredLowerPricefraction = new Fraction(lowerPrice);
  const desiredLowerSqrtPrice = encodeSqrtRatioX96(
    desiredLowerPricefraction.numerator,
    desiredLowerPricefraction.denominator
  );

  const desiredLowerTick = await tickMath.getTickAtSqrtRatio(desiredLowerSqrtPrice);
  let lowerValidTick = await findLowerValidTick(desiredLowerTick, _tickSpacing);

  // if (parseFloat(lowerValidTick) > parseFloat(nearestTick)) {
  //   let found = false
  //   let validTick;
  //   for (let i = 1; !found; i++) {
  //     validTick = lowerValidTick - (i * _tickSpacing)

  //     if (Math.trunc(validTick / (_tickSpacing)) % 2 == 0) {
  //       found = true;
  //     }
  //   }
  //   lowerValidTick = validTick
  // }
  console.log("Valid Even tick", lowerValidTick);

  let lowerValidSqrtPrice = await tickMath.getSqrtRatioAtTick(lowerValidTick.toString());
  console.log("lower price from tick", lowerValidSqrtPrice.toString());

  let validLowerPrice = BigNumber.from(lowerValidSqrtPrice).mul(tenX6).div(twoX96);

  const actualLowerPriceInDecimals = validLowerPrice.div(tenX6);
  console.log("lower price actual ", actualLowerPriceInDecimals.toString());

  // Upper Tick Calculation

  const desiredUpperPricefraction = new Fraction(upperPrice);

  const desiredUpperSqrtPrice = encodeSqrtRatioX96(
    desiredUpperPricefraction.numerator,
    desiredUpperPricefraction.denominator
  );

  const desiredUpperTick = await tickMath.getTickAtSqrtRatio(desiredUpperSqrtPrice);
  console.log("Desired Upper Tick", desiredUpperTick.toString());

  let UpperValidTick = await findUpperValidTick(desiredUpperTick, _tickSpacing);
  console.log("Valid Upper tick", UpperValidTick);

  let UpperSqrtX96Valid = await tickMath.getSqrtRatioAtTick(UpperValidTick.toString());
  console.log("Upper price from tick", UpperSqrtX96Valid.toString());

  let validUpperPrice = BigNumber.from(UpperSqrtX96Valid).mul(tenX6).div(twoX96);
  const actualUpperPriceInDecimals = validUpperPrice.div(tenX6);
  console.log("Upper price actual ", actualUpperPriceInDecimals.toString());

  const tickCount = await poolInst.tickCount();
  const validTicksData = await poolHelper.getTickState(pool, tickCount);
  const validTicks: any = [];
  validTicksData.map((tickData: any) => {
    validTicks.push(tickData.index);
  });

  const lowertickExists = validTicks.includes(lowerValidTick);
  if (!lowertickExists) {
    validTicks.push(lowerValidTick);
  }
  const upperTickExists = validTicks.includes(UpperValidTick);
  if (!upperTickExists) {
    validTicks.push(upperTickExists);
  }
  //Sorting in ascending Order
  validTicks.sort(function (a, b) {
    return a - b;
  });
  console.log("valiticks", validTicks);
  let lowerOld = oldTickFinder(validTicks, lowerValidTick);
  let upperOld = oldTickFinder(validTicks, UpperValidTick);

  const poolManagerContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolManager");
  const poolManagerInst = await poolManagerContract.attach(PoolManager);
  await poolManagerInst.mint(
    pool,
    lowerOld,
    lowerValidTick,
    upperOld,
    UpperValidTick,
    amount0,
    amount1,
    native,
    minliquidity,
    positionid
  );
});

// task("approvetoken").setAction(async function (taskArguments: TaskArguments, hre) {
//   let tokenA = "0x999D86E29A04B4354d5149aBdB32c6A766894438";
//   let tokenB = "0x528BC890512D07f95D42D8249bAF55E3Bc3B3B8f";
//   let owner = "0xdd52d715316DE155D2b7278Ca632c5f8C0321eD0";
//   let token = tokenB;
//   let vault = "0x997bAaDAa2963f0218A8Dd0E97f26D8a62aBbf1b";
//   let manager = "0x633600f0c77130d20F069705334E2108e5Ad21d0";
//   let router = "0xa598BB958a2352440c7dD963285EeD563955fC5c";
//   let tokenAmount = getBigNumber("10000000000000000000");
//   // console.log(tokenAmount.toString());
//   const tokenContract = await hre.ethers.getContractFactory("ERC20Mock");
//   const vaultContract = await hre.ethers.getContractFactory("Vault");
//   const vaultInst = await vaultContract.attach(vault);
//   const tokenInst = await tokenContract.attach(token);
//   await tokenInst.approve(vault, tokenAmount);
//   // await vaultInst.deposit(token,owner,owner,tokenAmount,0)
//   await vaultInst.setMasterContractApproval(
//     owner,
//     router,
//     true,
//     "0",
//     "0x0000000000000000000000000000000000000000000000000000000000000000",
//     "0x0000000000000000000000000000000000000000000000000000000000000000"
//   );
// });
