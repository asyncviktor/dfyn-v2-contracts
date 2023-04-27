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

task("addliquidity")
  .addParam("pool")
  .addParam("upperprice")
  .addParam("lowerprice")
  .addParam("amount0")
  .addParam("amount1")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let pool = taskArguments.pool;
    let lowerPrice = taskArguments.lowerprice;
    let upperPrice = taskArguments.upperprice;
    let amount0 = getBigNumber(taskArguments.amount0);
    let amount1 = getBigNumber(taskArguments.amount1);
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
        SwapExcecuter: contractDetail.swapExcecuter,
        Validators: contractDetail.validators,
        DyDxMath: contractDetail.dydx,
        Ticks: contractDetail.ticks,
      },
    });
    const twoX96 = BigNumber.from(2).pow(96);
    const tenX6 = BigNumber.from(10).pow(6);
    const poolInst = await poolContract.attach(pool);
    const dfynMathContract = await hre.ethers.getContractFactory("DfynMathMock");
    const dfynMathInst = await dfynMathContract.attach(dfynMathAddress);
    const poolHelperContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolHelper");
    const poolHelper = await poolHelperContract.attach(poolHelperAddress);
    const price = (await poolInst.getPriceAndNearestTicks())._price;
    const nearestTick = (await poolInst.getPriceAndNearestTicks())._nearestTick;
    const _tickSpacing = (await poolInst.getImmutables())._tickSpacing;

    const tickMathContract = await hre.ethers.getContractFactory("TickMathMock");
    const tickMath = await tickMathContract.attach(tickMathAddress);
    // const cpTick = await tickMath.getTickAtSqrtRatio(price.toString());
    // console.log("cptick", cpTick);
    // const sqprice = await dfynMathInst.priceFromSqrtprice(twoX96.toString(), price.toString());
    // const cp = sqprice / 10 ** 6;
    // console.log("current price", cp.toString());
    // const currentTick = await tickMath.getTickAtSqrtRatio(price._price);
    // console.log("current tick: ", currentTick);

    //Lower Price calculation
    //converting price to fraction

    const desiredLowerPricefraction = new Fraction(lowerPrice);
    const desiredLowerSqrtPrice = encodeSqrtRatioX96(
      desiredLowerPricefraction.numerator,
      desiredLowerPricefraction.denominator
    );

    const desiredLowerTick = await tickMath.getTickAtSqrtRatio(desiredLowerSqrtPrice.toString());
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
    // console.log("Valid Even tick", lowerValidTick);

    let lowerValidSqrtPrice = await tickMath.getSqrtRatioAtTick(lowerValidTick.toString());
    // console.log("lower price from tick", lowerValidSqrtPrice.toString());

    let validLowerPrice = BigNumber.from(lowerValidSqrtPrice).mul(tenX6).div(twoX96);

    const actualLowerPriceInDecimals = validLowerPrice.div(tenX6);
    // console.log("lower price actual ", actualLowerPriceInDecimals.toString());

    // // Upper Tick Calculation

    const desiredUpperPricefraction = new Fraction(upperPrice);

    const desiredUpperSqrtPrice = encodeSqrtRatioX96(
      desiredUpperPricefraction.numerator,
      desiredUpperPricefraction.denominator
    );

    const desiredUpperTick = await tickMath.getTickAtSqrtRatio(desiredUpperSqrtPrice.toString());
    // console.log("Desired Upper Tick", desiredUpperTick.toString());

    let UpperValidTick = await findUpperValidTick(desiredUpperTick, _tickSpacing);
    // console.log("Valid Upper tick", UpperValidTick);

    let UpperSqrtX96Valid = await tickMath.getSqrtRatioAtTick(UpperValidTick.toString());
    // console.log("Upper price from tick", UpperSqrtX96Valid.toString());

    let validUpperPrice = BigNumber.from(UpperSqrtX96Valid).mul(tenX6).div(twoX96);
    const actualUpperPriceInDecimals = validUpperPrice.div(tenX6);
    // console.log("Upper price actual ", actualUpperPriceInDecimals.toString());

    const tickCount = await poolInst.tickCount();
    const validTicksData = await poolHelper.getTickState(pool, tickCount);
    const validTicks: any = [];
    validTicksData.map((tickData: any) => {
      validTicks.push(tickData.index);
    });

    // console.log(validTicks);
    const lowertickExists = validTicks.includes(lowerValidTick);
    if (!lowertickExists) {
      // console.log("lowervalid", lowerValidTick);
      validTicks.push(lowerValidTick);
    }
    const upperTickExists = validTicks.includes(UpperValidTick);
    if (!upperTickExists) {
      // console.log("uppervalid", UpperValidTick);
      validTicks.push(UpperValidTick);
    }
    // console.log("validicks", validTicks);
    //Sorting in ascending Order
    validTicks.sort(function (a, b) {
      return a - b;
    });

    let lowerOld = oldTickFinder(validTicks, lowerValidTick);
    let upperOld = oldTickFinder(validTicks, UpperValidTick);

    const poolManagerContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolManager");
    const poolManagerInst = await poolManagerContract.attach(PoolManager);
    // console.log("pool", pool);
    // console.log("lowerold", lowerOld);
    // console.log("upperold", upperOld);
    // console.log("lowervalidtick", lowerValidTick);
    // console.log("uppervalidtick", UpperValidTick);
    // console.log("amount0", amount0);
    // console.log("amount1", amount1);
    // console.log("native", native);
    // console.log("minliquidity", minliquidity);
    // console.log("positionid", positionid);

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

task("approvetoken")
  .addParam("token")
  .addParam("tokenamount")
  .addParam("spender")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    let token = taskArguments.token;
    let tokenAmount = getBigNumber(taskArguments.tokenamount);
    let spender = taskArguments.spender;
    const tokenContract = await hre.ethers.getContractFactory("ERC20Mock");
    const tokenInst = await tokenContract.attach(token);
    await tokenInst.approve(spender, tokenAmount);
  });

task("depositvault").setAction(async function (taskArguments: TaskArguments, hre) {
  let vaultAddress = "0x7468c39d53270dC8410D4bbc0932CFA0526Af025";
  let token = "0x68446efb7e2e94786Db57411d984bDb680f7FE0d";
  let from = "0x311c9013d8A18FbA2426f0E620543409a2F31111";
  let to = "0x311c9013d8A18FbA2426f0E620543409a2F31111";
  let amount = "1000000";
  const vaultContract = await hre.ethers.getContractFactory("Vault");
  const vault = await vaultContract.attach(vaultAddress);
  await vault.deposit(token, from, to, amount, "0");
});

task("approvevault").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();
  const contractDetail = contractDetails[chainId];
  let owner = "0x311c9013d8A18FbA2426f0E620543409a2F31111";
  let vault = "0x7468c39d53270dC8410D4bbc0932CFA0526Af025";
  let spender = "0x889819B1116Ca1eA788d2E6Cca937aA24dc3B3b7";
  const vaultContract = await hre.ethers.getContractFactory("Vault");
  const vaultInst = await vaultContract.attach(vault);
  // await vaultInst.setMasterContractApproval(
  //   owner,
  //   spender,
  //   true,
  //   "0",
  //   "0x0000000000000000000000000000000000000000000000000000000000000000",
  //   "0x0000000000000000000000000000000000000000000000000000000000000000"
  // );
  const a1 = await vaultInst.masterContractApproved(spender, owner);
  console.log(a1);
});

task("getposition")
  .addParam("tokenid")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    const poolManager = contractDetail.concentratedpoolmanager;
    const PoolManagerContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolManager");
    const tokenId = taskArguments.tokenid;
    const poolmanagerInst = await PoolManagerContract.attach(poolManager);
    const positiondata = await poolmanagerInst.positions(tokenId);
    console.log(positiondata);
  });
