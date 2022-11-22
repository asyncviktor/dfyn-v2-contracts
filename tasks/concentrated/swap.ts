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

task("swap")
  .addParam("pool")
  .addParam("amountin")
  .addParam("tokenin")
  .addParam("zeroforone")
  .addParam("recepient")
  .addParam("unwrapvault")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    const poolAddress = taskArguments.pool;
    const amountIn = taskArguments.amountin;
    const zeroForOne = taskArguments.zeroforone;
    const tokenIn = taskArguments.tokenin;
    const recepient = taskArguments.recepient;
    const unWrapVault = taskArguments.unwrapvault;
    const tickMathAddress = contractDetail.tickMath;
    const routerAddress = contractDetail.router;
    const tickMathContract = await hre.ethers.getContractFactory("TickMathMock");
    const tickMath = await tickMathContract.attach(tickMathAddress);
    const poolContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPool", {
      libraries: {
        SwapExcecuter: contractDetail.swapExcecuter,
        Validators: contractDetail.validators,
        DyDxMath: contractDetail.dydx,
        Ticks: contractDetail.ticks,
      },
    });
    const pool = await poolContract.attach(poolAddress);

    console.log(await pool.getAssets());
    let a = await pool.getPriceAndNearestTicks();
    const b = await tickMath.getTickAtSqrtRatio(a._price.toString());

    console.log(a._price.toString(), a._nearestTick.toString(), b.toString());

    const encodData = await hre.ethers.utils.defaultAbiCoder.encode(
      ["bool", "address", "bool", "uint256"],
      [zeroForOne == "true" ? true : false, recepient, unWrapVault == "true" ? true : false, amountIn]
    );
    // console.log(encodData);

    const inputData = {
      amountIn: amountIn,
      amountOutMinimum: 0,
      pool: poolAddress,
      tokenIn: tokenIn,
      data: encodData,
    };
    console.log(inputData);
    const routerContract = await hre.ethers.getContractFactory("DfynRouter");
    const router = await routerContract.attach(routerAddress);
    console.log((await router.callStatic.exactInputSingle(inputData)).toString());
    await router.exactInputSingle(inputData);
  });
