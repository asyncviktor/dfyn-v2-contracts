import { task } from "hardhat/config";
import { keccak256 } from "@ethersproject/solidity";
import { TaskArguments } from "hardhat/types";
import { BigNumber } from "@ethersproject/bignumber";
import {
  getSqrtX96FromPrice,
  nearestValidTick,
  getBigNumber,
  findLowerValidTick,
  findUpperAndLower,
} from "../utils/math";
import { ethers, network } from "hardhat";
import { Fraction } from "fractional";
import { encodeSqrtRatioX96 } from "@uniswap/v3-sdk";

import fs = require("fs");

const contractDetails = require("../../contractdetail.json");

task("createlimitorder")
  .addParam("price")
  .addParam("pool")
  .addParam("amountin")
  .addParam("zeroforone")
  .addParam("native")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let poolAddress = taskArguments.pool;
    let price = taskArguments.price;
    let amountIn = getBigNumber(taskArguments.amountin);
    let native = taskArguments.native;
    let zeroForOne = taskArguments.zeroforone;
    const tickMathAddress = contractDetail.tickMath;

    const poolContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPool", {
      libraries: {
        SwapExcecuter: contractDetail.swapExcecuter,
        Validators: contractDetail.validators,
        DyDxMath: contractDetail.dydx,
        Ticks: contractDetail.ticks,
      },
    });
    const pool = await poolContract.attach(poolAddress);
    const tickSpacing = (await pool.getImmutables())._tickSpacing;

    const desiredPricefraction = new Fraction(price);
    const desiredSqrtPrice = encodeSqrtRatioX96(desiredPricefraction.numerator, desiredPricefraction.denominator);

    const tickMathContract = await hre.ethers.getContractFactory("TickMathMock");
    const tickMath = await tickMathContract.attach(tickMathAddress);
    const desiredTick = await tickMath.getTickAtSqrtRatio(desiredSqrtPrice.toString());

    const poolHelperContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolHelper");
    const poolHelper = await poolHelperContract.attach("0xaE93445B8d6f4cD92654a2B27CB800661Bc4A3EA");

    let validTick = await findLowerValidTick(desiredTick, tickSpacing);

    //// find old ticks
    const tickCount = await pool.tickCount();
    const validTicksData = await poolHelper.getTickState(pool.address, tickCount);

    const validTicks: any = [];
    validTicksData.map((tickData) => {
      validTicks.push(tickData.index);
    });
    //Including current ticks
    const TickExists = validTicks.includes(validTick);
    if (!TickExists) {
      validTicks.push(validTick);
    }
    //Sorting in ascending Order
    validTicks.sort(function (a, b) {
      return a - b;
    });
    console.log("valiticks", validTicks);
    // let lowerOld = findUpperAndLower(validTicks, validTick).lower;
    // let upperOld = findUpperAndLower(validTicks, validTick).upper;
    let oldTickData = await poolHelper.getLowerOldAndUpperOldLimit(pool.address, 0);
    let lowerOld = oldTickData[0];
    let upperOld = oldTickData[1];
    const limitOrdermanger = contractDetail.limitOrderManager;
    const limitOrderManagerContract = await hre.ethers.getContractFactory("LimitOrderManager");
    const limitOrderManger = await limitOrderManagerContract.attach(limitOrdermanger);

    console.log("Pool", pool.address);
    console.log("ValidTick", validTick);
    console.log("lowerold", lowerOld);
    console.log("upperold", upperOld);
    console.log("native", native);
    console.log("amountIn", amountIn);
    console.log("zeroForOne", zeroForOne);

    // await limitOrderManger.createLimitOrder(poolAddress, 0, lowerOld, upperOld, native, amountIn, zeroForOne);
  });

task("cancellimitorder")
  .addParam("tokenid")
  .addParam("unwrapvault")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let tokenId = taskArguments.tokenid;
    let unWrapVault = taskArguments.unwrapvault;
    let limitOrdermanager = contractDetail.limitOrderManager;
    const limitOrderManagerContract = await hre.ethers.getContractFactory("LimitOrderManager");
    const limitOrderManger = await limitOrderManagerContract.attach(limitOrdermanager);
    await limitOrderManger.cancelLimitOrder(tokenId, unWrapVault);
  });

task("getlimitorderdata")
  .addParam("tokenid")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let tokenId = taskArguments.tokenid;
    let unWrapVault = taskArguments.unwrapvault;
    let limitOrdermanager = contractDetail.limitOrderManager;
    const limitOrderManagerContract = await hre.ethers.getContractFactory("LimitOrderManager");
    const limitOrderManger = await limitOrderManagerContract.attach(limitOrdermanager);
    const positionData = await limitOrderManger.limitOrders(tokenId);
    console.log(positionData);
  });

task("claimlimitorder")
  .addParam("tokenid")
  .addParam("unwrapvault")
  .addParam("amount")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();
    const contractDetail = contractDetails[chainId];
    let tokenId = taskArguments.tokenid;
    let unWrapVault = taskArguments.unwrapvault;
    let limitOrdermanager = contractDetail.limitOrderManager;
    let amount = getBigNumber(taskArguments.amount);
    const limitOrderManagerContract = await hre.ethers.getContractFactory("LimitOrderManager");
    const limitOrderManger = await limitOrderManagerContract.attach(limitOrdermanager);
    await limitOrderManger.claimLimitOrder(tokenId, amount, unWrapVault);
  });
